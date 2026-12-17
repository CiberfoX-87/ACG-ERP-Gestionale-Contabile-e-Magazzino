use acg_shared::{
    compute_account_balances, compute_bilancio_cee, compute_liquidazione_iva, format_date_it,
    format_euro_it, get_schedule_status, AccountingState, JournalCausal, ScheduleDirection,
    ScheduleStatus, REFERENCE_TODAY,
};
use ratatui::{
    layout::{Constraint, Direction, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, Cell, Paragraph, Row, Table, TableState},
    Frame,
};

use crate::app::{pdl_menu_entries, App, ScreenId};

const CRT_BG: Color = Color::Rgb(4, 8, 5);
const PHOSPHOR_GREEN: Color = Color::Rgb(74, 222, 128);
const PHOSPHOR_CYAN: Color = Color::Rgb(34, 211, 238);
const PHOSPHOR_AMBER: Color = Color::Rgb(253, 224, 71);
const PHOSPHOR_WHITE: Color = Color::Rgb(240, 253, 244);
const PHOSPHOR_RED: Color = Color::Rgb(248, 113, 113);
const BORDER_GREEN: Color = Color::Rgb(22, 101, 52);

pub fn render(frame: &mut Frame, app: &App) {
    let root = frame.area();
    let bg_block = Block::default().style(Style::default().bg(CRT_BG).fg(PHOSPHOR_GREEN));
    frame.render_widget(bg_block, root);

    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(4),
            Constraint::Min(12),
            Constraint::Length(5),
        ])
        .split(root);

    render_header(frame, chunks[0], app);
    render_body(frame, chunks[1], app);
    render_footer(frame, chunks[2], app);
}

fn render_header(frame: &mut Frame, area: Rect, app: &App) {
    let line1 = Line::from(vec![
        Span::styled(
            format!(" {:<9}", app.screen.pgm_id()),
            Style::default().fg(PHOSPHOR_CYAN).add_modifier(Modifier::BOLD),
        ),
        Span::styled(
            app.screen.title(),
            Style::default().fg(PHOSPHOR_WHITE).add_modifier(Modifier::BOLD),
        ),
        Span::styled(
            format!(
                "   [{} · {}]",
                app.session.system_name,
                format_date_it(REFERENCE_TODAY)
            ),
            Style::default().fg(PHOSPHOR_GREEN),
        ),
    ]);

    let line2 = if let Some(state) = app.state_ref() {
        Line::from(Span::styled(
            format!(
                " Ditta: {} (P.IVA {})  |  PDL: {}  Utente: {}  Engine: {}",
                state.company.ragione_sociale,
                state.company.partita_iva,
                app.session.workstation,
                app.session.user,
                app.session.db_engine
            ),
            Style::default().fg(PHOSPHOR_GREEN),
        ))
    } else {
        Line::from(Span::styled(
            format!(
                " Stato: DISCONNESSO  |  PDL locale: {}  Utente: {}  Socket: {}",
                app.signon_form.workstation_id,
                app.signon_form.user_id,
                app.signon_form.socket_addr
            ),
            Style::default().fg(PHOSPHOR_AMBER),
        ))
    };

    let block = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::default().fg(BORDER_GREEN))
        .style(Style::default().bg(CRT_BG));

    frame.render_widget(Paragraph::new(vec![line1, line2]).block(block), area);
}

fn render_body(frame: &mut Frame, area: Rect, app: &App) {
    let block = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::default().fg(BORDER_GREEN))
        .style(Style::default().bg(CRT_BG));
    let inner = block.inner(area);
    frame.render_widget(block, area);

    if app.show_help {
        render_help_overlay(frame, inner);
        return;
    }

    if app.screen == ScreenId::SignOn {
        render_signon(frame, inner, app);
        return;
    }

    let Some(state) = app.state_ref() else {
        render_signon(frame, inner, app);
        return;
    };

    match app.screen {
        ScreenId::SignOn => render_signon(frame, inner, app),
        ScreenId::Menu
        | ScreenId::MenuContabilita
        | ScreenId::MenuMagazzino
        | ScreenId::MenuSistema => render_menu(frame, inner, app, state),
        ScreenId::PrimaNota => render_prima_nota(frame, inner, app, state),
        ScreenId::NuovaScrittura => render_nuova_scrittura(frame, inner, app, state),
        ScreenId::PianoConti => render_piano_conti(frame, inner, app, state),
        ScreenId::BilancioIva => render_bilancio_iva(frame, inner, state),
        ScreenId::Magazzino => render_magazzino(frame, inner, app, state),
        ScreenId::MovimentoMagazzino => render_movimento_magazzino(frame, inner, app, state),
        ScreenId::FornitoriClienti => render_partners(frame, inner, app, state),
        ScreenId::NuovoPartner => render_nuovo_partner(frame, inner, app),
        ScreenId::Scadenzario => render_scadenzario(frame, inner, app, state),
    }
}

