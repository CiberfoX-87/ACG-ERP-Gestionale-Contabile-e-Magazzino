!> Albero gerarchico dei menu del terminale PDL Fortran (massimo 4 voci a video).
!> Rispecchia fedelmente la struttura ACG000M -> ACG010M/ACG011M/MAG020M/MAG021M/INT030M/SYS040M/SYS041M.
module acg_menu_tree
  use acg_kinds
  implicit none
  public

  integer(i32), parameter :: MENU_MAIN         = 1_i32
  integer(i32), parameter :: MENU_CONTAB       = 2_i32
  integer(i32), parameter :: MENU_CONTAB_PNT   = 3_i32
  integer(i32), parameter :: MENU_MAGAZ        = 4_i32
  integer(i32), parameter :: MENU_MAGAZ_STOCK  = 5_i32
  integer(i32), parameter :: MENU_INTEG        = 6_i32
  integer(i32), parameter :: MENU_SISTEM       = 7_i32
  integer(i32), parameter :: MENU_SISTEM_MAINT = 8_i32
  integer(i32), parameter :: NUM_MENUS         = 8_i32

  type :: menu_option_t
    integer(i32)          :: option_num = 1_i32
    character(len=STR_SM) :: label = ''
    character(len=STR_XS) :: tag = ''
    integer(i32)          :: target_menu = 0_i32   ! > 0 se apre sottomenu
    character(len=STR_XS) :: action_cmd = ''     ! comando azione se terminale
  end type menu_option_t

  type :: menu_node_t
    integer(i32)          :: id = MENU_MAIN
    character(len=16)     :: pgm_id = 'ACG000M'
    character(len=STR_MD) :: title = ''
    integer(i32)          :: parent_id = 0_i32
    integer(i32)          :: option_count = 0_i32
    type(menu_option_t)   :: options(MAX_MENU_OPTIONS_PER_SCREEN)
  end type menu_node_t

