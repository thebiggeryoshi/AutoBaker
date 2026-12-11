const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

// Expose internals in the test copy only; the installed userscript exports nothing.
const source = fs.readFileSync('autobaker.user.js', 'utf8').replace(
  '  const wait = setInterval(() => {',
  '  globalThis.bot = { setGame: game => G = game, lumps, popThings, fillSlots, loadRate, saveRate, getRate: () => bestRate, setRate: n => bestRate = n, refill, CFG };\n  const wait = setInterval(() => {'
);
function setup(game) {
  const storage = new Map();
  const context = { setInterval() {}, clearInterval() {}, document: { getElementById() {} },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    console, window: {} };
  vm.runInNewContext(source, context);
  context.bot.setGame(game);
  return context.bot;
}
function game() {
  const names = ['Wizard tower', 'Temple', 'Farm', 'Bank', 'Cursor'];
  const objects = Object.fromEntries(names.map(name => [name, { name, level: 1, amount: 1, levelUp() { this.level++; } }]));
  return { Objects: objects, ObjectsById: Object.values(objects), canLumps: () => true,
    canRefillLump: () => true, lumps: 100, lumpT: Date.now(), lumpRipeAge: 10000,
    lumpMatureAge: 5000, ascensionMode: 0, Has: () => false, HasAchiev: () => false,
    Upgrades: {}, UpgradesInStore: [], buffs: {}, hasBuff: () => false, fps: 30 };
}
test('ripe harvesting, full garden first, then the lump bank', () => {
  const g = game(); let harvested = 0; g.clickLump = () => harvested++;
  const b = setup(g);
  g.Objects.Farm.level = 9; g.Objects.Cursor.level = 0; g.lumps = 100;
  g.lumpT = Date.now() - 6000; b.lumps();
  assert.equal(harvested, 0); assert.equal(g.Objects.Cursor.level, 0); // bank preserved
  g.lumpT = Date.now() - 11000; b.lumps(); assert.equal(harvested, 1);
  g.Objects['Wizard tower'].level = 0; g.lumps = 1; b.lumps();
  assert.equal(g.Objects['Wizard tower'].level, 1);
  g.Objects.Farm.level = 1; g.lumps = 2; b.lumps();
  assert.equal(g.Objects.Farm.level, 2); // Farm ignores the bank until level 9
});
test('refills only spend surplus and never interrupt prompts', () => {
  const g = game(); let clicks = 0; const b = setup(g);
  const m = { lumpRefill: { click: () => clicks++ } };
  assert.equal(b.refill(m), false); g.lumps = 101;
  g.promptOn = true; assert.equal(b.refill(m), false);
  g.promptOn = false; assert.equal(b.refill(m), true); assert.equal(clicks, 1);
});
test('shiny hunting targets shiny and otherwise cycles ordinary full slots', () => {
  const g = game(); const b = setup(g);
  Object.assign(g, { shimmers: [], tickerL: { click() {} }, season: '', getWrinklersMax: () => 2 });
  const ordinary = { phase: 2, type: 0, hp: 10 }, shiny = { phase: 2, type: 1, hp: 10 };
  g.wrinklers = [ordinary, shiny]; b.popThings();
  assert.equal(shiny.hp, 9.25); assert.equal(ordinary.hp, 10);
  g.wrinklers = [ordinary, { phase: 2, type: 0, hp: 10 }]; b.popThings();
  assert.equal(ordinary.hp, 9.25);
});
test('best ascension rate survives reload only for the same run', () => {
  const g = game(); g.startDate = 123; g.resets = 2; const b = setup(g);
  b.setRate(500); b.saveRate(); b.setRate(0); b.loadRate(); assert.equal(b.getRate(), 500);
  g.resets = 3; b.setRate(0); b.loadRate(); assert.equal(b.getRate(), 0);
});
test('permanent slots replace worse assignments with eligible upgrades', () => {
  const g = game(); const old = { id: 0, name: 'Old', basePrice: 10, pool: '', bought: 1, unlocked: 1 };
  const better = { id: 1, name: 'Better', basePrice: 100, pool: '', bought: 1, unlocked: 1 };
  g.UpgradesById = [old, better]; g.permanentUpgrades = [0, -1, -1, -1, -1];
  g.Has = n => n === 'Permanent upgrade slot I';
  g.AssignPermanentSlot = i => { g.promptOn = true; g.slot = i; };
  g.PutUpgradeInPermanentSlot = id => { g.selection = id; };
  g.ConfirmPrompt = () => { g.permanentUpgrades[g.slot] = g.selection; g.promptOn = false; };
  setup(g).fillSlots(); assert.equal(g.permanentUpgrades[0], 1);
});