fn render_help_overlay(frame: &mut Frame, area: Rect) {
    let lines = vec![
        Line::from(""),
        Line::from(Span::styled(
            "   F1=AIUTO — MAPPA COMPLETA TASTI FUNZIONE PDL (F1–F12)",
            Style::default()
                .fg(PHOSPHOR_CYAN)
                .add_modifier(Modifier::BOLD),
        )),
        Line::from(""),
        menu_item("F1", "Apri/Chiudi questa guida tasti funzione", "[HELP]"),
        menu_item("F2", "Gestione Prima Nota e Partita Doppia", "[WRKPNT]"),
        menu_item("F3", "Menu Principale (o Esci da Sign-On)", "[GO MAIN]"),
        menu_item("F4", "Piano dei Conti (Test connessione su Sign-On)", "[DSPPDC]"),
        menu_item("F5", "Aggiorna / Sincronizza archivi dal server", "[REFRESH]"),
        menu_item("F6", "Nuovo inserimento contestuale (Scrittura/Mov/Partner)", "[ADD]"),
        menu_item("F7", "Gestione Magazzino e Giacenze OIC 13", "[WRKMAG]"),
        menu_item("F8", "Anagrafica Fornitori/Clienti (Salva Profilo su Sign-On)", "[WRKFOR]"),
        menu_item("F9", "Schermata Connessione PDL / Sign-On", "[SIGNON]"),
        menu_item("F10", "Conferma/Salva modulo attivo oppure Scadenzario", "[SUBMIT]"),
        menu_item("F11", "Bilancio CEE Art. 2424/2425 e Liquidazione IVA", "[DSPBIL]"),
        menu_item("F12", "Indietro / Annulla (oppure ESC)", "[BACK]"),
        Line::from(""),
        Line::from(Span::styled(
            "   Premere F1, F12, INVIO o ESC per chiudere la guida.",
            Style::default().fg(PHOSPHOR_AMBER),
        )),
    ];
    frame.render_widget(Paragraph::new(lines), area);
}

fn render_signon(frame: &mut Frame, area: Rect, app: &App) {
    let f = &app.signon_form;
    let masked_token = if f.auth_token.is_empty() {
        "(nessun token)".to_string()
    } else {
        "*".repeat(f.auth_token.chars().count().min(36))
    };

    let field_line = |idx: usize, label: &str, val: &str| {
        let style = if f.active_field == idx {
            Style::default()
                .bg(PHOSPHOR_GREEN)
                .fg(CRT_BG)
                .add_modifier(Modifier::BOLD)
        } else {
            Style::default().fg(PHOSPHOR_WHITE)
        };
        Line::from(vec![
            Span::styled(format!("   {label:<28}: "), Style::default().fg(PHOSPHOR_CYAN)),
            Span::styled(format!(" {val:<44} "), style),
        ])
    };

    let lines = vec![
        Line::from(""),
        Line::from(Span::styled(
            "                  ACG ERP — COLLEGAMENTO POSTAZIONE DI LAVORO (PDL)",
            Style::default()
                .fg(PHOSPHOR_WHITE)
                .add_modifier(Modifier::BOLD),
        )),
        Line::from(Span::styled(
            "   Sistema Server : Rust Monolith Server (Socket IPC + Cifratura OpenPGP GnuPG)",
            Style::default().fg(PHOSPHOR_GREEN),
        )),
        Line::from(Span::styled(
            "   Sottosistema   : CONTAB / Protocollo Frame Binario Nativo (unix:// o tcp://)",
            Style::default().fg(PHOSPHOR_GREEN),
        )),
        Line::from(""),
        field_line(0, "Socket Server (unix/tcp)", &f.socket_addr),
        field_line(1, "ID Postazione PDL", &f.workstation_id),
        field_line(2, "Utente Contabile", &f.user_id),
        field_line(3, "Token Chiave PDL", &masked_token),
        Line::from(""),
        Line::from(Span::styled(
            "   Istruzioni: TAB / Frecce Su-Giu = seleziona campo   |   INVIO / F10 = Connetti",
            Style::default().fg(PHOSPHOR_AMBER),
        )),
        Line::from(Span::styled(
            "   F4 = Test Connessione Socket   |   F8 = Salva Profilo PDL locale (0600)",
            Style::default().fg(PHOSPHOR_CYAN),
        )),
    ];

    frame.render_widget(Paragraph::new(lines), area);
}

