use std::collections::{HashMap, VecDeque};
use std::io::Cursor;
use std::net::IpAddr;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use image::{ImageFormat, ImageReader, Limits, RgbImage};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use thiserror::Error;
use tokio::sync::{Mutex, RwLock};

use crate::config::{MAX_IMAGE_DIM, MAX_IMAGE_PIXELS, MAX_RGB_BYTES};

const MAX_APP_CHECK_TOKEN_LEN: usize = 8192;
const MAX_ID_TOKEN_LEN: usize = 8192;
const MAX_UID_LEN: usize = 128;
const ID_TOKEN_LEEWAY_SECS: u64 = 30;
const MAX_JWKS_BODY_BYTES: usize = 256 * 1024;
const JWKS_TIMEOUT_SECS: u64 = 5;
const JWKS_DEFAULT_TTL_SECS: u64 = 3600;
const JWKS_REFRESH_COOLDOWN_SECS: u64 = 30;
const MAX_TRACKED_IPS: usize = 10_000;
const MAX_TRACKED_UIDS: usize = 10_000;
const RATE_WINDOW_SECS: u64 = 60;
const MAX_DECODE_ALLOC_BYTES: u64 = 128 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct VerifiedAppCheck {
    pub app_id: String,
    pub bypassed_local_dev: bool,
}

#[derive(Debug, Error)]
pub enum AppCheckError {
    #[error("missing or malformed App Check token")]
    MissingOrMalformed,
    #[error("invalid App Check token")]
    InvalidToken,
    #[error("unable to verify App Check signature keys")]
    JwksUnavailable,
}

#[async_trait]
pub trait AppCheckVerifier: Send + Sync {
    async fn verify(&self, token: &str) -> Result<VerifiedAppCheck, AppCheckError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedIdToken {
    pub uid: String,
    pub email_verified: Option<bool>,
}

#[derive(Debug, Error)]
pub enum IdTokenError {
    #[error("missing or malformed Firebase ID token")]
    MissingOrMalformed,
    #[error("invalid Firebase ID token")]
    InvalidToken,
    #[error("unable to verify Firebase ID token signature keys")]
    JwksUnavailable,
}

#[async_trait]
pub trait IdTokenVerifier: Send + Sync {
    async fn verify(&self, token: &str) -> Result<VerifiedIdToken, IdTokenError>;
}

#[derive(Debug, Deserialize)]
struct JwksDocument {
    keys: Vec<JwkKey>,
}

#[derive(Debug, Clone, Deserialize)]
struct JwkKey {
    #[serde(default)]
    kty: String,
    #[serde(default)]
    kid: String,
    #[serde(default)]
    n: String,
    #[serde(default)]
    e: String,
}

#[derive(Debug, Deserialize)]
struct AppCheckClaims {
    sub: String,
    #[allow(dead_code)]
    exp: u64,
    #[allow(dead_code)]
    iss: String,
}

#[derive(Debug, Deserialize)]
struct FirebaseIdTokenClaims {
    sub: String,
    #[allow(dead_code)]
    exp: u64,
    iat: u64,
    #[allow(dead_code)]
    iss: String,
    #[serde(default)]
    email_verified: Option<bool>,
}

struct CachedJwks {
    keys: HashMap<String, JwkKey>,
    fetched_at: Instant,
    expires_at: Instant,
}

enum JwksLookupError {
    KeyNotFound,
    Unavailable,
}

struct JwksKeyStore {
    jwks_url: String,
    client: reqwest::Client,
    cache: Arc<RwLock<Option<CachedJwks>>>,
}

impl JwksKeyStore {
    fn new(jwks_url: String) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(JWKS_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            jwks_url,
            client,
            cache: Arc::new(RwLock::new(None)),
        }
    }

    async fn get_jwk(&self, kid: &str) -> Result<JwkKey, JwksLookupError> {
        let now = Instant::now();
        let mut need_refresh = true;
        {
            let guard = self.cache.read().await;
            if let Some(cached) = guard.as_ref() {
                if now < cached.expires_at {
                    if let Some(key) = cached.keys.get(kid) {
                        return Ok(key.clone());
                    }
                    // Cooldown avoids DoS amplification from forged `kid` headers.
                    if now.duration_since(cached.fetched_at)
                        < Duration::from_secs(JWKS_REFRESH_COOLDOWN_SECS)
                    {
                        need_refresh = false;
                    }
                }
            }
        }
        if !need_refresh {
            return Err(JwksLookupError::KeyNotFound);
        }

        let refreshed = self.fetch_jwks().await?;
        let found = refreshed.keys.get(kid).cloned();
        let mut guard = self.cache.write().await;
        *guard = Some(refreshed);
        found.ok_or(JwksLookupError::KeyNotFound)
    }

