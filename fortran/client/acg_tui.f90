!> Interfaccia Terminale 5250 Fortran a fosfori verdi ANSI/VT100.
!> Garantisce massimo 4 opzioni selezionabili contemporaneamente in ogni schermata menu
!> e rende leggibili tutte le viste operative (Bilancio, Prima Nota, Magazzino, Scadenze, NIS2/GDPR).
module acg_tui
  use acg_kinds
  use acg_models
  use acg_compliance
  use acg_engine
  use acg_menu_tree
  implicit none
  public

  character(len=*), parameter :: ANSI_RESET = achar(27) // '[0m'
  character(len=*), parameter :: ANSI_GREEN = achar(27) // '[32m'
  character(len=*), parameter :: ANSI_CYAN  = achar(27) // '[96m'
  character(len=*), parameter :: ANSI_AMBER = achar(27) // '[93m'
  character(len=*), parameter :: ANSI_WHITE = achar(27) // '[97m'
  character(len=*), parameter :: ANSI_RED   = achar(27) // '[91m'
  character(len=*), parameter :: ANSI_BOLD  = achar(27) // '[1m'

contains

  subroutine render_banner(pgm_id, title, state, ws, usr, use_color)
    character(len=*),  intent(in) :: pgm_id, title, ws, usr
    type(erp_state_t), intent(in) :: state
    logical,           intent(in) :: use_color

    if (use_color) write(*, '(A)', advance='no') ANSI_GREEN // ANSI_BOLD
    write(*, '(A)') repeat('=', 84)
    write(*, '(1X,A8,2X,A44,2X,A28)') pgm_id, title, trim(state%system_name)
    if (use_color) write(*, '(A)', advance='no') ANSI_RESET // ANSI_GREEN
    write(*, '(1X,"Ditta: ",A,"  P.IVA: ",A,"  |  PDL: ",A,"  Utente: ",A)') &
      trim(state%company%ragione_sociale), trim(state%company%partita_iva), trim(ws), trim(usr)
    write(*, '(A)') repeat('-', 84)
    if (use_color) write(*, '(A)', advance='no') ANSI_RESET
  end subroutine render_banner

  !> Visualizza la schermata menu attiva (rigorosamente <= 4 voci selezionabili).
  subroutine render_menu_screen(menu_id, state, ws, usr, status_msg, is_error)
    integer(i32),      intent(in) :: menu_id
    type(erp_state_t), intent(in) :: state
    character(len=*),  intent(in) :: ws, usr, status_msg
    logical,           intent(in) :: is_error

    type(menu_node_t)    :: node
    type(bilancio_cee_t) :: bil
    integer(i32)         :: i

    node = get_menu_node(menu_id)
    bil  = compute_bilancio_cee(state)

    call render_banner(node%pgm_id, node%title, state, ws, usr, .true.)
    write(*, '(1X,A,A,A)') ANSI_AMBER, 'Percorso: ' // trim(get_menu_breadcrumb(menu_id)), ANSI_RESET
    write(*, '(1X,A)') 'Selezionare una opzione (1-4) oppure digitare un comando su ===> :'
    write(*, *)

    do i = 1_i32, node%option_count
      write(*, '(3X,A,I1,". ",A46,2X,A,A,A)') &
        ANSI_WHITE, node%options(i)%option_num, node%options(i)%label, &
        ANSI_CYAN, trim(node%options(i)%tag), ANSI_RESET
    end do

    write(*, *)
    write(*, '(1X,A,A,"  Attivo CEE: ",A,"  Utile/Perdita: ",A,"  Scritture: ",I0,A)') &
      ANSI_GREEN, '[ARCHIVI]', trim(format_euro_it(bil%totale_attivo)), &
      trim(format_euro_it(bil%risultato_esercizio)), state%num_entries, ANSI_RESET

    call render_footer_bar(menu_id /= MENU_MAIN, status_msg, is_error)
  end subroutine render_menu_screen

  subroutine render_prima_nota(state, ws, usr, status_msg, is_error)
    type(erp_state_t), intent(in) :: state
    character(len=*),  intent(in) :: ws, usr, status_msg
    logical,           intent(in) :: is_error
    integer(i32) :: i, l, lim

    call render_banner('ACG101R', 'GESTIONE PRIMA NOTA E PARTITA DOPPIA', state, ws, usr, .true.)
    lim = min(state%num_entries, 8_i32)
    do i = 1_i32, lim
      write(*, '(1X,A,"#",I3.3,1X,A10,1X,A14,1X,A,A)') ANSI_CYAN, state%entries(i)%entry_number, &
        format_date_it(state%entries(i)%date), trim(state%entries(i)%document_ref), &
        trim(state%entries(i)%description), ANSI_RESET
      do l = 1_i32, min(state%entries(i)%num_lines, 4_i32)
        write(*, '(5X,A6,1X,A32," D:",F10.2," A:",F10.2)') &
          state%entries(i)%lines(l)%account_code, state%entries(i)%lines(l)%description, &
          state%entries(i)%lines(l)%debit, state%entries(i)%lines(l)%credit
      end do
    end do
    call render_footer_bar(.true., status_msg, is_error)
  end subroutine render_prima_nota

  subroutine render_bilancio_iva(state, ws, usr, status_msg, is_error)
    type(erp_state_t), intent(in) :: state
    character(len=*),  intent(in) :: ws, usr, status_msg
    logical,           intent(in) :: is_error
    type(bilancio_cee_t) :: bil
    type(liquidazione_iva_t) :: iva

    bil = compute_bilancio_cee(state)
    iva = compute_liquidazione_iva(state, '2026-11')

    call render_banner('ACG202R', 'BILANCIO CEE (ART. 2424/2425) E IVA', state, ws, usr, .true.)
    write(*, '(2X,"Totale Attivo Stato Patrimoniale   : ",A)') trim(format_euro_it(bil%totale_attivo))
    write(*, '(2X,"Totale Passivo + Netto + Risultato : ",A)') trim(format_euro_it(bil%totale_passivo_e_netto))
    write(*, '(2X,"Valore della Produzione (CE A)     : ",A)') trim(format_euro_it(bil%valore_produzione))
    write(*, '(2X,"Costi della Produzione (CE B)      : ",A)') trim(format_euro_it(bil%costi_produzione))
    write(*, '(2X,"Risultato Ante Imposte (A - B)     : ",A)') trim(format_euro_it(bil%risultato_esercizio))
    write(*, '(2X,"Quadratura Stato Patrimoniale      : ",L1)') bil%quadratura
    write(*, '(A)') repeat('-', 84)
    write(*, '(2X,"IVA a Debito (Nov 2026)            : ",A)') trim(format_euro_it(iva%iva_debito))
    write(*, '(2X,"IVA a Credito (Nov 2026)           : ",A)') trim(format_euro_it(iva%iva_credito))
    write(*, '(2X,"Saldo Liquidazione IVA             : ",A)') trim(format_euro_it(iva%saldo_iva))
    call render_footer_bar(.true., status_msg, is_error)
  end subroutine render_bilancio_iva

  subroutine render_magazzino(state, ws, usr, status_msg, is_error)
    type(erp_state_t), intent(in) :: state
    character(len=*),  intent(in) :: ws, usr, status_msg
    logical,           intent(in) :: is_error
    integer(i32) :: i

    call render_banner('MAG200R', 'GESTIONE MAGAZZINO E GIACENZE OIC 13', state, ws, usr, .true.)
    write(*, '(1X,A16,1X,A32,1X,A8,1X,A12,1X,A14)') 'SKU', 'Descrizione', 'Qta', 'CMP EUR', 'EAN-13'
    write(*, '(A)') repeat('-', 84)
    do i = 1_i32, min(state%num_items, 12_i32)
      write(*, '(1X,A16,1X,A32,1X,F8.2,1X,F12.2,1X,A14)') &
        state%items(i)%sku, state%items(i)%name, state%items(i)%quantity, &
        state%items(i)%average_cost, state%items(i)%barcode_ean13
    end do
    call render_footer_bar(.true., status_msg, is_error)
  end subroutine render_magazzino

  subroutine render_scadenzario(state, ws, usr, status_msg, is_error)
    type(erp_state_t), intent(in) :: state
    character(len=*),  intent(in) :: ws, usr, status_msg
    logical,           intent(in) :: is_error
    integer(i32) :: i, st_code
    character(len=12) :: st_lbl

    call render_banner('SCA400R', 'SCADENZARIO CLIENTI E FORNITORI', state, ws, usr, .true.)
    do i = 1_i32, min(state%num_schedules, 12_i32)
      st_code = get_schedule_status(state%schedules(i), REFERENCE_TODAY)
      select case (st_code)
      case (SCHED_SALDATA)
        st_lbl = 'SALDATA'
      case (SCHED_SCADUTA)
        st_lbl = 'SCADUTA'
      case (SCHED_IN_SCADENZA)
        st_lbl = 'IN SCADENZA'
      case default
        st_lbl = 'APERTA'
      end select
      write(*, '(1X,A6,1X,A8,1X,A14,1X,A10,1X,A12,1X,A)') &
        state%schedules(i)%id, state%schedules(i)%direction, state%schedules(i)%document_number, &
        format_date_it(state%schedules(i)%due_date), st_lbl, trim(format_euro_it(state%schedules(i)%amount))
    end do
    call render_footer_bar(.true., status_msg, is_error)
  end subroutine render_scadenzario

  subroutine render_help_screen()
    write(*, '(A)') repeat('=', 84)
    write(*, '(1X,A,"F1=AIUTO — MAPPA COMPLETA TASTI FUNZIONE PDL (F1-F12)",A)') ANSI_CYAN, ANSI_RESET
    write(*, '(3X,"F1  = Apri guida            | F2  = Log Audit (WRKLOG)")')
    write(*, '(3X,"F3  = Menu Principale       | F4  = Email SMTP/OAuth2 (WRKMAIL)")')
    write(*, '(3X,"F5  = Aggiorna da Socket    | F6  = Prima Nota (WRKPNT)")')
    write(*, '(3X,"F7  = REST API SKU (WRKREST)| F8  = Magazzino / Barcode (WRKMAG)")')
    write(*, '(3X,"F9  = Sim. Autoricambi      | F10 = Verifica NIS2/GDPR/PQC (NIS2)")')
    write(*, '(3X,"F11 = Bilancio CEE (DSPBIL) | F12 = Sottomenu Precedente / Indietro")')
    write(*, '(A)') repeat('=', 84)
  end subroutine render_help_screen

  subroutine render_footer_bar(in_submenu, status_msg, is_error)
    logical,          intent(in) :: in_submenu, is_error
    character(len=*), intent(in) :: status_msg

    write(*, '(A)') repeat('-', 84)
    if (in_submenu) then
      write(*, '(1X,A,"F1=Aiuto  F2=Audit  F3=Menu  F5=Aggiorna  F9=Ricambi  F10=NIS2  F12=Indietro",A)') &
        ANSI_CYAN, ANSI_RESET
    else
      write(*, '(1X,A,"F1=Aiuto  F2=Audit  F3=PrimaNota  F5=Aggiorna  F8=Magazzino  F9=Ricambi  F10=NIS2",A)') &
        ANSI_CYAN, ANSI_RESET
    end if
    if (len_trim(status_msg) > 0) then
      if (is_error) then
        write(*, '(1X,A,A,A)') ANSI_RED, trim(status_msg), ANSI_RESET
      else
        write(*, '(1X,A,A,A)') ANSI_GREEN, trim(status_msg), ANSI_RESET
      end if
    end if
    write(*, '(1X,A,"===> ",A)', advance='no') ANSI_WHITE, ANSI_RESET
  end subroutine render_footer_bar

end module acg_tui