fn render_menu(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let cols = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([Constraint::Percentage(58), Constraint::Percentage(42)])
        .split(area);

    let entries = pdl_menu_entries(app.screen);
    let breadcrumb = match app.screen {
        ScreenId::Menu => "Percorso: Menu Principale (max 4 voci)",
        ScreenId::MenuContabilita => "Percorso: Menu Principale > Contabilità",
        ScreenId::MenuMagazzino => "Percorso: Menu Principale > Magazzino & Partner",
        ScreenId::MenuSistema => "Percorso: Menu Principale > Sistema & Archivi",
        _ => "Percorso: Menu Principale",
    };

    let mut menu_lines = vec![
        Line::from(Span::styled(
            format!(" {breadcrumb}"),
            Style::default().fg(PHOSPHOR_AMBER),
        )),
        Line::from(Span::styled(
            " Selezionare opzione (1-4), Frecce + INVIO o comando su riga ===> :",
            Style::default().fg(PHOSPHOR_CYAN),
        )),
        Line::from(""),
    ];

    for (idx, item) in entries.iter().enumerate() {
        let selected = app.selected_row == idx;
        menu_lines.push(selectable_menu_item(
            item.num,
            item.label,
            item.cmd,
            selected,
        ));
    }

    if app.screen != ScreenId::Menu {
        menu_lines.push(Line::from(""));
        menu_lines.push(Line::from(Span::styled(
            " F12 / ESC = Menu Principale   |   F3 = Esci al Menu",
            Style::default().fg(PHOSPHOR_CYAN),
        )));
    } else {
        menu_lines.push(Line::from(""));
        menu_lines.push(Line::from(Span::styled(
            " Comandi diretti: WRKPNT, WRKMAG, WRKFOR, WRKSCA, SIGNOFF",
            Style::default().fg(PHOSPHOR_GREEN),
        )));
    }

    frame.render_widget(Paragraph::new(menu_lines), cols[0]);

    let bilancio = compute_bilancio_cee(&state.accounts, &state.journal_entries);
    let iva = compute_liquidazione_iva(&state.journal_entries, Some("2026-11"));
    let wh_val: f64 = state
        .warehouse_items
        .iter()
        .map(|w| w.quantity * w.average_cost)
        .sum();

    let summary_lines = vec![
        Line::from(Span::styled(
            " SITUAZIONE ARCHIVI SERVER (MARIADB + GPG)",
            Style::default()
                .fg(PHOSPHOR_CYAN)
                .add_modifier(Modifier::BOLD),
        )),
        Line::from(""),
        kpi_line(
            "Ricavi Esercizio (CE A):",
            format_euro_it(bilancio.valore_produzione),
        ),
        kpi_line(
            "Costi Esercizio (CE B):",
            format_euro_it(bilancio.costi_produzione),
        ),
        kpi_line(
            "Risultato Ante Imposte:",
            format_euro_it(bilancio.risultato_esercizio),
        ),
        kpi_line(
            "Totale Attivo SP:",
            format_euro_it(bilancio.totale_attivo),
        ),
        kpi_line("Liquidazione IVA Nov:", format_euro_it(iva.saldo_iva)),
        kpi_line("Valore Magazzino OIC 13:", format_euro_it(wh_val)),
        Line::from(""),
        Line::from(Span::styled(
            format!(
                " Scritture: {}  |  Partner: {}  |  Articoli: {}",
                state.journal_entries.len(),
                state.partners.len(),
                state.warehouse_items.len()
            ),
            Style::default().fg(PHOSPHOR_AMBER),
        )),
    ];
    let summary_block = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::default().fg(BORDER_GREEN));
    frame.render_widget(Paragraph::new(summary_lines).block(summary_block), cols[1]);
}

