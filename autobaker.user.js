// ==UserScript==
// @name         AutoBaker
// @namespace    cc-autoplayer
// @version      2.2.4
// @description  Plays Cookie Clicker through normal game actions
// @match        https://orteil.dashnet.org/cookieclicker/*
// @grant        none
// @inject-into  page
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker.user.js
// @downloadURL  https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker.user.js
// ==/UserScript==

(function () {
  'use strict';

  const CFG = {
    bakeryName: 'AutoBaker',
    firstAscend: 440,     // prestige levels before the first ascension
    ascendRatio: 1.0,     // later: ascend when the gain >= current prestige * ratio
    market: true, garden: true, grimoire: true, pantheon: true, ascend: true,
    lumpReserve: 100,        // keep this many lumps after unlocking the minigames
    spendLumps: true,        // use surplus for occasional minigame refills and Sugar frenzy
    huntShiny: true,         // cycle ordinary wrinklers when full until a shiny appears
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
    if (paused || G.OnAscend || G.AscendTimer > 0) return;
    if (neverRun() && G.cookieClicks >= (won('True Neverclick') ? 15 : 0)) return;
    G.ClickCookie();
  }

  function popThings() {
    G.shimmers.slice().forEach(s => {
      // The first natural golden cookie after each page load waits for its last second
      // (and so does every later one until "Fading luck" is earned)
      const natural = s.type === 'golden' && s.spawnLead;
      if (natural && (!lateDone || !won('Fading luck')) && s.life >= G.fps) return;
      if (natural) lateDone = true;
      s.pop();
    });
    if (G.TickerEffect && G.TickerEffect.type === 'fortune') G.tickerL.click();
    else if (!won('Tabloid addiction')) G.tickerL.click();
    // Wrinklers: same damage a mouse click does
    const live = G.wrinklers.filter(w => w.phase === 2);
    const shiny = live.find(w => w.type === 1);
    const hunt = CFG.huntShiny && !won('Last Chance to See');
    const wantPop = leaving || (hunt && (shiny || live.length >= G.getWrinklersMax())) ||
      (G.season === 'halloween' && missing(G.halloweenDrops)) ||
      (!won('Moistburster') && live.length >= G.getWrinklersMax());
    if (wantPop && live.length) {
      const target = (hunt && shiny) || live.find(w => w.type !== 1) || live[0];
      target.hp -= 0.75;
    }
  }

  // ---------- buying: exact marginal value ----------
  const CLICKS_PER_SEC = 40;

  // Apply a hypothetical purchase, let the game compute production, then undo it.
  // Game.Win is muted so a hypothetical state can never award an achievement.
  function simulate(apply, undo) {
    const win = G.Win, buffs = G.buffs, raw = G.cookiesPsRawHighest;
    G.Win = () => {};
    G.buffs = {};
    try {
      apply();
      G.CalculateGains();
      return G.cookiesPs * (1 - G.cpsSucked) + G.computedMouseCps * (neverRun() ? 0 : CLICKS_PER_SEC);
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
      if (o.locked) continue;
      const steps = [1];
      const toTen = 10 - (o.amount % 10), toFifty = 50 - (o.amount % 50);
      if (toTen > 1) steps.push(toTen);
      if (toFifty > toTen) steps.push(toFifty);
      for (const n of steps) {
        const gain = simulate(() => { o.amount += n; }, () => { o.amount -= n; }) - baseIncome;
        plan.push({ obj: o, n, price: o.getSumPrice(n), gain });
      }
    }
    if (!hardcore()) {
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
    if (born() || !has('Get lucky')) return 0;
    return Math.min(42000 * baseCps, G.cookies * 0.9);
  }

  function buy() {
    if (G.buyMode !== 1) G.storeBulkButton(0);
    // Anything trivially cheap is bought at once, no analysis needed
    if (!hardcore()) {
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
    if (has('Pet the dragon') && G.dragonLevel >= 8 && !G.specialTab &&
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
    aura(G.dragonLevel >= 19 ? 'Radiant Appetite' : 'Breath of Milk', 0);
    if (G.dragonLevel >= G.dragonLevels.length - 1) aura('Breath of Milk', 1);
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
    if (age >= G.lumpRipeAge) G.clickLump();

    const order = [['Wizard tower', 1], ['Temple', 1], ['Farm', 1], ['Bank', 1], ['Farm', 9], ['Cursor', 12]];
    for (const o of G.ObjectsById) order.push([o.name, 10]);
    order.push(['Cursor', 20]);
    for (const o of G.ObjectsById) order.push([o.name, 20]);
    const t = order.find(([n, lv]) => G.Objects[n].level < lv);
    if (t && !G.promptOn && G.Objects[t[0]].amount > 0) {
      const cost = G.Objects[t[0]].level + 1;
      // Unlock each minigame first; thereafter preserve the Sugar baking bank.
      const unlock = ['Wizard tower', 'Temple', 'Farm', 'Bank'].includes(t[0]) && G.Objects[t[0]].level === 0;
      if (G.lumps >= cost && (unlock || G.lumps - cost >= CFG.lumpReserve)) {
        G.Objects[t[0]].levelUp(); confirmPrompt();
      }
    }
    if (canSpendLumps(1) && inStore('Sugar frenzy') && !G.hasBuff('Sugar frenzy') &&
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
      if (Object.values(G.buffs).some(b => b.multClick > 1 && b.time / G.fps > 5)) refill(M);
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
          if (G.hasBuff('Click frenzy') || G.hasBuff('Dragonflight')) refill(M);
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
      if (g.val < 5 || (g.val < rest * 0.65 && g.mode !== 2 && g.mode !== 4)) M.buyGood(g.id, 10000);
      else if (g.stock > 0 && g.val > rest * 1.2 && g.mode !== 1 && g.mode !== 3) M.sellGood(g.id, 10000);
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
    if (target && !M.freeze && open.some(([x, y]) => !M.plot[y][x][0])) {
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
    const goal = G.prestige ? Math.max(G.prestige * 0.2, 100) : CFG.firstAscend;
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
    G.nextAscensionMode = challengeLeft && G.resets >= 3 && G.resets % 2 === 1 ? 1 : 0;
    G.Reincarnate(1);
    ascending = false;
  }

  // ---------- start ----------
  const safe = fn => () => {
    if (paused) return;
    try { fn(); } catch (e) { console.warn('[autoplayer]', fn.name, e); }
  };
  const world = fn => { const w = safe(fn); return () => { if (!G.OnAscend && G.AscendTimer <= 0) w(); }; };

  function start() {
    if (document.getElementById('ccbot')) {
      console.warn('[AutoBaker] Another AutoBaker is already running; disable one version and reload.');
      return;
    }
    const style = document.createElement('style');
    style.textContent = `
      #ccbot{position:fixed;left:12px;bottom:12px;z-index:100000000;display:flex;align-items:center;gap:8px;
        padding:8px 14px;border:1px solid rgba(255,215,130,.45);border-radius:999px;cursor:pointer;
        background:rgba(28,18,10,.88);color:#ffe9bd;font:600 12px system-ui,sans-serif;
        box-shadow:0 4px 14px rgba(0,0,0,.45);opacity:0;transition:opacity .8s,transform .2s}
      #ccbot.show,#ccbot:hover,#ccbot:focus-visible{opacity:1}
      #ccbot:hover{transform:translateY(-2px)}
      #ccbot i{width:8px;height:8px;border-radius:50%;background:#6fdc6f;box-shadow:0 0 8px #6fdc6f}
      #ccbot.off i{background:#e2685c;box-shadow:none}
      #ccbot small{opacity:.55;font-weight:400}`;
    document.head.appendChild(style);
    const btn = document.createElement('button');
    btn.id = 'ccbot';
    btn.innerHTML = '<i></i><span></span><small>Alt+A</small>';
    let fade;
    const flash = () => {
      btn.classList.add('show');
      clearTimeout(fade);
      fade = setTimeout(() => btn.classList.remove('show'), 4000);
    };
    const render = () => {
      btn.querySelector('span').textContent = paused ? 'Autoplayer paused' : 'Autoplayer on';
      btn.classList.toggle('off', paused);
      flash();
    };
    const toggle = () => { paused = !paused; render(); };
    btn.onclick = () => { toggle(); btn.blur(); };
    document.addEventListener('keydown', e => { if (e.altKey && e.code === 'KeyA') toggle(); });
    document.body.appendChild(btn);
    render();

    setInterval(click, 21);
    setInterval(world(popThings), 200);
    setInterval(world(buy), 250);
    setInterval(world(grimoire), 500);
    setInterval(world(godzamok), 500);
    setInterval(world(garden), 3000);
    setInterval(world(market), 5000);
    for (const f of [seasons, santaAndDragon, elders, lumps, pantheon, oddities]) setInterval(world(f), 4000);
    setInterval(world(checkAscend), 10000);
    setInterval(safe(heaven), 700);
  }

  const wait = setInterval(() => {
    if (window.Game && window.Game.ready && window.Game.T > 30) {
      clearInterval(wait);
      G = window.Game;
      loadRate();
      start();
    }
  }, 500);
})();
