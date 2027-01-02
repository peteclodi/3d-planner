use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use rand::rngs::OsRng;
use rand::RngCore;
use thiserror::Error;
use tokio::sync::Mutex;

use crate::config::{MAX_HANDOFF_ENTRIES, MAX_HANDOFF_JSON_BYTES};
use crate::models::{HandoffCreateResponse, RoomScanBundle};
use crate::time_util::format_rfc3339_utc;

/// Standard Crockford Base32 alphabet (excludes I, L, O, U).
const CROCKFORD_ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LEN: usize = 6;

#[derive(Debug, Error)]
pub enum HandoffError {
    #[error("handoff geometry JSON exceeds 64 KB cap")]
    PayloadTooLarge,
    #[error("invalid geometry bundle: {0}")]
    InvalidBundle(String),
    #[error("handoff store is temporarily full")]
    StoreFull,
    #[error("handoff code not found or expired")]
    NotFound,
    #[error("authentication required to access owner-scoped handoff")]
    AuthRequired,
    #[error("caller is not authorized to access this handoff")]
    Forbidden,
}

struct StoredEntry {
    /// Serialized validated geometry JSON only (zero image data ever stored).
    json_bytes: Vec<u8>,
    owner_uid: Option<String>,
    expires_at: Instant,
}

/// Ephemeral in-memory TTL store keyed by cryptographically random 6-char Crockford Base32 codes.
#[derive(Clone)]
pub struct HandoffStore {
    ttl: Duration,
    max_entries: usize,
    entries: Arc<Mutex<HashMap<String, StoredEntry>>>,
}

