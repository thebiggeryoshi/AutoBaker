const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync('autobaker-beta.user.js', 'utf8').replace(
  '  const wait = setInterval(() => {',
  '  globalThis.bot = { CFG, defaults, validSetting, loadSettings, saveSettings, setSetting, click, popThings, checkAscend, market, lumps, setGame: g => G = g, setBestRate: n => bestRate = n };\n  const wait = setInterval(() => {'
);
function setup(saved, game = {}) {
  const data = new Map();
  if (saved !== undefined) data.set('autobaker.beta.settings.v1', saved);
  const localStorage = { getItem: key => data.get(key) || null, setItem: (key, value) => data.set(key, value) };
  const context = { setInterval() {}, document: { getElementById() { return null; } }, window: {}, console, localStorage };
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


test('wrinkler management can be disabled without stopping other automation', () => {
  const w = { phase: 2, type: 0, hp: 10 };
  const g = { ascensionMode: 0, shimmers: [], tickerL: { click() {} }, season: '', wrinklers: [w],
    getWrinklersMax: () => 1, HasAchiev: () => false };
  const { bot } = setup(undefined, g);
  bot.setSetting('wrinklers', false); bot.popThings(); assert.equal(w.hp, 10);
  bot.setSetting('wrinklers', true); bot.popThings(); assert.equal(w.hp, 9.25);
});

test('market thresholds control actual trades', () => {
  let buys = 0, sells = 0;
  const good = { id: 0, active: true, val: 70, mode: 0, stock: 1 };
  const market = { goodsById: [good], getRestingVal: () => 100, buyGood: () => buys++, sellGood: () => sells++ };
  const g = { Objects: { Bank: { minigameLoaded: true, level: 1, minigame: market } } };
  const { bot } = setup(undefined, g);
  // The market function only uses document.getElementById for optional controls.
  bot.setSetting('marketBuy', 0.8); bot.setSetting('marketSell', 1.5);
  bot.market(); assert.equal(buys, 1); assert.equal(sells, 0);
  good.val = 130; bot.market(); assert.equal(sells, 0);
  bot.setSetting('marketSell', 1.2); bot.market(); assert.equal(sells, 1);
});