    async fn fetch_jwks(&self) -> Result<CachedJwks, JwksLookupError> {
        let resp = self
            .client
            .get(&self.jwks_url)
            .send()
            .await
            .map_err(|_| JwksLookupError::Unavailable)?;
        if !resp.status().is_success() {
            return Err(JwksLookupError::Unavailable);
        }

        let max_age_secs = resp
            .headers()
            .get(reqwest::header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_cache_control_max_age)
            .unwrap_or(JWKS_DEFAULT_TTL_SECS)
            .clamp(60, 86_400);

        let bytes = resp
            .bytes()
            .await
            .map_err(|_| JwksLookupError::Unavailable)?;
        if bytes.len() > MAX_JWKS_BODY_BYTES {
            return Err(JwksLookupError::Unavailable);
        }

        let doc: JwksDocument =
            serde_json::from_slice(&bytes).map_err(|_| JwksLookupError::Unavailable)?;
        let mut keys = HashMap::new();
        for key in doc.keys {
            if key.kty == "RSA" && !key.kid.is_empty() && !key.n.is_empty() && !key.e.is_empty() {
                keys.insert(key.kid.clone(), key);
            }
        }
        if keys.is_empty() {
            return Err(JwksLookupError::Unavailable);
        }

        let now = Instant::now();
        Ok(CachedJwks {
            keys,
            fetched_at: now,
            expires_at: now + Duration::from_secs(max_age_secs),
        })
    }
}

/// Firebase App Check JWT verifier using hardcoded RS256 against Google's JWKS endpoint.
/// Rejects `none`, symmetric (`HS*`), and non-RS256 tokens unconditionally.
pub struct JwksAppCheckVerifier {
    project_number: String,
    jwks: JwksKeyStore,
}

impl JwksAppCheckVerifier {
    pub fn new(project_number: String, jwks_url: String) -> Self {
        Self {
            project_number,
            jwks: JwksKeyStore::new(jwks_url),
        }
    }
}

#[async_trait]
impl AppCheckVerifier for JwksAppCheckVerifier {
    async fn verify(&self, token: &str) -> Result<VerifiedAppCheck, AppCheckError> {
        let trimmed = token.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_APP_CHECK_TOKEN_LEN {
            return Err(AppCheckError::MissingOrMalformed);
        }

        // Inspect header strictly to enforce hardcoded RS256 and extract `kid`.
        let header = decode_header(trimmed).map_err(|_| AppCheckError::InvalidToken)?;
        if header.alg != Algorithm::RS256 {
            return Err(AppCheckError::InvalidToken);
        }
        let kid = header.kid.ok_or(AppCheckError::InvalidToken)?;
        if kid.is_empty() || kid.len() > 128 || !kid.is_ascii() {
            return Err(AppCheckError::InvalidToken);
        }

        let jwk = self.jwks.get_jwk(&kid).await.map_err(|err| match err {
            JwksLookupError::KeyNotFound => AppCheckError::InvalidToken,
            JwksLookupError::Unavailable => AppCheckError::JwksUnavailable,
        })?;
        let decoding_key = DecodingKey::from_rsa_components(&jwk.n, &jwk.e)
            .map_err(|_| AppCheckError::InvalidToken)?;

        let expected_aud = format!("projects/{}", self.project_number);
        let expected_iss = format!(
            "https://firebaseappcheck.googleapis.com/{}",
            self.project_number
        );

        let mut validation = Validation::new(Algorithm::RS256);
        validation.set_audience(&[expected_aud]);
        validation.set_issuer(&[expected_iss]);
        validation.set_required_spec_claims(&["exp", "aud", "iss", "sub"]);
        validation.validate_exp = true;
        validation.leeway = 30;

        let token_data = decode::<AppCheckClaims>(trimmed, &decoding_key, &validation)
            .map_err(|_| AppCheckError::InvalidToken)?;

        if token_data.claims.sub.trim().is_empty() {
            return Err(AppCheckError::InvalidToken);
        }

        Ok(VerifiedAppCheck {
            app_id: token_data.claims.sub,
            bypassed_local_dev: false,
        })
    }
}

