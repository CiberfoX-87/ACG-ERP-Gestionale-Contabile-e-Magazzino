!> Modello dati completo del dominio ACG ERP in Fortran 2018.
!> Copre contabilita CEE, magazzino OIC 13, anagrafiche SDI, scadenzario,
!> banche d'appoggio multiple, audit log dual-stream, mail SMTP/OAuth2, REST API e NIS2/GDPR.
module acg_models
  use acg_kinds
  implicit none
  public

  !> Sezioni del Bilancio CEE (Stato Patrimoniale e Conto Economico)
  integer(i32), parameter :: SEC_ATTIVO           = 1_i32
  integer(i32), parameter :: SEC_PASSIVO          = 2_i32
  integer(i32), parameter :: SEC_PATRIMONIO_NETTO = 3_i32
  integer(i32), parameter :: SEC_RICAVI           = 4_i32
  integer(i32), parameter :: SEC_COSTI            = 5_i32

  !> Causali di Prima Nota
  integer(i32), parameter :: CAUS_FATTURA_VENDITA    = 1_i32
  integer(i32), parameter :: CAUS_FATTURA_ACQUISTO   = 2_i32
  integer(i32), parameter :: CAUS_INCASSO_CLIENTE    = 3_i32
  integer(i32), parameter :: CAUS_PAGAMENTO_FORN     = 4_i32
  integer(i32), parameter :: CAUS_PRIMA_NOTA         = 5_i32
  integer(i32), parameter :: CAUS_LIQUIDAZIONE_IVA   = 6_i32
  integer(i32), parameter :: CAUS_RETTIFICA_MAG      = 7_i32

  !> Tipi movimento di magazzino
  integer(i32), parameter :: MOV_CARICO    = 1_i32
  integer(i32), parameter :: MOV_SCARICO   = 2_i32
  integer(i32), parameter :: MOV_RETTIFICA = 3_i32

  !> Stati scadenza
  integer(i32), parameter :: SCHED_SALDATA     = 1_i32
  integer(i32), parameter :: SCHED_SCADUTA     = 2_i32
  integer(i32), parameter :: SCHED_IN_SCADENZA = 3_i32
  integer(i32), parameter :: SCHED_APERTA      = 4_i32

  !> Capacita predefinite strutture in-memory del monolite
  integer, parameter :: MAX_ACCOUNTS    = 64
  integer, parameter :: MAX_JOURNAL_LNS = 16
  integer, parameter :: MAX_ENTRIES     = 512
  integer, parameter :: MAX_PARTNERS    = 256
  integer, parameter :: MAX_ITEMS       = 512
  integer, parameter :: MAX_MOVEMENTS   = 1024
  integer, parameter :: MAX_SCHEDULES   = 512
  integer, parameter :: MAX_BANKS       = 16
  integer, parameter :: MAX_AUDIT_LOGS  = 512
  integer, parameter :: MAX_CONNECTORS  = 16
  integer, parameter :: MAX_DOC_LINES   = 16
  integer, parameter :: MAX_INVOICES    = 256
  integer, parameter :: MAX_DDTS        = 256
  integer, parameter :: MAX_GDPR_REQS   = 128

  type :: invoice_line_t
    character(len=STR_MD) :: description = ''
    real(wp)              :: quantity = 1.0_wp
    real(wp)              :: unit_price = 0.0_wp
    integer(i32)          :: vat_rate = 22_i32
    character(len=16)     :: natura_iva = ''
  end type invoice_line_t

  type :: invoice_record_t
    character(len=STR_XS) :: id = ''
    character(len=16)     :: direction = 'ATTIVA'     ! ATTIVA | PASSIVA
    character(len=16)     :: doc_type = 'TD01'        ! TD01 | TD04 | TD16 | TD24
    character(len=STR_SM) :: doc_number = ''
    character(len=16)     :: date = ''
    character(len=STR_XS) :: partner_id = ''
    logical               :: reverse_charge = .false.
    character(len=16)     :: rc_natura = ''           ! N6.1..N6.9
    real(wp)              :: total_net = 0.0_wp
    real(wp)              :: total_vat = 0.0_wp
    real(wp)              :: total_gross = 0.0_wp
    character(len=16)     :: sdi_status = 'BOZZA'     ! BOZZA | GENERATA | INVIATA
    integer(i32)          :: num_lines = 0_i32
    type(invoice_line_t)  :: lines(MAX_DOC_LINES)
  end type invoice_record_t

  type :: ddt_line_t
    character(len=STR_XS) :: item_id = ''
    character(len=STR_MD) :: description = ''
    real(wp)              :: quantity = 1.0_wp
    real(wp)              :: unit_price = 0.0_wp
    integer(i32)          :: vat_rate = 22_i32
  end type ddt_line_t

  type :: ddt_record_t
    character(len=STR_XS) :: id = ''
    character(len=STR_SM) :: ddt_number = ''
    character(len=16)     :: date = ''
    character(len=STR_XS) :: partner_id = ''
    character(len=STR_SM) :: transport_reason = 'Vendita'
    character(len=STR_SM) :: carrier = 'Mittente'
    integer(i32)          :: packages = 1_i32
    real(wp)              :: weight_kg = 1.0_wp
    character(len=STR_XS) :: converted_invoice_id = ''
    integer(i32)          :: num_lines = 0_i32
    type(ddt_line_t)      :: lines(MAX_DOC_LINES)
  end type ddt_record_t

  type :: gdpr_request_t
    character(len=STR_XS) :: id = ''
    character(len=16)     :: req_type = 'ART_15'     ! ART_15 | ART_17 | ART_20 | ART_33
    character(len=STR_XS) :: partner_id = ''
    character(len=16)     :: created_date = ''
    character(len=16)     :: status = 'COMPLETATA'
    character(len=STR_LG) :: summary = ''
  end type gdpr_request_t

  type :: bank_account_t
    character(len=STR_XS) :: id = ''
    character(len=STR_MD) :: banca = ''
    character(len=STR_SM) :: iban = ''
    character(len=STR_XS) :: abi = ''
    character(len=STR_XS) :: cab = ''
    character(len=STR_XS) :: bic_swift = ''
    logical :: predefinita = .false.
  end type bank_account_t

  type :: company_profile_t
    character(len=STR_MD) :: ragione_sociale = ''
    character(len=STR_XS) :: partita_iva = ''
    character(len=STR_XS) :: codice_fiscale = ''
    character(len=STR_MD) :: codice_ateco = ''
    character(len=STR_MD) :: regime_contabile = ''
    character(len=STR_LG) :: indirizzo = ''
  end type company_profile_t

  type :: account_t
    character(len=STR_XS) :: code = ''
    character(len=STR_MD) :: name = ''
    integer(i32)          :: section = SEC_ATTIVO
    character(len=STR_XS) :: cee_code = ''
  end type account_t

  type :: journal_line_t
    character(len=STR_XS) :: account_code = ''
    character(len=STR_MD) :: description = ''
    real(wp)              :: debit = 0.0_wp
    real(wp)              :: credit = 0.0_wp
  end type journal_line_t

  type :: journal_entry_t
    character(len=STR_XS) :: id = ''
    integer(i32)          :: entry_number = 0_i32
    character(len=16)     :: date = ''
    integer(i32)          :: causal = CAUS_PRIMA_NOTA
    character(len=STR_SM) :: document_ref = ''
    character(len=STR_LG) :: description = ''
    character(len=STR_XS) :: partner_id = ''
    real(wp)              :: vat_amount = 0.0_wp
    character(len=16)     :: vat_type = ''
    integer(i32)          :: vat_rate = 0_i32
    integer(i32)          :: num_lines = 0_i32
    type(journal_line_t)  :: lines(MAX_JOURNAL_LNS)
  end type journal_entry_t

  type :: partner_t
    character(len=STR_XS) :: id = ''
    character(len=16)     :: role = 'CLIENTE'  ! FORNITORE | CLIENTE | ENTRAMBI
    character(len=STR_MD) :: ragione_sociale = ''
    character(len=STR_XS) :: partita_iva = ''
    character(len=STR_XS) :: codice_fiscale = ''
    character(len=16)     :: codice_sdi = ''
    character(len=STR_MD) :: pec = ''
    character(len=STR_SM) :: iban = ''
    character(len=STR_MD) :: indirizzo = ''
    character(len=STR_SM) :: citta = ''
    character(len=8)      :: provincia = ''
    character(len=STR_XS) :: payment_terms = 'BB_30GG'
    character(len=STR_MD) :: email = ''
    character(len=STR_XS) :: telefono = ''
    logical               :: anonymized_gdpr = .false.
  end type partner_t

  type :: warehouse_item_t
    character(len=STR_XS) :: id = ''
    character(len=STR_SM) :: sku = ''
    character(len=STR_MD) :: name = ''
    character(len=STR_SM) :: category = ''
    character(len=16)     :: unit = 'PZ'
    real(wp)              :: quantity = 0.0_wp
    real(wp)              :: min_stock = 0.0_wp
    real(wp)              :: average_cost = 0.0_wp
    integer(i32)          :: vat_rate = 22_i32
    character(len=STR_SM) :: location = ''
    character(len=STR_XS) :: barcode_ean13 = ''
    character(len=STR_SM) :: oem_code = ''
  end type warehouse_item_t

  type :: stock_movement_t
    character(len=STR_XS) :: id = ''
    character(len=16)     :: date = ''
    character(len=STR_XS) :: item_id = ''
    integer(i32)          :: movement_type = MOV_CARICO
    real(wp)              :: quantity = 0.0_wp
    real(wp)              :: unit_cost = 0.0_wp
    character(len=STR_SM) :: document_ref = ''
    character(len=STR_XS) :: partner_id = ''
    character(len=STR_MD) :: note = ''
  end type stock_movement_t

  type :: schedule_item_t
    character(len=STR_XS) :: id = ''
    character(len=16)     :: direction = 'ATTIVA'  ! ATTIVA | PASSIVA
    character(len=STR_XS) :: partner_id = ''
    character(len=STR_SM) :: document_number = ''
    character(len=16)     :: issue_date = ''
    character(len=16)     :: due_date = ''
    real(wp)              :: amount = 0.0_wp
    character(len=STR_XS) :: payment_method = 'BONIFICO_SEPA'
    character(len=16)     :: paid_date = ''
    character(len=STR_XS) :: journal_entry_id = ''
    character(len=STR_MD) :: note = ''
  end type schedule_item_t

  type :: audit_record_t
    integer(i32)           :: seq = 0_i32
    character(len=16)      :: stream = 'APP'       ! APP | SYS_ADMIN
    character(len=16)      :: severity = 'INFO'    ! INFO | WARN | CRITICAL
    character(len=STR_XS)  :: actor = ''
    character(len=STR_SM)  :: actor_ip = ''
    character(len=STR_SM)  :: action = ''
    character(len=STR_LG)  :: details = ''
    character(len=STR_HASH):: prev_hash = ''
    character(len=STR_HASH):: chain_hash = ''
  end type audit_record_t

  type :: mail_config_t
    character(len=16)     :: auth_mode = 'SMTP'    ! SMTP | XOAUTH2
    character(len=STR_MD) :: smtp_host = 'smtps.pec.aruba.it'
    integer(i32)          :: smtp_port = 465_i32
    character(len=STR_MD) :: sender_name = 'ACG ERP Amministrazione'
    character(len=STR_MD) :: sender_email = 'amministrazione@rossimeccanica.it'
    character(len=STR_MD) :: oauth_token_url = ''
    logical               :: sealed_secret_present = .false.
  end type mail_config_t

  type :: rest_connector_t
    character(len=STR_XS) :: id = ''
    character(len=STR_MD) :: nome = ''
    character(len=STR_LG) :: endpoint_url = ''
    logical               :: enabled = .false.
    logical               :: ssrf_validated = .true.
  end type rest_connector_t

  type :: nis2_gdpr_status_t
    integer(i32) :: nis2_score = 100_i32
    integer(i32) :: gdpr_score = 100_i32
    logical      :: pqc_ready = .true.
    logical      :: audit_chain_valid = .true.
    integer(i32) :: open_breaches = 0_i32
  end type nis2_gdpr_status_t

  type :: session_meta_t
    character(len=STR_SM) :: system_name = 'ACG ERP SERVER (Fortran 2018)'
    character(len=STR_XS) :: subsystem = 'CONTAB'
    character(len=STR_XS) :: workstation = 'PDL-0001'
    character(len=STR_XS) :: user = 'CONTAB01'
    character(len=STR_SM) :: db_engine = 'Fortran-Vault-Monolith (HMAC-SHA512)'
    character(len=STR_SM) :: encryption = 'OpenPGP AES256/SHA512 + HMAC-SHA512'
  end type session_meta_t

  type :: erp_state_t
    character(len=STR_SM)       :: system_name = 'ACG ERP SERVER (Fortran 2018)'
    type(company_profile_t)     :: company
    integer(i32)                :: num_banks = 0_i32
    type(bank_account_t)        :: banks(MAX_BANKS)
    integer(i32)                :: num_accounts = 0_i32
    type(account_t)             :: accounts(MAX_ACCOUNTS)
    integer(i32)                :: num_entries = 0_i32
    type(journal_entry_t)       :: entries(MAX_ENTRIES)
    integer(i32)                :: num_partners = 0_i32
    type(partner_t)             :: partners(MAX_PARTNERS)
    integer(i32)                :: num_items = 0_i32
    type(warehouse_item_t)      :: items(MAX_ITEMS)
    integer(i32)                :: num_movements = 0_i32
    type(stock_movement_t)      :: movements(MAX_MOVEMENTS)
    integer(i32)                :: num_schedules = 0_i32
    type(schedule_item_t)       :: schedules(MAX_SCHEDULES)
    type(mail_config_t)         :: mail_cfg
    integer(i32)                :: num_connectors = 0_i32
    type(rest_connector_t)      :: connectors(MAX_CONNECTORS)
    integer(i32)                :: num_invoices = 0_i32
    type(invoice_record_t)      :: invoices(MAX_INVOICES)
    integer(i32)                :: num_ddts = 0_i32
    type(ddt_record_t)          :: ddts(MAX_DDTS)
    integer(i32)                :: num_gdpr_reqs = 0_i32
    type(gdpr_request_t)        :: gdpr_reqs(MAX_GDPR_REQS)
    type(nis2_gdpr_status_t)    :: compliance
    logical                     :: autoparts_loaded = .false.
  end type erp_state_t

end module acg_models
