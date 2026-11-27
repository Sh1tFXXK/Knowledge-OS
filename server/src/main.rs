use std::path::PathBuf;

use clap::Parser;
use knowledge_os_server::{AppState, Config, build_app};
use tracing_subscriber::EnvFilter;

#[derive(Parser, Debug)]
#[command(
    name = "knowledge-os-server",
    version,
    about = "Rust backend for the Knowledge-OS knowledge graph workbench"
)]
struct Args {
    #[arg(long, env = "KNOWLEDGE_OS_HOST", default_value = "127.0.0.1")]
    host: String,
    #[arg(long, env = "KNOWLEDGE_OS_PORT", default_value_t = 8787)]
    port: u16,
    #[arg(long, env = "KNOWLEDGE_OS_DATA_DIR")]
    data_dir: Option<PathBuf>,
    #[arg(long, env = "KNOWLEDGE_OS_DIST_DIR")]
    dist_dir: Option<PathBuf>,
    #[arg(long, env = "KNOWLEDGE_OS_PROJECT_ROOT")]
    project_root: Option<PathBuf>,
    #[arg(long)]
    no_import_sidecar: bool,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("knowledge_os_server=info")),
        )
        .init();

    let args = Args::parse();
    let project_root = match args.project_root {
        Some(path) => path,
        None => std::env::current_dir()?,
    };

    let mut config = Config::from_env(project_root);
    if let Some(data_dir) = args.data_dir {
        config.data_dir = data_dir;
    }
    if let Some(dist_dir) = args.dist_dir {
        config.dist_dir = dist_dir;
    }
    if args.no_import_sidecar {
        config.import_sidecar = false;
    }

    if !config.dist_dir.is_dir() {
        tracing::warn!(
            "dist directory {} does not exist; run `npm run build` first",
            config.dist_dir.display()
        );
    }
    tracing::info!("data directory: {}", config.data_dir.display());

    let state = AppState::new(config).await?;
    let app = build_app(state.clone());

    let address = format!("{}:{}", args.host, args.port);
    let listener = tokio::net::TcpListener::bind(&address).await?;
    tracing::info!("Knowledge-OS listening on http://{address}");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    state.shutdown().await;
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            signal.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
