use std::net::SocketAddr;
use std::sync::Arc;

use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

use room_vision_solver::api::handoff::HandoffStore;
use room_vision_solver::api::routes::{build_router, AppState};
use room_vision_solver::api::security::{
    IpRateLimiter, JwksAppCheckVerifier, JwksFirebaseIdTokenVerifier,
};
use room_vision_solver::config::{AppConfig, MAX_HANDOFF_ENTRIES};
use room_vision_solver::detectors::edge_depth::EdgeDepthDetector;
use room_vision_solver::detectors::gemini::GeminiVisionDetector;
use room_vision_solver::detectors::FeatureDetector;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .with_target(false)
        .init();

    let config = match AppConfig::from_env() {
        Ok(cfg) => Arc::new(cfg),
        Err(err) => {
            tracing::error!(error = %err, "Invalid startup configuration");
            std::process::exit(1);
        }
    };

    if config.allow_unverified_local_dev {
        tracing::warn!(
            "ALLOW_UNVERIFIED_LOCAL_DEV=true; App Check bypass is enabled strictly for loopback peer IPs"
        );
    }

    let detector: Arc<dyn FeatureDetector> = if config.gemini_enabled() {
        Arc::new(GeminiVisionDetector::new(
            config.gemini_api_key.clone(),
            config.gemini_model.clone(),
            config.gemini_endpoint_base.clone(),
        ))
    } else {
        Arc::new(EdgeDepthDetector)
    };

    let verifier = Arc::new(JwksAppCheckVerifier::new(
        config.firebase_project_number.clone(),
        config.app_check_jwks_url.clone(),
    ));
    let id_token_verifier = Arc::new(JwksFirebaseIdTokenVerifier::new(
        config.firebase_project_id.clone(),
        config.id_token_jwks_url.clone(),
    ));

    let state = AppState {
        config: Arc::clone(&config),
        verifier,
        id_token_verifier,
        rate_limiter: IpRateLimiter::new(config.rate_limit_per_min),
        handoff: HandoffStore::new(config.handoff_ttl_secs, MAX_HANDOFF_ENTRIES),
        detector,
    };

    let bind_addr = format!("{}:{}", config.host, config.port);
    let listener = match TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!(addr = %bind_addr, error = %err, "Failed to bind TCP listener");
            std::process::exit(1);
        }
    };

    tracing::info!(
        addr = %bind_addr,
        gemini_enabled = config.gemini_enabled(),
        gemini_model = if config.gemini_enabled() { config.gemini_model.as_str() } else { "disabled" },
        "room-vision-solver listening"
    );

    let router = build_router(state);
    if let Err(err) = axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    {
        tracing::error!(error = %err, "HTTP server exited with error");
        std::process::exit(1);
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("Shutdown signal received; draining connections");
}