fn selectable_menu_item<'a>(
    num: &'a str,
    label: &'a str,
    cmd: &'a str,
    selected: bool,
) -> Line<'a> {
    let row_bg = if selected {
        Color::Rgb(15, 45, 22)
    } else {
        CRT_BG
    };
    let num_fmt = format!("{num}.");
    Line::from(vec![
        Span::styled(
            format!(" {num_fmt:<4} "),
            Style::default()
                .bg(row_bg)
                .fg(PHOSPHOR_AMBER)
                .add_modifier(Modifier::BOLD),
        ),
        Span::styled(
            format!("{label:<42} "),
            Style::default()
                .bg(row_bg)
                .fg(if selected {
                    PHOSPHOR_AMBER
                } else {
                    PHOSPHOR_WHITE
                })
                .add_modifier(if selected {
                    Modifier::BOLD
                } else {
                    Modifier::empty()
                }),
        ),
        Span::styled(cmd, Style::default().bg(row_bg).fg(PHOSPHOR_CYAN)),
    ])
}

fn menu_item<'a>(num: &'a str, label: &'a str, cmd: &'a str) -> Line<'a> {
    Line::from(vec![
        Span::styled(
            format!(" {num:<4} "),
            Style::default()
                .fg(PHOSPHOR_AMBER)
                .add_modifier(Modifier::BOLD),
        ),
        Span::styled(format!("{label:<42} "), Style::default().fg(PHOSPHOR_WHITE)),
        Span::styled(cmd, Style::default().fg(PHOSPHOR_CYAN)),
    ])
}

fn kpi_line(label: &str, value: String) -> Line<'_> {
    Line::from(vec![
        Span::styled(format!(" {label:<26} "), Style::default().fg(PHOSPHOR_GREEN)),
        Span::styled(
            format!("{value:>15}"),
            Style::default()
                .fg(PHOSPHOR_WHITE)
                .add_modifier(Modifier::BOLD),
        ),
    ])
}

fn render_prima_nota(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let rows: Vec<Row> = state
        .journal_entries
        .iter()
        .map(|je| {
            let tot: f64 = je.lines.iter().map(|l| l.debit).sum();
            let causal = match je.causal {
                JournalCausal::FatturaVendita => "FATT.VEND",
                JournalCausal::FatturaAcquisto => "FATT.ACQ",
                JournalCausal::IncassoCliente => "INC.CLIE",
                JournalCausal::PagamentoFornitore => "PAG.FORN",
                JournalCausal::PrimaNota => "PR.NOTA",
                JournalCausal::LiquidazioneIva => "LIQ.IVA",
                JournalCausal::RettificaMagazzino => "RETT.MAG",
            };
            Row::new(vec![
                Cell::from(format!("#{:04}", je.entry_number))
                    .style(Style::default().fg(PHOSPHOR_AMBER)),
                Cell::from(format_date_it(&je.date)),
                Cell::from(causal).style(Style::default().fg(PHOSPHOR_CYAN)),
                Cell::from(je.document_ref.clone()),
                Cell::from(je.description.clone()),
                Cell::from(format_euro_it(tot)).style(Style::default().fg(PHOSPHOR_WHITE)),
            ])
        })
        .collect();

    let header = Row::new([
        "N°REG",
        "DATA",
        "CAUSALE",
        "DOC.RIF.",
        "DESCRIZIONE",
        "TOTALE D/A",
    ])
    .style(
        Style::default()
            .fg(PHOSPHOR_CYAN)
            .add_modifier(Modifier::BOLD),
    );

    let table = Table::new(
        rows,
        [
            Constraint::Length(7),
            Constraint::Length(11),
            Constraint::Length(10),
            Constraint::Length(14),
            Constraint::Min(24),
            Constraint::Length(15),
        ],
    )
    .header(header)
    .row_highlight_style(
        Style::default()
            .bg(Color::Rgb(15, 45, 22))
            .fg(PHOSPHOR_AMBER),
    );

    let mut ts = TableState::default().with_selected(Some(app.selected_row));
    frame.render_stateful_widget(table, area, &mut ts);
}

