// ==UserScript==
// @name         AutoBaker
// @namespace    cc-autoplayer
// @version      2.4.0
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
    dualcast: true,          // sell Wizard towers to cast twice in one combo
    seasonSwap: true,        // switch season when that turns the next spell into a combo piece
    huntShiny: true,         // cycle ordinary wrinklers when full until a shiny appears
  };

  let paused = false, G, ascending = false, leaving = false, bestRate = 0, lateDone = false;
  let busy = false, dualUntil = 0, seasonHold = 0;
  // Optional modes, set from the panel (Alt+M). All start off.
  const SWITCHES = [
    ['ascendFarm', 'Farm ascensions (100 / 1,000); slows progress'],
    ['spellFarm', 'Farm spells (999); no combos while farming'],
    ['goldenSwitch', 'Golden switch during big click combos'],
    ['loans', 'Stock market loan during huge click combos'],
  ];
  const SW = {};
  try { Object.assign(SW, JSON.parse(localStorage.getItem('autobaker.switches'))); } catch (e) { /* no storage */ }
  let aligning = 0, auraAt = 0;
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

  const clickCombo = () => Object.entries(G.buffs).some(([n, b]) => b.multClick > 1 && n !== 'Devastation');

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
      // Don't risk a Clot or Ruin in the middle of a click combo
      if (natural && s.wrath && clickCombo()) return;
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
    if (busy || leaving || clickCombo()) return; // spend the combo clicking, then shop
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
    if (busy || !M || born() || !G.hasGod || !G.hasGod('ruin') || G.hasBuff('Devastation')) return;
    if (!Object.entries(G.buffs).some(([n, b]) => n !== 'Devastation' && b.multClick > 1 && b.time / G.fps > 3)) return;
    if (G.buyMode !== 1) G.storeBulkButton(0);
    // Cursors, grandmas, temples and the top buildings are worth more kept
    const sell = ['Farm', 'Mine', 'Factory', 'Bank', 'Shipment', 'Alchemy lab', 'Portal', 'Antimatter condenser'];
    const W = mg('Wizard tower');
    if (W && W.magic < W.getSpellCost(W.spells['hand of fate'])) sell.push('Wizard tower');
    const sold = [];
    let budget = G.cookies * 0.9;
    for (const name of sell) {
      const o = G.Objects[name];
      if (o.amount < 20) continue;
      const n = o.amount - 1;
      const rebuy = o.price * (1 - Math.pow(1.15, -n)) / 0.15;
      if (rebuy > budget) continue;
      budget -= rebuy;
      sold.push([o, n]);
    }
    sold.forEach(([o, n]) => o.sell(n));
    sold.forEach(([o, n]) => o.buy(n));
  }

  // ---------- golden switch and loans ----------
  function boosters() {
    const on = has('Golden switch [off]'); // owning "[off]" means the switch is on
    if (!clickCombo()) {
      if (on) buyToggle('Golden switch [on]'); // turn it back off
      return;
    }
    const secs = Math.max(...Object.values(G.buffs).filter(b => b.multClick > 1).map(b => b.time / G.fps));
    const gain = 0.5 * G.computedMouseCps * CLICKS_PER_SEC * secs; // from +50% CpS
    if (SW.goldenSwitch && !on && !G.shimmerTypes.golden.n && inStore('Golden switch [off]') &&
        gain > 3 * up('Golden switch [off]').getPrice()) buyToggle('Golden switch [off]');
    const M = mg('Bank');
    if (SW.loans && M && M.officeLevel >= 2 && !G.hasBuff('Loan 1') && !G.hasBuff('Loan 1 (interest)')) {
      const cost = 0.75 * G.unbuffedCps * 4 * 3600 + 0.2 * G.cookies;
      if (gain > 2 * cost) M.takeLoan(1);
    }
  }

  // ---------- seasons, santa, dragon, elders ----------
  const missing = list => (list || []).some(n => up(n) && !up(n).unlocked);

  function seasons() {
    if (born() || !has('Season switcher') || Date.now() < seasonHold) return;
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
      if (slot && Date.now() - auraAt < 10 * 60e3) return; // each swap costs a building
      if (slot) auraAt = Date.now();
      G.SelectDragonAura(slot); G.SetDragonAura(id, slot); confirmPrompt();
    };
    aura(G.dragonLevel >= 19 ? 'Radiant Appetite' : 'Breath of Milk', 0);
    if (G.dragonLevel >= G.dragonLevels.length - 1) {
      const drops = { christmas: G.reindeerDrops, easter: G.easterEggs, halloween: G.halloweenDrops, valentines: G.heartDrops }[G.season];
      aura(missing(drops) ? 'Mind Over Matter' : 'Dragonflight', 1);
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
    if (age >= G.lumpRipeAge) G.clickLump();

    const order = [['Wizard tower', 1], ['Temple', 1], ['Farm', 1], ['Bank', 1], ['Farm', 9], ['Cursor', 12]];
    for (const o of G.ObjectsById) order.push([o.name, 10]);
    order.push(['Cursor', 20]);
    for (const o of G.ObjectsById) order.push([o.name, 20]);
    const t = order.find(([n, lv]) => G.Objects[n].level < lv);
    if (t && !G.promptOn && G.Objects[t[0]].amount > 0) {
      const cost = G.Objects[t[0]].level + 1;
      // Unlock each minigame first; thereafter preserve the Sugar baking bank.
      const unlock = (['Wizard tower', 'Temple', 'Bank'].includes(t[0]) && G.Objects[t[0]].level === 0) ||
        (t[0] === 'Farm' && G.Objects.Farm.level < 9); // full garden first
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
  function predictFate(M, spell, season = G.season) {
    const fail = M.getFailChance(spell);
    Math.seedrandom(G.seed + '/' + M.spellsCastTotal);
    try {
      const good = Math.random() < 1 - fail;
      if (['valentines', 'fools', 'easter', 'halloween'].includes(season)) Math.random();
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

  // Is this predicted cookie worth casting on top of what is running now?
  function stacks(next) {
    const live = Object.values(G.buffs).filter(b => b.time / G.fps > 3);
    const cpsMult = live.reduce((m, b) => m * (b.multCpS > 0 ? b.multCpS : 1), 1);
    if (next === 'click frenzy') return cpsMult >= 7 && !G.hasBuff('Click frenzy');
    if (next === 'building special' || next === 'blood frenzy') return cpsMult > 1 || clickCombo();
    return false;
  }
  const PIECES = ['click frenzy', 'building special', 'blood frenzy'];

  // Second cast: shrink max magic until the leftover magic covers another Hand of Fate
  function dualcast(M, fate) {
    const tower = G.Objects['Wizard tower'];
    const lvl = Math.max(tower.level, 1);
    const discount = 1 - 0.1 * G.auraMult('Supreme Intellect');
    let keep = 0;
    for (let n = tower.amount - 1; n >= 1; n--) {
      const max = Math.floor(4 + Math.pow(n, 0.6) + Math.log((n + (lvl - 1) * 10) / 15 + 1) * 15);
      const cost = Math.floor((fate.costMin + max * fate.costPercent) * discount);
      if (cost <= Math.min(max, M.magic)) { keep = n; break; }
    }
    if (!keep) return;
    const n = tower.amount - keep;
    if (tower.price * 1.2 > G.cookies * 0.5) return; // must be able to buy them back
    if (G.buyMode !== 1) G.storeBulkButton(0);
    busy = true;
    tower.sell(n);
    setTimeout(() => { // give the game a moment to lower max magic, as for a human
      try {
        if (!paused && !G.OnAscend) M.castSpell(fate);
        tower.buy(n);
      } finally { busy = false; }
    }, 300);
  }

  function grimoire() {
    const M = mg('Wizard tower');
    if (busy || !M || !CFG.grimoire || G.shimmerTypes.golden.n > 0) return;
    const fate = M.spells['hand of fate'], burn = M.spells["haggler's charm"];
    if (SW.spellFarm && !won('A wizard is you') && !Object.keys(G.buffs).some(n => G.buffs[n].multClick > 1)) {
      if (M.magic >= M.getSpellCost(burn)) M.castSpell(burn);
      return;
    }

    if (Date.now() < dualUntil) {
      dualUntil = 0;
      if (CFG.dualcast && stacks(predictFate(M, fate))) { dualcast(M, fate); return; }
    }
    if (M.magic < M.getSpellCost(fate)) {
      // Refill only during an active click combo, not for routine casting.
      if (Object.values(G.buffs).some(b => b.multClick > 1 && b.time / G.fps > 5)) refill(M);
      if (M.magic < M.getSpellCost(fate)) return;
    }
    const next = predictFate(M, fate);
    const buffed = Object.values(G.buffs).some(b => b.time / G.fps > 3 && (b.multCpS > 1 || b.multClick > 1));
    const full = M.magic >= M.magicM - 0.5;

    if (next === 'free sugar lump') { M.castSpell(fate); return; }
    if (stacks(next)) { M.castSpell(fate); dualUntil = Date.now() + 4000; return; }

    // Seasons add or remove one random roll, giving a second possible result
    if (buffed && CFG.seasonSwap && !born() && has('Season switcher')) {
      const extra = ['valentines', 'fools', 'easter', 'halloween'].includes(G.season);
      const [season, biscuit] = extra ? ['christmas', 'Festive biscuit'] : ['valentines', 'Lovesick biscuit'];
      if (stacks(predictFate(M, fate, season)) && inStore(biscuit) &&
          up(biscuit).getPrice() < G.cookies * 0.05 && buyToggle(biscuit)) {
        seasonHold = Date.now() + 15000;
        return; // cast on the next tick
      }
    }
    if (PIECES.includes(next) || !full) return;          // hold a good roll for a combo
    if (next === 'frenzy' || next === 'multiply cookies') M.castSpell(fate);
    else M.castSpell(burn);                              // skip a poor roll cheaply
  }

  function pantheon() {
    const M = mg('Temple');
    if (!M || !CFG.pantheon) return;
    // Wiki "click combo" setups, before and after 365 prestige
    const want = G.prestige < 365 ? ['ruin', 'labor', 'creation'] : ['ruin', 'mother', 'labor'];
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

    // Fertilizer grows the parents; wood chips triple mutations once they are mature
    const grown = key => M.plot.some(row => row.some(([id, age]) =>
      id && M.plantsById[id - 1].key === key && age >= M.plantsById[id - 1].mature));
    const ready = !target || RECIPES[target].every(grown);
    const soil = ready && M.parent.amount >= M.soils.woodchips.req ? M.soils.woodchips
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
      // Fewest parent rows that still touch every empty row
      const h = Math.max(...open.map(t => t[1])) - y0 + 1;
      const rows = h <= 2 ? [0] : h === 3 ? [1] : h < 6 ? [1, 3] : [1, 4];
      return rows.includes(r) ? (x % 2 ? b : a) : null;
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
    if (SW.ascendFarm && !won('Endless cycle')) {
      // Only ascensions that gain prestige are counted
      if (G.HowMuchPrestige(G.cookiesReset + G.cookiesEarned) >= G.prestige + 1 &&
          Date.now() - G.startDate > 60e3) doAscend();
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

  // The lucky upgrades only appear when prestige contains enough 7s
  const LUCKY = [['Lucky digit', 1], ['Lucky number', 2], ['Lucky payout', 4]];
  const sevens = n => String(n).split('7').length - 1;

  function sevensReady() {
    const want = LUCKY.find(([n]) => !has(n));
    if (!want) return true;
    const u = up(want[0]);
    const now = Math.floor(G.HowMuchPrestige(G.cookiesReset + G.cookiesEarned));
    const chips = G.heavenlyChips + now - G.prestige;
    if (!u.parents.every(p => p === -1 || p.bought) || chips < u.getPrice()) return true;
    if (sevens(now) >= want[1]) return true;
    if (!aligning) {
      // Only wait if a suitable number is close
      const limit = now + Math.max(20, Math.floor(now * 0.05));
      const step = Math.max(1, Math.floor((limit - now) / 5000));
      let near = false;
      for (let p = now; p <= limit && !near; p += step) near = sevens(p) >= want[1];
      if (!near) return true;
      aligning = Date.now() + 15 * 60e3;
    }
    return Date.now() > aligning;
  }

  function doAscend() {
    leaving = true; // pop wrinklers first so their cookies count
    if (G.wrinklers.some(w => w.phase === 2) || !sevensReady()) return;
    leaving = false; aligning = 0; bestRate = 0; saveRate(); ascending = true; plan = [];
    buyToggle('Chocolate egg');
    G.Ascend(1);
  }

  const PRIORITY = ['Lucky digit', 'Lucky number', 'Lucky payout', 'Legacy', 'How to bake your dragon', 'Heavenly cookies', 'Tin of british tea biscuits',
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
    if (next) {
      G.PurchaseHeavenlyUpgrade(next.id);
      if (next.bought) {
        // Buying a slot opens the picker; close it, fillSlots() chooses later
        if (next.name.startsWith('Permanent upgrade slot') && G.promptOn) G.ClosePrompt();
        return;
      }
    }
    fillSlots();
    const challengeLeft = needSpeed() || !won('Neverclick') || !won('True Neverclick') || !won('Hardcore');
    // Challenge runs wait until some progress is banked
    G.nextAscensionMode = challengeLeft && G.resets >= 3 && G.resets % 2 === 1 ? 1 : 0;
    G.Reincarnate(1);
    ascending = false;
  }

  // ---------- panel: switches and missing achievements ----------
  function makePanel() {
    const css = document.createElement('style');
    css.textContent = `
      #abpanel{position:fixed;left:12px;bottom:56px;z-index:100000000;width:340px;max-height:60vh;overflow:auto;
        padding:14px;border:1px solid rgba(255,215,130,.45);border-radius:12px;background:rgba(28,18,10,.96);
        color:#ffe9bd;font:12px/1.45 system-ui,sans-serif;text-align:left}
      #abpanel[hidden]{display:none}
      #abpanel h4{margin:10px 0 4px;font-size:13px}
      #abpanel label{display:block;cursor:pointer;margin:3px 0}
      #abpanel p{margin:5px 0}#abpanel span{opacity:.65}`;
    document.head.appendChild(css);
    const panel = document.createElement('div');
    panel.id = 'abpanel';
    panel.hidden = true;
    document.body.appendChild(panel);

    const add = (tag, text, parent = panel) => {
      const e = document.createElement(tag);
      e.textContent = text;
      parent.appendChild(e);
      return e;
    };
    const draw = () => {
      panel.textContent = '';
      add('h4', 'Modes');
      for (const [key, label] of SWITCHES) {
        const row = add('label', '');
        const box = add('input', '', row);
        box.type = 'checkbox';
        box.checked = !!SW[key];
        box.onchange = () => {
          SW[key] = box.checked;
          try { localStorage.setItem('autobaker.switches', JSON.stringify(SW)); } catch (e) { /* no storage */ }
        };
        row.append(' ' + label);
      }
      const left = Object.values(G.AchievementsById).filter(a => !a.won && a.pool !== 'dungeon');
      add('h4', `Missing achievements (${left.length})`);
      for (const a of left) {
        const p = add('p', '');
        add('b', (a.dname || a.name) + (a.pool === 'shadow' ? ' (shadow) ' : ' '), p);
        const plain = new DOMParser().parseFromString(String(a.ddesc || a.desc).split('<q>')[0], 'text/html');
        add('span', plain.body.textContent, p);
      }
    };
    const toggle = () => { panel.hidden = !panel.hidden; if (!panel.hidden) draw(); };
    const open = document.createElement('button');
    open.textContent = 'Panel (Alt+M)';
    open.style.cssText = 'margin-left:6px;cursor:pointer;font:inherit';
    open.onclick = e => { e.stopPropagation(); toggle(); };
    document.addEventListener('keydown', e => {
      if (e.altKey && e.code === 'KeyM') toggle();
      if (e.key === 'Escape') panel.hidden = true;
    });
    return open;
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
      #ccbot small{opacity:.55;font-weight:400}
      #abopen{position:fixed;left:200px;bottom:16px;z-index:100000000;opacity:0;transition:opacity .8s}
      #ccbot.show~#abopen,#ccbot:hover~#abopen,#abopen:hover{opacity:1}`;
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
    const opener = makePanel();
    opener.id = 'abopen';
    document.body.appendChild(opener);
    render();

    setInterval(click, 21);
    setInterval(world(popThings), 200);
    setInterval(world(buy), 250);
    setInterval(world(grimoire), 500);
    setInterval(world(godzamok), 500);
    setInterval(world(boosters), 500);
    setInterval(world(() => { if (aligning) doAscend(); }), 200);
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