/// Firebase Auth ID-Token JWT verifier using hardcoded RS256 against Google SecureToken JWKS.
/// Rejects `none`, symmetric (`HS*`), and non-RS256 tokens unconditionally.
pub struct JwksFirebaseIdTokenVerifier {
    project_id: String,
    jwks: JwksKeyStore,
}

impl JwksFirebaseIdTokenVerifier {
    pub fn new(project_id: String, jwks_url: String) -> Self {
        Self {
            project_id,
            jwks: JwksKeyStore::new(jwks_url),
        }
    }
}

#[async_trait]
impl IdTokenVerifier for JwksFirebaseIdTokenVerifier {
    async fn verify(&self, token: &str) -> Result<VerifiedIdToken, IdTokenError> {
        let trimmed = token.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_ID_TOKEN_LEN {
            return Err(IdTokenError::MissingOrMalformed);
        }

        // Inspect header strictly to enforce hardcoded RS256 and extract `kid`.
        let header = decode_header(trimmed).map_err(|_| IdTokenError::InvalidToken)?;
        if header.alg != Algorithm::RS256 {
            return Err(IdTokenError::InvalidToken);
        }
        let kid = header.kid.ok_or(IdTokenError::InvalidToken)?;
        if kid.is_empty() || kid.len() > 128 || !kid.is_ascii() {
            return Err(IdTokenError::InvalidToken);
        }

        let jwk = self.jwks.get_jwk(&kid).await.map_err(|err| match err {
            JwksLookupError::KeyNotFound => IdTokenError::InvalidToken,
            JwksLookupError::Unavailable => IdTokenError::JwksUnavailable,
        })?;
        let decoding_key = DecodingKey::from_rsa_components(&jwk.n, &jwk.e)
            .map_err(|_| IdTokenError::InvalidToken)?;

        let expected_iss = format!("https://securetoken.google.com/{}", self.project_id);

        let mut validation = Validation::new(Algorithm::RS256);
        validation.set_audience(&[self.project_id.as_str()]);
        validation.set_issuer(&[expected_iss]);
        validation.set_required_spec_claims(&["exp", "iat", "aud", "iss", "sub"]);
        validation.validate_exp = true;
        validation.leeway = ID_TOKEN_LEEWAY_SECS;

        let token_data = decode::<FirebaseIdTokenClaims>(trimmed, &decoding_key, &validation)
            .map_err(|_| IdTokenError::InvalidToken)?;

        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| IdTokenError::InvalidToken)?
            .as_secs();
        if token_data.claims.iat > now_secs.saturating_add(ID_TOKEN_LEEWAY_SECS) {
            return Err(IdTokenError::InvalidToken);
        }

        let uid = token_data.claims.sub.trim();
        if uid.is_empty() || uid.len() > MAX_UID_LEN || uid.chars().any(|c| c.is_control()) {
            return Err(IdTokenError::InvalidToken);
        }

        // TODO(security): Optional MFA claim enforcement (firebase.sign_in_second_factor) is deferred to upstream Google Account 2SV/Passkeys for consumer v1.
        Ok(VerifiedIdToken {
            uid: uid.to_string(),
            email_verified: token_data.claims.email_verified,
        })
    }
}

fn parse_cache_control_max_age(header: &str) -> Option<u64> {
    header.split(',').find_map(|part| {
        let trimmed = part.trim();
        let rest = trimmed.strip_prefix("max-age=")?;
        rest.parse::<u64>().ok()
    })
}

/// Local development bypass is permitted ONLY when `ALLOW_UNVERIFIED_LOCAL_DEV=true`
/// AND the real socket peer IP is loopback (never trusts `X-Forwarded-For`).
pub fn is_local_dev_bypass_allowed(
    allow_unverified_local_dev: bool,
    peer_ip: Option<IpAddr>,
) -> bool {
    allow_unverified_local_dev && matches!(peer_ip, Some(ip) if ip.is_loopback())
}

/// Extracts client IP for rate limiting. Only inspects the rightmost valid `X-Forwarded-For`
/// entry when `trust_forwarded_for` is enabled (Cloud Run proxy appends the real client IP).
pub fn resolve_rate_limit_ip(
    peer_ip: Option<IpAddr>,
    forwarded_for: Option<&str>,
    trust_forwarded_for: bool,
) -> IpAddr {
    if trust_forwarded_for {
        if let Some(xff) = forwarded_for {
            for part in xff.split(',').rev() {
                if let Ok(ip) = part.trim().parse::<IpAddr>() {
                    return ip;
                }
            }
        }
    }
    peer_ip.unwrap_or(IpAddr::from([0, 0, 0, 0]))
}

