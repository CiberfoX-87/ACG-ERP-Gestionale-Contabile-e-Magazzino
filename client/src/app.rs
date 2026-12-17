use acg_shared::{
    round_currency, validate_socket_addr, AccountingState, CreateScheduleSpec, JournalCausal,
    JournalLine, MovementType, PartnerRole, PaymentMethod, PaymentTerms, PostJournalRequest,
    RegisterMovementRequest, SessionMeta, UpsertPartnerRequest, REFERENCE_TODAY,
};
use crossterm::event::{KeyCode, KeyEvent};

use crate::api_client::AcgRpcClient;
use crate::config::{sanitize_pdl_identifier, PdlConfig};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScreenId {
    SignOn,
    Menu,
    MenuContabilita,
    MenuMagazzino,
    MenuSistema,
    PrimaNota,
    NuovaScrittura,
    PianoConti,
    BilancioIva,
    Magazzino,
    MovimentoMagazzino,
    FornitoriClienti,
    NuovoPartner,
    Scadenzario,
}

impl ScreenId {
    pub fn pgm_id(&self) -> &'static str {
        match self {
            ScreenId::SignOn => "SIGNON",
            ScreenId::Menu => "ACG000M",
            ScreenId::MenuContabilita => "ACG010M",
            ScreenId::MenuMagazzino => "MAG020M",
            ScreenId::MenuSistema => "SYS040M",
            ScreenId::PrimaNota => "ACG101R",
            ScreenId::NuovaScrittura => "ACG102R",
            ScreenId::PianoConti => "ACG201R",
            ScreenId::BilancioIva => "ACG202R",
            ScreenId::Magazzino => "MAG200R",
            ScreenId::MovimentoMagazzino => "MAG210R",
            ScreenId::FornitoriClienti => "FOR300R",
            ScreenId::NuovoPartner => "FOR310R",
            ScreenId::Scadenzario => "SCA400R",
        }
    }

    pub fn title(&self) -> &'static str {
        match self {
            ScreenId::SignOn => "CONNESSIONE POSTAZIONE DI LAVORO (PDL) — SIGN ON",
            ScreenId::Menu => "MENU PRINCIPALE CONTABILITÀ E MAGAZZINO",
            ScreenId::MenuContabilita => "SOTTOMENU CONTABILITÀ, PRIMA NOTA E BILANCIO",
            ScreenId::MenuMagazzino => "SOTTOMENU MAGAZZINO, MOVIMENTI E PARTNER SDI",
            ScreenId::MenuSistema => "SOTTOMENU SISTEMA, ARCHIVI E SESSIONE PDL",
            ScreenId::PrimaNota => "GESTIONE PRIMA NOTA E PARTITA DOPPIA",
            ScreenId::NuovaScrittura => "IMMISSIONE SCRITTURA CONTABILE IVA",
            ScreenId::PianoConti => "PIANO DEI CONTI E SALDI CONTABILI",
            ScreenId::BilancioIva => "BILANCIO CEE (ART. 2424/2425) E LIQUIDAZIONE IVA",
            ScreenId::Magazzino => "GESTIONE MAGAZZINO E GIACENZE OIC 13",
            ScreenId::MovimentoMagazzino => "MOVIMENTI MAGAZZINO CARICO / SCARICO CMP",
            ScreenId::FornitoriClienti => "ANAGRAFICA FORNITORI E CLIENTI (P.IVA / SDI)",
            ScreenId::NuovoPartner => "INSERIMENTO NUOVO FORNITORE / CLIENTE",
            ScreenId::Scadenzario => "SCADENZARIO CLIENTI E FORNITORI",
        }
    }

    pub fn is_menu_screen(&self) -> bool {
        matches!(
            self,
            ScreenId::Menu
                | ScreenId::MenuContabilita
                | ScreenId::MenuMagazzino
                | ScreenId::MenuSistema
        )
    }
}

/// Descrittore di singola voce selezionabile in un menu (massimo 4 voci per schermata).
#[derive(Debug, Clone, Copy)]
pub struct PdlMenuEntry {
    pub num: &'static str,
    pub label: &'static str,
    pub cmd: &'static str,
}

pub const MAX_PDL_MENU_ITEMS: usize = 4;

