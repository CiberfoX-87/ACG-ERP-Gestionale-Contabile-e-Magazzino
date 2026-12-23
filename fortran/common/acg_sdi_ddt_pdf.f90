!> Modulo zero-dipendenze Fortran 2018 per FatturaPA v1.2.2, Reverse Charge TD16,
!> DDT (Documento di Trasporto) con conversione in fattura, GDPR Art. 15/17/20 e
!> generatore binario nativo PDF 1.4 (%PDF-1.4) senza librerie esterne.
module acg_sdi_ddt_pdf
  use acg_kinds
  use acg_models
  use acg_compliance
  use acg_engine
  implicit none
  public

contains

  !> Esegue escaping XML rigoroso per prevenire iniezione XML nel tracciato FatturaPA.
  pure function xml_escape_text(raw) result(out_str)
    character(len=*), intent(in) :: raw
    character(len=len(raw)*6 + 1) :: out_str
    integer :: i, p, n
    character(len=len(raw)) :: clean

    clean = strip_control_chars(raw)
    out_str = ''
    p = 1
    n = len_trim(clean)
    do i = 1, n
      select case (clean(i:i))
      case ('&')
        out_str(p:p+4) = '&amp;'
        p = p + 5
      case ('<')
        out_str(p:p+3) = '&lt;'
        p = p + 4
      case ('>')
        out_str(p:p+3) = '&gt;'
        p = p + 4
      case ('"')
        out_str(p:p+5) = '&quot;'
        p = p + 6
      case ("'")
        out_str(p:p+5) = '&apos;'
        p = p + 6
      case default
        out_str(p:p) = clean(i:i)
        p = p + 1
      end select
    end do
  end function xml_escape_text

  !> Esegue escaping di stringhe PDF (parentesi e backslash) e rimuove newline.
  pure function pdf_escape_text(raw) result(out_str)
    character(len=*), intent(in) :: raw
    character(len=len(raw)*2 + 1) :: out_str
    integer :: i, p, n
    character(len=len(raw)) :: clean

    clean = strip_control_chars(raw)
    out_str = ''
    p = 1
    n = len_trim(clean)
    do i = 1, n
      if (clean(i:i) == achar(92) .or. clean(i:i) == '(' .or. clean(i:i) == ')') then
        out_str(p:p) = achar(92)
        out_str(p+1:p+1) = clean(i:i)
        p = p + 2
      else
        out_str(p:p) = clean(i:i)
        p = p + 1
      end if
    end do
  end function pdf_escape_text

  !> Valida un codice natura IVA Reverse Charge N6.1..N6.9.
  pure logical function is_valid_rc_natura(nat)
    character(len=*), intent(in) :: nat
    character(len=16) :: up
    up = to_upper_ascii(nat)
    is_valid_rc_natura = (trim(up) == 'N6.1' .or. trim(up) == 'N6.2' .or. &
      trim(up) == 'N6.3' .or. trim(up) == 'N6.4' .or. trim(up) == 'N6.5' .or. &
      trim(up) == 'N6.6' .or. trim(up) == 'N6.7' .or. trim(up) == 'N6.8' .or. &
      trim(up) == 'N6.9')
  end function is_valid_rc_natura

  !> Trova l'indice di un partner nello stato ERP (0 se assente).
  pure integer(i32) function find_partner_index(st, partner_id)
    type(erp_state_t), intent(in) :: st
    character(len=*),  intent(in) :: partner_id
    integer(i32) :: i
    find_partner_index = 0_i32
    do i = 1_i32, st%num_partners
      if (trim(st%partners(i)%id) == trim(partner_id)) then
        find_partner_index = i
        return
      end if
    end do
  end function find_partner_index

  !> Crea una fattura (ordinaria o Reverse Charge TD16) con registrazione automatica
  !> in Prima Nota Partita Doppia e aggiornamento Scadenzario.
  subroutine create_invoice_with_sdi(st, dir, doc_tp, doc_num, dt, partner_id, &
                                     lines, nlines, rev_charge, rc_nat, inv_out, ok, err_msg)
    type(erp_state_t),      intent(inout) :: st
    character(len=*),       intent(in)    :: dir, doc_tp, doc_num, dt, partner_id, rc_nat
    type(invoice_line_t),   intent(in)    :: lines(:)
    integer(i32),           intent(in)    :: nlines
    logical,                intent(in)    :: rev_charge
    type(invoice_record_t), intent(out)   :: inv_out
    logical,                intent(out)   :: ok
    character(len=*),       intent(out)   :: err_msg

    integer(i32) :: p_idx, i
    real(wp) :: net_sum, vat_sum, gross_sum
    type(journal_line_t) :: jlines(4)
    integer(i32) :: njlines, caus
    character(len=STR_LG) :: descr

    ok = .false.
    err_msg = ''

    if (st%num_invoices >= MAX_INVOICES) then
      err_msg = 'CPF8102: Capacita massima archivio fatture raggiunta.'
      return
    end if
    if (nlines < 1_i32 .or. nlines > MAX_DOC_LINES) then
      err_msg = 'CPF8103: Numero righe fattura non valido.'
      return
    end if
    p_idx = find_partner_index(st, partner_id)
    if (p_idx == 0_i32) then
      err_msg = 'CPF4041: Partner fattura non trovato in anagrafica.'
      return
    end if
    if (rev_charge .and. .not. is_valid_rc_natura(rc_nat)) then
      err_msg = 'CPF4106: Natura IVA Reverse Charge non valida (ammessi N6.1..N6.9).'
      return
    end if

    net_sum = 0.0_wp
    vat_sum = 0.0_wp
    do i = 1_i32, nlines
      if (lines(i)%quantity <= 0.0_wp .or. lines(i)%unit_price < 0.0_wp) then
        err_msg = 'CPF4107: Quantita/prezzo riga fattura non validi.'
        return
      end if
      net_sum = net_sum + round_currency(lines(i)%quantity * lines(i)%unit_price)
      vat_sum = vat_sum + round_currency((lines(i)%quantity * lines(i)%unit_price) * &
                (real(lines(i)%vat_rate, kind=wp) / 100.0_wp))
    end do
    net_sum = round_currency(net_sum)
    vat_sum = round_currency(vat_sum)
    if (rev_charge .and. trim(to_upper_ascii(dir)) == 'ATTIVA') then
      ! In cessione attiva soggetta a Reverse Charge il cedente emette senza addebito IVA (0)
      vat_sum = 0.0_wp
    end if
    gross_sum = round_currency(net_sum + vat_sum)
    if (rev_charge .and. trim(to_upper_ascii(dir)) == 'PASSIVA') then
      ! Doppio girocontamento TD16: il debito verso fornitore resta il solo imponibile netto
      gross_sum = net_sum
    end if

    st%num_invoices = st%num_invoices + 1_i32
    inv_out%id             = ''
    write(inv_out%id, '("inv-",I0)') st%num_invoices
    inv_out%direction      = to_upper_ascii(dir)
    if (rev_charge .and. trim(inv_out%direction) == 'PASSIVA') then
      inv_out%doc_type     = 'TD16'
    else
      inv_out%doc_type     = to_upper_ascii(doc_tp)
    end if
    inv_out%doc_number     = doc_num
    inv_out%date           = dt
    inv_out%partner_id     = partner_id
    inv_out%reverse_charge = rev_charge
    inv_out%rc_natura      = rc_nat
    inv_out%total_net      = net_sum
    inv_out%total_vat      = vat_sum
    inv_out%total_gross    = gross_sum
    inv_out%sdi_status     = 'GENERATA'
    inv_out%num_lines      = nlines
    do i = 1_i32, nlines
      inv_out%lines(i) = lines(i)
    end do
    st%invoices(st%num_invoices) = inv_out

    ! Scrittura in Partita Doppia
    if (trim(inv_out%direction) == 'ATTIVA') then
      caus = CAUS_FATTURA_VENDITA
      if (vat_sum > 0.0_wp) then
        njlines = 3_i32
        jlines(1) = journal_line_t('1100', st%partners(p_idx)%ragione_sociale, gross_sum, 0.0_wp)
        jlines(2) = journal_line_t('4010', 'Ricavo fattura ' // trim(doc_num), 0.0_wp, net_sum)
        jlines(3) = journal_line_t('2150', 'IVA a Debito', 0.0_wp, vat_sum)
      else
        njlines = 2_i32
        jlines(1) = journal_line_t('1100', st%partners(p_idx)%ragione_sociale, net_sum, 0.0_wp)
        jlines(2) = journal_line_t('4010', 'Ricavo Reverse Charge ' // trim(rc_nat), 0.0_wp, net_sum)
      end if
      descr = 'Fattura attiva ' // trim(doc_num)
    else
      caus = CAUS_FATTURA_ACQUISTO
      if (rev_charge) then
        ! Integrazione TD16 con IVA sia a credito (1150) che a debito (2150)
        njlines = 4_i32
        jlines(1) = journal_line_t('5010', 'Acquisto Reverse Charge TD16', net_sum, 0.0_wp)
        jlines(2) = journal_line_t('1150', 'IVA a Credito integrata TD16', vat_sum, 0.0_wp)
        jlines(3) = journal_line_t('2010', st%partners(p_idx)%ragione_sociale, 0.0_wp, net_sum)
        jlines(4) = journal_line_t('2150', 'IVA a Debito integrata TD16', 0.0_wp, vat_sum)
        descr = 'Autofattura Reverse Charge TD16 ' // trim(doc_num)
      else if (vat_sum > 0.0_wp) then
        njlines = 3_i32
        jlines(1) = journal_line_t('5010', 'Acquisto ' // trim(doc_num), net_sum, 0.0_wp)
        jlines(2) = journal_line_t('1150', 'IVA a Credito', vat_sum, 0.0_wp)
        jlines(3) = journal_line_t('2010', st%partners(p_idx)%ragione_sociale, 0.0_wp, gross_sum)
        descr = 'Fattura passiva ' // trim(doc_num)
      else
        njlines = 2_i32
        jlines(1) = journal_line_t('5010', 'Acquisto esente ' // trim(doc_num), net_sum, 0.0_wp)
        jlines(2) = journal_line_t('2010', st%partners(p_idx)%ragione_sociale, 0.0_wp, net_sum)
        descr = 'Fattura passiva ' // trim(doc_num)
      end if
    end if

    call post_journal_entry(st, dt, caus, doc_num, descr, partner_id, jlines, njlines, ok, err_msg)
    if (.not. ok) return

    if (st%num_schedules < MAX_SCHEDULES) then
      st%num_schedules = st%num_schedules + 1_i32
      write(st%schedules(st%num_schedules)%id, '("sc-inv-",I0)') st%num_schedules
      st%schedules(st%num_schedules)%direction        = inv_out%direction
      st%schedules(st%num_schedules)%partner_id       = partner_id
      st%schedules(st%num_schedules)%document_number  = doc_num
      st%schedules(st%num_schedules)%issue_date       = dt
      st%schedules(st%num_schedules)%due_date         = dt
      st%schedules(st%num_schedules)%amount           = gross_sum
      st%schedules(st%num_schedules)%payment_method   = 'BONIFICO_SEPA'
      st%schedules(st%num_schedules)%paid_date        = ''
      st%schedules(st%num_schedules)%journal_entry_id = st%entries(1)%id
      st%schedules(st%num_schedules)%note             = descr(1:STR_MD)
    end if
    ok = .true.
  end subroutine create_invoice_with_sdi

  !> Genera il tracciato XML FatturaPA v1.2.2 conforme alle specifiche dell'Agenzia delle Entrate.
  subroutine generate_fatturapa_xml(st, inv, xml_out, ok, err_msg)
    type(erp_state_t),             intent(in)  :: st
    type(invoice_record_t),        intent(in)  :: inv
    character(len=:), allocatable, intent(out) :: xml_out
    logical,                       intent(out) :: ok
    character(len=*),              intent(out) :: err_msg

    integer(i32) :: p_idx, i
    type(partner_t) :: partner
    character(len=16384) :: buf
    character(len=1024) :: line_xml
    character(len=32) :: net_str, vat_str, qty_str, up_str

    ok = .false.
    err_msg = ''
    p_idx = find_partner_index(st, inv%partner_id)
    if (p_idx == 0_i32) then
      err_msg = 'CPF4041: Partner non trovato per generazione XML FatturaPA.'
      xml_out = ''
      return
    end if
    partner = st%partners(p_idx)

    write(net_str, '(F0.2)') inv%total_net
    write(vat_str, '(F0.2)') inv%total_vat

    buf = '<?xml version="1.0" encoding="UTF-8"?>' // new_line('a') // &
      '<p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">' // &
      new_line('a') // '  <FatturaElettronicaHeader>' // new_line('a') // &
      '    <DatiTrasmissione>' // new_line('a') // &
      '      <IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>' // &
      trim(xml_escape_text(st%company%partita_iva)) // '</IdCodice></IdTrasmittente>' // new_line('a') // &
      '      <ProgressivoInvio>' // trim(xml_escape_text(inv%id)) // '</ProgressivoInvio>' // new_line('a') // &
      '      <FormatoTrasmissione>FPR12</FormatoTrasmissione>' // new_line('a') // &
      '      <CodiceDestinatario>' // trim(xml_escape_text(partner%codice_sdi)) // '</CodiceDestinatario>' // &
      new_line('a') // '    </DatiTrasmissione>' // new_line('a') // &
      '    <CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>' // &
      trim(xml_escape_text(st%company%partita_iva)) // '</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>' // &
      trim(xml_escape_text(st%company%ragione_sociale)) // '</Denominazione></Anagrafica></DatiAnagrafici>' // &
      '</CedentePrestatore>' // new_line('a') // &
      '    <CessionarioCommittente><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>' // &
      trim(xml_escape_text(partner%partita_iva)) // '</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>' // &
      trim(xml_escape_text(partner%ragione_sociale)) // '</Denominazione></Anagrafica></DatiAnagrafici>' // &
      '</CessionarioCommittente>' // new_line('a') // &
      '  </FatturaElettronicaHeader>' // new_line('a') // &
      '  <FatturaElettronicaBody>' // new_line('a') // &
      '    <DatiGenerali><DatiGeneraliDocumento><TipoDocumento>' // trim(xml_escape_text(inv%doc_type)) // &
      '</TipoDocumento><Divisa>EUR</Divisa><Data>' // trim(xml_escape_text(inv%date)) // &
      '</Data><Numero>' // trim(xml_escape_text(inv%doc_number)) // '</Numero>' // &
      '</DatiGeneraliDocumento></DatiGenerali>' // new_line('a') // &
      '    <DatiBeniServizi>' // new_line('a')

    do i = 1_i32, inv%num_lines
      write(qty_str, '(F0.2)') inv%lines(i)%quantity
      write(up_str, '(F0.2)') inv%lines(i)%unit_price
      write(line_xml, '("      <DettaglioLinee><NumeroLinea>",I0,"</NumeroLinea><Descrizione>",A,' // &
        '"</Descrizione><Quantita>",A,"</Quantita><PrezzoUnitario>",A,"</PrezzoUnitario><AliquotaIVA>",I0,' // &
        '".00</AliquotaIVA></DettaglioLinee>")') &
        i, trim(xml_escape_text(inv%lines(i)%description)), trim(adjustl(qty_str)), &
        trim(adjustl(up_str)), inv%lines(i)%vat_rate
      buf = trim(buf) // trim(line_xml) // new_line('a')
    end do

    buf = trim(buf) // '      <DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA>'
    if (inv%reverse_charge) then
      buf = trim(buf) // '<Natura>' // trim(xml_escape_text(inv%rc_natura)) // '</Natura>'
    end if
    buf = trim(buf) // '<ImponibileImporto>' // trim(adjustl(net_str)) // &
      '</ImponibileImporto><Imposta>' // trim(adjustl(vat_str)) // &
      '</Imposta></DatiRiepilogo>' // new_line('a') // &
      '    </DatiBeniServizi>' // new_line('a') // &
      '  </FatturaElettronicaBody>' // new_line('a') // &
      '</p:FatturaElettronica>'

    xml_out = trim(buf)
    ok = .true.
  end subroutine generate_fatturapa_xml

  !> Registra un Documento di Trasporto (DDT) con eventuale scarico magazzino CMP.
  subroutine create_ddt_record(st, ddt_num, dt, partner_id, item_id, descr, qty, unit_price, &
                               ddt_out, ok, err_msg)
    type(erp_state_t),  intent(inout) :: st
    character(len=*),   intent(in)    :: ddt_num, dt, partner_id, item_id, descr
    real(wp),           intent(in)    :: qty, unit_price
    type(ddt_record_t), intent(out)   :: ddt_out
    logical,            intent(out)   :: ok
    character(len=*),   intent(out)   :: err_msg
    integer(i32) :: p_idx, i, item_idx
    type(warehouse_item_t) :: updated_item

    ok = .false.
    err_msg = ''
    if (st%num_ddts >= MAX_DDTS) then
      err_msg = 'CPF8104: Capacita massima archivio DDT raggiunta.'
      return
    end if
    p_idx = find_partner_index(st, partner_id)
    if (p_idx == 0_i32) then
      err_msg = 'CPF4041: Destinatario DDT non trovato in anagrafica.'
      return
    end if
    if (qty <= 0.0_wp .or. unit_price < 0.0_wp) then
      err_msg = 'CPF4107: Quantita/prezzo DDT non validi.'
      return
    end if

    item_idx = 0_i32
    if (len_trim(item_id) > 0) then
      do i = 1_i32, st%num_items
        if (trim(st%items(i)%id) == trim(item_id)) then
          item_idx = i
          exit
        end if
      end do
      if (item_idx > 0_i32) then
        call apply_stock_movement_cmp(st%items(item_idx), MOV_SCARICO, qty, 0.0_wp, updated_item, ok, err_msg)
        if (.not. ok) return
        st%items(item_idx) = updated_item
      end if
    end if

    st%num_ddts = st%num_ddts + 1_i32
    write(ddt_out%id, '("ddt-",I0)') st%num_ddts
    ddt_out%ddt_number           = ddt_num
    ddt_out%date                 = dt
    ddt_out%partner_id           = partner_id
    ddt_out%transport_reason     = 'Vendita'
    ddt_out%carrier              = 'Corriere Nazionale'
    ddt_out%packages             = 1_i32
    ddt_out%weight_kg            = 10.0_wp
    ddt_out%converted_invoice_id = ''
    ddt_out%num_lines            = 1_i32
    ddt_out%lines(1)             = ddt_line_t(item_id, descr, qty, unit_price, 22_i32)
    st%ddts(st%num_ddts) = ddt_out
    ok = .true.
  end subroutine create_ddt_record

  !> Converte un DDT in Fattura Differita TD24 aggiornando il riferimento nel DDT.
  subroutine convert_ddt_to_invoice(st, ddt_id, inv_num, dt, inv_out, ok, err_msg)
    type(erp_state_t),      intent(inout) :: st
    character(len=*),       intent(in)    :: ddt_id, inv_num, dt
    type(invoice_record_t), intent(out)   :: inv_out
    logical,                intent(out)   :: ok
    character(len=*),       intent(out)   :: err_msg
    integer(i32) :: i, d_idx, l
    type(invoice_line_t) :: ilines(MAX_DOC_LINES)

    ok = .false.
    err_msg = ''
    d_idx = 0_i32
    do i = 1_i32, st%num_ddts
      if (trim(st%ddts(i)%id) == trim(ddt_id)) then
        d_idx = i
        exit
      end if
    end do
    if (d_idx == 0_i32) then
      err_msg = 'CPF4042: DDT specificato non trovato.'
      return
    end if
    if (len_trim(st%ddts(d_idx)%converted_invoice_id) > 0) then
      err_msg = 'CPF4092: DDT gia convertito in fattura.'
      return
    end if

    do l = 1_i32, st%ddts(d_idx)%num_lines
      ilines(l) = invoice_line_t(st%ddts(d_idx)%lines(l)%description, &
        st%ddts(d_idx)%lines(l)%quantity, st%ddts(d_idx)%lines(l)%unit_price, &
        st%ddts(d_idx)%lines(l)%vat_rate, '')
    end do

    call create_invoice_with_sdi(st, 'ATTIVA', 'TD24', inv_num, dt, &
      st%ddts(d_idx)%partner_id, ilines, st%ddts(d_idx)%num_lines, .false., '', inv_out, ok, err_msg)
    if (ok) then
      st%ddts(d_idx)%converted_invoice_id = inv_out%id
    end if
  end subroutine convert_ddt_to_invoice

  !> Esegue pseudonimizzazione GDPR Art. 17 conservando i documenti fiscali obbligatori (10 anni).
  subroutine gdpr_pseudonymize_partner(st, partner_id, ok, err_msg)
    type(erp_state_t), intent(inout) :: st
    character(len=*),  intent(in)    :: partner_id
    logical,           intent(out)   :: ok
    character(len=*),  intent(out)   :: err_msg
    integer(i32) :: p_idx

    ok = .false.
    err_msg = ''
    p_idx = find_partner_index(st, partner_id)
    if (p_idx == 0_i32) then
      err_msg = 'CPF4041: Soggetto interessato non trovato per richiesta GDPR Art. 17.'
      return
    end if

    st%partners(p_idx)%ragione_sociale = 'INTERESSATO-PSEUDONIMIZZATO-' // trim(partner_id)
    st%partners(p_idx)%email           = ''
    st%partners(p_idx)%telefono        = ''
    st%partners(p_idx)%pec             = ''
    st%partners(p_idx)%indirizzo       = 'DATO OSCURATO AI SENSI ART. 17 GDPR'
    st%partners(p_idx)%iban            = ''
    st%partners(p_idx)%anonymized_gdpr = .true.

    if (st%num_gdpr_reqs < MAX_GDPR_REQS) then
      st%num_gdpr_reqs = st%num_gdpr_reqs + 1_i32
      write(st%gdpr_reqs(st%num_gdpr_reqs)%id, '("gdpr-",I0)') st%num_gdpr_reqs
      st%gdpr_reqs(st%num_gdpr_reqs)%req_type     = 'ART_17'
      st%gdpr_reqs(st%num_gdpr_reqs)%partner_id   = partner_id
      st%gdpr_reqs(st%num_gdpr_reqs)%created_date = REFERENCE_TODAY
      st%gdpr_reqs(st%num_gdpr_reqs)%status       = 'COMPLETATA'
      st%gdpr_reqs(st%num_gdpr_reqs)%summary      = 'Pseudonimizzazione contatti con conservazione fiscale Art. 2220 C.C.'
    end if
    ok = .true.
  end subroutine gdpr_pseudonymize_partner

  !> Esporta i dati portabili dell'interessato in formato JSON (GDPR Art. 15 e 20).
  subroutine gdpr_export_partner_json(st, partner_id, json_out, ok, err_msg)
    type(erp_state_t),             intent(inout) :: st
    character(len=*),              intent(in)    :: partner_id
    character(len=:), allocatable, intent(out)   :: json_out
    logical,                       intent(out)   :: ok
    character(len=*),              intent(out)   :: err_msg
    integer(i32) :: p_idx
    character(len=2048) :: buf

    ok = .false.
    err_msg = ''
    p_idx = find_partner_index(st, partner_id)
    if (p_idx == 0_i32) then
      err_msg = 'CPF4041: Soggetto interessato non trovato per export GDPR.'
      json_out = ''
      return
    end if

    write(buf, '("{""gdprArticle"":""Art.15/20"",""id"":""",A,""",""ragioneSociale"":""",A,' // &
      '""",""partitaIva"":""",A,""",""sdi"":""",A,""",""pseudonymized"":",L1,"}")') &
      trim(st%partners(p_idx)%id), trim(st%partners(p_idx)%ragione_sociale), &
      trim(st%partners(p_idx)%partita_iva), trim(st%partners(p_idx)%codice_sdi), &
      st%partners(p_idx)%anonymized_gdpr
    json_out = trim(buf)

    if (st%num_gdpr_reqs < MAX_GDPR_REQS) then
      st%num_gdpr_reqs = st%num_gdpr_reqs + 1_i32
      write(st%gdpr_reqs(st%num_gdpr_reqs)%id, '("gdpr-",I0)') st%num_gdpr_reqs
      st%gdpr_reqs(st%num_gdpr_reqs)%req_type     = 'ART_20'
      st%gdpr_reqs(st%num_gdpr_reqs)%partner_id   = partner_id
      st%gdpr_reqs(st%num_gdpr_reqs)%created_date = REFERENCE_TODAY
      st%gdpr_reqs(st%num_gdpr_reqs)%status       = 'COMPLETATA'
      st%gdpr_reqs(st%num_gdpr_reqs)%summary      = 'Esportazione portabilita JSON Art. 20 GDPR'
    end if
    ok = .true.
  end subroutine gdpr_export_partner_json

  !> Generatore binario puro Fortran 2018 compatibile PDF 1.4 (%PDF-1.4) con tabella xref valida.
  subroutine build_pdf14_document(title, subtitle, body_lines, nlines, pdf_bytes, pdf_len)
    character(len=*),              intent(in)  :: title, subtitle
    character(len=*),              intent(in)  :: body_lines(:)
    integer(i32),                  intent(in)  :: nlines
    character(len=:), allocatable, intent(out) :: pdf_bytes
    integer(i32),                  intent(out) :: pdf_len

    character(len=8192) :: stream_txt, doc
    character(len=256) :: line_cmd, xref_line
    integer :: i, y_pos, off(5), startxref_off, s_len
    character(len=1) :: lf

    lf = achar(10)
    stream_txt = 'BT' // lf // '/F1 15 Tf' // lf // '48 790 Td' // lf // &
      '(' // trim(pdf_escape_text(title)) // ') Tj' // lf // &
      '/F1 10 Tf' // lf // '0 -18 Td' // lf // &
      '(' // trim(pdf_escape_text(subtitle)) // ') Tj' // lf // &
      '0 -24 Td' // lf

    y_pos = 740
    do i = 1, min(int(nlines), 35)
      line_cmd = '(' // trim(pdf_escape_text(body_lines(i))) // ') Tj 0 -15 Td' // lf
      stream_txt = trim(stream_txt) // trim(line_cmd)
      y_pos = y_pos - 15
      if (y_pos < 60) exit
    end do
    stream_txt = trim(stream_txt) // 'ET' // lf
    s_len = len_trim(stream_txt)

    doc = '%PDF-1.4' // lf // '%ACG-FORTRAN-MONO' // lf
    off(1) = len_trim(doc)
    doc = trim(doc) // '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj' // lf
    off(2) = len_trim(doc)
    doc = trim(doc) // '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj' // lf
    off(3) = len_trim(doc)
    doc = trim(doc) // '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' // &
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj' // lf
    off(4) = len_trim(doc)
    doc = trim(doc) // '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj' // lf
    off(5) = len_trim(doc)

    write(line_cmd, '(I0)') s_len
    doc = trim(doc) // '5 0 obj << /Length ' // trim(line_cmd) // ' >> stream' // lf // &
      trim(stream_txt) // 'endstream endobj' // lf
    startxref_off = len_trim(doc)

    doc = trim(doc) // 'xref' // lf // '0 6' // lf // '0000000000 65535 f ' // lf
    do i = 1, 5
      write(xref_line, '(I10.10," 00000 n ")') off(i)
      doc = trim(doc) // trim(xref_line) // lf
    end do
    write(line_cmd, '(I0)') startxref_off
    doc = trim(doc) // 'trailer << /Size 6 /Root 1 0 R >>' // lf // 'startxref' // lf // &
      trim(line_cmd) // lf // '%%EOF' // lf

    pdf_len = int(len_trim(doc), kind=i32)
    pdf_bytes = doc(1:pdf_len)
  end subroutine build_pdf14_document

  !> Costruisce un documento PDF 1.4 binario di riepilogo Bilancio CEE.
  subroutine generate_bilancio_pdf_bytes(st, pdf_bytes, pdf_len)
    type(erp_state_t),             intent(in)  :: st
    character(len=:), allocatable, intent(out) :: pdf_bytes
    integer(i32),                  intent(out) :: pdf_len
    type(bilancio_cee_t) :: bil
    type(liquidazione_iva_t) :: iva
    character(len=128) :: lines(8)

    bil = compute_bilancio_cee(st)
    iva = compute_liquidazione_iva(st, '2026-11')

    lines(1) = 'Azienda: ' // trim(st%company%ragione_sociale)
    lines(2) = 'Partita IVA: ' // trim(st%company%partita_iva) // ' - Regime: ' // trim(st%company%regime_contabile)
    lines(3) = 'Totale Attivo SP: ' // trim(format_euro_it(bil%totale_attivo))
    lines(4) = 'Totale Passivo + PN: ' // trim(format_euro_it(bil%totale_passivo_e_netto))
    lines(5) = 'Valore Produzione CE: ' // trim(format_euro_it(bil%valore_produzione))
    lines(6) = 'Costi Produzione CE: ' // trim(format_euro_it(bil%costi_produzione))
    lines(7) = 'Risultato Esercizio: ' // trim(format_euro_it(bil%risultato_esercizio))
    lines(8) = 'Liquidazione IVA 11/2026: ' // trim(format_euro_it(iva%saldo_iva))

    call build_pdf14_document('BILANCIO CEE E LIQUIDAZIONE IVA', &
      'ACG ERP Fortran 2018 Monolith - Documento nativo senza librerie', &
      lines, 8_i32, pdf_bytes, pdf_len)
  end subroutine generate_bilancio_pdf_bytes

end module acg_sdi_ddt_pdf
