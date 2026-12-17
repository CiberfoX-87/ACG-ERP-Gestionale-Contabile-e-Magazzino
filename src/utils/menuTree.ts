/**
 * Struttura gerarchica ad albero dei menu operativi ACG ERP.
 * Ogni schermata di menu espone rigorosamente al massimo 4 voci selezionabili,
 * consentendo di consultare tutte le funzioni tramite sottovoci navigate in profondità.
 */

export type ErpRoute =
  | 'MENU'
  | 'PRIMA_NOTA'
  | 'NUOVA_SCRITTURA'
  | 'PIANO_CONTI'
  | 'BILANCIO_IVA'
  | 'MAGAZZINO'
  | 'MOVIMENTO_MAG'
  | 'FORNITORI'
  | 'SCADENZARIO'
  | 'FATTURE_SDI'
  | 'DDT'
  | 'PERSONALIZZAZIONE'
  | 'IMPORT_CSV'
  | 'LOG_AUDIT'
  | 'EMAIL'
  | 'REST_API'
  | 'SIM_RICAMBI'
  | 'NIS2_GDPR';

export type MenuId =
  | 'MAIN'
  | 'CONTAB'
  | 'CONTAB_PNT'
  | 'MAGAZ'
  | 'MAGAZ_STOCK'
  | 'INTEG'
  | 'SISTEM'
  | 'SISTEM_MAINT';

export type MenuAction =
  | { kind: 'SUBMENU'; targetMenu: MenuId }
  | { kind: 'ROUTE'; targetRoute: ErpRoute }
  | { kind: 'COMMAND'; command: 'BARCODE' | 'REFRESH' | 'RSTLIB' | 'HELP' };

export interface MenuItemDef {
  num: '1' | '2' | '3' | '4';
  label: string;
  cmd: string;
  action: MenuAction;
  adminOnly?: boolean;
}

export interface MenuNodeDef {
  id: MenuId;
  pgmId: string;
  shortLabel: string;
  title: string;
  parentId: MenuId | null;
  items: MenuItemDef[];
}

export const MAX_MENU_OPTIONS_PER_SCREEN = 4;