struct RateLimitBuckets {
    by_ip: HashMap<IpAddr, VecDeque<Instant>>,
    by_uid: HashMap<String, VecDeque<Instant>>,
}

/// In-memory sliding-window composite `(ip, uid)` rate limiter with bounded map cardinality.
#[derive(Clone)]
pub struct IpRateLimiter {
    max_per_min: usize,
    window: Duration,
    buckets: Arc<Mutex<RateLimitBuckets>>,
}

impl IpRateLimiter {
    pub fn new(max_per_min: u32) -> Self {
        Self {
            max_per_min: max_per_min.max(1) as usize,
            window: Duration::from_secs(RATE_WINDOW_SECS),
            buckets: Arc::new(Mutex::new(RateLimitBuckets {
                by_ip: HashMap::new(),
                by_uid: HashMap::new(),
            })),
        }
    }

    pub async fn check(&self, ip: IpAddr) -> Result<(), u64> {
        self.check_principal(ip, None).await
    }

    /// Enforces sliding-window rate limits on both client IP and (when present) authenticated `uid`.
    /// Checks both buckets before recording so a rejected principal never consumes the other bucket.
    pub async fn check_principal(&self, ip: IpAddr, uid: Option<&str>) -> Result<(), u64> {
        let now = Instant::now();
        let window = self.window;
        let max_per_min = self.max_per_min;
        let mut guard = self.buckets.lock().await;

        Self::check_bucket_capacity(&mut guard.by_ip, &ip, MAX_TRACKED_IPS, now, window)?;
        if let Some(queue) = guard.by_ip.get_mut(&ip) {
            Self::prune_queue(queue, now, window);
            if queue.len() >= max_per_min {
                return Err(Self::retry_after_secs(queue, now, window));
            }
        }

        if let Some(uid_key) = uid {
            Self::check_bucket_capacity_str(
                &mut guard.by_uid,
                uid_key,
                MAX_TRACKED_UIDS,
                now,
                window,
            )?;
            if let Some(queue) = guard.by_uid.get_mut(uid_key) {
                Self::prune_queue(queue, now, window);
                if queue.len() >= max_per_min {
                    return Err(Self::retry_after_secs(queue, now, window));
                }
            }
        }

        guard.by_ip.entry(ip).or_default().push_back(now);
        if let Some(uid_key) = uid {
            guard
                .by_uid
                .entry(uid_key.to_string())
                .or_default()
                .push_back(now);
        }
        Ok(())
    }

    fn prune_queue(queue: &mut VecDeque<Instant>, now: Instant, window: Duration) {
        while let Some(&front) = queue.front() {
            if now.duration_since(front) >= window {
                queue.pop_front();
            } else {
                break;
            }
        }
    }

    fn retry_after_secs(queue: &VecDeque<Instant>, now: Instant, window: Duration) -> u64 {
        let oldest = queue.front().copied().unwrap_or(now);
        window
            .saturating_sub(now.duration_since(oldest))
            .as_secs()
            .max(1)
    }

    fn check_bucket_capacity<K: Eq + std::hash::Hash>(
        map: &mut HashMap<K, VecDeque<Instant>>,
        key: &K,
        max_entries: usize,
        now: Instant,
        window: Duration,
    ) -> Result<(), u64> {
        if map.len() >= max_entries && !map.contains_key(key) {
            map.retain(|_, q| {
                Self::prune_queue(q, now, window);
                !q.is_empty()
            });
            if map.len() >= max_entries {
                return Err(RATE_WINDOW_SECS);
            }
        }
        Ok(())
    }

    fn check_bucket_capacity_str(
        map: &mut HashMap<String, VecDeque<Instant>>,
        key: &str,
        max_entries: usize,
        now: Instant,
        window: Duration,
    ) -> Result<(), u64> {
        if map.len() >= max_entries && !map.contains_key(key) {
            map.retain(|_, q| {
                Self::prune_queue(q, now, window);
                !q.is_empty()
            });
            if map.len() >= max_entries {
                return Err(RATE_WINDOW_SECS);
            }
        }
        Ok(())
    }
}