fn render_nuova_scrittura(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let f = &app.journal_form;
    let partner_name = state
        .partners
        .get(f.partner_idx)
        .map(|p| p.ragione_sociale.as_str())
        .unwrap_or("N/D");

    let field_line = |idx: usize, label: &str, val: &str| {
        let style = if f.active_field == idx {
            Style::default()
                .bg(PHOSPHOR_GREEN)
                .fg(CRT_BG)
                .add_modifier(Modifier::BOLD)
        } else {
            Style::default().fg(PHOSPHOR_WHITE)
        };
        Line::from(vec![
            Span::styled(format!(" {label:<24}: "), Style::default().fg(PHOSPHOR_CYAN)),
            Span::styled(format!(" {val:<42} "), style),
        ])
    };

    let lines = vec![
        Line::from(Span::styled(
            " Compilare i campi (TAB = campo successivo, SPAZIO = cambia opzione, F10 = Contabilizza):",
            Style::default().fg(PHOSPHOR_AMBER),
        )),
        Line::from(""),
        field_line(
            0,
            "Tipo Fattura (Spazio)",
            if f.is_sale {
                "FATTURA VENDITA (IVA DEBITO)"
            } else {
                "FATTURA ACQUISTO (IVA CREDITO)"
            },
        ),
        field_line(1, "Numero Documento", &f.doc_ref),
        field_line(2, "Descrizione Operazione", &f.description),
        field_line(3, "Imponibile (€)", &f.taxable),
        field_line(4, "Aliquota IVA % (Spazio)", &format!("{}%", f.vat_rate)),
        field_line(5, "Controparte (Spazio)", partner_name),
    ];

    frame.render_widget(Paragraph::new(lines), area);
}

fn render_piano_conti(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let balances = compute_account_balances(&state.accounts, &state.journal_entries);
    let rows: Vec<Row> = balances
        .iter()
        .map(|b| {
            Row::new(vec![
                Cell::from(b.account.code.clone()).style(Style::default().fg(PHOSPHOR_AMBER)),
                Cell::from(b.account.name.clone()),
                Cell::from(b.account.cee_code.clone()).style(Style::default().fg(PHOSPHOR_CYAN)),
                Cell::from(format_euro_it(b.total_debit)),
                Cell::from(format_euro_it(b.total_credit)),
                Cell::from(format_euro_it(b.balance)).style(Style::default().fg(PHOSPHOR_WHITE)),
            ])
        })
        .collect();

    let header = Row::new([
        "COD.",
        "DESCRIZIONE CONTO",
        "VOCE CEE",
        "DARE",
        "AVERE",
        "SALDO",
    ])
    .style(
        Style::default()
            .fg(PHOSPHOR_CYAN)
            .add_modifier(Modifier::BOLD),
    );

    let table = Table::new(
        rows,
        [
            Constraint::Length(6),
            Constraint::Min(28),
            Constraint::Length(14),
            Constraint::Length(14),
            Constraint::Length(14),
            Constraint::Length(14),
        ],
    )
    .header(header)
    .row_highlight_style(
        Style::default()
            .bg(Color::Rgb(15, 45, 22))
            .fg(PHOSPHOR_AMBER),
    );

    let mut ts = TableState::default().with_selected(Some(app.selected_row));
    frame.render_stateful_widget(table, area, &mut ts);
}

fn render_bilancio_iva(frame: &mut Frame, area: Rect, state: &AccountingState) {
    let b = compute_bilancio_cee(&state.accounts, &state.journal_entries);
    let iva = compute_liquidazione_iva(&state.journal_entries, Some("2026-11"));

    let cols = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([Constraint::Percentage(55), Constraint::Percentage(45)])
        .split(area);

    let mut sp_lines = vec![Line::from(Span::styled(
        format!(
            " STATO PATRIMONIALE ART. 2424 [{}]",
            if b.quadratura {
                "QUADRATURA OK"
            } else {
                "SBILANCIO"
            }
        ),
        Style::default()
            .fg(PHOSPHOR_CYAN)
            .add_modifier(Modifier::BOLD),
    ))];
    for r in &b.attivo {
        sp_lines.push(kpi_line(
            &format!("{} {}", r.account.cee_code, r.account.name),
            format_euro_it(r.balance),
        ));
    }
    sp_lines.push(kpi_line("TOTALE ATTIVO:", format_euro_it(b.totale_attivo)));
    sp_lines.push(Line::from(""));
    for r in &b.patrimonio_netto {
        sp_lines.push(kpi_line(
            &format!("{} {}", r.account.cee_code, r.account.name),
            format_euro_it(r.balance),
        ));
    }
    sp_lines.push(kpi_line(
        "SP A.IX Utile Esercizio:",
        format_euro_it(b.risultato_esercizio),
    ));
    for r in &b.passivo {
        sp_lines.push(kpi_line(
            &format!("{} {}", r.account.cee_code, r.account.name),
            format_euro_it(r.balance),
        ));
    }
    sp_lines.push(kpi_line(
        "TOTALE PASSIVO E NETTO:",
        format_euro_it(b.totale_passivo_e_netto),
    ));

    frame.render_widget(Paragraph::new(sp_lines), cols[0]);

    let ce_lines = vec![
        Line::from(Span::styled(
            " CONTO ECONOMICO ART. 2425 C.C.",
            Style::default()
                .fg(PHOSPHOR_CYAN)
                .add_modifier(Modifier::BOLD),
        )),
        kpi_line(
            "A) Valore Produzione:",
            format_euro_it(b.valore_produzione),
        ),
        kpi_line("B) Costi Produzione:", format_euro_it(b.costi_produzione)),
        kpi_line(
            "DIFFERENZA (A - B):",
            format_euro_it(b.risultato_esercizio),
        ),
        Line::from(""),
        Line::from(Span::styled(
            " LIQUIDAZIONE IVA NOV 2026 (D.P.R. 633/72)",
            Style::default()
                .fg(PHOSPHOR_CYAN)
                .add_modifier(Modifier::BOLD),
        )),
        kpi_line("IVA a Debito (2150):", format_euro_it(iva.iva_debito)),
        kpi_line("IVA a Credito (1150):", format_euro_it(iva.iva_credito)),
        kpi_line(
            if iva.saldo_iva >= 0.0 {
                "IVA DA VERSARE (F24):"
            } else {
                "CREDITO IVA A RIPORTO:"
            },
            format_euro_it(iva.saldo_iva.abs()),
        ),
    ];

    frame.render_widget(Paragraph::new(ce_lines), cols[1]);
}