contains

  !> Restituisce il nodo menu richiesto (sempre tra 1 e 4 opzioni selezionabili).
  function get_menu_node(menu_id) result(node)
    integer(i32), intent(in) :: menu_id
    type(menu_node_t) :: node
    integer(i32) :: target_id

    target_id = menu_id
    if (target_id < MENU_MAIN .or. target_id > NUM_MENUS) then
      target_id = MENU_MAIN
    end if

    node%id = target_id
    select case (target_id)
    case (MENU_MAIN)
      node%pgm_id       = 'ACG000M'
      node%title        = 'MENU PRINCIPALE CONTABILITA E MAGAZZINO'
      node%parent_id    = 0_i32
      node%option_count = 4_i32
      node%options(1) = menu_option_t(1_i32, 'Contabilita, Bilancio e Scadenze...', '[GO CONTAB]', MENU_CONTAB, '')
      node%options(2) = menu_option_t(2_i32, 'Magazzino, Partner e Fatture SDI...', '[GO MAGAZ]', MENU_MAGAZ, '')
      node%options(3) = menu_option_t(3_i32, 'Integrazioni, Email e Import CSV...', '[GO INTEG]', MENU_INTEG, '')
      node%options(4) = menu_option_t(4_i32, 'Sistema, Sicurezza NIS2/GDPR e Archivi...', '[GO SISTEM]', MENU_SISTEM, '')

    case (MENU_CONTAB)
      node%pgm_id       = 'ACG010M'
      node%title        = 'SOTTOMENU CONTABILITA E FINANZA'
      node%parent_id    = MENU_MAIN
      node%option_count = 4_i32
      node%options(1) = menu_option_t(1_i32, 'Prima Nota & Nuove Scritture...', '[GO PNT]', MENU_CONTAB_PNT, '')
      node%options(2) = menu_option_t(2_i32, 'Piano dei Conti e Saldi Contabili', '[DSPPDC]', 0_i32, 'DSPPDC')
      node%options(3) = menu_option_t(3_i32, 'Bilancio CEE (Art. 2424/2425) e IVA', '[DSPBIL]', 0_i32, 'DSPBIL')
      node%options(4) = menu_option_t(4_i32, 'Scadenzario Clienti e Fornitori', '[WRKSCA]', 0_i32, 'WRKSCA')

    case (MENU_CONTAB_PNT)
      node%pgm_id       = 'ACG011M'
      node%title        = 'PRIMA NOTA & NUOVE SCRITTURE'
      node%parent_id    = MENU_CONTAB
      node%option_count = 2_i32
      node%options(1) = menu_option_t(1_i32, 'Gestione Prima Nota (Partita Doppia)', '[WRKPNT]', 0_i32, 'WRKPNT')
      node%options(2) = menu_option_t(2_i32, 'Nuova Scrittura Contabile / Fattura', '[ADDJRN]', 0_i32, 'ADDJRN')

    case (MENU_MAGAZ)
      node%pgm_id       = 'MAG020M'
      node%title        = 'SOTTOMENU MAGAZZINO, PARTNER E SDI'
      node%parent_id    = MENU_MAIN
      node%option_count = 4_i32
      node%options(1) = menu_option_t(1_i32, 'Magazzino, Giacenze CMP & Barcode...', '[GO STOCK]', MENU_MAGAZ_STOCK, '')
      node%options(2) = menu_option_t(2_i32, 'Anagrafica Fornitori e Clienti (SDI)', '[WRKFOR]', 0_i32, 'WRKFOR')
      node%options(3) = menu_option_t(3_i32, 'Fatturazione Elettronica SDI XML', '[WRKSDI]', 0_i32, 'WRKSDI')
      node%options(4) = menu_option_t(4_i32, 'Documenti di Trasporto (DDT)', '[WRKDDT]', 0_i32, 'WRKDDT')

    case (MENU_MAGAZ_STOCK)
      node%pgm_id       = 'MAG021M'
      node%title        = 'MAGAZZINO, GIACENZE CMP & BARCODE'
      node%parent_id    = MENU_MAGAZ
      node%option_count = 3_i32
      node%options(1) = menu_option_t(1_i32, 'Articoli e Movimenti Carico/Scarico CMP', '[WRKMAG]', 0_i32, 'WRKMAG')
      node%options(2) = menu_option_t(2_i32, 'Lettura Barcode GS1 EAN-13 / SKU', '[WRKBAR]', 0_i32, 'WRKBAR')
      node%options(3) = menu_option_t(3_i32, 'Simulazione Azienda Autoricambi Italia', '[SIMAUTO]', 0_i32, 'SIMAUTO')

    case (MENU_INTEG)
      node%pgm_id       = 'INT030M'
      node%title        = 'SOTTOMENU INTEGRAZIONI, EMAIL & CSV'
      node%parent_id    = MENU_MAIN
      node%option_count = 3_i32
      node%options(1) = menu_option_t(1_i32, 'Import CSV Streaming (fino a 300 MB)', '[IMPCSV]', 0_i32, 'IMPCSV')
      node%options(2) = menu_option_t(2_i32, 'Comunicazioni Email SMTP / OAuth2', '[WRKMAIL]', 0_i32, 'WRKMAIL')
      node%options(3) = menu_option_t(3_i32, 'REST API Esterna Prezzi & Codici SKU', '[WRKREST]', 0_i32, 'WRKREST')

    case (MENU_SISTEM)
      node%pgm_id       = 'SYS040M'
      node%title        = 'SOTTOMENU SISTEMA, SICUREZZA & ARCHIVI'
      node%parent_id    = MENU_MAIN
      node%option_count = 4_i32
      node%options(1) = menu_option_t(1_i32, 'Registro Audit APP & Amministratori', '[WRKLOG]', 0_i32, 'WRKLOG')
      node%options(2) = menu_option_t(2_i32, 'Conformita NIS2, GDPR & Crittografia PQC', '[NIS2]', 0_i32, 'NIS2')
      node%options(3) = menu_option_t(3_i32, 'Personalizzazione Ditta, Sistema e Banche', '[WRKCFG]', 0_i32, 'WRKCFG')
      node%options(4) = menu_option_t(4_i32, 'Manutenzione Archivi & Sessione PDL...', '[GO MAINT]', MENU_SISTEM_MAINT, '')

    case (MENU_SISTEM_MAINT)
      node%pgm_id       = 'SYS041M'
      node%title        = 'MANUTENZIONE ARCHIVI & SESSIONE PDL'
      node%parent_id    = MENU_SISTEM
      node%option_count = 3_i32
      node%options(1) = menu_option_t(1_i32, 'Sincronizza Archivi da Server Socket', '[REFRESH]', 0_i32, 'REFRESH')
      node%options(2) = menu_option_t(2_i32, 'Ripristina Archivi Iniziali (Admin)', '[RSTLIB]', 0_i32, 'RSTLIB')
      node%options(3) = menu_option_t(3_i32, 'Disconnetti / Torna al Sign-On PDL', '[SIGNON]', 0_i32, 'SIGNON')

    case default
      node%id           = MENU_MAIN
      node%pgm_id       = 'ACG000M'
      node%title        = 'MENU PRINCIPALE CONTABILITA E MAGAZZINO'
      node%parent_id    = 0_i32
      node%option_count = 4_i32
      node%options(1) = menu_option_t(1_i32, 'Contabilita, Bilancio e Scadenze...', '[GO CONTAB]', MENU_CONTAB, '')
      node%options(2) = menu_option_t(2_i32, 'Magazzino, Partner e Fatture SDI...', '[GO MAGAZ]', MENU_MAGAZ, '')
      node%options(3) = menu_option_t(3_i32, 'Integrazioni, Email e Import CSV...', '[GO INTEG]', MENU_INTEG, '')
      node%options(4) = menu_option_t(4_i32, 'Sistema, Sicurezza NIS2/GDPR e Archivi...', '[GO SISTEM]', MENU_SISTEM, '')
    end select
  end function get_menu_node

  !> Risolve un comando testuale GO * in un ID sottomenu (0 se non riconosciuto).
  pure function resolve_submenu_command(raw_cmd) result(menu_id)
    character(len=*), intent(in) :: raw_cmd
    integer(i32) :: menu_id
    character(len=STR_SM) :: cmd
    cmd = to_upper_ascii(raw_cmd)
    select case (trim(cmd))
    case ('GO MAIN', 'MAIN', 'MENU', '0')
      menu_id = MENU_MAIN
    case ('GO CONTAB', 'CONTAB', 'MNUCONT')
      menu_id = MENU_CONTAB
    case ('GO PNT', 'PNT')
      menu_id = MENU_CONTAB_PNT
    case ('GO MAGAZ', 'MAGAZ', 'MNUMAG')
      menu_id = MENU_MAGAZ
    case ('GO STOCK', 'STOCK')
      menu_id = MENU_MAGAZ_STOCK
    case ('GO INTEG', 'INTEG')
      menu_id = MENU_INTEG
    case ('GO SISTEM', 'SISTEM', 'MNUSYS')
      menu_id = MENU_SISTEM
    case ('GO MAINT', 'MAINT')
      menu_id = MENU_SISTEM_MAINT
    case default
      menu_id = 0_i32
    end select
  end function resolve_submenu_command

  !> Costruisce la scia di navigazione (breadcrumb) dal Menu Principale al sottomenu attivo.
  function get_menu_breadcrumb(menu_id) result(trail)
    integer(i32), intent(in) :: menu_id
    character(len=STR_LG) :: trail
    type(menu_node_t) :: n, p
    n = get_menu_node(menu_id)
    if (n%parent_id == 0_i32) then
      trail = 'Menu Principale (' // trim(n%pgm_id) // ')'
    else
      p = get_menu_node(n%parent_id)
      if (p%parent_id == 0_i32) then
        trail = 'Menu Principale > ' // trim(n%title) // ' (' // trim(n%pgm_id) // ')'
      else
        trail = 'Menu Principale > ' // trim(p%title) // ' > ' // &
                trim(n%title) // ' (' // trim(n%pgm_id) // ')'
      end if
    end if
  end function get_menu_breadcrumb

end module acg_menu_tree