impl HandoffStore {
    pub fn new(ttl_secs: u64, max_entries: usize) -> Self {
        Self {
            ttl: Duration::from_secs(ttl_secs.max(1)),
            max_entries: max_entries.clamp(1, MAX_HANDOFF_ENTRIES),
            entries: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn put(
        &self,
        bundle: &RoomScanBundle,
    ) -> Result<HandoffCreateResponse, HandoffError> {
        self.put_with_owner(bundle, None).await
    }

    pub async fn put_with_owner(
        &self,
        bundle: &RoomScanBundle,
        owner_uid: Option<&str>,
    ) -> Result<HandoffCreateResponse, HandoffError> {
        bundle
            .validate()
            .map_err(|e| HandoffError::InvalidBundle(e.to_string()))?;

        let json_bytes = serde_json::to_vec(bundle)
            .map_err(|_| HandoffError::InvalidBundle("failed to serialize bundle".to_string()))?;
        if json_bytes.len() > MAX_HANDOFF_JSON_BYTES {
            return Err(HandoffError::PayloadTooLarge);
        }

        let now = Instant::now();
        let expires_at = now + self.ttl;
        let expires_wall = SystemTime::now() + self.ttl;

        let mut map = self.entries.lock().await;
        map.retain(|_, entry| entry.expires_at > now);

        if map.len() >= self.max_entries {
            return Err(HandoffError::StoreFull);
        }

        let mut code = generate_crockford_code();
        for _ in 0..16 {
            if !map.contains_key(&code) {
                break;
            }
            code = generate_crockford_code();
        }
        if map.contains_key(&code) {
            return Err(HandoffError::StoreFull);
        }

        map.insert(
            code.clone(),
            StoredEntry {
                json_bytes,
                owner_uid: owner_uid.map(str::to_string),
                expires_at,
            },
        );

        Ok(HandoffCreateResponse {
            code,
            expires_at: format_rfc3339_utc(expires_wall),
            ttl_secs: self.ttl.as_secs(),
        })
    }

    pub async fn get(&self, raw_code: &str) -> Result<RoomScanBundle, HandoffError> {
        self.get_authorized(raw_code, None).await
    }

    pub async fn get_authorized(
        &self,
        raw_code: &str,
        requester_uid: Option<&str>,
    ) -> Result<RoomScanBundle, HandoffError> {
        let code = normalize_handoff_code(raw_code).ok_or(HandoffError::NotFound)?;
        let now = Instant::now();
        let mut map = self.entries.lock().await;
        map.retain(|_, entry| entry.expires_at > now);

        let entry = map.get(&code).ok_or(HandoffError::NotFound)?;
        if let Some(owner) = &entry.owner_uid {
            match requester_uid {
                None => return Err(HandoffError::AuthRequired),
                Some(uid) if uid != owner.as_str() => return Err(HandoffError::Forbidden),
                Some(_) => {}
            }
        }
        serde_json::from_slice::<RoomScanBundle>(&entry.json_bytes)
            .map_err(|_| HandoffError::NotFound)
    }

    pub async fn len(&self) -> usize {
        let now = Instant::now();
        let mut map = self.entries.lock().await;
        map.retain(|_, entry| entry.expires_at > now);
        map.len()
    }

    pub async fn is_empty(&self) -> bool {
        self.len().await == 0
    }
}

pub fn generate_crockford_code() -> String {
    let mut bytes = [0u8; CODE_LEN];
    OsRng.fill_bytes(&mut bytes);
    bytes
        .iter()
        .map(|b| CROCKFORD_ALPHABET[(b & 0x1F) as usize] as char)
        .collect()
}

pub fn normalize_handoff_code(raw: &str) -> Option<String> {
    if raw.len() > 24 {
        return None;
    }
    let mut out = String::with_capacity(CODE_LEN);
    for ch in raw.chars() {
        if ch.is_ascii_whitespace() || ch == '-' {
            continue;
        }
        let mapped = match ch.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            c if CROCKFORD_ALPHABET.contains(&(c as u8)) => c,
            _ => return None,
        };
        out.push(mapped);
    }
    (out.len() == CODE_LEN).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{RoomDimsIn, SolvedWall, SourceMode, WallId, SCHEMA_VERSION};

    fn sample_bundle() -> RoomScanBundle {
        RoomScanBundle {
            schema_version: SCHEMA_VERSION,
            scan_id: Some("scan-test".to_string()),
            created_at: Some("2026-12-29T00:00:00Z".to_string()),
            source_mode: SourceMode::ArcoreDepthFused,
            device_model: Some("Pixel 10a".to_string()),
            room_dims_in: RoomDimsIn {
                width: 120.0,
                length: 144.0,
                ceiling_h: 96.0,
                knee_wall_h: None,
            },
            walls: vec![SolvedWall {
                wall_id: WallId::North,
                wall_width_in: 144.0,
                wall_height_in: 96.0,
                scale_px_per_in: 10.0,
                reprojection_error_px: 0.1,
                depth_coverage_ratio: Some(0.9),
                detector_used: Some("edge_depth_v1".to_string()),
                baseboard: None,
                features: vec![],
                warnings: None,
                sampled_wall_color_hex: None,
                sampled_trim_color_hex: None,
                estimated_roughness: None,
                color_confidence: None,
            }],
            perimeter_vertices_in: None,
            loop_closure_error_in: None,
            tape_calibrated: None,
            sampled_materials: None,
        }
    }

    #[test]
    fn generates_and_normalizes_crockford_codes() {
        for _ in 0..50 {
            let code = generate_crockford_code();
            assert_eq!(code.len(), 6);
            assert!(code.bytes().all(|b| CROCKFORD_ALPHABET.contains(&b)));
            assert_eq!(normalize_handoff_code(&code), Some(code));
        }
        assert_eq!(
            normalize_handoff_code("ab-io l0"),
            Some("AB1010".to_string())
        );
        assert_eq!(normalize_handoff_code("ABCDEU"), None);
        assert_eq!(normalize_handoff_code("SHORT"), None);
    }

    #[tokio::test]
    async fn round_trips_and_expires_entries() {
        let store = HandoffStore::new(1, 2);
        let created = store.put(&sample_bundle()).await.expect("stored");
        assert_eq!(created.code.len(), 6);
        let got = store.get(&created.code).await.expect("found");
        assert_eq!(got.scan_id.as_deref(), Some("scan-test"));

        tokio::time::sleep(Duration::from_millis(1150)).await;
        assert!(matches!(
            store.get(&created.code).await,
            Err(HandoffError::NotFound)
        ));
    }

    #[tokio::test]
    async fn enforces_owner_scoped_authorization() {
        let store = HandoffStore::new(60, 4);
        let owned = store
            .put_with_owner(&sample_bundle(), Some("uid-alpha"))
            .await
            .expect("stored owned");

        assert!(matches!(
            store.get_authorized(&owned.code, None).await,
            Err(HandoffError::AuthRequired)
        ));
        assert!(matches!(
            store.get_authorized(&owned.code, Some("uid-beta")).await,
            Err(HandoffError::Forbidden)
        ));
        let ok = store
            .get_authorized(&owned.code, Some("uid-alpha"))
            .await
            .expect("owner allowed");
        assert_eq!(ok.scan_id.as_deref(), Some("scan-test"));

        let anon = store.put(&sample_bundle()).await.expect("stored anon");
        assert!(store.get_authorized(&anon.code, None).await.is_ok());
        assert!(store
            .get_authorized(&anon.code, Some("uid-beta"))
            .await
            .is_ok());
    }
}
