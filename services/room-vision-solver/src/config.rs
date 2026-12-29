use std::fmt;
use std::net::IpAddr;

pub const DEFAULT_PORT: u16 = 5004;
pub const DEFAULT_HOST: &str = "0.0.0.0";
pub const DEFAULT_FIREBASE_PROJECT_NUMBER: &str = "1066749991133";
pub const DEFAULT_RATE_LIMIT_PER_MIN: u32 = 60;
pub const DEFAULT_GEMINI_MODEL: &str = "gemini-3-flash-preview";
pub const DEFAULT_HANDOFF_TTL_SECS: u64 = 900;
pub const DEFAULT_APP_CHECK_JWKS_URL: &str = "https://firebaseappcheck.googleapis.com/v1/jwks";
pub const DEFAULT_GEMINI_ENDPOINT_BASE: &str =
    "https://generativelanguage.googleapis.com/v1beta/models";
pub const MAX_HANDOFF_ENTRIES: usize = 256;
pub const MAX_HANDOFF_JSON_BYTES: usize = 64 * 1024;
pub const MAX_RGB_BYTES: usize = 10 * 1024 * 1024;
pub const MAX_DEPTH_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_CONFIDENCE_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_METADATA_BYTES: usize = 64 * 1024;
pub const MAX_MULTIPART_BODY_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_IMAGE_PIXELS: u64 = 16_000_000;
pub const MAX_IMAGE_DIM: u32 = 8192;

#[derive(Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub firebase_project_number: String,
    pub allow_unverified_local_dev: bool,
    pub rate_limit_per_min: u32,
    pub gemini_api_key: Option<String>,
    pub gemini_model: String,
    pub gemini_endpoint_base: String,
    pub handoff_ttl_secs: u64,
    pub app_check_jwks_url: String,
    pub trust_forwarded_for: bool,
}

impl fmt::Debug for AppConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AppConfig")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("firebase_project_number", &self.firebase_project_number)
            .field(
                "allow_unverified_local_dev",
                &self.allow_unverified_local_dev,
            )
            .field("rate_limit_per_min", &self.rate_limit_per_min)
            .field(
                "gemini_api_key",
                &self.gemini_api_key.as_ref().map(|_| "[REDACTED]"),
            )
            .field("gemini_model", &self.gemini_model)
            .field("gemini_endpoint_base", &self.gemini_endpoint_base)
            .field("handoff_ttl_secs", &self.handoff_ttl_secs)
            .field("app_check_jwks_url", &self.app_check_jwks_url)
            .field("trust_forwarded_for", &self.trust_forwarded_for)
            .finish()
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            host: DEFAULT_HOST.to_string(),
            port: DEFAULT_PORT,
            firebase_project_number: DEFAULT_FIREBASE_PROJECT_NUMBER.to_string(),
            allow_unverified_local_dev: false,
            rate_limit_per_min: DEFAULT_RATE_LIMIT_PER_MIN,
            gemini_api_key: None,
            gemini_model: DEFAULT_GEMINI_MODEL.to_string(),
            gemini_endpoint_base: DEFAULT_GEMINI_ENDPOINT_BASE.to_string(),
            handoff_ttl_secs: DEFAULT_HANDOFF_TTL_SECS,
            app_check_jwks_url: DEFAULT_APP_CHECK_JWKS_URL.to_string(),
            trust_forwarded_for: false,
        }
    }
}

impl AppConfig {
    pub fn from_env() -> Result<Self, String> {
        let port = match std::env::var("PORT") {
            Ok(raw) if !raw.trim().is_empty() => raw
                .trim()
                .parse::<u16>()
                .map_err(|_| "PORT must be a valid u16 integer".to_string())?,
            _ => DEFAULT_PORT,
        };
        if port == 0 {
            return Err("PORT must be greater than 0".to_string());
        }

        let host = std::env::var("HOST")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| DEFAULT_HOST.to_string());

