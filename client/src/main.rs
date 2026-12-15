mod api_client;
mod app;
mod config;
mod ui;

use std::io;
use std::path::PathBuf;
use std::time::Duration;

use clap::Parser;
use crossterm::{
    event::{self, Event, KeyEventKind},
    execute,
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
};
use ratatui::{backend::CrosstermBackend, Terminal};

use crate::api_client::AcgRpcClient;
use crate::app::App;
use crate::config::{CliOverrides, PdlConfig};

#[derive(Parser, Debug)]
#[command(
    name = "acg-pdl",
    version,
    about = "Client terminale PDL nativo — Connessione Server ACG ERP (Rust + MariaDB + GnuPG)"
)]
struct Cli {
    #[arg(long, help = "URL del server ACG ERP Rust (es. https://192.168.1.10:8443)")]
    server: Option<String>,

    #[arg(long, help = "ID Postazione di Lavoro PDL (es. PDL-CONTAB01)")]
    workstation: Option<String>,

    #[arg(long, help = "Utente operatore contabile (es. CONTAB01)")]
    user: Option<String>,

    #[arg(long, help = "Token di autenticazione PDL (oppure env ACG_PDL_TOKEN)")]
    token: Option<String>,

    #[arg(long, help = "Percorso certificato CA PEM per connessioni HTTPS interne")]
    ca_cert: Option<String>,

    #[arg(long, help = "Percorso bundle mTLS client (.pem)")]
    identity: Option<String>,

    #[arg(long, help = "Percorso file configurazione TOML")]
    config: Option<PathBuf>,

    #[arg(long, help = "Apri direttamente la schermata Sign-On PDL")]
    signon: bool,

    #[arg(long, help = "Esegue solo verifica connessione PDL -> Server ed esce (0=OK, 1=ERR)")]
    check: bool,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let cli = Cli::parse();
    let cfg = PdlConfig::load(CliOverrides {
        server: cli.server,
        workstation: cli.workstation,
        user: cli.user,
        token: cli.token,
        ca_cert: cli.ca_cert,
        identity: cli.identity,
        config: cli.config,
    });

    let rpc = AcgRpcClient::new(cfg.clone()).map_err(io::Error::other)?;

    if cli.check {
        let (rtt, engine) = rpc.check_health().map_err(io::Error::other)?;
        let resp = rpc.fetch_state().map_err(io::Error::other)?;
        println!(
            "OK: PDL {} connessa a {} ({}, {} ms) — {}",
            cfg.workstation_id, cfg.server_url, engine, rtt, resp.message
        );
        return Ok(());
    }

    let mut app = App::bootstrap(rpc, cli.signon);

    enable_raw_mode()?;
    let mut stdout = io::stdout();
    execute!(stdout, EnterAlternateScreen)?;
    let backend = CrosstermBackend::new(stdout);
    let mut terminal = Terminal::new(backend)?;

    let res = run_event_loop(&mut terminal, &mut app);

    disable_raw_mode()?;
    execute!(terminal.backend_mut(), LeaveAlternateScreen)?;
    terminal.show_cursor()?;

    res?;
    Ok(())
}

fn run_event_loop(
    terminal: &mut Terminal<CrosstermBackend<io::Stdout>>,
    app: &mut App,
) -> io::Result<()> {
    while !app.should_quit {
        terminal.draw(|frame| ui::render(frame, app))?;

        if event::poll(Duration::from_millis(200))? {
            if let Event::Key(key) = event::read()? {
                if key.kind == KeyEventKind::Press {
                    app.handle_key(key);
                }
            }
        }
    }
    Ok(())
}