export const MENU_TREE: Record<MenuId, MenuNodeDef> = {
  MAIN: {
    id: 'MAIN',
    pgmId: 'ACG000M',
    shortLabel: 'Menu Principale',
    title: 'MENU PRINCIPALE CONTABILITÀ E MAGAZZINO',
    parentId: null,
    items: [
      {
        num: '1',
        label: 'Contabilità, Bilancio e Scadenze...',
        cmd: 'GO CONTAB',
        action: { kind: 'SUBMENU', targetMenu: 'CONTAB' },
      },
      {
        num: '2',
        label: 'Magazzino, Partner e Fatture SDI...',
        cmd: 'GO MAGAZ',
        action: { kind: 'SUBMENU', targetMenu: 'MAGAZ' },
      },
      {
        num: '3',
        label: 'Integrazioni, Email e Import CSV...',
        cmd: 'GO INTEG',
        action: { kind: 'SUBMENU', targetMenu: 'INTEG' },
      },
      {
        num: '4',
        label: 'Sistema, Sicurezza NIS2/GDPR e Archivi...',
        cmd: 'GO SISTEM',
        action: { kind: 'SUBMENU', targetMenu: 'SISTEM' },
      },
    ],
  },
  CONTAB: {
    id: 'CONTAB',
    pgmId: 'ACG010M',
    shortLabel: 'Contabilità',
    title: 'SOTTOMENU CONTABILITÀ E FINANZA',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Prima Nota & Nuove Scritture...',
        cmd: 'GO PNT',
        action: { kind: 'SUBMENU', targetMenu: 'CONTAB_PNT' },
      },
      {
        num: '2',
        label: 'Piano dei Conti e Saldi Contabili',
        cmd: 'DSPPDC',
        action: { kind: 'ROUTE', targetRoute: 'PIANO_CONTI' },
      },
      {
        num: '3',
        label: 'Bilancio CEE (Art. 2424/2425) e IVA',
        cmd: 'DSPBIL',
        action: { kind: 'ROUTE', targetRoute: 'BILANCIO_IVA' },
      },
      {
        num: '4',
        label: 'Scadenzario Clienti e Fornitori',
        cmd: 'WRKSCA',
        action: { kind: 'ROUTE', targetRoute: 'SCADENZARIO' },
      },
    ],
  },
  CONTAB_PNT: {
    id: 'CONTAB_PNT',
    pgmId: 'ACG011M',
    shortLabel: 'Prima Nota',
    title: 'SOTTOMENU PRIMA NOTA E PARTITA DOPPIA',
    parentId: 'CONTAB',
    items: [
      {
        num: '1',
        label: 'Gestione Prima Nota e Partita Doppia',
        cmd: 'WRKPNT',
        action: { kind: 'ROUTE', targetRoute: 'PRIMA_NOTA' },
      },
      {
        num: '2',
        label: 'Immissione Rapida Scrittura Contabile',
        cmd: 'ADDJRN',
        action: { kind: 'ROUTE', targetRoute: 'NUOVA_SCRITTURA' },
      },
    ],
  },
  MAGAZ: {
    id: 'MAGAZ',
    pgmId: 'MAG020M',
    shortLabel: 'Magazzino & Fatture',
    title: 'SOTTOMENU MAGAZZINO, PARTNER E FATTURE',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Giacenze, Movimenti & Barcode...',
        cmd: 'GO STOCK',
        action: { kind: 'SUBMENU', targetMenu: 'MAGAZ_STOCK' },
      },
      {
        num: '2',
        label: 'Anagrafica Fornitori e Clienti (SDI)',
        cmd: 'WRKFOR',
        action: { kind: 'ROUTE', targetRoute: 'FORNITORI' },
      },
      {
        num: '3',
        label: 'Fatturazione Elettronica SDI & Reverse Charge',
        cmd: 'WRKSDI',
        action: { kind: 'ROUTE', targetRoute: 'FATTURE_SDI' },
      },
      {
        num: '4',
        label: 'Documenti di Trasporto (DDT) & Stampa PDF',
        cmd: 'WRKDDT',
        action: { kind: 'ROUTE', targetRoute: 'DDT' },
      },
    ],
  },
  MAGAZ_STOCK: {
    id: 'MAGAZ_STOCK',
    pgmId: 'MAG021M',
    shortLabel: 'Scorte & Barcode',
    title: 'SOTTOMENU GESTIONE SCORTE OIC 13 E BARCODE',
    parentId: 'MAGAZ',
    items: [
      {
        num: '1',
        label: 'Gestione Magazzino e Giacenze OIC 13',
        cmd: 'WRKMAG',
        action: { kind: 'ROUTE', targetRoute: 'MAGAZZINO' },
      },
      {
        num: '2',
        label: 'Movimenti Magazzino Carico / Scarico CMP',
        cmd: 'WRKMOV',
        action: { kind: 'ROUTE', targetRoute: 'MOVIMENTO_MAG' },
      },
      {
        num: '3',
        label: 'Scanner Ottico Barcode EAN-13 / SKU',
        cmd: 'BARCODE',
        action: { kind: 'COMMAND', command: 'BARCODE' },
      },
    ],
  },
  INTEG: {
    id: 'INTEG',
    pgmId: 'INT030M',
    shortLabel: 'Integrazioni & CSV',
    title: 'SOTTOMENU INTEGRAZIONI, EMAIL E IMPORT CSV',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Importazione Batch File CSV (fino a 300 MB)',
        cmd: 'CPYFRMIMPF',
        action: { kind: 'ROUTE', targetRoute: 'IMPORT_CSV' },
      },
      {
        num: '2',
        label: 'Comunicazioni Email Aziendali (SMTP / OAuth2)',
        cmd: 'WRKMAIL',
        action: { kind: 'ROUTE', targetRoute: 'EMAIL' },
      },
      {
        num: '3',
        label: 'Integrazione REST API Esterna Prezzi & SKU',
        cmd: 'WRKREST',
        action: { kind: 'ROUTE', targetRoute: 'REST_API' },
      },
      {
        num: '4',
        label: 'Simulazione Azienda Autoricambi Italia & OEM',
        cmd: 'SIMAUTO',
        action: { kind: 'ROUTE', targetRoute: 'SIM_RICAMBI' },
      },
    ],
  },
  SISTEM: {
    id: 'SISTEM',
    pgmId: 'SYS040M',
    shortLabel: 'Sistema & Sicurezza',
    title: 'SOTTOMENU SISTEMA, SICUREZZA NIS2/GDPR E ARCHIVI',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Personalizzazione Ditta, Banche & Admin',
        cmd: 'WRKCFG',
        action: { kind: 'ROUTE', targetRoute: 'PERSONALIZZAZIONE' },
      },
      {
        num: '2',
        label: 'Log Applicativo & Amministratori (SHA3-512)',
        cmd: 'WRKLOG',
        action: { kind: 'ROUTE', targetRoute: 'LOG_AUDIT' },
      },
      {
        num: '3',
        label: 'Conformità NIS2, GDPR & Crittografia PQC',
        cmd: 'NIS2',
        action: { kind: 'ROUTE', targetRoute: 'NIS2_GDPR' },
      },
      {
        num: '4',
        label: 'Manutenzione Archivi & Guida Comandi...',
        cmd: 'GO MAINT',
        action: { kind: 'SUBMENU', targetMenu: 'SISTEM_MAINT' },
      },
    ],
  },
  SISTEM_MAINT: {
    id: 'SISTEM_MAINT',
    pgmId: 'SYS041M',
    shortLabel: 'Manutenzione',
    title: 'SOTTOMENU MANUTENZIONE ARCHIVI E SUPPORTO',
    parentId: 'SISTEM',
    items: [
      {
        num: '1',
        label: 'Sincronizza Archivi dal Server',
        cmd: 'REFRESH',
        action: { kind: 'COMMAND', command: 'REFRESH' },
      },
      {
        num: '2',
        label: 'Ripristina Archivi Server Iniziali (Admin)',
        cmd: 'RSTLIB',
        action: { kind: 'COMMAND', command: 'RSTLIB' },
        adminOnly: true,
      },
      {
        num: '3',
        label: 'Guida Completa Comandi & Tasti Funzione',
        cmd: 'HELP',
        action: { kind: 'COMMAND', command: 'HELP' },
      },
    ],
  },
};

