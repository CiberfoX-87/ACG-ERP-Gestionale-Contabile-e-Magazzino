!> Suite di test unitari e sicurezza per ACG ERP Fortran 2018 Monolith.
!> Verifica dominio contabile, magazzino OIC 13, menu gerarchici max 4 voci,
!> validazione socket, Anti-SSRF, integrita SHA-512 audit chain e controllo accessi.
program acg_test_suite
  use acg_kinds
  use acg_models
  use acg_compliance
  use acg_crypto
  use acg_engine
  use acg_sdi_ddt_pdf
  use acg_seed
  use acg_protocol
  use acg_menu_tree
  use acg_audit
  use acg_config
  use acg_server_handler
  implicit none

  integer :: passed, failed

  passed = 0
  failed = 0

  call test_fiscal_validators()
  call test_accounting_and_warehouse()
  call test_menu_max_4_hierarchy()
  call test_socket_validation_and_ssrf()
  call test_crypto_audit_and_auth()
  call test_rpc_reset_requires_admin()
  call test_sdi_ddt_pdf_and_gdpr()

  write(*, '(A,I0,A,I0,A)') 'Riepilogo test Fortran: ', passed, ' superati, ', failed, ' falliti.'
  if (failed > 0) stop 1

contains

  subroutine assert_true(cond, label)
    logical,          intent(in) :: cond
    character(len=*), intent(in) :: label
    if (cond) then
      passed = passed + 1
      write(*, '(A,A)') '[OK]   ', label
    else
      failed = failed + 1
      write(*, '(A,A)') '[FAIL] ', label
    end if
  end subroutine assert_true

  subroutine test_fiscal_validators()
    logical :: ok
    character(len=STR_LG) :: msg

    call validate_partita_iva('04582910156', ok, msg)
    call assert_true(ok, 'Validazione Partita IVA Luhn (04582910156)')

    call validate_partita_iva('01234567890', ok, msg)
    call assert_true(.not. ok, 'Rifiuto Partita IVA con checksum errato')

    call validate_codice_fiscale('RSSMRA80A01F205X', ok, msg)
    call assert_true(ok, 'Validazione Codice Fiscale 16 caratteri')

    call validate_codice_sdi('M5UXCR1', ok, msg)
    call assert_true(ok, 'Validazione Codice Destinatario SDI 7 caratteri')

    call assert_true(validate_ean13('8012345000018'), 'Validazione barcode GS1 EAN-13')
    call assert_true(.not. validate_ean13('8012345000019'), 'Rifiuto barcode EAN-13 errato')
    call assert_true(index(trim(format_euro_it(5490.0_wp)), '5.490,00') > 0, 'Formattazione valuta italiana')
  end subroutine test_fiscal_validators

  subroutine test_accounting_and_warehouse()
    type(erp_state_t), allocatable :: st
    type(bilancio_cee_t)   :: bil
    type(liquidazione_iva_t) :: iva
    type(warehouse_item_t) :: updated
    type(journal_line_t)   :: bad_lines(2)
    real(wp)               :: td, tc
    logical                :: ok
    character(len=STR_LG)  :: msg

    allocate(st)
    call init_seed_state(st)
    bil = compute_bilancio_cee(st)
    call assert_true(bil%quadratura, 'Quadratura Stato Patrimoniale Bilancio CEE seed')
    call assert_true(abs(bil%risultato_esercizio - 11400.0_wp) < 0.01_wp, &
      'Calcolo Risultato Ante Imposte seed (11.400 EUR)')

    iva = compute_liquidazione_iva(st, '2026-11')
    call assert_true(abs(iva%saldo_iva - (-86.0_wp)) < 0.01_wp, &
      'Calcolo Liquidazione IVA Novembre 2026 (-86 EUR credito)')

    bad_lines(1) = journal_line_t('1100', 'Dare', 100.0_wp, 0.0_wp)
    bad_lines(2) = journal_line_t('4010', 'Avere', 0.0_wp, 90.0_wp)
    call validate_journal_lines(bad_lines, 2_i32, td, tc, ok, msg)
    call assert_true(.not. ok, 'Blocco scrittura sbilanciata in Partita Doppia')

    call apply_stock_movement_cmp(st%items(2), MOV_SCARICO, 999.0_wp, 0.0_wp, updated, ok, msg)
    call assert_true(.not. ok, 'Blocco giacenza negativa su scarico magazzino CMP')

    call apply_stock_movement_cmp(st%items(1), MOV_CARICO, 60.0_wp, 40.50_wp, updated, ok, msg)
    call assert_true(ok .and. abs(updated%quantity - 200.0_wp) < 0.01_wp, &
      'Aggiornamento quantita e CMP carico magazzino')
    deallocate(st)
  end subroutine test_accounting_and_warehouse

  subroutine test_menu_max_4_hierarchy()
    type(menu_node_t) :: node
    integer(i32) :: m, i
    logical :: all_ok

    all_ok = .true.
    do m = 1_i32, NUM_MENUS
      node = get_menu_node(m)
      if (node%option_count < 1_i32 .or. node%option_count > MAX_MENU_OPTIONS_PER_SCREEN) then
        all_ok = .false.
      end if
      do i = 1_i32, node%option_count
        if (node%options(i)%option_num /= i) all_ok = .false.
      end do
    end do
    call assert_true(all_ok, 'Ogni menu Fortran espone rigorosamente 1..4 voci selezionabili')
    call assert_true(resolve_submenu_command('GO CONTAB') == MENU_CONTAB, 'Risoluzione comando GO CONTAB')
    call assert_true(resolve_submenu_command('GO MAIN') == MENU_MAIN, 'Risoluzione comando GO MAIN')
  end subroutine test_menu_max_4_hierarchy

  subroutine test_socket_validation_and_ssrf()
    type(socket_endpoint_t) :: ep
    logical :: ok
    character(len=STR_LG) :: msg
    character(len=32) :: safe_cell

    call validate_socket_addr('unix:///tmp/acg-erp.sock', ep, ok, msg)
    call assert_true(ok .and. ep%kind == EP_KIND_UNIX, 'Accetta endpoint Unix Domain Socket')

    call validate_socket_addr('tcp://127.0.0.1:9443', ep, ok, msg)
    call assert_true(ok .and. ep%kind == EP_KIND_TCP .and. ep%port == 9443_i32, &
      'Accetta endpoint TCP Socket nativo')

    call validate_socket_addr('http://127.0.0.1:8080', ep, ok, msg)
    call assert_true(.not. ok .and. index(msg, 'CPF8033') > 0, 'Rifiuta protocollo HTTP su Socket IPC')

    call validate_socket_addr('unix:///tmp/../etc/passwd', ep, ok, msg)
    call assert_true(.not. ok, 'Blocca path traversal .. su Unix Domain Socket')

    call validate_external_url('https://169.254.169.254/latest/meta-data', ok, msg)
    call assert_true(.not. ok, 'Anti-SSRF blocca metadata cloud 169.254.169.254')

    call validate_external_url('https://api.ricambi-europe.example/v1/prices', ok, msg)
    call assert_true(ok, 'Anti-SSRF consente endpoint esterno HTTPS valido')

    safe_cell = sanitize_csv_cell('=CMD()')
    call assert_true(safe_cell(1:1) == "'", 'Neutralizzazione formula CSV injection')
  end subroutine test_socket_validation_and_ssrf

  subroutine test_crypto_audit_and_auth()
    type(audit_logger_t), allocatable :: logger
    character(len=STR_HASH) :: h1, h2

    allocate(logger)
    h1 = sha512_hex('abc')
    h2 = hmac_sha512_hex('chiave-segreta-acg-erp-2026-fortran', '04582910156')
    call assert_true(h1(1:12) == 'ddaf35a19361', 'Vettore NIST FIPS 180-4 SHA-512("abc")')
    call assert_true(len_trim(h2) == 128, 'Blind index HMAC-SHA512 lungo 128 hex')
    call assert_true(constant_time_equals('token-valido-1234', 'token-valido-1234'), &
      'Confronto a tempo costante token uguali')
    call assert_true(.not. constant_time_equals('token-valido-1234', 'token-valido-1235'), &
      'Confronto a tempo costante token diversi')

    call init_audit_logger(logger, 'data/test-audit.log')
    call append_audit_event(logger, 'SYS_ADMIN', 'INFO', 'ADMIN01', '127.0.0.1', 'TEST_EVT', &
      'password=segretissima')
    call assert_true(index(logger%records(1)%details, 'OSCURATO') > 0, &
      'Redazione segreti nel registro Audit')
    call assert_true(verify_audit_chain(logger), 'Integrita catena hash SHA-512 Audit Log')

    logger%records(1)%action = 'MANOMISSIONE'
    call assert_true(.not. verify_audit_chain(logger), 'Rilevamento manomissione Audit Log')
    deallocate(logger)
  end subroutine test_crypto_audit_and_auth

  subroutine test_rpc_reset_requires_admin()
    type(server_config_t)             :: cfg
    type(erp_state_t),    allocatable :: state
    type(audit_logger_t), allocatable :: logger
    character(len=:), allocatable :: resp
    logical :: stop_srv
    integer :: i

    allocate(state, logger)
    cfg%pdl_token          = 'TokenSessionePdlSicuroAlmeno32Caratteri2026'
    cfg%admin_password     = 'PasswordAdminSuperComplessa2026!'
    cfg%hmac_key           = 'ChiaveHmacSegretaAlmeno32ByteCasualiPerTest2026'
    cfg%vault_path         = '/tmp/acg-test-vault-fortran.dat'
    cfg%allow_insecure_dev = .false.
    cfg%failed_admin_attempts = 0_i32

    call init_seed_state(state)
    call init_audit_logger(logger, '/tmp/acg-test-audit.log')

    ! Tentativo RESET_SYSTEM con solo token PDL ordinario (senza admin password) deve fallire CPF9102
    call dispatch_rpc_command('OP=RESET_SYSTEM|WS=PDL-01|USR=CONTAB01|TOK=sbagliato|ARG=', &
      '10.20.30.40', cfg, state, logger, resp, stop_srv)
    call assert_true(index(resp, 'CPF9102') > 0, 'Blocco CPF9102 su RESET_SYSTEM non autorizzato')

    ! Verifica lockout brute-force CPF9108 dopo 5 tentativi falliti
    do i = 1, 5
      call dispatch_rpc_command('OP=RESET_SYSTEM|WS=PDL-01|USR=CONTAB01|TOK=errato|ARG=', &
        '10.20.30.40', cfg, state, logger, resp, stop_srv)
    end do
    call assert_true(index(resp, 'CPF9108') > 0, 'Blocco brute-force CPF9108 dopo 5 tentativi falliti')

    ! Ripristino contatore per test positivo admin
    cfg%failed_admin_attempts = 0_i32
    call dispatch_rpc_command( &
      'OP=RESET_SYSTEM|WS=PDL-01|USR=ADMIN01|TOK=PasswordAdminSuperComplessa2026!|ARG=', &
      '127.0.0.1', cfg, state, logger, resp, stop_srv)
    call assert_true(index(resp, 'CPC0999') > 0, 'RESET_SYSTEM consentito con credenziale admin valida')
    deallocate(state, logger)
  end subroutine test_rpc_reset_requires_admin

  subroutine test_sdi_ddt_pdf_and_gdpr()
    type(erp_state_t), allocatable :: st
    type(invoice_line_t)   :: rc_lines(1)
    type(invoice_record_t) :: inv_rc, inv_ddt
    type(ddt_record_t)     :: ddt
    character(len=:), allocatable :: xml_doc, pdf_doc, gdpr_json
    integer(i32) :: pdf_len
    logical :: ok
    character(len=STR_LG) :: msg

    allocate(st)
    call init_seed_state(st)

    ! Test Reverse Charge TD16 + FatturaPA XML escaping
    rc_lines(1) = invoice_line_t('Subappalto saldatura <spec & test>', 1.0_wp, 1000.0_wp, 22_i32, 'N6.1')
    call create_invoice_with_sdi(st, 'PASSIVA', 'TD16', 'FA-RC-01', REFERENCE_TODAY, 'p-for-1', &
      rc_lines, 1_i32, .true., 'N6.1', inv_rc, ok, msg)
    call assert_true(ok .and. trim(inv_rc%doc_type) == 'TD16' .and. abs(inv_rc%total_gross - 1000.0_wp) < 0.01_wp, &
      'Fattura passiva Reverse Charge TD16 con doppio girocontamento IVA')

    call generate_fatturapa_xml(st, inv_rc, xml_doc, ok, msg)
    call assert_true(ok .and. index(xml_doc, 'FatturaElettronica') > 0 .and. index(xml_doc, '&lt;spec &amp; test&gt;') > 0, &
      'Generazione XML FatturaPA v1.2.2 con XML escaping anti-injection')

    ! Test DDT -> Fattura Differita TD24
    call create_ddt_record(st, 'DDT-2026-88', REFERENCE_TODAY, 'p-cli-1', 'wh-1', 'Barre acciaio', &
      2.0_wp, 50.0_wp, ddt, ok, msg)
    call assert_true(ok, 'Creazione DDT con scarico magazzino CMP')
    call convert_ddt_to_invoice(st, ddt%id, 'FV-TD24-88', REFERENCE_TODAY, inv_ddt, ok, msg)
    call assert_true(ok .and. trim(inv_ddt%doc_type) == 'TD24', 'Conversione DDT in Fattura Differita TD24')

    ! Test generatore nativo PDF 1.4 senza librerie esterne
    call generate_bilancio_pdf_bytes(st, pdf_doc, pdf_len)
    call assert_true(pdf_len > 200_i32 .and. pdf_doc(1:8) == '%PDF-1.4' .and. index(pdf_doc, '%%EOF') > 0, &
      'Generazione binaria nativa PDF-1.4 senza librerie esterne')

    ! Test GDPR Art. 15/20 export e Art. 17 pseudonimizzazione
    call gdpr_export_partner_json(st, 'p-cli-3', gdpr_json, ok, msg)
    call assert_true(ok .and. index(gdpr_json, 'Art.15/20') > 0, 'Export portabilita GDPR Art. 15/20')
    call gdpr_pseudonymize_partner(st, 'p-cli-3', ok, msg)
    call assert_true(ok .and. st%partners(6)%anonymized_gdpr .and. len_trim(st%partners(6)%email) == 0, &
      'Pseudonimizzazione GDPR Art. 17 conservando storico contabile')
    deallocate(st)
  end subroutine test_sdi_ddt_pdf_and_gdpr

end program acg_test_suite
