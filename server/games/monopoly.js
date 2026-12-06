// 大富翁（兰花财团风云）：32格都市棋盘 · 买地/竞拍 · 盖房/酒店 · 抵押/赎回/清债 · 机会命运 · 锦囊卡 · AI陪玩
'use strict';
const { shuffle } = require('./duel');
const { TILES, GROUP_COLORS, CARDS, CHANCE_EVENTS, FATE_EVENTS } = require('./monopoly-board');

const START_CASH = 15000;
const PASS_START_SALARY = 2000;
const JAIL_BAIL = 500;
const FAST_TARGET_WORTH = 28000;
const FAST_MAX_ROUNDS = 24;
const TURN_MS = 28000;
const AUCTION_MS = 10000;
const TOKENS = ['🚗', '🎩', '🐶', '⛵'];
const PLAYER_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b'];

class MonopolyRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.mode = (ctx.gameMode && ctx.gameMode() === 'fast') ? 'fast' : 'classic';
    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    const cardPool = Object.keys(CARDS);

    this.players = raw.map((p, idx) => ({
      seat: p.seat,
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      token: TOKENS[idx % TOKENS.length],
      color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
      cash: START_CASH,
      pos: 0,
      jailTurns: 0,
      doublesCount: 0,
      forcedRoll: null, // 遥控骰子点数 2..12
      cards: [
        cardPool[Math.floor(Math.random() * cardPool.length)],
        cardPool[Math.floor(Math.random() * cardPool.length)],
      ],
      bankrupt: false,
    }));

    this.props = {};
    for (const t of TILES) {
      if (t.type === 'prop' || t.type === 'station' || t.type === 'util') {
        this.props[t.id] = { owner: null, level: 0, mortgaged: false };
      }
    }

    this.round = 1;
    this.turnIdx = 0;
    this.phase = 'roll'; // roll | buy | auction | rent_shield | debt | end_turn | done
    this.lastDice = null; // [d1, d2]
    this.freeParkingPool = 600;
    this.pendingBuyTile = null;
    this.pendingRent = null; // { tileId, ownerSeat, amount }
    this.pendingDebt = null; // { debtorSeat, creditorSeat, amount, toPool }
    this.auction = null; // { tileId, highBid, highSeat, passed: Set<seat> }
    this.bannerEvent = null; // { title, text }
    this.chanceDeck = shuffle(CHANCE_EVENTS);
    this.fateDeck = shuffle(FATE_EVENTS);
    this.logs = [];
    this.over = false;
    this.timers = new Set();
    this.fastMode = false;
  }

  schedule(fn, ms) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.over) fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  clearTimers() {
    this.timers.forEach(t => clearTimeout(t));
    this.timers.clear();
  }

  destroy() {
    this.over = true;
    this.clearTimers();
  }

  addLog(txt) {
    this.logs.push(txt);
    if (this.logs.length > 40) this.logs.shift();
  }

  pBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  alivePlayers() {
    return this.players.filter(p => !p.bankrupt);
  }

  ownsFullGroup(seat, group) {
    const tiles = TILES.filter(t => t.type === 'prop' && t.group === group);
    return tiles.length > 0 && tiles.every(t => {
      const pr = this.props[t.id];
      return pr && pr.owner === seat && !pr.mortgaged;
    });
  }

  calcRent(tile, diceTotal) {
    const pr = this.props[tile.id];
    if (!pr || pr.owner === null || pr.mortgaged) return 0;
    if (tile.type === 'prop') {
      const base = tile.rents[pr.level] || tile.rents[0];
      if (pr.level === 0 && this.ownsFullGroup(pr.owner, tile.group)) return base * 2;
      return base;
    }
    if (tile.type === 'station') {
      const cnt = TILES.filter(t => t.type === 'station' && this.props[t.id].owner === pr.owner && !this.props[t.id].mortgaged).length;
      return tile.rents[Math.max(0, Math.min(3, cnt - 1))];
    }
    if (tile.type === 'util') {
      const cnt = TILES.filter(t => t.type === 'util' && this.props[t.id].owner === pr.owner && !this.props[t.id].mortgaged).length;
      const mult = cnt >= 2 ? 280 : 120;
      return (diceTotal || 7) * mult;
    }
    return 0;
  }

  netWorth(p) {
    if (p.bankrupt) return 0;
    let total = p.cash;
    for (const t of TILES) {
      const pr = this.props[t.id];
      if (!pr || pr.owner !== p.seat) continue;
      total += pr.mortgaged ? Math.floor(t.price * 0.5) : t.price;
      if (t.type === 'prop' && pr.level > 0) total += pr.level * t.buildCost;
    }
    return total;
  }

  canBuildTile(p, tileId) {
    const t = TILES[tileId];
    const pr = this.props[tileId];
    if (!t || t.type !== 'prop' || !pr || pr.owner !== p.seat || pr.mortgaged || pr.level >= 5) return false;
    if (p.cash < t.buildCost) return false;
    return p.pos === tileId || this.ownsFullGroup(p.seat, t.group);
  }

  maxLiquidatableCash(p) {
    let potential = p.cash;
    for (const t of TILES) {
      const pr = this.props[t.id];
      if (!pr || pr.owner !== p.seat) continue;
      if (t.type === 'prop' && pr.level > 0) potential += pr.level * Math.floor(t.buildCost * 0.5);
      if (!pr.mortgaged) potential += Math.floor(t.price * 0.5);
    }
    return potential;
  }

  start() {
    this.addLog('🏙️ 大富翁开局（' + (this.mode === 'fast' ? '极速财富赛 · 24回合/先达¥28000胜' : '经典破产淘汰赛') + '），每人起始资金 ¥' + START_CASH);
    this.scheduleCurrentPhase();
  }

  scheduleCurrentPhase() {
    this.clearTimers();
    if (this.over) return;
    if (this.checkVictory()) return;
    this.broadcastAll();

    if (this.phase === 'auction' && this.auction) {
      const bots = this.alivePlayers().filter(p => p.isBot && !this.auction.passed.has(p.seat) && this.auction.highSeat !== p.seat);
      bots.forEach((b, idx) => {
        this.schedule(() => this.botAuctionStep(b), this.fastMode ? 10 : 400 + idx * 140);
      });
      this.schedule(() => this.finishAuction(), AUCTION_MS);
      return;
    }

    const cur = this.players[this.turnIdx];
    if (!cur || cur.bankrupt) {
      this.advanceTurn();
      return;
    }
    if (cur.isBot) {
      this.schedule(() => this.botAct(cur), this.fastMode ? 12 : 620);
    } else {
      this.schedule(() => this.timeoutAct(cur), TURN_MS);
    }
  }

  timeoutAct(p) {
    if (this.over || this.players[this.turnIdx] !== p) return;
    if (this.phase === 'roll') this.handleRoll(p);
    else if (this.phase === 'buy') this.handlePassBuy(p);
    else if (this.phase === 'rent_shield') this.handlePayRent(p, false);
    else if (this.phase === 'debt') this.autoLiquidateOrBankrupt(p);
    else if (this.phase === 'end_turn') this.advanceTurn();
  }

  botAct(bot) {
    if (this.over || this.players[this.turnIdx] !== bot) return;
    if (this.phase === 'roll') {
      if (bot.jailTurns > 0) {
        if (bot.cards.includes('bail')) {
          this.handleUseCard(bot, { card: 'bail' });
        } else if (bot.cash >= JAIL_BAIL + 1500) {
          this.handlePayBail(bot);
        } else {
          this.handleRoll(bot);
        }
        return;
      }
      // 顺手赎回抵押或盖房
      this.botManageAssets(bot);
      this.handleRoll(bot);
      return;
    }
    if (this.phase === 'buy') {
      const t = TILES[this.pendingBuyTile];
      if (t && bot.cash >= t.price + 400) this.handleBuy(bot);
      else this.handlePassBuy(bot);
      return;
    }
    if (this.phase === 'rent_shield') {
      const useShield = this.pendingRent && (this.pendingRent.amount >= 800 || this.pendingRent.amount >= bot.cash * 0.4);
      this.handlePayRent(bot, Boolean(useShield));
      return;
    }
    if (this.phase === 'debt') {
      this.autoLiquidateOrBankrupt(bot);
      return;
    }
    if (this.phase === 'end_turn') {
      this.botManageAssets(bot);
      this.advanceTurn();
    }
  }

  botManageAssets(bot) {
    for (const t of TILES) {
      const pr = this.props[t.id];
      if (!pr || pr.owner !== bot.seat) continue;
      if (pr.mortgaged && bot.cash >= Math.ceil(t.price * 0.55) + 1500) {
        this.handleRedeem(bot, t.id);
      }
      if (this.canBuildTile(bot, t.id) && bot.cash >= t.buildCost + 1200) {
        this.handleBuild(bot, t.id);
      }
    }
  }

  botAuctionStep(bot) {
    if (this.over || this.phase !== 'auction' || !this.auction) return;
    if (this.auction.passed.has(bot.seat) || this.auction.highSeat === bot.seat) return;
    const t = TILES[this.auction.tileId];
    const nextBid = this.auction.highSeat === null ? this.auction.highBid : this.auction.highBid + 100;
    const ceiling = Math.min(bot.cash - 300, Math.floor(t.price * 1.05));
    if (nextBid <= ceiling) {
      this.handleAuctionBid(bot, nextBid);
    } else {
      this.handleAuctionPass(bot);
    }
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || p.bankrupt) return;

    if (this.phase === 'auction' && this.auction) {
      if (data.bid !== undefined) this.handleAuctionBid(p, parseInt(data.bid, 10));
      else if (data.passAuction) this.handleAuctionPass(p);
      return;
    }

    const cur = this.players[this.turnIdx];
    if (!cur || cur.seat !== p.seat) return;

    if (data.build !== undefined && (this.phase === 'roll' || this.phase === 'end_turn')) {
      this.handleBuild(p, parseInt(data.build, 10));
      this.broadcastAll();
      return;
    }
    if (data.sellHouse !== undefined && (this.phase === 'roll' || this.phase === 'end_turn' || this.phase === 'debt')) {
      this.handleSellHouse(p, parseInt(data.sellHouse, 10));
      this.broadcastAll();
      return;
    }
    if (data.mortgage !== undefined && (this.phase === 'roll' || this.phase === 'end_turn' || this.phase === 'debt')) {
      this.handleMortgage(p, parseInt(data.mortgage, 10));
      this.broadcastAll();
      return;
    }
    if (data.redeem !== undefined && (this.phase === 'roll' || this.phase === 'end_turn')) {
      this.handleRedeem(p, parseInt(data.redeem, 10));
      this.broadcastAll();
      return;
    }
    if (data.useCard && (this.phase === 'roll' || this.phase === 'end_turn')) {
      this.handleUseCard(p, data.useCard);
      return;
    }

    if (this.phase === 'roll') {
      if (data.payBail && p.jailTurns > 0) this.handlePayBail(p);
      else if (data.roll) this.handleRoll(p);
    } else if (this.phase === 'buy') {
      if (data.buy) this.handleBuy(p);
      else if (data.passBuy) this.handlePassBuy(p);
    } else if (this.phase === 'rent_shield') {
      if (data.useShield !== undefined) this.handlePayRent(p, Boolean(data.useShield));
    } else if (this.phase === 'debt') {
      if (data.settleDebt) this.trySettlePendingDebt(p);
      else if (data.bankrupt) this.declareBankrupt(p);
    } else if (this.phase === 'end_turn') {
      if (data.endTurn) this.advanceTurn();
    }
  }

  handlePayBail(p) {
    if (p.jailTurns <= 0 || p.cash < JAIL_BAIL) return;
    p.cash -= JAIL_BAIL;
    p.jailTurns = 0;
    this.freeParkingPool += JAIL_BAIL;
    this.addLog('🔑 ' + p.name + ' 缴纳保释金 ¥' + JAIL_BAIL + ' 离开拘留所！');
    this.scheduleCurrentPhase();
  }

  handleUseCard(p, payload) {
    const cid = typeof payload === 'string' ? payload : payload.card;
    const idx = p.cards.indexOf(cid);
    if (idx < 0) return;
    if (cid === 'bail') {
      if (p.jailTurns <= 0) return;
      p.cards.splice(idx, 1);
      p.jailTurns = 0;
      this.addLog('🔑 ' + p.name + ' 使用【出狱金牌】立刻恢复自由！');
      this.scheduleCurrentPhase();
      return;
    }
    if (cid === 'remote') {
      if (this.phase !== 'roll') return;
      const val = Math.max(2, Math.min(12, parseInt(payload.value, 10) || 6));
      p.cards.splice(idx, 1);
      p.forcedRoll = val;
      this.addLog('🎛️ ' + p.name + ' 使用了【遥控骰子】锁定步数 ' + val + '！');
      this.handleRoll(p);
      return;
    }
    if (cid === 'demolish') {
      const tid = parseInt(payload.tileId, 10);
      const t = TILES[tid];
      const pr = this.props[tid];
      if (!t || !pr || pr.owner === null || pr.owner === p.seat || pr.level <= 0) return;
      p.cards.splice(idx, 1);
      pr.level--;
      this.addLog('🚧 ' + p.name + ' 对【' + t.name + '】使用拆迁卡，房屋降为 ' + pr.level + ' 级！');
      this.broadcastAll();
    }
  }

  handleRoll(p) {
    let d1, d2;
    if (p.forcedRoll !== null) {
      const tot = p.forcedRoll;
      p.forcedRoll = null;
      d1 = Math.floor(tot / 2);
      d2 = tot - d1;
    } else {
      d1 = 1 + Math.floor(Math.random() * 6);
      d2 = 1 + Math.floor(Math.random() * 6);
    }
    this.lastDice = [d1, d2];
    const sum = d1 + d2;
    const isDouble = d1 === d2;

    if (p.jailTurns > 0) {
      if (isDouble) {
        p.jailTurns = 0;
        p.doublesCount = 0;
        this.addLog('🎲 ' + p.name + ' 掷出双 ' + d1 + ' 幸运出狱！前进 ' + sum + ' 步');
        this.movePlayerSteps(p, sum, false);
        return;
      }
      p.jailTurns--;
      if (p.jailTurns === 0) {
        this.addLog('🎲 ' + p.name + ' 拘留期满（掷 ' + d1 + '+' + d2 + '），缴 ¥' + JAIL_BAIL + ' 出狱并前进 ' + sum + ' 步');
        if (p.cash >= JAIL_BAIL) {
          p.cash -= JAIL_BAIL;
          this.freeParkingPool += JAIL_BAIL;
          this.movePlayerSteps(p, sum, false);
        } else {
          this.initiateDebt(p, null, JAIL_BAIL, true);
        }
        return;
      }
      this.addLog('🎲 ' + p.name + ' 在拘留所掷出 ' + d1 + '+' + d2 + ' 未出双骰（剩余 ' + p.jailTurns + ' 轮）');
      this.phase = 'end_turn';
      this.scheduleCurrentPhase();
      return;
    }

    if (isDouble) {
      p.doublesCount++;
      if (p.doublesCount >= 3) {
        p.doublesCount = 0;
        this.sendToJail(p, '连续掷出 3 次豹子被交警请进拘留所！');
        return;
      }
    } else {
      p.doublesCount = 0;
    }

    this.addLog('🎲 ' + p.name + ' 掷出 ' + d1 + ' + ' + d2 + ' = ' + sum + ' 点' + (isDouble ? '（豹子奖励再掷！）' : ''));
    this.movePlayerSteps(p, sum, isDouble);
  }

  sendToJail(p, reason) {
    p.pos = 8;
    p.jailTurns = 3;
    p.doublesCount = 0;
    this.bannerEvent = { title: '🚔 送入拘留所', text: p.name + ' ' + reason };
    this.addLog('🚔 ' + p.name + ' ' + reason);
    this.phase = 'end_turn';
    this.scheduleCurrentPhase();
  }

  movePlayerSteps(p, steps, canRollAgain) {
    const oldPos = p.pos;
    const rawNext = oldPos + steps;
    const newPos = ((rawNext % 32) + 32) % 32;
    if (steps > 0 && rawNext >= 32) {
      p.cash += PASS_START_SALARY;
      this.addLog('🏁 ' + p.name + ' 经过起点，领取工资 +¥' + PASS_START_SALARY);
    }
    p.pos = newPos;
    this.resolveLanding(p, canRollAgain);
  }

  movePlayerTo(p, targetId, collectStart, canRollAgain) {
    if (collectStart && targetId <= p.pos && targetId !== p.pos) {
      p.cash += PASS_START_SALARY;
      this.addLog('🏁 ' + p.name + ' 经过起点，领取工资 +¥' + PASS_START_SALARY);
    } else if (collectStart && targetId === 0) {
      p.cash += PASS_START_SALARY;
    }
    p.pos = targetId;
    this.resolveLanding(p, canRollAgain);
  }

  resolveLanding(p, canRollAgain) {
    const tile = TILES[p.pos];
    this.bannerEvent = null;

    if (tile.type === 'start' || tile.type === 'jail') {
      this.finishTurnMovement(canRollAgain);
      return;
    }
    if (tile.type === 'gotojail') {
      this.sendToJail(p, '踩中【违章查封】被送往拘留所！');
      return;
    }
    if (tile.type === 'park') {
      const prize = this.freeParkingPool;
      p.cash += prize;
      this.freeParkingPool = 500;
      this.bannerEvent = { title: '🅿️ 市政大红包', text: p.name + ' 独揽公共奖池 ¥' + prize + '！' };
      this.addLog('🅿️ ' + p.name + ' 停靠免费停车场，领走奖池 ¥' + prize + '！');
      this.finishTurnMovement(canRollAgain);
      return;
    }
    if (tile.type === 'tax') {
      const amt = tile.amount;
      this.addLog('💸 ' + p.name + ' 抵达【' + tile.name + '】需缴税 ¥' + amt);
      if (p.cash >= amt) {
        p.cash -= amt;
        this.freeParkingPool += amt;
        this.finishTurnMovement(canRollAgain);
      } else {
        this.initiateDebt(p, null, amt, true);
      }
      return;
    }
    if (tile.type === 'chance' || tile.type === 'fate') {
      const isChance = tile.type === 'chance';
      const deck = isChance ? this.chanceDeck : this.fateDeck;
      if (!deck.length) deck.push(...shuffle(isChance ? CHANCE_EVENTS : FATE_EVENTS));
      const ev = deck.shift();
      this.applyEventCard(p, ev, isChance, canRollAgain);
      return;
    }

    // 地产 / 车站 / 水电
    const pr = this.props[tile.id];
    if (pr.owner === null) {
      this.pendingBuyTile = tile.id;
      this.phase = 'buy';
      this.scheduleCurrentPhase();
      return;
    }
    if (pr.owner === p.seat || pr.mortgaged) {
      if (pr.owner === p.seat) this.addLog('🏠 ' + p.name + ' 回到自己的【' + tile.name + '】');
      else this.addLog('🏦 【' + tile.name + '】已抵押，免收过路费');
      this.finishTurnMovement(canRollAgain);
      return;
    }

    const diceSum = this.lastDice ? (this.lastDice[0] + this.lastDice[1]) : 7;
    const rent = this.calcRent(tile, diceSum);
    const owner = this.pBySeat(pr.owner);
    if (p.cards.includes('shield')) {
      this.pendingRent = { tileId: tile.id, ownerSeat: owner.seat, amount: rent, canRollAgain };
      this.phase = 'rent_shield';
      this.scheduleCurrentPhase();
      return;
    }
    this.collectRentOrDebt(p, owner, rent, tile.name, canRollAgain);
  }

  collectRentOrDebt(p, owner, rent, tileName, canRollAgain) {
    this.addLog('💰 ' + p.name + ' 踩中 ' + owner.name + ' 的【' + tileName + '】，需付租金 ¥' + rent);
    if (p.cash >= rent) {
      p.cash -= rent;
      owner.cash += rent;
      this.finishTurnMovement(canRollAgain);
    } else {
      this.initiateDebt(p, owner.seat, rent, false);
    }
  }

  handlePayRent(p, useShield) {
    if (this.phase !== 'rent_shield' || !this.pendingRent) return;
    const { tileId, ownerSeat, amount, canRollAgain } = this.pendingRent;
    this.pendingRent = null;
    if (useShield) {
      const idx = p.cards.indexOf('shield');
      if (idx >= 0) {
        p.cards.splice(idx, 1);
        this.addLog('🛡️ ' + p.name + ' 发动【免租护盾】，成功免除了 ¥' + amount + ' 过路费！');
        this.finishTurnMovement(canRollAgain);
        return;
      }
    }
    const owner = this.pBySeat(ownerSeat);
    this.collectRentOrDebt(p, owner, amount, TILES[tileId].name, canRollAgain);
  }

  applyEventCard(p, ev, isChance, canRollAgain) {
    this.bannerEvent = { title: isChance ? '🎁 机会卡' : '🔮 命运卡', text: ev.text };
    this.addLog((isChance ? '🎁 ' : '🔮 ') + p.name + ' 抽到：' + ev.text);

    if (ev.kind === 'cash') {
      p.cash += ev.delta;
    } else if (ev.kind === 'tax') {
      if (p.cash >= ev.amount) { p.cash -= ev.amount; this.freeParkingPool += ev.amount; }
      else { this.initiateDebt(p, null, ev.amount, true); return; }
    } else if (ev.kind === 'jail') {
      this.sendToJail(p, '因事件卡被送入拘留所！');
      return;
    } else if (ev.kind === 'move') {
      this.movePlayerTo(p, ev.target, ev.collectStart, canRollAgain);
      return;
    } else if (ev.kind === 'moveRel') {
      this.movePlayerSteps(p, ev.steps, canRollAgain);
      return;
    } else if (ev.kind === 'giveCard') {
      if (p.cards.length < 6) p.cards.push(ev.card);
    } else if (ev.kind === 'collectAll') {
      this.alivePlayers().forEach(o => {
        if (o.seat !== p.seat) {
          const pay = Math.min(o.cash, ev.amount);
          o.cash -= pay;
          p.cash += pay;
        }
      });
    } else if (ev.kind === 'payAll') {
      const others = this.alivePlayers().filter(o => o.seat !== p.seat);
      const tot = others.length * ev.amount;
      if (p.cash >= tot) {
        p.cash -= tot;
        others.forEach(o => { o.cash += ev.amount; });
      } else {
        this.initiateDebt(p, null, tot, true);
        return;
      }
    } else if (ev.kind === 'freeBuild') {
      const cand = TILES.find(t => t.type === 'prop' && this.props[t.id].owner === p.seat && !this.props[t.id].mortgaged && this.props[t.id].level < 5);
      if (cand) {
        this.props[cand.id].level++;
        this.addLog('🏗️ 【' + cand.name + '】获得免费加盖，升至 ' + this.props[cand.id].level + ' 级！');
      }
    } else if (ev.kind === 'houseTax') {
      let houses = 0;
      for (const t of TILES) {
        const pr = this.props[t.id];
        if (t.type === 'prop' && pr && pr.owner === p.seat) houses += pr.level;
      }
      const amt = houses * ev.perHouse;
      if (amt > 0) {
        if (p.cash >= amt) { p.cash -= amt; this.freeParkingPool += amt; }
        else { this.initiateDebt(p, null, amt, true); return; }
      }
    }
    this.finishTurnMovement(canRollAgain);
  }

  finishTurnMovement(canRollAgain) {
    if (this.checkVictory()) return;
    const cur = this.players[this.turnIdx];
    if (canRollAgain && cur && !cur.bankrupt && cur.jailTurns === 0) {
      this.phase = 'roll';
    } else {
      this.phase = 'end_turn';
    }
    this.scheduleCurrentPhase();
  }

  handleBuy(p) {
    if (this.phase !== 'buy' || this.pendingBuyTile === null) return;
    const t = TILES[this.pendingBuyTile];
    if (p.cash < t.price) {
      if (!p.isBot && p.player.conn) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '现金不足，改由全场竞拍或放弃' });
      return;
    }
    p.cash -= t.price;
    this.props[t.id].owner = p.seat;
    this.pendingBuyTile = null;
    this.addLog('🏷️ ' + p.name + ' 买下了【' + t.name + '】（-¥' + t.price + '）');
    this.finishTurnMovement(this.lastDice && this.lastDice[0] === this.lastDice[1] && p.doublesCount > 0);
  }

  handlePassBuy(p) {
    if (this.phase !== 'buy' || this.pendingBuyTile === null) return;
    const tid = this.pendingBuyTile;
    this.pendingBuyTile = null;
    const t = TILES[tid];
    this.auction = {
      tileId: tid,
      highBid: Math.max(100, Math.floor(t.price * 0.5)),
      highSeat: null,
      passed: new Set(),
    };
    this.phase = 'auction';
    this.addLog('🔨 ' + p.name + ' 放弃原价购地，【' + t.name + '】进入全场竞拍（起拍 ¥' + this.auction.highBid + '）！');
    this.scheduleCurrentPhase();
  }

  handleAuctionBid(p, amount) {
    if (!this.auction || this.auction.passed.has(p.seat)) return;
    const minReq = this.auction.highSeat === null ? this.auction.highBid : this.auction.highBid + 100;
    if (!Number.isFinite(amount) || amount < minReq || amount > p.cash) return;
    this.auction.highBid = amount;
    this.auction.highSeat = p.seat;
    this.addLog('🔨 ' + p.name + ' 出价 ¥' + amount);
    if (this.auction.passed.size >= this.alivePlayers().length - 1) {
      this.finishAuction();
    } else {
      this.scheduleCurrentPhase();
    }
  }

  handleAuctionPass(p) {
    if (!this.auction) return;
    this.auction.passed.add(p.seat);
    const active = this.alivePlayers().filter(x => !this.auction.passed.has(x.seat));
    if ((this.auction.highSeat !== null && active.length <= 1) || active.length === 0) {
      this.finishAuction();
    } else {
      this.broadcastAll();
    }
  }

  finishAuction() {
    if (!this.auction) return;
    const auc = this.auction;
    this.auction = null;
    const t = TILES[auc.tileId];
    if (auc.highSeat !== null) {
      const buyer = this.pBySeat(auc.highSeat);
      if (buyer && !buyer.bankrupt && buyer.cash >= auc.highBid) {
        buyer.cash -= auc.highBid;
        this.props[t.id].owner = buyer.seat;
        this.addLog('🔨 成交！' + buyer.name + ' 以 ¥' + auc.highBid + ' 拍下【' + t.name + '】！');
      }
    } else {
      this.addLog('🔨 【' + t.name + '】流拍，保持无主状态');
    }
    const cur = this.players[this.turnIdx];
    this.finishTurnMovement(this.lastDice && this.lastDice[0] === this.lastDice[1] && cur && cur.doublesCount > 0);
  }

  handleBuild(p, tileId) {
    if (!this.canBuildTile(p, tileId)) return;
    const t = TILES[tileId];
    p.cash -= t.buildCost;
    this.props[tileId].level++;
    this.addLog('🏗️ ' + p.name + ' 在【' + t.name + '】加盖至 ' + (this.props[tileId].level === 5 ? '🏰 豪华酒店' : (this.props[tileId].level + ' 级房屋')));
  }

  handleSellHouse(p, tileId) {
    const t = TILES[tileId];
    const pr = this.props[tileId];
    if (!t || t.type !== 'prop' || !pr || pr.owner !== p.seat || pr.level <= 0) return;
    pr.level--;
    const gain = Math.floor(t.buildCost * 0.5);
    p.cash += gain;
    this.addLog('🏚️ ' + p.name + ' 拆卖【' + t.name + '】1 级房屋，回笼 +¥' + gain);
  }

  handleMortgage(p, tileId) {
    const t = TILES[tileId];
    const pr = this.props[tileId];
    if (!t || !pr || pr.owner !== p.seat || pr.mortgaged || pr.level > 0) return;
    pr.mortgaged = true;
    const gain = Math.floor(t.price * 0.5);
    p.cash += gain;
    this.addLog('🏦 ' + p.name + ' 抵押【' + t.name + '】，获现金 +¥' + gain);
  }

  handleRedeem(p, tileId) {
    const t = TILES[tileId];
    const pr = this.props[tileId];
    if (!t || !pr || pr.owner !== p.seat || !pr.mortgaged) return;
    const cost = Math.ceil(t.price * 0.55);
    if (p.cash < cost) return;
    p.cash -= cost;
    pr.mortgaged = false;
    this.addLog('🔓 ' + p.name + ' 花费 ¥' + cost + ' 赎回【' + t.name + '】');
  }

  initiateDebt(p, creditorSeat, amount, toPool) {
    this.pendingDebt = { debtorSeat: p.seat, creditorSeat, amount, toPool };
    this.phase = 'debt';
    this.addLog('⚠️ ' + p.name + ' 现金不足以支付 ¥' + amount + '，进入抵押筹款清债阶段！');
    this.scheduleCurrentPhase();
  }

  trySettlePendingDebt(p) {
    if (!this.pendingDebt || this.pendingDebt.debtorSeat !== p.seat) return;
    const { creditorSeat, amount, toPool } = this.pendingDebt;
    if (p.cash < amount) return;
    p.cash -= amount;
    if (toPool) {
      this.freeParkingPool += amount;
    } else if (creditorSeat !== null) {
      const cred = this.pBySeat(creditorSeat);
      if (cred) cred.cash += amount;
    }
    this.pendingDebt = null;
    this.addLog('✅ ' + p.name + ' 成功清偿 ¥' + amount + ' 债务！');
    this.finishTurnMovement(false);
  }

  autoLiquidateOrBankrupt(p) {
    if (!this.pendingDebt) return;
    const need = this.pendingDebt.amount;
    for (const t of TILES) {
      if (p.cash >= need) break;
      const pr = this.props[t.id];
      if (!pr || pr.owner !== p.seat) continue;
      while (pr.level > 0 && p.cash < need) this.handleSellHouse(p, t.id);
      if (!pr.mortgaged && pr.level === 0 && p.cash < need) this.handleMortgage(p, t.id);
    }
    if (p.cash >= need) {
      this.trySettlePendingDebt(p);
    } else {
      this.declareBankrupt(p);
    }
  }

  declareBankrupt(p) {
    const debt = this.pendingDebt;
    this.pendingDebt = null;
    p.bankrupt = true;
    const cred = (debt && debt.creditorSeat !== null) ? this.pBySeat(debt.creditorSeat) : null;
    if (cred && !cred.bankrupt) {
      cred.cash += Math.max(0, p.cash);
    } else if (debt && debt.toPool) {
      this.freeParkingPool += Math.max(0, p.cash);
    }
    p.cash = 0;
    for (const t of TILES) {
      const pr = this.props[t.id];
      if (!pr || pr.owner !== p.seat) continue;
      pr.level = 0;
      if (cred && !cred.bankrupt) {
        pr.owner = cred.seat;
      } else {
        pr.owner = null;
        pr.mortgaged = false;
      }
    }
    this.addLog('💀 ' + p.name + ' 资金链断裂宣告破产！' + (cred ? ('全部资产移交给 ' + cred.name) : '名下地产收归银行'));
    if (this.checkVictory()) return;
    this.advanceTurn();
  }

  advanceTurn() {
    this.clearTimers();
    if (this.checkVictory()) return;
    for (let step = 1; step <= this.players.length; step++) {
      const nextIdx = (this.turnIdx + step) % this.players.length;
      if (nextIdx <= this.turnIdx) {
        this.round++;
        if (this.mode === 'fast' && this.round > FAST_MAX_ROUNDS) {
          this.finishByWealth('⏱️ 24 回合已满！');
          return;
        }
      }
      if (!this.players[nextIdx].bankrupt) {
        this.turnIdx = nextIdx;
        this.phase = 'roll';
        this.scheduleCurrentPhase();
        return;
      }
    }
  }

  checkVictory() {
    if (this.over) return true;
    const alive = this.alivePlayers();
    if (alive.length <= 1) {
      const w = alive[0] || this.players[0];
      this.finishWinner(w, '🎩 对手全部破产，' + w.name + ' 成为城中首富大富翁！');
      return true;
    }
    if (this.mode === 'fast') {
      const hit = alive.find(p => this.netWorth(p) >= FAST_TARGET_WORTH);
      if (hit) {
        this.finishWinner(hit, '💎 ' + hit.name + ' 总资产率先突破 ¥' + FAST_TARGET_WORTH + '，夺得极速财富赛冠军！');
        return true;
      }
    }
    return false;
  }

  finishByWealth(prefix) {
    const alive = this.alivePlayers().slice().sort((a, b) => this.netWorth(b) - this.netWorth(a));
    const w = alive[0];
    this.finishWinner(w, prefix + w.name + ' 以总资产 ¥' + this.netWorth(w) + ' 傲视群雄获胜！');
  }

  finishWinner(winner, msg) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    this.addLog('🏆 ' + msg);
    this.broadcastAll();
    const winners = winner ? [winner.seat] : [];
    const boardSummary = this.players
      .map(p => p.token + ' ' + p.name + '：' + (p.bankrupt ? '已破产' : ('总资产 ¥' + this.netWorth(p))))
      .join('\n');
    this.ctx.finishRound({
      t: 'Gover',
      game: 'monopoly',
      winners,
      msg: msg + '\n\n' + boardSummary,
    }, winners);
    this.ctx.endGame();
  }

  broadcastAll() {
    for (const p of this.players) {
      if (p.isBot || !p.player.conn) continue;
      this.ctx.sendTo(p.player, this.buildStateFor(p));
    }
  }

  buildStateFor(viewer) {
    const cur = this.players[this.turnIdx];
    return {
      t: 'Gstate',
      game: 'monopoly',
      mode: this.mode,
      round: this.round,
      maxRounds: this.mode === 'fast' ? FAST_MAX_ROUNDS : null,
      targetWorth: this.mode === 'fast' ? FAST_TARGET_WORTH : null,
      phase: this.phase,
      turnSeat: cur ? cur.seat : -1,
      lastDice: this.lastDice,
      freeParkingPool: this.freeParkingPool,
      pendingBuyTile: this.pendingBuyTile,
      pendingRent: this.pendingRent,
      pendingDebt: this.pendingDebt,
      auction: this.auction ? {
        tileId: this.auction.tileId,
        highBid: this.auction.highBid,
        highSeat: this.auction.highSeat,
        passedSeats: Array.from(this.auction.passed),
      } : null,
      bannerEvent: this.bannerEvent,
      yourSeat: viewer.seat,
      yourCards: viewer.cards,
      props: this.props,
      logs: this.logs.slice(-16),
      players: this.players.map(p => ({
        seat: p.seat,
        name: p.name,
        isBot: p.isBot,
        token: p.token,
        color: p.color,
        cash: p.cash,
        worth: this.netWorth(p),
        pos: p.pos,
        jailTurns: p.jailTurns,
        doublesCount: p.doublesCount,
        cardCount: p.cards.length,
        bankrupt: p.bankrupt,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    p.isBot = true;
    this.addLog(p.name + ' 离开棋局，由智能财团管家接管');
    if (this.players[this.turnIdx] === p) {
      this.scheduleCurrentPhase();
    } else {
      this.broadcastAll();
    }
  }

  onPlayerOffline(rawPlayer) {
    this.addLog(rawPlayer.name + ' 暂时掉线…');
    this.broadcastAll();
  }

  onPlayerRejoin() {
    if (!this.over) this.broadcastAll();
  }

  onPlayerJoin() {}
}

exports.meta = {
  id: 'monopoly',
  name: '大富翁',
  category: 'board',
  seats: 4,
  fillTo: 4,
  minHumans: 1,
  allowBots: true,
  modes: [
    { id: 'classic', name: '经典破产淘汰赛', desc: '全盘地契交易、竞拍、盖房酒店与抵押清债，淘汰所有对手胜' },
    { id: 'fast', name: '极速财富赛（24回合）', desc: '总资产率先达 ¥28000 或 24 回合末总资产最高获胜' },
  ],
  desc: '2–4人32格都市大富翁 · 买地竞拍/盖房酒店/抵押赎回/命运锦囊 · AI陪玩',
};
exports.Room = MonopolyRoom;
exports.TILES = TILES;
exports.GROUP_COLORS = GROUP_COLORS;
exports.CARDS = CARDS;
