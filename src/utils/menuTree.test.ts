import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_MENU_OPTIONS_PER_SCREEN,
  MENU_TREE,
  MenuId,
  getMenuBreadcrumb,
  getMenuNode,
  resolveMenuOption,
  resolveSubmenuCommand,
} from './menuTree.ts';

test('Every menu node renders between 1 and 4 selectable options with unique sequential numbers', () => {
  const nodes = Object.values(MENU_TREE);
  assert.ok(nodes.length >= 4);

  for (const node of nodes) {
    assert.ok(
      node.items.length >= 1 && node.items.length <= MAX_MENU_OPTIONS_PER_SCREEN,
      `Menu ${node.id} ha ${node.items.length} voci (consentite max ${MAX_MENU_OPTIONS_PER_SCREEN})`
    );
    const nums = node.items.map((item) => item.num);
    assert.deepEqual(nums, node.items.map((_, idx) => String(idx + 1)));
  }
});

test('Menu navigation resolves contextual options 1-4, GO submenu commands, and full breadcrumb trails', () => {
  assert.equal(resolveMenuOption('MAIN', '1')?.action.kind, 'SUBMENU');
  assert.equal(resolveMenuOption('MAIN', '5'), null);

  assert.equal(resolveSubmenuCommand('go contab'), 'CONTAB');
  assert.equal(resolveSubmenuCommand('GO STOCK'), 'MAGAZ_STOCK');
  assert.equal(resolveSubmenuCommand('UNKNOWN'), null);

  const subOpt = resolveMenuOption('CONTAB_PNT', '1');
  assert.deepEqual(subOpt?.action, { kind: 'ROUTE', targetRoute: 'PRIMA_NOTA' });

  const maintOpt = resolveMenuOption('SISTEM_MAINT', '2');
  assert.equal(maintOpt?.adminOnly, true);
  assert.deepEqual(maintOpt?.action, { kind: 'COMMAND', command: 'RSTLIB' });

  const crumbIds = getMenuBreadcrumb('SISTEM_MAINT').map((n) => n.id);
  assert.deepEqual(crumbIds, ['MAIN', 'SISTEM', 'SISTEM_MAINT']);

  for (const id of Object.keys(MENU_TREE) as MenuId[]) {
    const trail = getMenuBreadcrumb(id);
    assert.equal(trail[0].id, 'MAIN');
    assert.equal(getMenuNode(id).id, id);
  }
});