/// Restituisce le voci (rigorosamente <= 4) della schermata menu attiva.
pub fn pdl_menu_entries(screen: ScreenId) -> &'static [PdlMenuEntry] {
    match screen {
        ScreenId::Menu => &[
            PdlMenuEntry {
                num: "1",
                label: "Contabilità, Prima Nota e Bilancio...",
                cmd: "[MNUCONT]",
            },
            PdlMenuEntry {
                num: "2",
                label: "Magazzino, Movimenti e Partner...",
                cmd: "[MNUMAG]",
            },
            PdlMenuEntry {
                num: "3",
                label: "Scadenzario Clienti e Fornitori",
                cmd: "[WRKSCA]",
            },
            PdlMenuEntry {
                num: "4",
                label: "Sistema, Archivi e Sessione PDL...",
                cmd: "[MNUSYS]",
            },
        ],
        ScreenId::MenuContabilita => &[
            PdlMenuEntry {
                num: "1",
                label: "Gestione Prima Nota e Partita Doppia",
                cmd: "[WRKPNT]",
            },
            PdlMenuEntry {
                num: "2",
                label: "Immissione Rapida Scrittura Contabile",
                cmd: "[ADDJRN]",
            },
            PdlMenuEntry {
                num: "3",
                label: "Piano dei Conti e Saldi Contabili",
                cmd: "[DSPPDC]",
            },
            PdlMenuEntry {
                num: "4",
                label: "Bilancio CEE (Art. 2424/2425) e IVA",
                cmd: "[DSPBIL]",
            },
        ],
        ScreenId::MenuMagazzino => &[
            PdlMenuEntry {
                num: "1",
                label: "Gestione Magazzino e Giacenze OIC 13",
                cmd: "[WRKMAG]",
            },
            PdlMenuEntry {
                num: "2",
                label: "Movimenti Magazzino Carico / Scarico",
                cmd: "[WRKMOV]",
            },
            PdlMenuEntry {
                num: "3",
                label: "Anagrafica Fornitori e Clienti (SDI)",
                cmd: "[WRKFOR]",
            },
            PdlMenuEntry {
                num: "4",
                label: "Nuovo Soggetto Fornitore / Cliente",
                cmd: "[ADDPAR]",
            },
        ],
        ScreenId::MenuSistema => &[
            PdlMenuEntry {
                num: "1",
                label: "Sincronizza Archivi da Server Socket",
                cmd: "[REFRESH]",
            },
            PdlMenuEntry {
                num: "2",
                label: "Ripristina Archivi Iniziali Server",
                cmd: "[RSTLIB]",
            },
            PdlMenuEntry {
                num: "3",
                label: "Configurazione Socket IPC / Sign-On",
                cmd: "[SIGNON]",
            },
            PdlMenuEntry {
                num: "4",
                label: "Disconnetti Sessione PDL",
                cmd: "[SIGNOFF]",
            },
        ],
        _ => &[],
    }
}

#[derive(Debug, Clone)]
pub struct SignOnForm {
    pub active_field: usize,
    pub socket_addr: String,
    pub workstation_id: String,
    pub user_id: String,
    pub auth_token: String,
}

impl SignOnForm {
    pub fn from_config(cfg: &PdlConfig) -> Self {
        Self {
            active_field: 0,
            socket_addr: cfg.socket_addr.clone(),
            workstation_id: cfg.workstation_id.clone(),
            user_id: cfg.user_id.clone(),
            auth_token: cfg.auth_token.clone().unwrap_or_default(),
        }
    }

    pub fn to_config(&self, base: &PdlConfig) -> PdlConfig {
        PdlConfig {
            socket_addr: self.socket_addr.trim().to_string(),
            workstation_id: sanitize_pdl_identifier(&self.workstation_id, ""),
            user_id: sanitize_pdl_identifier(&self.user_id, ""),
            auth_token: if self.auth_token.trim().is_empty() {
                None
            } else {
                Some(self.auth_token.trim().to_string())
            },
            timeout_secs: base.timeout_secs,
        }
    }
}

#[derive(Debug, Clone)]
pub struct JournalForm {
    pub active_field: usize,
    pub doc_ref: String,
    pub description: String,
    pub taxable: String,
    pub vat_rate: u8,
    pub is_sale: bool,
    pub partner_idx: usize,
}

impl Default for JournalForm {
    fn default() -> Self {
        Self {
            active_field: 0,
            doc_ref: "FV-2026-241".into(),
            description: "Fornitura lavorazioni meccaniche".into(),
            taxable: "1000.00".into(),
            vat_rate: 22,
            is_sale: true,
            partner_idx: 0,
        }
    }
}

#[derive(Debug, Clone)]
pub struct MovementForm {
    pub active_field: usize,
    pub item_idx: usize,
    pub is_load: bool,
    pub quantity: String,
    pub unit_cost: String,
    pub doc_ref: String,
}