#[derive(Debug, Error)]
pub enum UploadError {
    #[error("RGB image exceeds maximum size of 10 MB")]
    PayloadTooLarge,
    #[error("unsupported or mismatched image format (expected JPEG, PNG, or WebP)")]
    UnsupportedFormat,
    #[error("image dimensions exceed the 16 MP / 8192 px safety limit")]
    PixelLimitExceeded,
    #[error("image payload could not be decoded")]
    CorruptImage,
}

/// Validates JPEG/PNG/WebP strictly via magic bytes.
pub fn detect_image_format(bytes: &[u8]) -> Result<ImageFormat, UploadError> {
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Ok(ImageFormat::Jpeg);
    }
    if bytes.len() >= 8 && bytes[..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Ok(ImageFormat::Png);
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(ImageFormat::WebP);
    }
    Err(UploadError::UnsupportedFormat)
}

fn content_type_matches_format(content_type: &str, format: ImageFormat) -> bool {
    let ct = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if ct.is_empty() || ct == "application/octet-stream" {
        return true;
    }
    match format {
        ImageFormat::Jpeg => matches!(ct.as_str(), "image/jpeg" | "image/jpg"),
        ImageFormat::Png => ct == "image/png",
        ImageFormat::WebP => ct == "image/webp",
        _ => false,
    }
}

