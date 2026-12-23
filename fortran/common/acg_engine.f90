!> Motore contabile, di magazzino OIC 13, scadenzario, import CSV streaming
!> (fino a 300 MB con mappatura colonne) e simulazione Azienda Autoricambi in Fortran 2018.
module acg_engine
  use acg_kinds
  use acg_models
  use acg_compliance
  implicit none
  public

  type :: account_balance_t
    type(account_t) :: acc
    real(wp)        :: total_debit = 0.0_wp
    real(wp)        :: total_credit = 0.0_wp
    real(wp)        :: balance = 0.0_wp
  end type account_balance_t

  type :: bilancio_cee_t
    real(wp) :: totale_attivo = 0.0_wp
    real(wp) :: totale_passivo_e_netto = 0.0_wp
    real(wp) :: valore_produzione = 0.0_wp
    real(wp) :: costi_produzione = 0.0_wp
    real(wp) :: risultato_esercizio = 0.0_wp
    logical  :: quadratura = .false.
  end type bilancio_cee_t

  type :: liquidazione_iva_t
    real(wp) :: iva_debito = 0.0_wp
    real(wp) :: iva_credito = 0.0_wp
    real(wp) :: saldo_iva = 0.0_wp
  end type liquidazione_iva_t

contains

  !> Valida le righe di una scrittura contabile garantendo la quadratura Dare == Avere.
  subroutine validate_journal_lines(lines, num_lines, tot_debit, tot_credit, ok, err_msg)
    type(journal_line_t), intent(in)  :: lines(:)
    integer(i32),         intent(in)  :: num_lines
    real(wp),             intent(out) :: tot_debit, tot_credit
    logical,              intent(out) :: ok
    character(len=*),     intent(out) :: err_msg
    integer(i32) :: i

    ok = .false.
    err_msg = ''
    tot_debit = 0.0_wp
    tot_credit = 0.0_wp

    if (num_lines < 2_i32 .or. num_lines > size(lines)) then
      err_msg = 'Una scrittura in Partita Doppia richiede almeno 2 righe valide.'
      return
    end if

    do i = 1_i32, num_lines
      if (len_trim(lines(i)%account_code) == 0) then
        err_msg = 'Ogni riga contabile deve indicare un codice conto.'
        return
      end if
      if (lines(i)%debit < 0.0_wp .or. lines(i)%credit < 0.0_wp) then
        err_msg = 'Gli importi Dare e Avere non possono essere negativi.'
        return
      end if
      if (abs(lines(i)%debit) < 0.005_wp .and. abs(lines(i)%credit) < 0.005_wp) then
        err_msg = 'Ogni riga deve avere un importo positivo in Dare o Avere.'
        return
      end if
      tot_debit  = tot_debit + lines(i)%debit
      tot_credit = tot_credit + lines(i)%credit
    end do

    tot_debit  = round_currency(tot_debit)
    tot_credit = round_currency(tot_credit)
    if (abs(tot_debit - tot_credit) > 0.005_wp) then
      write(err_msg, '("Scrittura sbilanciata: Dare (",F12.2,") diverso da Avere (",F12.2,").")') &
        tot_debit, tot_credit
      return
    end if

    ok = .true.
  end subroutine validate_journal_lines

  !> Calcola i saldi dare/avere di tutti i conti del Piano dei Conti.
  subroutine compute_account_balances(st, balances)
    type(erp_state_t),     intent(in)  :: st
    type(account_balance_t), intent(out) :: balances(:)
    integer(i32) :: i, e, l
    real(wp) :: d, c

    do i = 1_i32, st%num_accounts
      d = 0.0_wp
      c = 0.0_wp
      do e = 1_i32, st%num_entries
        do l = 1_i32, st%entries(e)%num_lines
          if (trim(st%entries(e)%lines(l)%account_code) == trim(st%accounts(i)%code)) then
            d = d + st%entries(e)%lines(l)%debit
            c = c + st%entries(e)%lines(l)%credit
          end if
        end do
      end do
      balances(i)%acc          = st%accounts(i)
      balances(i)%total_debit  = round_currency(d)
      balances(i)%total_credit = round_currency(c)
      select case (st%accounts(i)%section)
      case (SEC_ATTIVO, SEC_COSTI)
        balances(i)%balance = round_currency(balances(i)%total_debit - balances(i)%total_credit)
      case default
        balances(i)%balance = round_currency(balances(i)%total_credit - balances(i)%total_debit)
      end select
    end do
  end subroutine compute_account_balances

  !> Calcola il Bilancio CEE (Stato Patrimoniale, Conto Economico e verifica quadratura).
  function compute_bilancio_cee(st) result(bil)
    type(erp_state_t), intent(in) :: st
    type(bilancio_cee_t) :: bil
    type(account_balance_t) :: bals(MAX_ACCOUNTS)
    real(wp) :: pn_base, passivo_base
    integer(i32) :: i

    call compute_account_balances(st, bals)
    bil%totale_attivo = 0.0_wp
    pn_base = 0.0_wp
    passivo_base = 0.0_wp
    bil%valore_produzione = 0.0_wp
    bil%costi_produzione = 0.0_wp

    do i = 1_i32, st%num_accounts
      select case (bals(i)%acc%section)
      case (SEC_ATTIVO)
        bil%totale_attivo = bil%totale_attivo + bals(i)%balance
      case (SEC_PASSIVO)
        passivo_base = passivo_base + bals(i)%balance
      case (SEC_PATRIMONIO_NETTO)
        pn_base = pn_base + bals(i)%balance
      case (SEC_RICAVI)
        bil%valore_produzione = bil%valore_produzione + bals(i)%balance
      case (SEC_COSTI)
        bil%costi_produzione = bil%costi_produzione + bals(i)%balance
      end select
    end do

    bil%valore_produzione = round_currency(bil%valore_produzione)
    bil%costi_produzione  = round_currency(bil%costi_produzione)
    bil%risultato_esercizio = round_currency(bil%valore_produzione - bil%costi_produzione)
    bil%totale_attivo = round_currency(bil%totale_attivo)
    bil%totale_passivo_e_netto = round_currency(pn_base + passivo_base + bil%risultato_esercizio)
    bil%quadratura = (abs(bil%totale_attivo - bil%totale_passivo_e_netto) < 0.02_wp)
  end function compute_bilancio_cee

  !> Calcola la liquidazione IVA (opzionalmente filtrata per periodo YYYY-MM).
  function compute_liquidazione_iva(st, period_ym) result(liq)
    type(erp_state_t), intent(in) :: st
    character(len=*),  intent(in), optional :: period_ym
    type(liquidazione_iva_t) :: liq
    integer(i32) :: e, l
    logical :: filter_ym

    liq%iva_debito = 0.0_wp
    liq%iva_credito = 0.0_wp
    filter_ym = present(period_ym)
    if (filter_ym) filter_ym = (len_trim(period_ym) >= 7)

    do e = 1_i32, st%num_entries
      if (filter_ym) then
        if (st%entries(e)%date(1:7) /= period_ym(1:7)) cycle
      end if
      do l = 1_i32, st%entries(e)%num_lines
        if (trim(st%entries(e)%lines(l)%account_code) == '2150') then
          liq%iva_debito = liq%iva_debito + (st%entries(e)%lines(l)%credit - st%entries(e)%lines(l)%debit)
        else if (trim(st%entries(e)%lines(l)%account_code) == '1150') then
          liq%iva_credito = liq%iva_credito + (st%entries(e)%lines(l)%debit - st%entries(e)%lines(l)%credit)
        end if
      end do
    end do

    liq%iva_debito  = round_currency(liq%iva_debito)
    liq%iva_credito = round_currency(liq%iva_credito)
    liq%saldo_iva   = round_currency(liq%iva_debito - liq%iva_credito)
  end function compute_liquidazione_iva

  !> Applica un movimento di magazzino calcolando il Costo Medio Ponderato (OIC 13)
  !> e bloccando eventuali giacenze negative in uscita.
  subroutine apply_stock_movement_cmp(item, mov_type, qty, unit_cost, updated, ok, err_msg)
    type(warehouse_item_t), intent(in)  :: item
    integer(i32),           intent(in)  :: mov_type
    real(wp),               intent(in)  :: qty, unit_cost
    type(warehouse_item_t), intent(out) :: updated
    logical,                intent(out) :: ok
    character(len=*),       intent(out) :: err_msg
    real(wp) :: total_qty, new_cmp

    ok = .false.
    err_msg = ''
    updated = item

    if (qty <= 0.0_wp .and. mov_type /= MOV_RETTIFICA) then
      err_msg = 'La quantita del movimento deve essere maggiore di zero.'
      return
    end if

    select case (mov_type)
    case (MOV_CARICO)
      if (unit_cost < 0.0_wp) then
        err_msg = 'Il costo unitario di carico non puo essere negativo.'
        return
      end if
      total_qty = item%quantity + qty
      if (total_qty > 0.0_wp) then
        new_cmp = ((item%quantity * item%average_cost) + (qty * unit_cost)) / total_qty
      else
        new_cmp = unit_cost
      end if
      updated%quantity = round_currency(total_qty)
      updated%average_cost = round_currency(new_cmp)
    case (MOV_SCARICO)
      if (item%quantity < qty) then
        write(err_msg, '("Giacenza insufficiente per ",A,": disponibili ",F10.2,", richiesti ",F10.2)') &
          trim(item%sku), item%quantity, qty
        return
      end if
      updated%quantity = round_currency(item%quantity - qty)
    case (MOV_RETTIFICA)
      if (qty < 0.0_wp) then
        err_msg = 'La giacenza inventariale rettificata non puo essere negativa.'
        return
      end if
      updated%quantity = round_currency(qty)
      if (unit_cost > 0.0_wp) then
        updated%average_cost = round_currency(unit_cost)
      end if
    case default
      err_msg = 'Tipo movimento di magazzino non riconosciuto.'
      return
    end select

    ok = .true.
  end subroutine apply_stock_movement_cmp

  !> Determina lo stato di una scadenza rispetto alla data di riferimento.
  pure function get_schedule_status(item, ref_date) result(status_code)
    type(schedule_item_t), intent(in) :: item
    character(len=*),      intent(in) :: ref_date
    integer(i32) :: status_code
    integer :: y1, m1, d1, y2, m2, d2, ios1, ios2, days_diff

    if (len_trim(item%paid_date) > 0) then
      status_code = SCHED_SALDATA
      return
    end if
    if (trim(item%due_date) < trim(ref_date)) then
      status_code = SCHED_SCADUTA
      return
    end if

    y1 = 0; m1 = 0; d1 = 0
    y2 = 0; m2 = 0; d2 = 0
    ios1 = 1
    ios2 = 1
    if (len_trim(item%due_date) >= 10 .and. len_trim(ref_date) >= 10) then
      read(item%due_date(1:4), *, iostat=ios1) y1
      if (ios1 == 0) read(item%due_date(6:7), *, iostat=ios1) m1
      if (ios1 == 0) read(item%due_date(9:10), *, iostat=ios1) d1
      read(ref_date(1:4), *, iostat=ios2) y2
      if (ios2 == 0) read(ref_date(6:7), *, iostat=ios2) m2
      if (ios2 == 0) read(ref_date(9:10), *, iostat=ios2) d2
    end if
    if (ios1 == 0 .and. ios2 == 0) then
      days_diff = (y1 - y2) * 365 + (m1 - m2) * 30 + (d1 - d2)
      if (days_diff <= 7) then
        status_code = SCHED_IN_SCADENZA
        return
      end if
    end if
    status_code = SCHED_APERTA
  end function get_schedule_status

  !> Registra una nuova scrittura in Partita Doppia nello stato ERP.
  subroutine post_journal_entry(st, dt, caus, doc_ref, descr, pid, lines, nlines, ok, err_msg)
    type(erp_state_t),    intent(inout) :: st
    character(len=*),     intent(in)    :: dt, doc_ref, descr, pid
    integer(i32),         intent(in)    :: caus, nlines
    type(journal_line_t), intent(in)    :: lines(:)
    logical,              intent(out)   :: ok
    character(len=*),     intent(out)   :: err_msg
    real(wp) :: td, tc
    integer(i32) :: i, idx

    call validate_journal_lines(lines, nlines, td, tc, ok, err_msg)
    if (.not. ok) return

    if (st%num_entries >= MAX_ENTRIES) then
      ok = .false.
      err_msg = 'CPF8101: Capacita massima registro Prima Nota raggiunta.'
      return
    end if

    ! Sposta le scritture esistenti per mantenere l'ordine cronologico decrescente
    do i = st%num_entries, 1_i32, -1_i32
      st%entries(i + 1_i32) = st%entries(i)
    end do
    st%num_entries = st%num_entries + 1_i32
    idx = 1_i32

    write(st%entries(idx)%id, '("je-",I0)') st%num_entries
    st%entries(idx)%entry_number = st%num_entries
    st%entries(idx)%date         = dt
    st%entries(idx)%causal       = caus
    st%entries(idx)%document_ref = doc_ref
    st%entries(idx)%description  = descr
    st%entries(idx)%partner_id   = pid
    st%entries(idx)%num_lines    = nlines
    do i = 1_i32, nlines
      st%entries(idx)%lines(i) = lines(i)
    end do
  end subroutine post_journal_entry

  !> Salda atomicamente una scadenza generando la scrittura contabile di incasso/pagamento.
  subroutine settle_schedule_item(st, sched_id, paid_dt, ok, err_msg)
    type(erp_state_t), intent(inout) :: st
    character(len=*),  intent(in)    :: sched_id, paid_dt
    logical,           intent(out)   :: ok
    character(len=*),  intent(out)   :: err_msg
    integer(i32) :: i, target_idx
    character(len=STR_XS) :: bank_code
    type(journal_line_t) :: lines(2)
    character(len=STR_LG) :: descr

    ok = .false.
    err_msg = ''
    target_idx = 0_i32
    do i = 1_i32, st%num_schedules
      if (trim(st%schedules(i)%id) == trim(sched_id)) then
        target_idx = i
        exit
      end if
    end do
    if (target_idx == 0_i32) then
      err_msg = 'CPF4040: Scadenza non trovata.'
      return
    end if
    if (len_trim(st%schedules(target_idx)%paid_date) > 0) then
      err_msg = 'CPF4090: Scadenza gia saldata.'
      return
    end if

    if (trim(st%schedules(target_idx)%payment_method) == 'CONTANTI') then
      bank_code = '1010'
    else
      bank_code = '1020'
    end if

    if (trim(st%schedules(target_idx)%direction) == 'ATTIVA') then
      lines(1) = journal_line_t(bank_code, 'Incasso partita', st%schedules(target_idx)%amount, 0.0_wp)
      lines(2) = journal_line_t('1100', 'Chiusura credito cliente', 0.0_wp, st%schedules(target_idx)%amount)
      descr = 'Incasso partita ' // trim(st%schedules(target_idx)%document_number)
      call post_journal_entry(st, paid_dt, CAUS_INCASSO_CLIENTE, &
        st%schedules(target_idx)%document_number, descr, st%schedules(target_idx)%partner_id, &
        lines, 2_i32, ok, err_msg)
    else
      lines(1) = journal_line_t('2010', 'Chiusura debito fornitore', st%schedules(target_idx)%amount, 0.0_wp)
      lines(2) = journal_line_t(bank_code, 'Pagamento partita', 0.0_wp, st%schedules(target_idx)%amount)
      descr = 'Pagamento partita ' // trim(st%schedules(target_idx)%document_number)
      call post_journal_entry(st, paid_dt, CAUS_PAGAMENTO_FORN, &
        st%schedules(target_idx)%document_number, descr, st%schedules(target_idx)%partner_id, &
        lines, 2_i32, ok, err_msg)
    end if

    if (ok) then
      st%schedules(target_idx)%paid_date = paid_dt
      st%schedules(target_idx)%journal_entry_id = st%entries(1)%id
    end if
  end subroutine settle_schedule_item

  !> Simula l'operativita di un'azienda di autoricambi caricando catalogo OEM/aftermarket.
  subroutine load_autoparts_scenario(st)
    type(erp_state_t), intent(inout) :: st
    integer(i32) :: base

    st%company%ragione_sociale = 'Autoricambi Italia & Logistica Ricambi S.r.l.'
    st%company%codice_ateco    = '45.31.01 - Commercio all ingrosso parti e accessori autoveicoli'
    st%autoparts_loaded        = .true.

    if (st%num_items + 4_i32 <= MAX_ITEMS) then
      base = st%num_items
      st%items(base + 1_i32) = warehouse_item_t('wh-auto-1', 'BRM-09.9772.11', &
        'Disco Freno Baffato Anteriore 312mm (VW/Audi)', 'Impianto Frenante', 'PZ', &
        48.0_wp, 12.0_wp, 54.80_wp, 22_i32, 'Corsia R1 - Scaffale F01', '8020584099773', '1K0615301AA')
      st%items(base + 2_i32) = warehouse_item_t('wh-auto-2', 'BOS-0451103314', &
        'Filtro Olio Motore TDI Common Rail', 'Tagliando & Filtri', 'PZ', &
        120.0_wp, 30.0_wp, 6.90_wp, 22_i32, 'Corsia R2 - Cassetto T08', '3165143133149', '03L115562')
      st%items(base + 3_i32) = warehouse_item_t('wh-auto-3', 'LUK-624331800', &
        'Kit Frizione + Volano Bimassa LuK 240mm', 'Trasmissione', 'CF', &
        9.0_wp, 4.0_wp, 318.00_wp, 22_i32, 'Corsia R4 - Pallet P02', '4005108624338', '03G141015K')
      st%items(base + 4_i32) = warehouse_item_t('wh-auto-4', 'VRT-574040', &
        'Batteria AGM Start&Stop 70Ah 760A', 'Elettrauto', 'PZ', &
        16.0_wp, 6.0_wp, 108.50_wp, 22_i32, 'Corsia R5 - Banco B03', '4016987144497', '000915105CC')
      st%num_items = base + 4_i32
    end if
  end subroutine load_autoparts_scenario

  !> Importatore CSV in streaming riga-per-riga (supporta file fino a 300 MB senza saturare la RAM)
  !> con mappatura personalizzabile delle colonne SKU;NOME;QTA;COSTO.
  subroutine csv_stream_import_items(st, file_path, delim, col_sku, col_name, col_qty, col_cost, &
                                     imported_count, rejected_count, ok, err_msg)
    type(erp_state_t), intent(inout) :: st
    character(len=*),  intent(in)    :: file_path
    character(len=1),  intent(in)    :: delim
    integer,           intent(in)    :: col_sku, col_name, col_qty, col_cost
    integer(i32),      intent(out)   :: imported_count, rejected_count
    logical,           intent(out)   :: ok
    character(len=*),  intent(out)   :: err_msg
    integer :: unit_no, ios, line_no
    character(len=2048) :: line
    character(len=STR_MD) :: cols(16)
    integer :: ncols
    real(wp) :: qty_val, cost_val

    ok = .false.
    err_msg = ''
    imported_count = 0_i32
    rejected_count = 0_i32
    ncols = 0
    qty_val = 0.0_wp
    cost_val = 0.0_wp

    if (index(file_path, '..') > 0) then
      err_msg = 'CPF9110: Percorso file CSV non valido.'
      return
    end if

    open(newunit=unit_no, file=trim(file_path), status='old', action='read', iostat=ios)
    if (ios /= 0) then
      err_msg = 'CPF9112: Impossibile aprire il file CSV specificato.'
      return
    end if

    line_no = 0
    do
      read(unit_no, '(A)', iostat=ios) line
      if (ios /= 0) exit
      line_no = line_no + 1
      if (line_no == 1) cycle  ! Salta intestazione CSV
      if (len_trim(line) == 0) cycle

      call split_csv_line(trim(line), delim, cols, ncols)
      if (col_sku > ncols .or. col_name > ncols .or. col_qty > ncols .or. col_cost > ncols) then
        rejected_count = rejected_count + 1_i32
        cycle
      end if

      read(cols(col_qty), *, iostat=ios) qty_val
      if (ios /= 0) then
        rejected_count = rejected_count + 1_i32
        cycle
      end if
      read(cols(col_cost), *, iostat=ios) cost_val
      if (ios /= 0) then
        rejected_count = rejected_count + 1_i32
        cycle
      end if

      if (st%num_items >= MAX_ITEMS) exit
      st%num_items = st%num_items + 1_i32
      write(st%items(st%num_items)%id, '("wh-csv-",I0)') st%num_items
      st%items(st%num_items)%sku          = trim(sanitize_csv_cell(cols(col_sku)))
      st%items(st%num_items)%name         = trim(sanitize_csv_cell(cols(col_name)))
      st%items(st%num_items)%category     = 'Import CSV'
      st%items(st%num_items)%unit         = 'PZ'
      st%items(st%num_items)%quantity     = round_currency(max(0.0_wp, qty_val))
      st%items(st%num_items)%min_stock    = 5.0_wp
      st%items(st%num_items)%average_cost = round_currency(max(0.0_wp, cost_val))
      st%items(st%num_items)%vat_rate     = 22_i32
      st%items(st%num_items)%location     = 'Area Ricevimento CSV'
      imported_count = imported_count + 1_i32
    end do

    close(unit_no)
    ok = .true.
  end subroutine csv_stream_import_items

  pure subroutine split_csv_line(line, delim, cols, ncols)
    character(len=*), intent(in)  :: line
    character(len=1), intent(in)  :: delim
    character(len=*), intent(out) :: cols(:)
    integer,          intent(out) :: ncols
    integer :: i, start_idx
    ncols = 0
    cols = ''
    start_idx = 1
    do i = 1, len(line)
      if (line(i:i) == delim) then
        ncols = ncols + 1
        if (ncols <= size(cols)) cols(ncols) = adjustl(line(start_idx:i-1))
        start_idx = i + 1
      end if
    end do
    ncols = ncols + 1
    if (ncols <= size(cols)) cols(ncols) = adjustl(line(start_idx:len(line)))
  end subroutine split_csv_line

end module acg_engine