export function getMenuNode(menuId: MenuId): MenuNodeDef {
  return MENU_TREE[menuId] ?? MENU_TREE.MAIN;
}

export function resolveMenuOption(menuId: MenuId, num: string): MenuItemDef | null {
  const node = getMenuNode(menuId);
  return node.items.find((item) => item.num === num.trim()) ?? null;
}

export function resolveSubmenuCommand(rawCmd: string): MenuId | null {
  const cmd = rawCmd.trim().toUpperCase();
  if (cmd === 'GO MAIN' || cmd === 'MAIN' || cmd === 'MENU' || cmd === '0') return 'MAIN';
  if (cmd === 'GO CONTAB' || cmd === 'CONTAB') return 'CONTAB';
  if (cmd === 'GO PNT' || cmd === 'PNT') return 'CONTAB_PNT';
  if (cmd === 'GO MAGAZ' || cmd === 'MAGAZ') return 'MAGAZ';
  if (cmd === 'GO STOCK' || cmd === 'STOCK') return 'MAGAZ_STOCK';
  if (cmd === 'GO INTEG' || cmd === 'INTEG') return 'INTEG';
  if (cmd === 'GO SISTEM' || cmd === 'SISTEM') return 'SISTEM';
  if (cmd === 'GO MAINT' || cmd === 'MAINT') return 'SISTEM_MAINT';
  return null;
}

export function getMenuBreadcrumb(menuId: MenuId): MenuNodeDef[] {
  const trail: MenuNodeDef[] = [];
  let cursor: MenuId | null = menuId;
  const guard = new Set<MenuId>();

  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    const node: MenuNodeDef = MENU_TREE[cursor];
    if (!node) break;
    trail.unshift(node);
    cursor = node.parentId;
  }
  return trail;
}
