const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync('autobaker-beta.user.js', 'utf8').replace(
  '  const wait = setInterval(() => {',
  '  globalThis.bot = { CFG, defaults, validSetting, loadSettings, saveSettings, setSetting, click, popThings, checkAscend, setGame: g => G = g, setBestRate: n => bestRate = n };\n  const wait = setInterval(() => {'
);
function setup(saved, game = {}) {
  const data = new Map();
  if (saved !== undefined) data.set('autobaker.beta.settings.v1', saved);
  const localStorage = { getItem: key => data.get(key) || null, setItem: (key, value) => data.set(key, value) };
  const context = { setInterval() {}, document: {}, window: {}, console, localStorage };
  vm.runInNewContext(source, context);
  context.bot.setGame(game);
  return { bot: context.bot, data };
}
test('settings persist, validate, and ignore unknown or corrupt values', () => {
  const { bot, data } = setup(JSON.stringify({ clicking: false, firstAscend: 800, lumpReserve: -1, unknown: true, garden: 'false' }));
  bot.loadSettings();
  assert.equal(bot.CFG.clicking, false);
  assert.equal(bot.CFG.firstAscend, 800);
  assert.equal(bot.CFG.lumpReserve, 100);
  assert.equal(bot.CFG.garden, true);
  assert.equal(bot.CFG.unknown, undefined);
  assert.equal(bot.setSetting('firstAscend', NaN), false);
  assert.equal(bot.setSetting('lumpReserve', 2.5), false);
  assert.equal(bot.setSetting('bakeryName', ''), false);
  assert.equal(bot.setSetting('ascendRatio', 0.5), true);
  assert.equal(bot.saveSettings(), true);
  assert.equal(JSON.parse(data.get('autobaker.beta.settings.v1')).ascendRatio, 0.5);
  const other = setup('{'); other.bot.loadSettings(); assert.equal(other.bot.CFG.firstAscend, 440);
});
test('clicking and shimmer switches change behavior independently', () => {
  let clicks = 0, pops = 0, ticker = 0;
  const game = { OnAscend: false, AscendTimer: 0, ascensionMode: 0, ClickCookie: () => clicks++,
    shimmers: [{ type: 'reindeer', pop: () => pops++ }], tickerL: { click: () => ticker++ },
    wrinklers: [], getWrinklersMax: () => 10, HasAchiev: () => false };
  const { bot } = setup(undefined, game);
  bot.setSetting('clicking', false); bot.setSetting('shimmers', false); bot.setSetting('ticker', false);
  bot.click(); bot.popThings(); assert.equal(clicks, 0); assert.equal(pops, 0); assert.equal(ticker, 0);
  bot.setSetting('clicking', true); bot.setSetting('shimmers', true);
  bot.click(); bot.popThings(); assert.equal(clicks, 1); assert.equal(pops, 1); assert.equal(ticker, 0);
});
test('the later prestige ratio controls the actual ascension threshold', () => {
  let ascensions = 0;
  const game = { OnAscend: false, AscendTimer: 0, ascensionMode: 0, prestige: 1000, startDate: Date.now() - 3600000,
    cookiesReset: 0, cookiesEarned: 1, HowMuchPrestige: () => 1300, buffs: {}, resets: 1, wrinklers: [],
    Upgrades: {}, UpgradesInStore: [], Ascend: () => ascensions++ };
  const { bot } = setup(undefined, game);
  bot.setBestRate(10000); bot.setSetting('ascendRatio', 0.5); bot.checkAscend(); assert.equal(ascensions, 0);
  bot.setSetting('ascendRatio', 0.2); bot.checkAscend(); assert.equal(ascensions, 1);
});