        let firebase_project_number = std::env::var("FIREBASE_PROJECT_NUMBER")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| DEFAULT_FIREBASE_PROJECT_NUMBER.to_string());
        if !is_safe_project_number(&firebase_project_number) {
            return Err("FIREBASE_PROJECT_NUMBER must contain only ASCII digits".to_string());
        }

        let allow_unverified_local_dev = std::env::var("ALLOW_UNVERIFIED_LOCAL_DEV")
            .ok()
            .map(|s| matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1"))
            .unwrap_or(false);

        let rate_limit_per_min = match std::env::var("RATE_LIMIT_PER_MIN") {
            Ok(raw) if !raw.trim().is_empty() => raw
                .trim()
                .parse::<u32>()
                .map_err(|_| "RATE_LIMIT_PER_MIN must be a valid positive integer".to_string())?
                .max(1),
            _ => DEFAULT_RATE_LIMIT_PER_MIN,
        };

        let gemini_api_key = std::env::var("GEMINI_API_KEY")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let gemini_model = std::env::var("GEMINI_MODEL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| DEFAULT_GEMINI_MODEL.to_string());
        if !is_safe_model_id(&gemini_model) {
            return Err(
                "GEMINI_MODEL must match [a-zA-Z0-9._-]{1,64} to prevent URL path injection"
                    .to_string(),
            );
        }

        let handoff_ttl_secs = match std::env::var("HANDOFF_TTL_SECS") {
            Ok(raw) if !raw.trim().is_empty() => raw
                .trim()
                .parse::<u64>()
                .map_err(|_| "HANDOFF_TTL_SECS must be a valid positive integer".to_string())?
                .clamp(1, 3600),
            _ => DEFAULT_HANDOFF_TTL_SECS,
        };

        // Only trust rightmost X-Forwarded-For when running behind Cloud Run (K_SERVICE set)
        // or explicitly opted in via TRUST_PROXY=true.
        let trust_forwarded_for = std::env::var("K_SERVICE").is_ok()
            || std::env::var("TRUST_PROXY")
                .ok()
                .map(|s| matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1"))
                .unwrap_or(false);

        Ok(Self {
            host,
            port,
            firebase_project_number,
            allow_unverified_local_dev,
            rate_limit_per_min,
            gemini_api_key,
            gemini_model,
            gemini_endpoint_base: DEFAULT_GEMINI_ENDPOINT_BASE.to_string(),
            handoff_ttl_secs,
            app_check_jwks_url: DEFAULT_APP_CHECK_JWKS_URL.to_string(),
            trust_forwarded_for,
        })
    }

    pub fn for_local_test(port: u16) -> Self {
        Self {
            host: IpAddr::from([127, 0, 0, 1]).to_string(),
            port,
            ..Self::default()
        }
    }

    pub fn gemini_enabled(&self) -> bool {
        self.gemini_api_key.is_some()
    }
}

pub fn is_safe_model_id(model: &str) -> bool {
    !model.is_empty()
        && model.len() <= 64
        && model
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        && !model.contains("..")
}

fn is_safe_project_number(project: &str) -> bool {
    !project.is_empty() && project.len() <= 32 && project.bytes().all(|b| b.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_gemini_key_in_debug() {
        let cfg = AppConfig {
            gemini_api_key: Some("secret-test-key-value".to_string()),
            ..AppConfig::default()
        };
        let rendered = format!("{cfg:?}");
        assert!(!rendered.contains("secret-test-key-value"));
        assert!(rendered.contains("[REDACTED]"));
    }

    #[test]
    fn validates_model_id_against_path_injection() {
        assert!(is_safe_model_id("gemini-3-flash-preview"));
        assert!(is_safe_model_id("gemini-3.1-flash-lite"));
        assert!(!is_safe_model_id("../evil"));
        assert!(!is_safe_model_id("gemini/evil"));
        assert!(!is_safe_model_id(""));
        assert!(!is_safe_model_id("gemini?key=x"));
    }
}