fn render_magazzino(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let rows: Vec<Row> = state
        .warehouse_items
        .iter()
        .map(|w| {
            let stato = if w.quantity <= 0.0 {
                "ESAURITO"
            } else if w.quantity < w.min_stock {
                "SOTTO SCORTA"
            } else {
                "REGOLARE"
            };
            Row::new(vec![
                Cell::from(w.sku.clone()).style(Style::default().fg(PHOSPHOR_AMBER)),
                Cell::from(w.name.clone()),
                Cell::from(stato),
                Cell::from(format!("{} {}", w.quantity, w.unit)),
                Cell::from(format_euro_it(w.average_cost)),
                Cell::from(format_euro_it(w.quantity * w.average_cost))
                    .style(Style::default().fg(PHOSPHOR_WHITE)),
            ])
        })
        .collect();

    let header = Row::new([
        "SKU",
        "ARTICOLO",
        "STATO",
        "GIACENZA",
        "CMP UNIT.",
        "VALORE OIC13",
    ])
    .style(
        Style::default()
            .fg(PHOSPHOR_CYAN)
            .add_modifier(Modifier::BOLD),
    );

    let table = Table::new(
        rows,
        [
            Constraint::Length(14),
            Constraint::Min(26),
            Constraint::Length(13),
            Constraint::Length(10),
            Constraint::Length(13),
            Constraint::Length(14),
        ],
    )
    .header(header)
    .row_highlight_style(
        Style::default()
            .bg(Color::Rgb(15, 45, 22))
            .fg(PHOSPHOR_AMBER),
    );

    let mut ts = TableState::default().with_selected(Some(app.selected_row));
    frame.render_stateful_widget(table, area, &mut ts);
}

fn render_movimento_magazzino(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let f = &app.movement_form;
    let item_label = state
        .warehouse_items
        .get(f.item_idx)
        .map(|w| format!("{} — {} ({} {})", w.sku, w.name, w.quantity, w.unit))
        .unwrap_or_else(|| "N/D".into());

    let field_line = |idx: usize, label: &str, val: &str| {
        let style = if f.active_field == idx {
            Style::default()
                .bg(PHOSPHOR_GREEN)
                .fg(CRT_BG)
                .add_modifier(Modifier::BOLD)
        } else {
            Style::default().fg(PHOSPHOR_WHITE)
        };
        Line::from(vec![
            Span::styled(format!(" {label:<24}: "), Style::default().fg(PHOSPHOR_CYAN)),
            Span::styled(format!(" {val:<46} "), style),
        ])
    };

    let lines = vec![
        Line::from(Span::styled(
            " Movimento Magazzino CMP OIC 13 (TAB = campo, SPAZIO = seleziona, F10 = Salva):",
            Style::default().fg(PHOSPHOR_AMBER),
        )),
        Line::from(""),
        field_line(0, "Articolo (Spazio)", &item_label),
        field_line(
            1,
            "Tipo Movimento (Spazio)",
            if f.is_load { "CARICO" } else { "SCARICO" },
        ),
        field_line(2, "Quantità", &f.quantity),
        field_line(3, "Costo Unitario (€)", &f.unit_cost),
        field_line(4, "Riferimento DDT/Doc", &f.doc_ref),
    ];

    frame.render_widget(Paragraph::new(lines), area);
}