/// Validates size, magic bytes, optional MIME header match, and pixel dimensions (decompression
/// bomb guard BEFORE allocating the framebuffer), then decodes strictly into raw RGB triplets in
/// memory — dropping all EXIF/XMP/IPTC/GPS metadata immediately with zero disk writes.
pub fn validate_and_decode_image(
    bytes: &[u8],
    declared_content_type: Option<&str>,
) -> Result<RgbImage, UploadError> {
    if bytes.is_empty() {
        return Err(UploadError::UnsupportedFormat);
    }
    if bytes.len() > MAX_RGB_BYTES {
        return Err(UploadError::PayloadTooLarge);
    }

    let format = detect_image_format(bytes)?;
    if let Some(ct) = declared_content_type {
        if !content_type_matches_format(ct, format) {
            return Err(UploadError::UnsupportedFormat);
        }
    }

    // Header-only dimension inspection before decoding pixels.
    let mut header_reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_IMAGE_DIM);
    limits.max_image_height = Some(MAX_IMAGE_DIM);
    limits.max_alloc = Some(MAX_DECODE_ALLOC_BYTES);
    header_reader.limits(limits.clone());

    let (w, h) = header_reader.into_dimensions().map_err(|err| match err {
        image::ImageError::Limits(_) => UploadError::PixelLimitExceeded,
        _ => UploadError::CorruptImage,
    })?;
    let pixels = (w as u64).saturating_mul(h as u64);
    if w == 0 || h == 0 || w > MAX_IMAGE_DIM || h > MAX_IMAGE_DIM || pixels > MAX_IMAGE_PIXELS {
        return Err(UploadError::PixelLimitExceeded);
    }

    // Full decode strictly into memory-only RgbImage, discarding all EXIF/XMP/IPTC/GPS segments.
    let mut decoder = ImageReader::with_format(Cursor::new(bytes), format);
    decoder.limits(limits);
    let dyn_img = decoder.decode().map_err(|err| match err {
        image::ImageError::Limits(_) => UploadError::PixelLimitExceeded,
        _ => UploadError::CorruptImage,
    })?;
    Ok(dyn_img.into_rgb8())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_magic_bytes_and_rejects_spoofed_mime() {
        assert!(matches!(
            detect_image_format(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Ok(ImageFormat::Jpeg)
        ));
        assert!(matches!(
            detect_image_format(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00]),
            Ok(ImageFormat::Png)
        ));
        assert!(matches!(
            detect_image_format(b"RIFF\x00\x00\x00\x00WEBP"),
            Ok(ImageFormat::WebP)
        ));
        assert!(detect_image_format(b"GIF89a").is_err());
        assert!(detect_image_format(b"<svg></svg>").is_err());
        assert!(!content_type_matches_format("image/png", ImageFormat::Jpeg));
        assert!(content_type_matches_format(
            "image/jpeg; charset=binary",
            ImageFormat::Jpeg
        ));
    }

    fn crc32(bytes: &[u8]) -> u32 {
        let mut crc = 0xFFFF_FFFFu32;
        for &b in bytes {
            crc ^= b as u32;
            for _ in 0..8 {
                let mask = (crc & 1).wrapping_neg();
                crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            }
        }
        !crc
    }

    #[test]
    fn rejects_png_decompression_bomb_header_before_allocating() {
        // Minimal valid PNG signature + IHDR with real CRC32 claiming 5000 x 5000 = 25 MP (> 16 MP).
        let mut png = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
        let mut chunk = Vec::with_capacity(17);
        chunk.extend_from_slice(b"IHDR");
        chunk.extend_from_slice(&5000u32.to_be_bytes());
        chunk.extend_from_slice(&5000u32.to_be_bytes());
        chunk.push(8); // bit depth
        chunk.push(2); // RGB
        chunk.push(0); // compression
        chunk.push(0); // filter
        chunk.push(0); // interlace
        let crc = crc32(&chunk);
        png.extend_from_slice(&13u32.to_be_bytes());
        png.extend_from_slice(&chunk);
        png.extend_from_slice(&crc.to_be_bytes());
        // Minimal empty IDAT + IEND so PNG header parser sees valid chunk framing.
        png.extend_from_slice(&0u32.to_be_bytes());
        let idat_crc = crc32(b"IDAT");
        png.extend_from_slice(b"IDAT");
        png.extend_from_slice(&idat_crc.to_be_bytes());
        png.extend_from_slice(&0u32.to_be_bytes());
        let iend_crc = crc32(b"IEND");
        png.extend_from_slice(b"IEND");
        png.extend_from_slice(&iend_crc.to_be_bytes());

        let err = validate_and_decode_image(&png, Some("image/png")).expect_err("must reject");
        assert!(
            matches!(err, UploadError::PixelLimitExceeded),
            "expected PixelLimitExceeded, got {err:?}"
        );
    }

    #[test]
    fn local_dev_bypass_requires_flag_and_loopback_peer() {
        assert!(is_local_dev_bypass_allowed(
            true,
            Some("127.0.0.1".parse().unwrap())
        ));
        assert!(is_local_dev_bypass_allowed(
            true,
            Some("::1".parse().unwrap())
        ));
        assert!(!is_local_dev_bypass_allowed(
            false,
            Some("127.0.0.1".parse().unwrap())
        ));
        assert!(!is_local_dev_bypass_allowed(
            true,
            Some("203.0.113.5".parse().unwrap())
        ));
        assert!(!is_local_dev_bypass_allowed(true, None));
    }

    #[test]
    fn rate_limit_ip_ignores_xff_unless_trusted() {
        let peer: IpAddr = "10.0.0.1".parse().unwrap();
        assert_eq!(
            resolve_rate_limit_ip(Some(peer), Some("1.2.3.4, 5.6.7.8"), false),
            peer
        );
        assert_eq!(
            resolve_rate_limit_ip(Some(peer), Some("1.2.3.4, 5.6.7.8"), true),
            "5.6.7.8".parse::<IpAddr>().unwrap()
        );
    }

    #[tokio::test]
    async fn sliding_window_rate_limiter_blocks_burst() {
        let limiter = IpRateLimiter::new(2);
        let ip: IpAddr = "127.0.0.1".parse().unwrap();
        assert!(limiter.check(ip).await.is_ok());
        assert!(limiter.check(ip).await.is_ok());
        let retry = limiter.check(ip).await.expect_err("third must be blocked");
        assert!(retry >= 1);
    }

    #[tokio::test]
    async fn composite_rate_limiter_enforces_uid_across_distinct_ips() {
        let limiter = IpRateLimiter::new(2);
        let ip1: IpAddr = "198.51.100.1".parse().unwrap();
        let ip2: IpAddr = "198.51.100.2".parse().unwrap();
        let ip3: IpAddr = "198.51.100.3".parse().unwrap();
        assert!(limiter.check_principal(ip1, Some("uid-a")).await.is_ok());
        assert!(limiter.check_principal(ip2, Some("uid-a")).await.is_ok());
        let retry = limiter
            .check_principal(ip3, Some("uid-a"))
            .await
            .expect_err("uid-a exceeded limit");
        assert!(retry >= 1);
        // Distinct uid on ip3 still succeeds (ip3 was not consumed by rejected uid-a).
        assert!(limiter.check_principal(ip3, Some("uid-b")).await.is_ok());
    }
}