impl Default for MovementForm {
    fn default() -> Self {
        Self {
            active_field: 0,
            item_idx: 0,
            is_load: true,
            quantity: "10".into(),
            unit_cost: "35.00".into(),
            doc_ref: "DDT-2026-090".into(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct PartnerForm {
    pub active_field: usize,
    pub is_supplier: bool,
    pub ragione_sociale: String,
    pub partita_iva: String,
    pub codice_sdi: String,
    pub citta: String,
    pub provincia: String,
}

impl Default for PartnerForm {
    fn default() -> Self {
        Self {
            active_field: 0,
            is_supplier: true,
            ragione_sociale: String::new(),
            partita_iva: String::new(),
            codice_sdi: "M5UXCR1".into(),
            citta: "Milano".into(),
            provincia: "MI".into(),
        }
    }
}

pub struct App {
    pub client: AcgRpcClient,
    pub state: Option<AccountingState>,
    pub session: SessionMeta,
    pub screen: ScreenId,
    pub history: Vec<ScreenId>,
    pub command_input: String,
    pub status_message: String,
    pub is_error: bool,
    pub selected_row: usize,
    pub show_help: bool,
    pub should_quit: bool,
    pub signon_form: SignOnForm,
    pub journal_form: JournalForm,
    pub movement_form: MovementForm,
    pub partner_form: PartnerForm,
}

impl App {
    pub fn bootstrap(client: AcgRpcClient, force_signon: bool) -> Self {
        let cfg = client.config().clone();
        let placeholder_session = SessionMeta {
            system_name: "ACG ERP MONOLITH (Rust Socket)".into(),
            subsystem: "CONTAB".into(),
            workstation: cfg.workstation_id.clone(),
            user: cfg.user_id.clone(),
            db_engine: "Archivio Monolitico / MariaDB".into(),
            encryption: "GnuPG OpenPGP".into(),
            server_time: String::new(),
        };

        let signon_form = SignOnForm::from_config(&cfg);

        if force_signon {
            return Self {
                client,
                state: None,
                session: placeholder_session,
                screen: ScreenId::SignOn,
                history: Vec::new(),
                command_input: String::new(),
                status_message: "CPC1001: Confermare i parametri PDL e premere INVIO / F10 per connettersi.".into(),
                is_error: false,
                selected_row: 0,
                show_help: false,
                should_quit: false,
                signon_form,
                journal_form: JournalForm::default(),
                movement_form: MovementForm::default(),
                partner_form: PartnerForm::default(),
            };
        }

        match client.fetch_state() {
            Ok(resp) => Self {
                client,
                state: Some(resp.state),
                session: resp.session,
                screen: ScreenId::Menu,
                history: Vec::new(),
                command_input: String::new(),
                status_message: resp.message,
                is_error: false,
                selected_row: 0,
                show_help: false,
                should_quit: false,
                signon_form,
                journal_form: JournalForm::default(),
                movement_form: MovementForm::default(),
                partner_form: PartnerForm::default(),
            },
            Err(err) => Self {
                client,
                state: None,
                session: placeholder_session,
                screen: ScreenId::SignOn,
                history: Vec::new(),
                command_input: String::new(),
                status_message: err,
                is_error: true,
                selected_row: 0,
                show_help: false,
                should_quit: false,
                signon_form,
                journal_form: JournalForm::default(),
                movement_form: MovementForm::default(),
                partner_form: PartnerForm::default(),
            },
        }
    }

    pub fn state_ref(&self) -> Option<&AccountingState> {
        self.state.as_ref()
    }

    pub fn navigate(&mut self, target: ScreenId) {
        if target != ScreenId::SignOn && self.state.is_none() {
            self.set_error("CPF2201: Connessione al server richiesta prima di accedere alle funzioni.");
            return;
        }
        if self.screen != target {
            self.history.push(self.screen);
            self.screen = target;
            self.selected_row = 0;
        }
    }

    pub fn go_back(&mut self) {
        if self.screen == ScreenId::SignOn {
            if self.state.is_some() {
                self.screen = ScreenId::Menu;
            }
            return;
        }
        if let Some(prev) = self.history.pop() {
            self.screen = prev;
            self.selected_row = 0;
        } else {
            self.screen = ScreenId::Menu;
        }
    }

    fn apply_response(&mut self, resp: acg_shared::ApiSuccessResponse) {
        self.state = Some(resp.state);
        self.session = resp.session;
        self.status_message = resp.message;
        self.is_error = false;
    }

    fn set_error(&mut self, msg: impl Into<String>) {
        self.status_message = msg.into();
        self.is_error = true;
    }

    fn set_ok(&mut self, msg: impl Into<String>) {
        self.status_message = msg.into();
        self.is_error = false;
    }

    pub fn handle_key(&mut self, key: KeyEvent) {
        if self.show_help {
            match key.code {
                KeyCode::F(1) | KeyCode::F(12) | KeyCode::Esc | KeyCode::Enter | KeyCode::Char('q') => {
                    self.show_help = false;
                }
                _ => {}
            }
            return;
        }

        match key.code {
            KeyCode::F(1) => {
                self.show_help = true;
            }
            KeyCode::F(2) if self.screen != ScreenId::SignOn => {
                self.navigate(ScreenId::PrimaNota);
            }
            KeyCode::F(3) => {
                if self.screen == ScreenId::SignOn {
                    self.should_quit = true;
                } else {
                    self.history.clear();
                    self.screen = ScreenId::Menu;
                    self.selected_row = 0;
                    self.is_error = false;
                }
            }
            KeyCode::F(4) => {
                if self.screen == ScreenId::SignOn {
                    self.test_pdl_connection();
                } else {
                    self.navigate(ScreenId::PianoConti);
                }
            }
            KeyCode::F(5) if self.screen != ScreenId::SignOn => match self.client.fetch_state() {
                Ok(resp) => self.apply_response(resp),
                Err(e) => self.set_error(e),
            },
            KeyCode::F(6) => match self.screen {
                ScreenId::Menu | ScreenId::PrimaNota => {
                    self.journal_form = JournalForm::default();
                    self.navigate(ScreenId::NuovaScrittura);
                }
                ScreenId::Magazzino => {
                    self.movement_form = MovementForm::default();
                    self.navigate(ScreenId::MovimentoMagazzino);
                }
                ScreenId::FornitoriClienti => {
                    self.partner_form = PartnerForm::default();
                    self.navigate(ScreenId::NuovoPartner);
                }
                _ => {}
            },
            KeyCode::F(7) if self.screen != ScreenId::SignOn => {
                self.navigate(ScreenId::Magazzino);
            }
            KeyCode::F(8) => {
                if self.screen == ScreenId::SignOn {
                    self.save_pdl_profile();
                } else {
                    self.navigate(ScreenId::FornitoriClienti);
                }
            }
            KeyCode::F(9) if self.screen != ScreenId::SignOn => {
                self.signon_form = SignOnForm::from_config(self.client.config());
                self.navigate(ScreenId::SignOn);
            }
            KeyCode::F(10) => match self.screen {
                ScreenId::SignOn => self.connect_from_signon(),
                ScreenId::NuovaScrittura => self.submit_journal_form(),
                ScreenId::MovimentoMagazzino => self.submit_movement_form(),
                ScreenId::NuovoPartner => self.submit_partner_form(),
                ScreenId::Scadenzario => self.settle_selected_schedule(),
                _ => self.navigate(ScreenId::Scadenzario),
            },
            KeyCode::F(11) if self.screen != ScreenId::SignOn => {
                self.navigate(ScreenId::BilancioIva);
            }
            KeyCode::F(12) | KeyCode::Esc => {
                self.go_back();
            }
            KeyCode::Up => {
                if self.screen == ScreenId::SignOn {
                    if self.signon_form.active_field > 0 {
                        self.signon_form.active_field -= 1;
                    }
                } else if self.selected_row > 0 {
                    self.selected_row -= 1;
                }
            }
            KeyCode::Down => {
                if self.screen == ScreenId::SignOn {
                    self.signon_form.active_field = (self.signon_form.active_field + 1) % 4;
                } else {
                    let max = self.current_table_len();
                    if max > 0 && self.selected_row + 1 < max {
                        self.selected_row += 1;
                    }
                }
            }
            KeyCode::Tab => self.cycle_form_field(),
            KeyCode::Enter => self.handle_enter(),
            KeyCode::Backspace => self.handle_backspace(),
            KeyCode::Char(c) => self.handle_char(c),
            _ => {}
        }
    }

    fn current_table_len(&self) -> usize {
        if self.screen.is_menu_screen() {
            return pdl_menu_entries(self.screen).len();
        }
        let Some(state) = self.state.as_ref() else {
            return 0;
        };
        match self.screen {
            ScreenId::PrimaNota => state.journal_entries.len(),
            ScreenId::PianoConti => state.accounts.len(),
            ScreenId::Magazzino => state.warehouse_items.len(),
            ScreenId::FornitoriClienti => state.partners.len(),
            ScreenId::Scadenzario => state.schedule_items.len(),
            _ => 0,
        }
    }

    fn cycle_form_field(&mut self) {
        match self.screen {
            ScreenId::SignOn => {
                self.signon_form.active_field = (self.signon_form.active_field + 1) % 4;
            }
            ScreenId::NuovaScrittura => {
                self.journal_form.active_field = (self.journal_form.active_field + 1) % 6;
            }
            ScreenId::MovimentoMagazzino => {
                self.movement_form.active_field = (self.movement_form.active_field + 1) % 5;
            }
            ScreenId::NuovoPartner => {
                self.partner_form.active_field = (self.partner_form.active_field + 1) % 6;
            }
            _ => {}
        }
    }

    fn handle_backspace(&mut self) {
        match self.screen {
            ScreenId::SignOn => match self.signon_form.active_field {
                0 => {
                    self.signon_form.socket_addr.pop();
                }
                1 => {
                    self.signon_form.workstation_id.pop();
                }
                2 => {
                    self.signon_form.user_id.pop();
                }
                3 => {
                    self.signon_form.auth_token.pop();
                }
                _ => {}
            },
            ScreenId::NuovaScrittura => match self.journal_form.active_field {
                1 => {
                    self.journal_form.doc_ref.pop();
                }
                2 => {
                    self.journal_form.description.pop();
                }
                3 => {
                    self.journal_form.taxable.pop();
                }
                _ => {}
            },
            ScreenId::MovimentoMagazzino => match self.movement_form.active_field {
                2 => {
                    self.movement_form.quantity.pop();
                }
                3 => {
                    self.movement_form.unit_cost.pop();
                }
                4 => {
                    self.movement_form.doc_ref.pop();
                }
                _ => {}
            },
            ScreenId::NuovoPartner => match self.partner_form.active_field {
                1 => {
                    self.partner_form.ragione_sociale.pop();
                }
                2 => {
                    self.partner_form.partita_iva.pop();
                }
                3 => {
                    self.partner_form.codice_sdi.pop();
                }
                4 => {
                    self.partner_form.citta.pop();
                }
                5 => {
                    self.partner_form.provincia.pop();
                }
                _ => {}
            },
            _ => {
                self.command_input.pop();
            }
        }
    }

    fn handle_char(&mut self, c: char) {
        match self.screen {
            ScreenId::SignOn => match self.signon_form.active_field {
                0 => self.signon_form.socket_addr.push(c),
                1 => self.signon_form.workstation_id.push(c.to_ascii_uppercase()),
                2 => self.signon_form.user_id.push(c.to_ascii_uppercase()),
                3 => self.signon_form.auth_token.push(c),
                _ => {}
            },
            ScreenId::NuovaScrittura => match self.journal_form.active_field {
                0 if c == ' ' => self.journal_form.is_sale = !self.journal_form.is_sale,
                1 => self.journal_form.doc_ref.push(c),
                2 => self.journal_form.description.push(c),
                3 => self.journal_form.taxable.push(c),
                4 if c == ' ' => {
                    self.journal_form.vat_rate = match self.journal_form.vat_rate {
                        22 => 10,
                        10 => 4,
                        4 => 0,
                        _ => 22,
                    };
                }
                5 if c == ' ' => {
                    if let Some(state) = self.state.as_ref().filter(|s| !s.partners.is_empty()) {
                        self.journal_form.partner_idx =
                            (self.journal_form.partner_idx + 1) % state.partners.len();
                    }
                }
                _ => {}
            },
            ScreenId::MovimentoMagazzino => match self.movement_form.active_field {
                0 if c == ' ' => {
                    if let Some(state) =
                        self.state.as_ref().filter(|s| !s.warehouse_items.is_empty())
                    {
                        self.movement_form.item_idx =
                            (self.movement_form.item_idx + 1) % state.warehouse_items.len();
                    }
                }
                1 if c == ' ' => self.movement_form.is_load = !self.movement_form.is_load,
                2 => self.movement_form.quantity.push(c),
                3 => self.movement_form.unit_cost.push(c),
                4 => self.movement_form.doc_ref.push(c),
                _ => {}
            },
            ScreenId::NuovoPartner => match self.partner_form.active_field {
                0 if c == ' ' => self.partner_form.is_supplier = !self.partner_form.is_supplier,
                1 => self.partner_form.ragione_sociale.push(c),
                2 => self.partner_form.partita_iva.push(c),
                3 => self.partner_form.codice_sdi.push(c.to_ascii_uppercase()),
                4 => self.partner_form.citta.push(c),
                5 if self.partner_form.provincia.len() < 2 => {
                    self.partner_form.provincia.push(c.to_ascii_uppercase())
                }
                _ => {}
            },
            _ => {
                self.command_input.push(c);
            }
        }
    }

    fn handle_enter(&mut self) {
        if self.screen == ScreenId::SignOn {
            self.connect_from_signon();
            return;
        }
        if !self.command_input.trim().is_empty() {
            let cmd = self.command_input.trim().to_uppercase();
            self.command_input.clear();
            self.execute_command(&cmd);
            return;
        }
        if self.screen.is_menu_screen() {
            let num = (self.selected_row + 1).to_string();
            self.execute_command(&num);
            return;
        }
        if self.screen == ScreenId::Scadenzario {
            self.settle_selected_schedule();
        }
    }

    fn apply_signon_config(&mut self) -> Result<(), String> {
        let next = self.signon_form.to_config(self.client.config());
        validate_socket_addr(&next.socket_addr)?;
        if next.workstation_id.is_empty() || next.user_id.is_empty() {
            return Err("CPF8031: ID Postazione PDL e Utente sono obbligatori.".into());
        }
        self.client.reconfigure(next)
    }

    fn test_pdl_connection(&mut self) {
        if let Err(e) = self.apply_signon_config() {
            self.set_error(e);
            return;
        }
        match self.client.check_health() {
            Ok((rtt, engine)) => {
                self.set_ok(format!(
                    "CPC1002: Server raggiungibile in {rtt} ms ({engine}) — verificare credenziali con INVIO/F10."
                ));
            }
            Err(e) => self.set_error(e),
        }
    }

    fn save_pdl_profile(&mut self) {
        if let Err(e) = self.apply_signon_config() {
            self.set_error(e);
            return;
        }
        match self.client.config().save_user_profile() {
            Ok(path) => self.set_ok(format!(
                "CPC1005: Profilo PDL salvato in {} (permessi ristretti).",
                path.display()
            )),
            Err(e) => self.set_error(e),
        }
    }

    fn connect_from_signon(&mut self) {
        if let Err(e) = self.apply_signon_config() {
            self.set_error(e);
            return;
        }
        match self.client.fetch_state() {
            Ok(resp) => {
                self.apply_response(resp);
                self.history.clear();
                self.screen = ScreenId::Menu;
            }
            Err(e) => self.set_error(e),
        }
    }

    pub fn execute_command(&mut self, cmd: &str) {
        // Risoluzione opzione numerica 1..4 contestuale al menu o sottomenu attivo
        if self.screen.is_menu_screen() && matches!(cmd, "1" | "2" | "3" | "4") {
            match (self.screen, cmd) {
                (ScreenId::Menu, "1") => self.navigate(ScreenId::MenuContabilita),
                (ScreenId::Menu, "2") => self.navigate(ScreenId::MenuMagazzino),
                (ScreenId::Menu, "3") => self.navigate(ScreenId::Scadenzario),
                (ScreenId::Menu, "4") => self.navigate(ScreenId::MenuSistema),

                (ScreenId::MenuContabilita, "1") => self.navigate(ScreenId::PrimaNota),
                (ScreenId::MenuContabilita, "2") => {
                    self.journal_form = JournalForm::default();
                    self.navigate(ScreenId::NuovaScrittura);
                }
                (ScreenId::MenuContabilita, "3") => self.navigate(ScreenId::PianoConti),
                (ScreenId::MenuContabilita, "4") => self.navigate(ScreenId::BilancioIva),

                (ScreenId::MenuMagazzino, "1") => self.navigate(ScreenId::Magazzino),
                (ScreenId::MenuMagazzino, "2") => {
                    self.movement_form = MovementForm::default();
                    self.navigate(ScreenId::MovimentoMagazzino);
                }
                (ScreenId::MenuMagazzino, "3") => self.navigate(ScreenId::FornitoriClienti),
                (ScreenId::MenuMagazzino, "4") => {
                    self.partner_form = PartnerForm::default();
                    self.navigate(ScreenId::NuovoPartner);
                }

                (ScreenId::MenuSistema, "1") => match self.client.fetch_state() {
                    Ok(resp) => self.apply_response(resp),
                    Err(e) => self.set_error(e),
                },
                (ScreenId::MenuSistema, "2") => match self.client.reset_system() {
                    Ok(resp) => self.apply_response(resp),
                    Err(e) => self.set_error(e),
                },
                (ScreenId::MenuSistema, "3") => {
                    self.signon_form = SignOnForm::from_config(self.client.config());
                    self.navigate(ScreenId::SignOn);
                }
                (ScreenId::MenuSistema, "4") => {
                    self.state = None;
                    self.history.clear();
                    self.signon_form = SignOnForm::from_config(self.client.config());
                    self.screen = ScreenId::SignOn;
                    self.set_ok("CPC1090: Sessione PDL disconnessa dal server.");
                }
                _ => self.set_error(format!(
                    "CPF0006: Opzione '{cmd}' non valida nel menu attivo."
                )),
            }
            return;
        }

        match cmd {
            "MNUCONT" | "GO CONTAB" => self.navigate(ScreenId::MenuContabilita),
            "MNUMAG" | "GO MAGAZ" => self.navigate(ScreenId::MenuMagazzino),
            "MNUSYS" | "GO SISTEM" => self.navigate(ScreenId::MenuSistema),
            "WRKPNT" => self.navigate(ScreenId::PrimaNota),
            "ADDJRN" => {
                self.journal_form = JournalForm::default();
                self.navigate(ScreenId::NuovaScrittura);
            }
            "DSPPDC" => self.navigate(ScreenId::PianoConti),
            "DSPBIL" => self.navigate(ScreenId::BilancioIva),
            "WRKMAG" => self.navigate(ScreenId::Magazzino),
            "WRKMOV" => {
                self.movement_form = MovementForm::default();
                self.navigate(ScreenId::MovimentoMagazzino);
            }
            "WRKFOR" => self.navigate(ScreenId::FornitoriClienti),
            "ADDPAR" => {
                self.partner_form = PartnerForm::default();
                self.navigate(ScreenId::NuovoPartner);
            }
            "WRKSCA" => self.navigate(ScreenId::Scadenzario),
            "REFRESH" => match self.client.fetch_state() {
                Ok(resp) => self.apply_response(resp),
                Err(e) => self.set_error(e),
            },
            "SIGNON" | "PDL" => {
                self.signon_form = SignOnForm::from_config(self.client.config());
                self.navigate(ScreenId::SignOn);
            }
            "GO MAIN" | "MAIN" | "MENU" => {
                self.history.clear();
                self.screen = ScreenId::Menu;
                self.selected_row = 0;
            }
            "90" | "RSTLIB" => match self.client.reset_system() {
                Ok(resp) => self.apply_response(resp),
                Err(e) => self.set_error(e),
            },
            "SIGNOFF" => {
                self.state = None;
                self.history.clear();
                self.signon_form = SignOnForm::from_config(self.client.config());
                self.screen = ScreenId::SignOn;
                self.set_ok("CPC1090: Sessione PDL disconnessa dal server.");
            }
            "QUIT" | "EXIT" | "99" => {
                self.should_quit = true;
            }
            _ => self.set_error(format!(
                "CPF0006: Comando '{cmd}' non valido. Usare 1-4 o WRKPNT/WRKMAG/WRKSCA/GO MAIN."
            )),
        }
    }

    fn submit_journal_form(&mut self) {
        let Some(state) = self.state.as_ref() else {
            self.set_error("CPF2201: Sessione PDL non connessa.");
            return;
        };
        let taxable: f64 = match self.journal_form.taxable.replace(',', ".").parse() {
            Ok(v) if v > 0.0 => round_currency(v),
            _ => {
                self.set_error("CPF4105: Inserire un imponibile numerico positivo.");
                return;
            }
        };
        let partner = state.partners.get(self.journal_form.partner_idx);
        let partner_id = partner.map(|p| p.id.clone());
        let partner_name = partner
            .map(|p| p.ragione_sociale.clone())
            .unwrap_or_else(|| "Controparte".into());

        let vat_amount = round_currency(taxable * (self.journal_form.vat_rate as f64) / 100.0);
        let total = round_currency(taxable + vat_amount);

        let (causal, vat_type, lines) = if self.journal_form.is_sale {
            let mut l = vec![
                JournalLine {
                    account_code: "1100".into(),
                    description: Some(partner_name),
                    debit: total,
                    credit: 0.0,
                },
                JournalLine {
                    account_code: "4010".into(),
                    description: Some("Ricavo vendita".into()),
                    debit: 0.0,
                    credit: taxable,
                },
            ];
            if vat_amount > 0.0 {
                l.push(JournalLine {
                    account_code: "2150".into(),
                    description: Some(format!("IVA a Debito {}%", self.journal_form.vat_rate)),
                    debit: 0.0,
                    credit: vat_amount,
                });
            }
            (JournalCausal::FatturaVendita, "DEBITO".to_string(), l)
        } else {
            let mut l = vec![JournalLine {
                account_code: "5010".into(),
                description: Some("Acquisto beni/servizi".into()),
                debit: taxable,
                credit: 0.0,
            }];
            if vat_amount > 0.0 {
                l.push(JournalLine {
                    account_code: "1150".into(),
                    description: Some(format!("IVA a Credito {}%", self.journal_form.vat_rate)),
                    debit: vat_amount,
                    credit: 0.0,
                });
            }
            l.push(JournalLine {
                account_code: "2010".into(),
                description: Some(partner_name),
                debit: 0.0,
                credit: total,
            });
            (JournalCausal::FatturaAcquisto, "CREDITO".to_string(), l)
        };

        let req = PostJournalRequest {
            date: REFERENCE_TODAY.into(),
            causal,
            document_ref: self.journal_form.doc_ref.clone(),
            description: self.journal_form.description.clone(),
            partner_id,
            vat_amount: Some(vat_amount),
            vat_type: Some(vat_type),
            vat_rate: Some(self.journal_form.vat_rate),
            lines,
            create_schedule: Some(CreateScheduleSpec {
                due_date: "2026-12-19".into(),
                payment_method: PaymentMethod::BonificoSepa,
            }),
        };

        match self.client.post_journal(&req) {
            Ok(resp) => {
                self.apply_response(resp);
                self.screen = ScreenId::PrimaNota;
            }
            Err(e) => self.set_error(e),
        }
    }

    fn submit_movement_form(&mut self) {
        let Some(state) = self.state.as_ref() else {
            self.set_error("CPF2201: Sessione PDL non connessa.");
            return;
        };
        let Some(item) = state.warehouse_items.get(self.movement_form.item_idx) else {
            self.set_error("CPF5101: Nessun articolo selezionato.");
            return;
        };
        let qty: f64 = match self.movement_form.quantity.replace(',', ".").parse() {
            Ok(v) if v > 0.0 => v,
            _ => {
                self.set_error("CPF5103: Quantità non valida.");
                return;
            }
        };
        let cost: f64 = self
            .movement_form
            .unit_cost
            .replace(',', ".")
            .parse()
            .unwrap_or(item.average_cost);

        let req = RegisterMovementRequest {
            date: REFERENCE_TODAY.into(),
            item_id: item.id.clone(),
            movement_type: if self.movement_form.is_load {
                MovementType::Carico
            } else {
                MovementType::Scarico
            },
            quantity: qty,
            unit_cost: cost,
            document_ref: self.movement_form.doc_ref.clone(),
            partner_id: None,
            note: Some(format!("Registrazione PDL {}", self.session.workstation)),
        };

        match self.client.register_movement(&req) {
            Ok(resp) => {
                self.apply_response(resp);
                self.screen = ScreenId::Magazzino;
            }
            Err(e) => self.set_error(e),
        }
    }

    fn submit_partner_form(&mut self) {
        let req = UpsertPartnerRequest {
            role: if self.partner_form.is_supplier {
                PartnerRole::Fornitore
            } else {
                PartnerRole::Cliente
            },
            ragione_sociale: self.partner_form.ragione_sociale.clone(),
            partita_iva: self.partner_form.partita_iva.clone(),
            codice_fiscale: self.partner_form.partita_iva.clone(),
            codice_sdi: self.partner_form.codice_sdi.clone(),
            pec: None,
            iban: None,
            indirizzo: "Sede operativa".into(),
            citta: self.partner_form.citta.clone(),
            provincia: self.partner_form.provincia.clone(),
            payment_terms: PaymentTerms::Bb30ggDffm,
            email: None,
            telefono: None,
        };

        match self.client.create_partner(&req) {
            Ok(resp) => {
                self.apply_response(resp);
                self.screen = ScreenId::FornitoriClienti;
            }
            Err(e) => self.set_error(e),
        }
    }

    fn settle_selected_schedule(&mut self) {
        let Some(state) = self.state.as_ref() else {
            self.set_error("CPF2201: Sessione PDL non connessa.");
            return;
        };
        let Some(sc) = state.schedule_items.get(self.selected_row) else {
            self.set_error("CPF6201: Nessuna partita selezionata.");
            return;
        };
        let id = sc.id.clone();
        match self.client.settle_schedule(&id, REFERENCE_TODAY) {
            Ok(resp) => self.apply_response(resp),
            Err(e) => self.set_error(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_pdl_espone_massimo_quattro_voci_per_schermata() {
        for screen in [
            ScreenId::Menu,
            ScreenId::MenuContabilita,
            ScreenId::MenuMagazzino,
            ScreenId::MenuSistema,
        ] {
            let entries = pdl_menu_entries(screen);
            assert!(!entries.is_empty());
            assert!(
                entries.len() <= MAX_PDL_MENU_ITEMS,
                "La schermata {:?} supera il limite di {MAX_PDL_MENU_ITEMS} voci",
                screen
            );
        }
    }
}