fn render_partners(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let rows: Vec<Row> = state
        .partners
        .iter()
        .map(|p| {
            Row::new(vec![
                Cell::from(p.ragione_sociale.clone()).style(Style::default().fg(PHOSPHOR_WHITE)),
                Cell::from(format!("{:?}", p.role).to_uppercase())
                    .style(Style::default().fg(PHOSPHOR_CYAN)),
                Cell::from(p.partita_iva.clone()).style(Style::default().fg(PHOSPHOR_AMBER)),
                Cell::from(p.codice_sdi.clone()),
                Cell::from(format!("{} ({})", p.citta, p.provincia)),
            ])
        })
        .collect();

    let header = Row::new(["RAGIONE SOCIALE", "RUOLO", "PARTITA IVA", "SDI", "SEDE"]).style(
        Style::default()
            .fg(PHOSPHOR_CYAN)
            .add_modifier(Modifier::BOLD),
    );

    let table = Table::new(
        rows,
        [
            Constraint::Min(28),
            Constraint::Length(12),
            Constraint::Length(14),
            Constraint::Length(9),
            Constraint::Length(20),
        ],
    )
    .header(header)
    .row_highlight_style(
        Style::default()
            .bg(Color::Rgb(15, 45, 22))
            .fg(PHOSPHOR_AMBER),
    );

    let mut ts = TableState::default().with_selected(Some(app.selected_row));
    frame.render_stateful_widget(table, area, &mut ts);
}

fn render_nuovo_partner(frame: &mut Frame, area: Rect, app: &App) {
    let f = &app.partner_form;
    let field_line = |idx: usize, label: &str, val: &str| {
        let style = if f.active_field == idx {
            Style::default()
                .bg(PHOSPHOR_GREEN)
                .fg(CRT_BG)
                .add_modifier(Modifier::BOLD)
        } else {
            Style::default().fg(PHOSPHOR_WHITE)
        };
        Line::from(vec![
            Span::styled(format!(" {label:<24}: "), Style::default().fg(PHOSPHOR_CYAN)),
            Span::styled(format!(" {val:<42} "), style),
        ])
    };

    let lines = vec![
        Line::from(Span::styled(
            " Nuovo Soggetto (TAB = campo, SPAZIO = Ruolo, F10 = Valida P.IVA & Salva GPG):",
            Style::default().fg(PHOSPHOR_AMBER),
        )),
        Line::from(""),
        field_line(
            0,
            "Ruolo (Spazio)",
            if f.is_supplier {
                "FORNITORE"
            } else {
                "CLIENTE"
            },
        ),
        field_line(1, "Ragione Sociale", &f.ragione_sociale),
        field_line(2, "Partita IVA (11 cifre)", &f.partita_iva),
        field_line(3, "Codice SDI (7 car.)", &f.codice_sdi),
        field_line(4, "Città", &f.citta),
        field_line(5, "Provincia (2 car.)", &f.provincia),
    ];

    frame.render_widget(Paragraph::new(lines), area);
}

