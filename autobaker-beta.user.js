// ==UserScript==
// @name         AutoBaker Beta
// @namespace    cc-autoplayer-beta
// @version      2.2.5
// @description  Plays Cookie Clicker through normal game actions
// @match        https://orteil.dashnet.org/cookieclicker/*
// @grant        none
// @inject-into  page
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker-beta.user.js
// @downloadURL  https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker-beta.user.js
// ==/UserScript==

(function () {
  'use strict';

  const CFG = {
    bakeryName: 'AutoBaker',
    firstAscend: 440,     // prestige levels before the first ascension
    ascendRatio: 0.2,     // later ascension target as a fraction of current prestige
    market: true, garden: true, grimoire: true, pantheon: true, ascend: true, heaven: true,
    clicking: true, shimmers: true, ticker: true, buying: true, godzamok: true,
    seasons: true, dragon: true, elders: true, lumps: true, oddities: true,
    lumpReserve: 100,        // keep this many lumps after unlocking the minigames
    spendLumps: true,        // use surplus for occasional minigame refills and Sugar frenzy
    huntShiny: true,         // cycle ordinary wrinklers when full until a shiny appears
    clickInterval: 21, buyBuildings: true, buyUpgrades: true, luckyReserve: true,
    wrinklers: true, lateGolden: true, harvestLumps: true, levelBuildings: true,
    sugarFrenzy: true, refillMagic: true, refillGarden: true, refillPantheon: true,
    dragonPet: true, dragonAuras: true, challengeRuns: true, minAscend: 100,
    marketBuy: 0.65, marketSell: 1.2,
  };

  let paused = false, G, ascending = false, leaving = false, bestRate = 0, lateDone = false;
  const has = n => G.Has(n);
  const won = n => G.HasAchiev(n);
  const up = n => G.Upgrades[n];
  const el = id => document.getElementById(id);
  const confirmPrompt = () => { if (G.promptOn) G.ConfirmPrompt(); };
  const inStore = n => G.UpgradesInStore.indexOf(up(n)) !== -1;
  const buyToggle = n => inStore(n) && up(n).getPrice() <= G.cookies && (up(n).buy(1), true);

  // Never spend the Sugar baking reserve on discretionary lump purchases.
  const canSpendLumps = amount => CFG.spendLumps && G.canLumps() && !born() &&
    !G.promptOn && G.lumps - amount >= CFG.lumpReserve;
  function refill(M) {
    if (!canSpendLumps(1) || !G.canRefillLump() || !M.lumpRefill) return false;
    M.lumpRefill.click();
    confirmPrompt();
    return true;
  }

  // Challenge-run restrictions (only in "Born again" runs)
  const born = () => G.ascensionMode === 1;
  const needSpeed = () => !won('Speed baking III');
  const neverRun = () => born() && !needSpeed() && (!won('True Neverclick') || !won('Neverclick') || !won('Hardcore'));
  const hardcore = () => born() && !needSpeed() && !won('Hardcore');

  // ---------- clicking ----------
  function click() {
    if (paused || !CFG.clicking || G.OnAscend || G.AscendTimer > 0) return;
    if (neverRun() && G.cookieClicks >= (won('True Neverclick') ? 15 : 0)) return;
    G.ClickCookie();
  }

  function popThings() {
    if (CFG.shimmers) G.shimmers.slice().forEach(s => {
      // The first natural golden cookie after each page load waits for its last second
      // (and so does every later one until "Fading luck" is earned)
      const natural = s.type === 'golden' && s.spawnLead;
      if (CFG.lateGolden && natural && (!lateDone || !won('Fading luck')) && s.life >= G.fps) return;
      if (natural) lateDone = true;
      s.pop();
    });
    if (CFG.ticker && G.TickerEffect && G.TickerEffect.type === 'fortune') G.tickerL.click();
    else if (CFG.ticker && !won('Tabloid addiction')) G.tickerL.click();
    // Wrinklers: same damage a mouse click does
    const live = G.wrinklers.filter(w => w.phase === 2);
    const shiny = live.find(w => w.type === 1);
    const hunt = CFG.huntShiny && !won('Last Chance to See');
    const wantPop = leaving || (CFG.wrinklers && ((hunt && (shiny || live.length >= G.getWrinklersMax())) ||
      (G.season === 'halloween' && missing(G.halloweenDrops)) ||
      (!won('Moistburster') && live.length >= G.getWrinklersMax())));
    if (wantPop && live.length) {
      const target = (hunt && shiny) || live.find(w => w.type !== 1) || live[0];
      target.hp -= 0.75;
    }
  }

  // ---------- buying: exact marginal value ----------
  const clicksPerSecond = () => 1000 / CFG.clickInterval;

  // Apply a hypothetical purchase, let the game compute production, then undo it.
  // Game.Win is muted so a hypothetical state can never award an achievement.
  function simulate(apply, undo) {
    const win = G.Win, buffs = G.buffs, raw = G.cookiesPsRawHighest;
    G.Win = () => {};
    G.buffs = {};
    try {
      apply();
      G.CalculateGains();
      return G.cookiesPs * (1 - G.cpsSucked) + G.computedMouseCps * (!CFG.clicking || neverRun() ? 0 : clicksPerSecond());
    } finally {
      undo();
      G.buffs = buffs;
      G.CalculateGains();
      G.cookiesPsRawHighest = raw;
      G.Win = win;
    }
  }

  let plan = [], planAt = 0, baseCps = 0, baseIncome = 1;

  function makePlan() {
    const nothing = () => {};
    baseIncome = Math.max(simulate(nothing, nothing), 0.1);
    baseCps = G.unbuffedCps || G.cookiesPs;
    plan = [];
    for (const o of G.ObjectsById) {
      if (!CFG.buyBuildings || o.locked) continue;
      const steps = [1];
      const toTen = 10 - (o.amount % 10), toFifty = 50 - (o.amount % 50);
      if (toTen > 1) steps.push(toTen);
      if (toFifty > toTen) steps.push(toFifty);
      for (const n of steps) {
        const gain = simulate(() => { o.amount += n; }, () => { o.amount -= n; }) - baseIncome;
        plan.push({ obj: o, n, price: o.getSumPrice(n), gain });
      }
    }
    if (CFG.buyUpgrades && !hardcore()) {
      for (const u of G.UpgradesInStore) {
        if (u.pool === 'toggle' || u.pool === 'debug' || u.name === 'Chocolate egg' || u.bought) continue;
        const gain = simulate(() => { u.bought = 1; G.UpgradesOwned++; },
                              () => { u.bought = 0; G.UpgradesOwned--; }) - baseIncome;
        plan.push({ up: u, price: u.getPrice(), gain });
      }
    }
    planAt = Date.now();
  }

  // Bank kept so "Lucky!" cookies pay out in full
  function reserve() {
    if (!CFG.luckyReserve || born() || !has('Get lucky')) return 0;
    return Math.min(42000 * baseCps, G.cookies * 0.9);
  }

  function buy() {
    if (G.buyMode !== 1) G.storeBulkButton(0);
    // Anything trivially cheap is bought at once, no analysis needed
    if (CFG.buyUpgrades && !hardcore()) {
      for (const u of G.UpgradesInStore.slice()) {
        if (u.pool !== 'toggle' && u.pool !== 'debug' && u.name !== 'Chocolate egg' && u.getPrice() < G.cookies * 0.001) u.buy(1);
      }
    }
    if (Date.now() - planAt > (plan.length ? 5000 : 700)) makePlan();

    // Upgrades whose value is not visible in CpS (golden cookies, unlocks)
    for (const i of plan) {
      if (i.up && i.gain <= 0 && i.up.getPrice() <= (G.cookies - reserve()) * 0.5) {
        i.up.buy(1); plan = []; return;
      }
    }

    let best = null, score = Infinity;
    for (const i of plan) {
      if (i.gain <= 0) continue;
      const s2 = i.price / i.gain + Math.max(i.price + reserve() - G.cookies, 0) / baseIncome;
      if (s2 < score) { best = i; score = s2; }
    }
    if (!best) return;
    const price = best.up ? best.up.getPrice() : best.obj.getSumPrice(best.n);
    if (price > G.cookies - reserve() && price > G.cookies * 0.05) return;
    if (price > G.cookies) return;
    if (best.up) best.up.buy(1); else best.obj.buy(best.n);
    plan = []; // values changed, so re-evaluate
  }

  // ---------- Godzamok: sell during click buffs, then rebuy ----------
  function godzamok() {
    const M = mg('Temple');
    if (!M || born() || !G.hasGod || !G.hasGod('ruin') || G.hasBuff('Devastation')) return;
    if (!Object.values(G.buffs).some(b => b.multClick > 1)) return;
    if (G.buyMode !== 1) G.storeBulkButton(0);
    const keep = ['Cursor', 'Farm', 'Bank', 'Temple', 'Wizard tower'];
    const sold = [];
    let budget = G.cookies * 0.9;
    for (const o of G.ObjectsById) {
      if (keep.includes(o.name) || o.amount < 20) continue;
      const n = o.amount - 1;
      const rebuy = o.price * (1 - Math.pow(1.15, -n)) / 0.15;
      if (rebuy > budget) continue;
      budget -= rebuy;
      sold.push([o, n]);
    }
    sold.forEach(([o, n]) => o.sell(n));
    sold.forEach(([o, n]) => o.buy(n));
  }

  // ---------- seasons, santa, dragon, elders ----------
  const missing = list => (list || []).some(n => up(n) && !up(n).unlocked);

  function seasons() {
    if (born() || !has('Season switcher')) return;
    const plan = [
      ['christmas', 'Festive biscuit', () => G.santaLevel < 14 || missing(G.santaDrops) || missing(G.reindeerDrops)],
      ['valentines', 'Lovesick biscuit', () => missing(G.heartDrops)],
      ['easter', 'Bunny biscuit', () => missing(G.easterEggs)],
      ['halloween', 'Ghostly biscuit', () => missing(G.halloweenDrops)],
    ];
    const next = plan.find(p => p[2]());
    if (next && G.season !== next[0]) buyToggle(next[1]);
  }

  function santaAndDragon() {
    if (has('A festive hat') && G.santaLevel < 14 &&
        Math.pow(G.santaLevel + 1, G.santaLevel + 1) < G.cookies * 0.5) {
      G.UpgradeSanta(); G.ToggleSpecialMenu(0);
    }
    if (!has('A crumbly egg')) return;
    // Pet through the game's own special-menu action; do not interrupt an open menu.
    const drops = ['Dragon scale', 'Dragon claw', 'Dragon fang', 'Dragon teddy bear'];
    if (CFG.dragonPet && has('Pet the dragon') && G.dragonLevel >= 8 && !G.specialTab &&
        drops.some(n => up(n) && !up(n).unlocked)) {
      G.specialTab = 'dragon'; G.ToggleSpecialMenu(1);
      G.ClickSpecialPic(); G.ToggleSpecialMenu(0);
    }
    const lv = G.dragonLevels[G.dragonLevel];
    if (G.dragonLevel < G.dragonLevels.length - 1 && lv.cost()) {
      G.UpgradeDragon(); G.ToggleSpecialMenu(0);
    }
    const aura = (name, slot) => {
      const id = Object.keys(G.dragonAuras).map(Number).find(i => G.dragonAuras[i].name === name);
      const cur = slot ? G.dragonAura2 : G.dragonAura;
      const other = slot ? G.dragonAura : G.dragonAura2;
      if (id === undefined || cur === id || other === id || G.dragonLevel < id + 4) return;
      G.SelectDragonAura(slot); G.SetDragonAura(id, slot); confirmPrompt();
    };
    if (CFG.dragonAuras) {
      aura(G.dragonLevel >= 19 ? 'Radiant Appetite' : 'Breath of Milk', 0);
      if (G.dragonLevel >= G.dragonLevels.length - 1) aura('Breath of Milk', 1);
    }
  }

  function elders() {
    if (!won('Elder calm')) buyToggle('Elder Covenant');
    if (has('Elder Covenant')) buyToggle('Revoke Elder Covenant');
    if (!won('Elder slumber')) buyToggle('Elder Pledge');
  }

  // ---------- sugar lumps ----------
  function lumps() {
    if (!G.canLumps()) return;
    const age = Date.now() - G.lumpT;
    if (CFG.harvestLumps && age >= G.lumpRipeAge) G.clickLump();

    const order = [['Wizard tower', 1], ['Temple', 1], ['Farm', 1], ['Bank', 1], ['Farm', 9], ['Cursor', 12]];
    for (const o of G.ObjectsById) order.push([o.name, 10]);
    order.push(['Cursor', 20]);
    for (const o of G.ObjectsById) order.push([o.name, 20]);
    const t = order.find(([n, lv]) => G.Objects[n].level < lv);
    if (CFG.levelBuildings && t && !G.promptOn && G.Objects[t[0]].amount > 0) {
      const cost = G.Objects[t[0]].level + 1;
      // Unlock each minigame first; thereafter preserve the Sugar baking bank.
      const unlock = ['Wizard tower', 'Temple', 'Farm', 'Bank'].includes(t[0]) && G.Objects[t[0]].level === 0;
      if (G.lumps >= cost && (unlock || G.lumps - cost >= CFG.lumpReserve)) {
        G.Objects[t[0]].levelUp(); confirmPrompt();
      }
    }
    if (CFG.sugarFrenzy && canSpendLumps(1) && inStore('Sugar frenzy') && !G.hasBuff('Sugar frenzy') &&
        Object.values(G.buffs).some(b => b.multClick > 1)) {
      up('Sugar frenzy').buy(); // no bypass: let the game charge the lump
      confirmPrompt();
    }
  }

  // ---------- minigames ----------
  const mg = n => G.Objects[n].minigameLoaded && G.Objects[n].level > 0 && G.Objects[n].minigame;

  // Replays the game's seeded roll to see what the next Hand of Fate will do
  function predictFate(M, spell) {
    const fail = M.getFailChance(spell);
    Math.seedrandom(G.seed + '/' + M.spellsCastTotal);
    try {
      const good = Math.random() < 1 - fail;
      if (['valentines', 'fools', 'easter', 'halloween'].includes(G.season)) Math.random();
      Math.random(); Math.random(); // cookie position
      let c;
      if (good) {
        c = ['frenzy', 'multiply cookies'];
        if (!G.hasBuff('Dragonflight')) c.push('click frenzy');
        if (Math.random() < 0.1) c.push('cookie storm', 'cookie storm', 'blab');
        if (G.BuildingsOwned >= 10 && Math.random() < 0.25) c.push('building special');
        if (Math.random() < 0.15) c = ['cookie storm drop'];
        if (Math.random() < 0.0001) c.push('free sugar lump');
      } else {
        c = ['clot', 'ruin cookies'];
        if (Math.random() < 0.1) c.push('cursed finger', 'blood frenzy');
        if (Math.random() < 0.003) c.push('free sugar lump');
        if (Math.random() < 0.1) c = ['blab'];
      }
      return c[Math.floor(Math.random() * c.length)];
    } finally {
      Math.seedrandom();
    }
  }

  function grimoire() {
    const M = mg('Wizard tower');
    if (!M || !CFG.grimoire || G.shimmerTypes.golden.n > 0) return;
    const fate = M.spells['hand of fate'], burn = M.spells["haggler's charm"];
    if (M.magic < M.getSpellCost(fate)) {
      // Refill only during an active click combo, not for routine casting.
      if (CFG.refillMagic && Object.values(G.buffs).some(b => b.multClick > 1 && b.time / G.fps > 5)) refill(M);
      if (M.magic < M.getSpellCost(fate)) return;
    }
    const next = predictFate(M, fate);
    const buffs = Object.values(G.buffs);
    const cpsBuff = buffs.some(b => b.multCpS > 1 && b.time / G.fps > 3);
    const full = M.magic >= M.magicM - 0.5;
    const comboPiece = ['click frenzy', 'building special', 'blood frenzy', 'cursed finger'].includes(next);

    if (next === 'free sugar lump') M.castSpell(fate);
    else if (comboPiece) { if (cpsBuff) M.castSpell(fate); }   // otherwise hold it for a combo
    else if (!full) return;
    else if (next === 'frenzy' || next === 'multiply cookies') M.castSpell(fate);
    else M.castSpell(burn);                                    // skip a bad roll cheaply
  }

  function pantheon() {
    const M = mg('Temple');
    if (!M || !CFG.pantheon) return;
    const want = ['ruin', 'mother', 'labor'];
    for (let slot = 0; slot < 3; slot++) {
      const god = M.gods[want[slot]];
      if (god && M.slot[slot] !== god.id) {
        if (M.swaps < 1) {
          if (CFG.refillPantheon && (G.hasBuff('Click frenzy') || G.hasBuff('Dragonflight'))) refill(M);
          if (M.swaps < 1) return;
        }
        M.dragGod(god); M.hoverSlot(slot); M.dropGod(); M.hoverSlot(-1);
        return;
      }
    }
  }

  function market() {
    const M = mg('Bank');
    if (!M || !CFG.market) return;
    for (const g of M.goodsById) {
      if (!g.active) continue;
      const rest = M.getRestingVal(g.id);
      // g.mode: 1 slow rise, 2 slow fall, 3 fast rise, 4 fast fall
      if (g.val < 5 || (g.val < rest * CFG.marketBuy && g.mode !== 2 && g.mode !== 4)) M.buyGood(g.id, 10000);
      else if (g.stock > 0 && g.val > rest * CFG.marketSell && g.mode !== 1 && g.mode !== 3) M.sellGood(g.id, 10000);
    }
    if (el('bankBrokersBuy') && M.brokers < M.getMaxBrokers() && M.getBrokerPrice() < G.cookies * 0.05) el('bankBrokersBuy').click();
    if (el('bankOfficeUpgrade')) el('bankOfficeUpgrade').click(); // game refuses if requirements unmet
  }

  // child: [parentA, parentB]
  const RECIPES = {
    thumbcorn: ['bakerWheat', 'bakerWheat'], cronerice: ['bakerWheat', 'thumbcorn'],
    bakeberry: ['bakerWheat', 'bakerWheat'], gildmillet: ['cronerice', 'thumbcorn'],
    clover: ['bakerWheat', 'gildmillet'], goldenClover: ['bakerWheat', 'gildmillet'],
    shimmerlily: ['clover', 'gildmillet'], elderwort: ['shimmerlily', 'cronerice'],
    chocoroot: ['bakerWheat', 'brownMold'], whiteChocoroot: ['chocoroot', 'whiteMildew'],
    whiteMildew: ['brownMold', 'brownMold'], whiskerbloom: ['shimmerlily', 'whiteChocoroot'],
    chimerose: ['shimmerlily', 'whiskerbloom'], nursetulip: ['whiskerbloom', 'whiskerbloom'],
    greenRot: ['whiteMildew', 'clover'], keenmoss: ['greenRot', 'brownMold'],
    drowsyfern: ['chocoroot', 'keenmoss'], wardlichen: ['cronerice', 'whiteMildew'],
    queenbeet: ['chocoroot', 'bakeberry'], duketater: ['queenbeet', 'queenbeet'],
    queenbeetLump: ['queenbeet', 'queenbeet'], doughshroom: ['crumbspore', 'crumbspore'],
    glovemorel: ['crumbspore', 'thumbcorn'], cheapcap: ['crumbspore', 'shimmerlily'],
    foolBolete: ['doughshroom', 'greenRot'], wrinklegill: ['crumbspore', 'brownMold'],
    shriekbulb: ['wrinklegill', 'elderwort'], tidygrass: ['bakerWheat', 'whiteChocoroot'],
    everdaisy: ['tidygrass', 'elderwort'], ichorpuff: ['elderwort', 'crumbspore'],
  };

  function garden() {
    const M = mg('Farm');
    if (!M || !CFG.garden) return;
    const known = k => M.plants[k] && M.plants[k].unlocked;
    const target = Object.keys(RECIPES).find(k => !known(k) && RECIPES[k].every(known));
    const allKnown = M.plantsById.every(p => p.unlocked);
    if (allKnown && !won('Seedless to nay')) { M.askConvert(); confirmPrompt(); return; }

    const soil = M.soils.woodchips && M.parent.amount >= M.soils.woodchips.req ? M.soils.woodchips
      : M.parent.amount >= M.soils.fertilizer.req ? M.soils.fertilizer : null;
    if (soil && M.soil !== soil.id && M.nextSoil <= Date.now()) el('gardenSoil-' + soil.id).click();

    const open = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if (M.isTileUnlocked(x, y)) open.push([x, y]);
    const y0 = Math.min(...open.map(t => t[1]));

    const wanted = (x, y) => {
      if (!target) return allKnown ? 'bakerWheat' : null; // no target: leave space for weeds/molds
      const [a, b] = RECIPES[target], r = y - y0;
      if (target === 'queenbeetLump') return (x % 3 === 1 && y % 3 === 1) ? null : a;
      if (target === 'everdaisy') return r % 4 === 0 ? a : r % 4 === 2 ? b : null;
      return r % 2 === 1 || (open.length <= 4 && r === 0) ? (x % 2 ? b : a) : null;
    };

    // A surplus lump can accelerate breeding when both parents are mature and
    // there is room for a mutation. The game enforces the shared refill cooldown.
    if (CFG.refillGarden && target && !M.freeze && open.some(([x, y]) => !M.plot[y][x][0])) {
      const matureKeys = new Set(open.map(([x, y]) => {
        const [id, age] = M.plot[y][x];
        const plant = id && M.plantsById[id - 1];
        return plant && age >= plant.mature ? plant.key : null;
      }));
      if (RECIPES[target].every(key => matureKeys.has(key))) refill(M);
    }

    for (const [x, y] of open) {
      const [id, age] = M.plot[y][x];
      const want = wanted(x, y);
      if (id) {
        const p = M.plantsById[id - 1];
        const mature = age >= p.mature;
        if (!p.unlocked) { if (mature) M.harvest(x, y, 1); }              // new seed!
        else if (p.key === 'meddleweed') { if (!known('brownMold') || !known('crumbspore') ? age > 90 : true) M.harvest(x, y, 1); }
        else if (p.key !== want) M.harvest(x, y, 1);
        else if (age >= 97 || (allKnown && mature)) M.harvest(x, y, 1);
      } else if (want && known(want) && M.canPlant(M.plants[want]) && M.getCost(M.plants[want]) < G.cookies * 0.1) {
        M.useTool(M.plants[want].id, x, y);
      }
    }
  }

  // ---------- one-off achievements ----------
  function oddities() {
    if (!won('Third-party')) G.registerMod('ccautoplayer', { init() {}, save() { return ''; }, load() {} });
    if (!won('Tiny cookie')) G.ClickTinyCookie();
    if (!won('Here you go')) G.Achievements['Here you go'].click();
    if (!won("What's in a name") && !G.promptOn) {
      G.bakeryNamePrompt(); el('bakeryNameInput').value = CFG.bakeryName; confirmPrompt();
    }
    if (!won('God complex')) { const old = G.bakeryName; G.bakeryNameSet('orteil'); G.bakeryNameSet(old); }
    if (!won('Olden days') && !G.onMenu) {
      G.ShowMenu('log');
      const m = el('oldenDays');
      if (m && m.firstElementChild) m.firstElementChild.click();
      G.ShowMenu('log');
    }
    if (!won('Just wrong') && G.Objects.Grandma.amount > 1) G.Objects.Grandma.sell(1);
  }

  // ---------- ascension ----------
  const rateKey = 'autobaker.ascensionRate';
  function loadRate() {
    try {
      const state = JSON.parse(localStorage.getItem(rateKey));
      if (state && state.startDate === G.startDate && state.resets === G.resets &&
          Number.isFinite(state.bestRate) && state.bestRate >= 0) bestRate = state.bestRate;
    } catch (e) { /* Storage can be unavailable or contain invalid data. */ }
  }
  function saveRate() {
    try { localStorage.setItem(rateKey, JSON.stringify({ startDate: G.startDate, resets: G.resets, bestRate })); }
    catch (e) { /* Continue without persistence if storage is unavailable. */ }
  }

  function checkAscend() {
    if (!CFG.ascend || ascending || G.OnAscend || G.AscendTimer > 0) return;
    if (born()) {
      const done = needSpeed() ? false : won('Neverclick') && won('True Neverclick') && won('Hardcore');
      const speedFailed = needSpeed() && Date.now() - G.startDate > 15 * 60e3;
      const speedDone = !needSpeed() && G.cookieClicks > 15 && G.cookiesEarned >= 1e6;
      if (done || speedFailed || speedDone) doAscend();
      return;
    }
    // Ascend once prestige per hour for this run has clearly peaked
    const gain = Math.floor(G.HowMuchPrestige(G.cookiesReset + G.cookiesEarned)) - G.prestige;
    const goal = G.prestige ? Math.max(G.prestige * CFG.ascendRatio, CFG.minAscend) : CFG.firstAscend;
    const rate = gain / ((Date.now() - G.startDate) / 3600e3 + 0.5);
    if (rate > bestRate) { bestRate = rate; saveRate(); }
    const peaked = !G.prestige || rate < bestRate * 0.9 || gain >= G.prestige * 2;
    if (leaving || (gain >= goal && peaked && !Object.keys(G.buffs).length)) doAscend();
  }

  function doAscend() {
    leaving = true; // pop wrinklers first so their cookies count
    if (G.wrinklers.some(w => w.phase === 2)) return;
    leaving = false; bestRate = 0; saveRate(); ascending = true; plan = [];
    buyToggle('Chocolate egg');
    G.Ascend(1);
  }

  const PRIORITY = ['Legacy', 'How to bake your dragon', 'Heavenly cookies', 'Tin of british tea biscuits',
    'Box of macarons', 'Box of brand biscuits', 'Twin gates of transcendence', 'Permanent upgrade slot I',
    'Heavenly luck', 'Lasting fortune', 'Season switcher', 'Starter kit', 'Persistent memory',
    'Sugar baking', 'Unholy bait', 'Sacrilegious corruption', 'Permanent upgrade slot II'];

  function fillSlots() {
    if (G.promptOn) return;
    const used = G.permanentUpgrades;
    const roman = ['I', 'II', 'III', 'IV', 'V'];
    const rank = (a, b) => (b.name.startsWith('Kitten') - a.name.startsWith('Kitten')) || b.basePrice - a.basePrice;
    // Include current assignments in the ranking, even if not purchased this run.
    const candidates = Object.values(G.UpgradesById)
      .filter(u => u && !u.noPerm && (u.pool === '' || u.pool === 'cookie') &&
        ((u.bought && u.unlocked) || used.includes(u.id)))
      .sort(rank);
    for (let i = 0; i < 5; i++) {
      if (!has('Permanent upgrade slot ' + roman[i])) continue;
      const current = G.UpgradesById[used[i]];
      const best = candidates.find(u => !used.includes(u.id) && u.bought && u.unlocked);
      if (!best || (current && rank(best, current) >= 0)) continue;
      G.AssignPermanentSlot(i);
      G.PutUpgradeInPermanentSlot(best.id, i);
      confirmPrompt();
    }
  }

  function heaven() {
    if (!G.OnAscend || G.promptOn) return;
    const list = G.PrestigeUpgrades.filter(u => !u.bought && (!u.showIf || u.showIf()) && u.parents.every(p => p === -1 || p.bought))
      .sort((a, b) => a.getPrice() - b.getPrice());
    const affordable = list.filter(u => u.getPrice() <= G.heavenlyChips);
    const next = affordable.find(u => PRIORITY.includes(u.name)) || affordable[0];
    if (next) { G.PurchaseHeavenlyUpgrade(next.id); if (next.bought) return; }
    fillSlots();
    const challengeLeft = needSpeed() || !won('Neverclick') || !won('True Neverclick') || !won('Hardcore');
    // Challenge runs wait until some progress is banked
    G.nextAscensionMode = CFG.challengeRuns && challengeLeft && G.resets >= 3 && G.resets % 2 === 1 ? 1 : 0;
    G.Reincarnate(1);
    ascending = false;
  }

  // ---------- start ----------
  const safe = fn => () => {
    if (paused) return;
    try { fn(); } catch (e) { console.warn('[autoplayer]', fn.name, e); }
  };
  const world = fn => { const w = safe(fn); return () => { if (!G.OnAscend && G.AscendTimer <= 0) w(); }; };

  // The beta owns its settings; it never changes the stable script's configuration.
  const settingsKey = 'autobaker.beta.settings.v1';
  const defaults = Object.freeze({ ...CFG });
  const fields = [
    { section: 'Basics', title: 'THE BASICS', subtitle: 'Your bakery, your rules', items: [
      ['clicking', 'Cookie clicking', 'Click the big cookie automatically.'],
      ['shimmers', 'Golden cookies & reindeer', 'Pop shimmers as they appear.'],
      ['ticker', 'News ticker', 'Click fortunes and work toward the ticker achievement.'],
      ['buying', 'Auto-buy', 'Buy buildings and upgrades using the income planner.'],
      ['buyBuildings', 'Buy buildings', 'Include buildings in auto-buy.'],
      ['buyUpgrades', 'Buy upgrades', 'Include upgrades in auto-buy.'],
      ['luckyReserve', 'Lucky cookie bank', 'Keep a reserve for Lucky cookies.'],
      ['wrinklers', 'Wrinkler management', 'Pop wrinklers for achievements or drops; still pop before ascension.'],
      ['lateGolden', 'Wait for fading luck', 'Delay natural golden cookies for the Fading luck achievement.'],
      ['clickInterval', 'Click interval (ms)', 'Delay between cookie clicks.', 'number', 20, 1000, 1],
      ['godzamok', 'Godzamok combos', 'Sell and rebuy buildings during click buffs.'],
      ['huntShiny', 'Shiny wrinkler hunt', 'Cycle regular wrinklers when full; can cost cookies.'],
      ['oddities', 'One-off achievements', 'Attempt miscellaneous achievements and name the bakery.'],
      ['bakeryName', 'Bakery name', 'Used for the naming achievement.', 'text', 32],
    ]},
    { section: 'Minigames', title: 'THE MINIGAMES', subtitle: 'A little help from your friends', items: [
      ['garden', 'Garden', 'Breed and harvest plants automatically.'],
      ['grimoire', 'Grimoire', 'Cast and predict Hand of Fate.'],
      ['pantheon', 'Pantheon', 'Manage spirit slots.'],
      ['market', 'Stock market', 'Trade goods and upgrade the bank.'],
      ['seasons', 'Seasons', 'Switch seasons to collect missing drops.'],
      ['dragon', 'Santa & dragon', 'Upgrade Santa and the dragon, choose auras and pet it.'],
      ['elders', 'Elder toggles', 'Buy pledges and covenants for achievements.'],
      ['lumps', 'Sugar lumps', 'Harvest ripe lumps and level buildings.'],
      ['spendLumps', 'Surplus lump spending', 'Allow minigame refills and Sugar frenzy above the reserve.'],
      ['harvestLumps', 'Harvest ripe lumps', 'Collect lumps when ripe.'],
      ['levelBuildings', 'Level buildings', 'Spend lumps on building levels.'],
      ['sugarFrenzy', 'Sugar frenzy', 'Spend a surplus lump during click buffs.'],
      ['refillMagic', 'Magic refills', 'Refill magic during a click combo.'],
      ['refillGarden', 'Garden refills', 'Spend surplus lumps to speed up breeding.'],
      ['refillPantheon', 'Pantheon refills', 'Refill swaps during a click combo.'],
      ['dragonPet', 'Pet dragon', 'Pet the dragon for drops.'],
      ['dragonAuras', 'Dragon auras', 'Automatically choose dragon auras; changes cost a building.'],
      ['marketBuy', 'Stock buy ratio', 'Buy below this fraction of resting price; always buy below $5.', 'number', 0, 5, 0.05],
      ['marketSell', 'Stock sell ratio', 'Sell above this fraction of resting price.', 'number', 0, 10, 0.05],
      ['lumpReserve', 'Lump reserve', 'Protected from surplus spending and most building levels.', 'number', 0, 1000000, 1],
    ]},
    { section: 'Ascension', title: 'THE BIG RESET', subtitle: 'Plan your next life', items: [
      ['ascend', 'Automatic ascension', 'Automatically ascend when the run meets its target.'],
      ['heaven', 'Automatic heaven', 'Buy heavenly upgrades, assign slots and reincarnate, even after a manual ascension.'],
      ['challengeRuns', 'Challenge runs', 'Allow Born Again runs for achievements.'],
      ['minAscend', 'Minimum later prestige', 'Minimum new prestige for later ascensions.', 'number', 0, 1000000000, 1],
      ['firstAscend', 'First prestige target', 'New prestige levels needed for the first ascension.', 'number', 1, 1000000000, 1],
      ['ascendRatio', 'Later prestige ratio', 'Fraction of current prestige; later runs also use the minimum later prestige setting.', 'number', 0, 100, 0.01],
    ]},
  ];
  const fieldMap = Object.fromEntries(fields.flatMap(group => group.items.map(item => [item[0], item])));
  function validSetting(key, value) {
    const item = fieldMap[key];
    if (!item) return false;
    if (!item[3]) return typeof value === 'boolean';
    if (item[3] === 'text') return typeof value === 'string' && value.trim().length > 0 && value.length <= item[4];
    return typeof value === 'number' && Number.isFinite(value) && value >= item[4] && value <= item[5] &&
      (item[6] !== 1 || Number.isInteger(value));
  }
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey));
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      for (const [key, value] of Object.entries(saved)) if (validSetting(key, value)) CFG[key] = value;
    } catch (e) { /* Invalid or inaccessible storage: use defaults. */ }
  }
  function saveSettings() {
    try { localStorage.setItem(settingsKey, JSON.stringify(CFG)); return true; }
    catch (e) { return false; }
  }
  function setSetting(key, value) {
    if (!validSetting(key, value)) return false;
    CFG[key] = value;
    if (key === 'ascend' && !value) leaving = false;
    plan = []; planAt = 0; // Re-evaluate prices and income after changing a setting.
    return true;
  }

  function start() {
    if (document.getElementById('ccbot')) {
      const warning = document.createElement('div');
      warning.textContent = 'AutoBaker Beta did not start: another AutoBaker is running. Disable one version in your userscript manager and reload.';
      warning.style.cssText = 'position:fixed;z-index:2147483647;top:10px;left:10px;right:10px;padding:12px;background:#a02868;color:white;font:14px sans-serif';
      document.body.appendChild(warning);
      return;
    }
    // osu-trainer uses a compact window, four slider rows, four saveable
    // profiles, an expandable More section, and patterned bottom buttons.
    const style = document.createElement('style');
    style.textContent = `
      #ccbot,#ccbot *{box-sizing:border-box}
      #ccbot{position:fixed;z-index:100000002;top:12px;left:12px;width:min(427px,calc(100vw - 16px));
        max-height:calc(100vh - 16px);overflow:auto;background:rgb(38,35,53);color:#e0e0e0;
        font:13px "Segoe UI",system-ui,sans-serif;box-shadow:0 10px 30px #000b;border:1px solid #211b30}
      #ccbot[hidden],#ccbot [hidden]{display:none!important}
      #ccbot button,#ccbot input{font:inherit}
      #ccbot button{cursor:pointer}
      #ccbot button:focus-visible,#ccbot input:focus-visible{outline:2px solid #f372b9;outline-offset:1px}
      #ccbot .ab-title{height:30px;display:flex;align-items:center;gap:7px;padding:0 10px;background:#241b2f;cursor:move;user-select:none;touch-action:none}
      #ccbot .ab-logo{display:grid;place-items:center;width:16px;height:16px;border-radius:50%;background:#f372b9;color:white;font-size:8px;font-weight:bold}
      #ccbot .ab-close{margin-left:auto;border:0;color:#ddd;background:transparent;font-size:18px;padding:0 5px;line-height:1;cursor:pointer}
      #ccbot .ab-cover{position:relative;margin:10px;height:101px;padding:12px 9px;overflow:hidden;
        background:linear-gradient(0deg,#21192cbb,#261c35aa),repeating-conic-gradient(from 30deg at 55% 40%,#9d4776 0 30deg,#675189 30deg 60deg,#8d6279 60deg 90deg)}
      #ccbot .ab-cover:after{content:'🍪';position:absolute;right:28px;top:-23px;opacity:.27;font-size:122px;transform:rotate(-20deg)}
      #ccbot .ab-cover h2{position:absolute;left:9px;bottom:25px;margin:0;color:#fff;font-size:20px;text-shadow:0 1px 4px #000}
      #ccbot .ab-cover p{position:absolute;left:9px;bottom:8px;margin:0;color:#fff;font-weight:600;font-size:12px}
      #ccbot .ab-badge{position:absolute;z-index:1;right:6px;top:7px;border-radius:20px;padding:5px 10px;background:#0009;color:#fff;font-size:10px}
      #ccbot .ab-main{padding:0 10px}
      #ccbot .ab-slider-row{display:grid;grid-template-columns:70px 54px minmax(40px,1fr) 24px;align-items:center;min-height:28px;gap:6px}
      #ccbot .ab-label{color:#a79ae9;font-size:12px;white-space:nowrap}
      #ccbot .ab-number{min-width:0;width:100%;color:#e0e0e0;background:#241826;border:0;text-align:center;padding:3px;font-size:12px}
      #ccbot .ab-slider{appearance:none;width:100%;height:4px;border-radius:5px;background:#21192e;cursor:pointer}
      #ccbot .ab-slider::-webkit-slider-thumb{appearance:none;width:16px;height:16px;border:1px solid #a79ae9;background:#262335;border-radius:50%}
      #ccbot .ab-slider::-moz-range-thumb{width:15px;height:15px;border:1px solid #a79ae9;background:#262335;border-radius:50%}
      #ccbot .ab-lock{border:0;background:transparent;color:#888690;font-size:11px;padding:0;opacity:.65}
      #ccbot .ab-lock[aria-pressed="true"]{opacity:1;color:#fff}
      #ccbot .ab-quick{display:grid;grid-template-columns:1fr 1fr;gap:0 14px;margin:7px 0 9px}
      #ccbot .ab-check{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:27px;color:#a79ae9;font-size:12px}
      #ccbot .ab-check input{appearance:none;flex:none;width:26px;height:13px;margin:0;border:2px solid #f372b9;border-radius:12px;background:transparent;cursor:pointer}
      #ccbot .ab-check input:checked{background:#f372b9;box-shadow:inset -8px 0 #262335}
      #ccbot .ab-profiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:4px 0 7px;text-align:center}
      #ccbot .ab-profile{min-width:0} #ccbot .ab-profile button{width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #ccbot .ab-profile-load{border:0;border-radius:3px;color:white;height:25px;background:repeating-conic-gradient(from 30deg at 30% 50%,#7952b6 0 30deg,#8964ca 30deg 60deg)}
      #ccbot .ab-link{display:block;padding:1px;border:0;background:transparent;color:#665a91;font-size:10px!important}
      #ccbot .ab-link:hover{color:#c9bafa}
      #ccbot .ab-more-button{width:100%;height:20px;padding:0;border:0;background:#241b2f;color:#a79ae9;font-size:10px;text-align:center}
      #ccbot .ab-more{padding:4px 10px 8px} #ccbot .ab-group{color:#e0e0e0;font-size:11px;margin:10px 0 4px;border-bottom:1px solid #ffffff14}
      #ccbot .ab-setting{display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:27px;color:#a79ae9;font-size:12px}
      #ccbot .ab-setting input:not([type=checkbox]){width:105px;flex:none}
      #ccbot .ab-status{padding:3px 10px;min-height:16px;color:#a79ae9;font-size:10px;text-align:center}
      #ccbot .ab-footer{display:flex;gap:6px;padding:5px 10px 10px;background:#211b2e}
      #ccbot .ab-footer button{height:62px;border:0;border-radius:3px;color:#fff;font-size:14px}
      #ccbot .ab-reset{flex:1;background:repeating-conic-gradient(from 30deg at 35% 60%,#36668e 0 30deg,#427ba7 30deg 60deg,#315c80 60deg 90deg)}
      #ccbot .ab-pause{flex:2;background:repeating-conic-gradient(from 30deg at 45% 50%,#ad2b78 0 30deg,#bf3687 30deg 60deg,#94266a 60deg 90deg)}
      #ccbot .ab-sub{display:block;font-size:9px;opacity:.7}
    `;
    document.head.appendChild(style);
    const panel = document.createElement('section');
    // Keep the shared id as a duplicate-instance guard; there is no launcher chip.
    panel.id = 'ccbot';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'AutoBaker Beta settings');
    panel.innerHTML = `<div class="ab-title"><span class="ab-logo">ab</span><span>AutoBaker Beta</span><button type="button" class="ab-close" aria-label="Close settings">×</button></div>
      <div class="ab-cover"><span class="ab-badge">RIGHT SHIFT TO OPEN</span><h2>AutoBaker Beta</h2><p>Your Cookie Clicker trainer</p></div>
      <div class="ab-main"><div class="ab-sliders"></div><div class="ab-quick"></div><div class="ab-profiles"></div></div>
      <button type="button" class="ab-more-button" aria-expanded="false">▶ More!</button>
      <div class="ab-more" hidden></div><div class="ab-status" role="status" aria-live="polite">Settings save automatically.</div>
      <div class="ab-footer"><button type="button" class="ab-reset">Reset</button><button type="button" class="ab-pause"></button></div>`;
    document.body.appendChild(panel);
    const sliders = panel.querySelector('.ab-sliders');
    const quick = panel.querySelector('.ab-quick');
    const more = panel.querySelector('.ab-more');
    const profiles = panel.querySelector('.ab-profiles');
    const status = panel.querySelector('.ab-status');
    const profileKey = 'autobaker.beta.profiles.v1';
    const profileNames = ['Profile 1', 'Profile 2', 'Profile 3', 'Profile 4'];
    let savedProfiles = [];
    const lockKey = 'autobaker.beta.locks.v1';
    const locks = {};
    try {
      const savedLocks = JSON.parse(localStorage.getItem(lockKey));
      for (const key of ['clickInterval', 'firstAscend', 'ascendRatio', 'lumpReserve']) locks[key] = !!(savedLocks && savedLocks[key] === true);
    } catch (e) { /* Unavailable storage leaves all controls unlocked. */ }
    try {
      const data = JSON.parse(localStorage.getItem(profileKey));
      if (Array.isArray(data)) savedProfiles = data.slice(0, 4);
    } catch (e) { /* Profiles are optional. */ }
    const report = text => { status.textContent = text; };
    const storeProfiles = () => {
      try { localStorage.setItem(profileKey, JSON.stringify(savedProfiles)); return true; }
      catch (e) { return false; }
    };
    const applyValue = (key, value, input) => {
      if (!setSetting(key, value)) {
        input.setAttribute('aria-invalid', 'true'); report('Invalid value; check the allowed range.'); return false;
      }
      input.removeAttribute('aria-invalid');
      report(saveSettings() ? 'Saved on this browser.' : 'Storage unavailable; settings last until reload.');
      return true;
    };
    function createInput(item, sliderRange) {
      const [key, label, description, type, min, max, step] = item;
      const input = document.createElement('input'); input.dataset.setting = key;
      input.setAttribute('aria-label', label); input.title = description;
      input.type = type || 'checkbox'; input.className = type ? 'ab-number' : '';
      if (!type) input.checked = CFG[key];
      else if (type === 'text') { input.maxLength = min; input.value = CFG[key]; }
      else { input.min = min; input.max = max; input.step = step; input.value = CFG[key]; }
      input.addEventListener('change', () => {
        const value = !type ? input.checked : type === 'number' ? (input.value.trim() === '' ? NaN : Number(input.value)) : input.value.trim();
        if (applyValue(key, value, input) && sliderRange) sliderRange.value = value;
      });
      return input;
    }
    function renderSettings() {
      sliders.replaceChildren(); quick.replaceChildren(); more.replaceChildren();
      // The ranges are convenient slider ranges; direct entry allows the full validated range.
      for (const [key, sliderMin, sliderMax, shortLabel] of [['clickInterval',20,250,'Click ms'], ['firstAscend',1,10000,'First'], ['ascendRatio',0,3,'Ratio'], ['lumpReserve',0,500,'Lumps']]) {
        const item = fieldMap[key]; const row = document.createElement('div'); row.className = 'ab-slider-row';
        const label = document.createElement('span'); label.className = 'ab-label'; label.textContent = shortLabel; label.title = item[1] + ': ' + item[2];
        const range = document.createElement('input'); range.type = 'range'; range.className = 'ab-slider';
        range.min = sliderMin; range.max = sliderMax; range.step = item[6]; range.value = CFG[key];
        range.setAttribute('aria-label', item[1] + ' slider'); range.title = item[2];
        const number = createInput(item, range);
        range.addEventListener('input', () => { if (applyValue(key, Number(range.value), range)) number.value = range.value; });
        const lock = document.createElement('button'); lock.type = 'button'; lock.className = 'ab-lock';
        lock.textContent = locks[key] ? '🔒' : '🔓'; lock.setAttribute('aria-pressed', String(!!locks[key]));
        lock.setAttribute('aria-label', (locks[key] ? 'Unlock ' : 'Lock ') + item[1]);
        lock.title = 'Protect this value when loading a profile or resetting';
        lock.onclick = () => {
          locks[key] = !locks[key];
          try { localStorage.setItem(lockKey, JSON.stringify(locks)); report('Lock updated.'); }
          catch (e) { report('Lock lasts for this session; storage unavailable.'); }
          renderSettings();
        };
        row.append(label, number, range, lock); sliders.appendChild(row);
      }
      for (const key of ['clicking', 'buying', 'ascend', 'heaven']) {
        const item = fieldMap[key]; const label = document.createElement('label'); label.className = 'ab-check'; label.title = item[2];
        const text = document.createElement('span'); text.textContent = item[1]; label.append(text, createInput(item)); quick.appendChild(label);
      }
      const topKeys = new Set(['clickInterval', 'firstAscend', 'ascendRatio', 'lumpReserve', 'clicking', 'buying', 'ascend', 'heaven']);
      for (const group of fields) {
        const heading = document.createElement('div'); heading.className = 'ab-group'; heading.textContent = group.section; more.appendChild(heading);
        for (const item of group.items) {
          if (topKeys.has(item[0])) continue;
          const label = document.createElement('label'); label.className = item[3] ? 'ab-setting' : 'ab-check'; label.title = item[2];
          const text = document.createElement('span'); text.textContent = item[1]; label.append(text, createInput(item)); more.appendChild(label);
        }
      }
    }
    function renderProfiles() {
      profiles.replaceChildren();
      for (let i = 0; i < 4; i++) {
        const column = document.createElement('div'); column.className = 'ab-profile';
        const entry = savedProfiles[i];
        const title = entry && typeof entry.name === 'string' && entry.name.trim() ? entry.name.slice(0, 20) : profileNames[i];
        const load = document.createElement('button'); load.type = 'button'; load.className = 'ab-profile-load'; load.textContent = title;
        load.title = 'Load ' + title;
        load.onclick = () => {
          if (!entry || !entry.settings || typeof entry.settings !== 'object') { report('Save this profile first.'); return; }
          for (const [key, value] of Object.entries(entry.settings)) if (!locks[key] && validSetting(key, value)) setSetting(key, value);
          report(saveSettings() ? 'Loaded ' + title + '.' : 'Profile loaded for this session; storage unavailable.'); renderSettings();
        };
        const save = document.createElement('button'); save.type = 'button'; save.className = 'ab-link'; save.textContent = 'Save'; save.setAttribute('aria-label', 'Save ' + title);
        save.onclick = () => { savedProfiles[i] = { name: title, settings: { ...CFG } }; report(storeProfiles() ? 'Saved ' + title + '.' : 'Profile saved for this session; storage unavailable.'); renderProfiles(); };
        const rename = document.createElement('button'); rename.type = 'button'; rename.className = 'ab-link'; rename.textContent = 'Rename'; rename.setAttribute('aria-label', 'Rename ' + title);
        rename.onclick = () => {
          const name = window.prompt('Profile name (up to 20 characters):', title);
          if (name === null || !name.trim()) return;
          savedProfiles[i] = { ...(savedProfiles[i] || {}), name: name.trim().slice(0, 20) };
          report(storeProfiles() ? 'Profile renamed.' : 'Rename lasts for this session; storage unavailable.'); renderProfiles();
        };
        column.append(load, save, rename); profiles.appendChild(column);
      }
    }
    const renderState = () => { panel.querySelector('.ab-pause').innerHTML = paused ? 'Resume<span class="ab-sub">Alt+A</span>' : 'Pause<span class="ab-sub">Alt+A</span>'; };
    const togglePause = () => { paused = !paused; renderState(); };
    const togglePanel = () => { panel.hidden = !panel.hidden; if (!panel.hidden) { const rect = panel.getBoundingClientRect(); moveTo(rect.left, rect.top); panel.querySelector('.ab-close').focus(); } };
    panel.querySelector('.ab-close').onclick = () => { panel.hidden = true; };
    panel.querySelector('.ab-pause').onclick = togglePause;
    panel.querySelector('.ab-more-button').onclick = e => {
      more.hidden = !more.hidden; e.currentTarget.textContent = more.hidden ? '▶ More!' : '▼ Less!';
      e.currentTarget.setAttribute('aria-expanded', String(!more.hidden));
    };
    panel.querySelector('.ab-reset').onclick = () => {
      for (const [key, value] of Object.entries(defaults)) if (!locks[key]) CFG[key] = value;
      leaving = false; plan = []; planAt = 0;
      report(saveSettings() ? 'Unlocked settings reset.' : 'Reset for this session; storage unavailable.'); renderSettings();
    };
    // Keep the window on screen after dragging or resizing the browser.
    function moveTo(x, y) {
      const rect = panel.getBoundingClientRect();
      panel.style.left = Math.max(0, Math.min(x, Math.max(0, window.innerWidth - rect.width))) + 'px';
      panel.style.top = Math.max(0, Math.min(y, Math.max(0, window.innerHeight - Math.min(rect.height, 30)))) + 'px';
    }
    const titlebar = panel.querySelector('.ab-title'); let drag = null;
    titlebar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const rect = panel.getBoundingClientRect(); drag = { x: e.clientX - rect.left, y: e.clientY - rect.top, id: e.pointerId };
      if (titlebar.setPointerCapture) titlebar.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    titlebar.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) moveTo(e.clientX - drag.x, e.clientY - drag.y); });
    const endDrag = e => { if (drag && e.pointerId === drag.id) drag = null; };
    titlebar.addEventListener('pointerup', endDrag); titlebar.addEventListener('pointercancel', endDrag); titlebar.addEventListener('lostpointercapture', () => { drag = null; });
    window.addEventListener('resize', () => { if (!panel.hidden) { const rect = panel.getBoundingClientRect(); moveTo(rect.left, rect.top); } });
    // Don't let menu interactions trigger Cookie Clicker's global shortcuts/clicks.
    for (const event of ['keydown', 'keyup', 'mousedown', 'mouseup', 'click']) panel.addEventListener(event, e => {
      if (event === 'keydown' && e.key === 'Escape') { e.preventDefault(); panel.hidden = true; }
      e.stopPropagation();
    });
    document.addEventListener('keydown', e => {
      if (e.repeat || e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
      if (e.code === 'ShiftRight' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); togglePanel(); }
      else if (e.altKey && e.code === 'KeyA') { e.preventDefault(); togglePause(); }
    }, true);
    renderSettings(); renderProfiles(); renderState();

    const clickLoop = () => {
      try { click(); } catch (e) { console.warn('[autoplayer] click', e); }
      finally { setTimeout(clickLoop, CFG.clickInterval); }
    };
    setTimeout(clickLoop, CFG.clickInterval);
    setInterval(world(popThings), 200);
    setInterval(world(() => { if (CFG.buying) buy(); }), 250);
    setInterval(world(grimoire), 500);
    setInterval(world(() => { if (CFG.godzamok) godzamok(); }), 500);
    setInterval(world(garden), 3000);
    setInterval(world(market), 5000);
    for (const [key, f] of [['seasons', seasons], ['dragon', santaAndDragon], ['elders', elders],
      ['lumps', lumps], ['pantheon', pantheon], ['oddities', oddities]]) {
      setInterval(world(() => { if (CFG[key]) f(); }), 4000);
    }
    setInterval(world(checkAscend), 10000);
    setInterval(safe(() => { if (CFG.heaven) heaven(); }), 700);
  }

  const wait = setInterval(() => {
    if (window.Game && window.Game.ready && window.Game.T > 30) {
      clearInterval(wait);
      G = window.Game;
      loadSettings();
      loadRate();
      start();
    }
  }, 500);
})();
