//! Punto di ingresso del client terminale monolitico PDL (`acg-pdl`).
//! Si collega direttamente al server monolitico `acg-server` via Unix Domain Socket o TCP Socket.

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
    about = "Client terminale monolitico PDL — Connessione Socket IPC verso Server Monolitico ACG ERP"
)]
struct Cli {
    #[arg(
        long,
        visible_alias = "server",
        help = "Indirizzo Socket IPC del server (es. unix:///tmp/acg-erp.sock o tcp://127.0.0.1:9443)"
    )]
    socket: Option<String>,

    #[arg(long, help = "ID Postazione di Lavoro PDL (es. PDL-CONTAB01)")]
    workstation: Option<String>,

    #[arg(long, help = "Utente operatore contabile (es. CONTAB01)")]
    user: Option<String>,

    #[arg(long, help = "Token di autenticazione PDL (oppure env ACG_PDL_TOKEN)")]
    token: Option<String>,

    #[arg(long, help = "Percorso file configurazione TOML")]
    config: Option<PathBuf>,

    #[arg(long, help = "Apri direttamente la schermata Sign-On PDL")]
    signon: bool,

    #[arg(long, help = "Esegue solo verifica connessione Socket PDL -> Server ed esce (0=OK, 1=ERR)")]
    check: bool,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let cli = Cli::parse();
    let cfg = PdlConfig::load(CliOverrides {
        socket: cli.socket,
        workstation: cli.workstation,
        user: cli.user,
        token: cli.token,
        config: cli.config,
    });

    let rpc = AcgRpcClient::new(cfg.clone()).map_err(io::Error::other)?;

    if cli.check {
        let (rtt, engine) = rpc.check_health().map_err(io::Error::other)?;
        let resp = rpc.fetch_state().map_err(io::Error::other)?;
        println!(
            "OK: PDL {} connessa via socket a {} ({}, {} ms) — {}",
            cfg.workstation_id, cfg.socket_addr, engine, rtt, resp.message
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