fn render_scadenzario(frame: &mut Frame, area: Rect, app: &App, state: &AccountingState) {
    let rows: Vec<Row> = state
        .schedule_items
        .iter()
        .map(|s| {
            let status = get_schedule_status(s, REFERENCE_TODAY);
            let status_txt = match status {
                ScheduleStatus::Saldata => "SALDATA",
                ScheduleStatus::Scaduta => "SCADUTA",
                ScheduleStatus::InScadenza => "IN SCADENZA",
                ScheduleStatus::Aperta => "APERTA",
            };
            let partner_name = state
                .partners
                .iter()
                .find(|p| p.id == s.partner_id)
                .map(|p| p.ragione_sociale.as_str())
                .unwrap_or("Controparte");
            Row::new(vec![
                Cell::from(if s.paid_date.is_some() {
                    "OK"
                } else {
                    "4=Salda"
                })
                .style(Style::default().fg(PHOSPHOR_AMBER)),
                Cell::from(format_date_it(&s.due_date)),
                Cell::from(if s.direction == ScheduleDirection::Attiva {
                    "INCASSO"
                } else {
                    "PAGAM."
                }),
                Cell::from(format!("{partner_name} · {}", s.document_number)),
                Cell::from(status_txt).style(Style::default().fg(match status {
                    ScheduleStatus::Saldata => PHOSPHOR_GREEN,
                    ScheduleStatus::Scaduta => PHOSPHOR_RED,
                    ScheduleStatus::InScadenza => PHOSPHOR_AMBER,
                    ScheduleStatus::Aperta => PHOSPHOR_CYAN,
                })),
                Cell::from(format_euro_it(s.amount)).style(Style::default().fg(PHOSPHOR_WHITE)),
            ])
        })
        .collect();

    let header = Row::new([
        "OPZ",
        "SCADENZA",
        "TIPO",
        "SOGGETTO / DOCUMENTO",
        "STATO",
        "IMPORTO",
    ])
    .style(
        Style::default()
            .fg(PHOSPHOR_CYAN)
            .add_modifier(Modifier::BOLD),
    );

    let table = Table::new(
        rows,
        [
            Constraint::Length(8),
            Constraint::Length(11),
            Constraint::Length(8),
            Constraint::Min(28),
            Constraint::Length(12),
            Constraint::Length(14),
        ],
    )
    .header(header)
    .row_highlight_style(
        Style::default()
            .bg(Color::Rgb(15, 45, 22))
            .fg(PHOSPHOR_AMBER),
    );

    let mut ts = TableState::default().with_selected(Some(app.selected_row));
    frame.render_stateful_widget(table, area, &mut ts);
}

fn render_footer(frame: &mut Frame, area: Rect, app: &App) {
    let cmd_line = if app.screen == ScreenId::SignOn {
        Line::from(Span::styled(
            " Schermata Sign-On PDL — Premere INVIO per avviare la sessione terminale ACG ERP",
            Style::default().fg(PHOSPHOR_CYAN),
        ))
    } else {
        Line::from(vec![
            Span::styled(" Selezione o comando ===> ", Style::default().fg(PHOSPHOR_CYAN)),
            Span::styled(
                format!("{}_", app.command_input),
                Style::default()
                    .fg(PHOSPHOR_WHITE)
                    .add_modifier(Modifier::BOLD),
            ),
        ])
    };

    let fkeys_text = match app.screen {
        ScreenId::SignOn => {
            " F1=Aiuto  F3=Esci  F4=Test Conn.  F8=Salva PDL  F10/INVIO=Connetti"
        }
        ScreenId::Menu => {
            " F1=Aiuto  F2=Prima Nota  F4=Conti  F5=Aggiorna  F6=Nuova  F7=Mag.  F8=Partner  F9=PDL  F11=Bilancio"
        }
        ScreenId::MenuContabilita | ScreenId::MenuMagazzino | ScreenId::MenuSistema => {
            " F1=Aiuto  F3=Menu  F5=Aggiorna  INVIO=Apri voce (1-4)  F12=Indietro"
        }
        ScreenId::PrimaNota | ScreenId::Magazzino | ScreenId::FornitoriClienti => {
            " F1=Aiuto  F3=Menu  F5=Aggiorna  F6=Nuovo  F10=Scadenzario  F11=Bilancio  F12=Indietro"
        }
        ScreenId::NuovaScrittura | ScreenId::MovimentoMagazzino | ScreenId::NuovoPartner => {
            " F1=Aiuto  F3=Menu  TAB=Campo  F10=Salva su Server  F12=Annulla"
        }
        ScreenId::Scadenzario => {
            " F1=Aiuto  F3=Menu  F5=Aggiorna  INVIO/F10=4=Salda Partita  F12=Indietro"
        }
    };

    let fkeys_line = Line::from(Span::styled(fkeys_text, Style::default().fg(PHOSPHOR_CYAN)));

    let status_style = if app.is_error {
        Style::default()
            .bg(PHOSPHOR_RED)
            .fg(CRT_BG)
            .add_modifier(Modifier::BOLD)
    } else {
        Style::default().fg(PHOSPHOR_WHITE)
    };

    let status_line = Line::from(Span::styled(
        format!(" {}", app.status_message),
        status_style,
    ));

    let block = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::default().fg(BORDER_GREEN))
        .style(Style::default().bg(CRT_BG));

    frame.render_widget(
        Paragraph::new(vec![cmd_line, fkeys_line, status_line]).block(block),
        area,
    );
}
