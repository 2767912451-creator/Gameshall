// 升级（单副牌 60 保底 80 升一级 / 两副牌 80 保底 120 升一级 · 仅单张与对子 · 支持机器人补位）
'use strict';
const { shuffle } = require('./duel');

// 花色: s黑桃 h红桃 c梅花 d方块 joker大小王
const SUITS = ['s', 'h', 'c', 'd'];
const SUIT_SYM = { s: '♠', h: '♥', c: '♣', d: '♦', j: '★' };
const SUIT_NAME = { s: '黑桃', h: '红桃', c: '梅花', d: '方块', nt: '无主' };
// 牌面点数 0..12 => 2..A, 13小王, 14大王
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const LEVEL_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]; // 2 -> A

function cardPoints(c) {
  if (c.r === 3) return 5;  // 5
  if (c.r === 8 || c.r === 11) return 10; // 10 / K
  return 0;
}

function newDecks(deckCount) {
  const out = [];
  let uid = 1;
  for (let d = 0; d < deckCount; d++) {
    for (const s of SUITS) {
      for (let r = 0; r < 13; r++) {
        out.push({ uid: uid++, s, r });
      }
    }
    out.push({ uid: uid++, s: 'j', r: 13 }); // 小王
    out.push({ uid: uid++, s: 'j', r: 14 }); // 大王
  }
  return out;
}

// 计算一张牌在当前 (level, trump) 下的所属门类：'trump' 或 副牌花色 's'|'h'|'c'|'d'
function effectiveSuit(c, level, trump) {
  if (c.s === 'j' || c.r === level || (trump !== 'nt' && c.s === trump)) return 'trump';
  return c.s;
}

// 单张牌在同门或主副对比中的绝对战力（大值更强）
function cardPower(c, level, trump, leadSuit) {
  if (c.r === 14) return 1000;
  if (c.r === 13) return 900;
  if (c.r === level) {
    if (trump !== 'nt' && c.s === trump) return 800; // 主级牌
    return 700 + SUITS.indexOf(c.s); // 副级牌按花色区分稳定性（比小大小相同时先出大，见下方比较逻辑）
  }
  const eff = effectiveSuit(c, level, trump);
  // 去掉级牌位置的正常序 0..12 (其中 level 已被提权)
  const base = c.r < level ? c.r : c.r - 1; // 0..11
  if (eff === 'trump') return 500 + base;
  if (eff === leadSuit) return 200 + base;
  return 0; // 垫别门杂牌永远最小
}

// 比较两组牌型（仅支持单张或同点数同花色对子），返回 challenger 是否严格大于 currentBest（先出优先，同大先出胜）
function beatsPlay(challenger, currentBest, level, trump, leadSuit) {
  const isPairNeed = currentBest.length === 2;
  if (isPairNeed) {
    if (challenger.length !== 2) return false;
    if (challenger[0].s !== challenger[1].s || challenger[0].r !== challenger[1].r) return false;
  }
  const c0 = challenger[0];
  const b0 = currentBest[0];
  const cEff = effectiveSuit(c0, level, trump);
  const bEff = effectiveSuit(b0, level, trump);
  if (cEff !== 'trump' && cEff !== leadSuit) return false;
  // 主压副，或同门比较
  const cp = cardPower(c0, level, trump, leadSuit);
  const bp = cardPower(b0, level, trump, leadSuit);
  // 副级牌之间相同级数（不同副花色），先出者大（所以不严格大于）
  if (c0.r === level && b0.r === level && cp >= 700 && cp < 800 && bp >= 700 && bp < 800) {
    return false;
  }
  return cp > bp;
}

function sameCardFace(a, b) {
  return a.s === b.s && a.r === b.r;
}

function findPairs(cards) {
  const pairs = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      if (sameCardFace(cards[i], cards[j])) {
        pairs.push([cards[i], cards[j]]);
        break;
      }
    }
  }
  return pairs;
}

function validateFollow(hand, chosen, leadCards, level, trump) {
  if (!chosen.length || chosen.length !== leadCards.length) {
    return '必须出与首家相同张数（' + leadCards.length + ' 张）';
  }
  const leadSuit = effectiveSuit(leadCards[0], level, trump);
  const inSuit = hand.filter(c => effectiveSuit(c, level, trump) === leadSuit);
  const need = leadCards.length;

  if (inSuit.length >= need) {
    // 该门够张数：所选必须全部是该门
    if (!chosen.every(c => effectiveSuit(c, level, trump) === leadSuit)) {
      return '手中有该门花色，必须跟同一门牌';
    }
    // 如果首家出对子，手里该门有对子必须跟对子
    if (need === 2) {
      const pairs = findPairs(inSuit);
      const chosenIsPair = sameCardFace(chosen[0], chosen[1]);
      if (pairs.length > 0 && !chosenIsPair) {
        return '手中有该门对子，必须跟对子';
      }
    }
    return null;
  }

  // 该门不足 need 张（比如只有 0 或 1 张）：有几张必须全跟上，剩下可自由垫牌或主杀
  const chosenInSuitCount = chosen.filter(c => effectiveSuit(c, level, trump) === leadSuit).length;
  if (chosenInSuitCount !== inSuit.length) {
    return '该门不足时，须先把手里所有该门牌全部打出';
  }
  return null;
}

class ShengjiRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.deckCount = (ctx.gameMode && ctx.gameMode() === 'single') ? 1 : 2;
    this.handSize = this.deckCount === 1 ? 12 : 25;
    this.bottomSize = this.deckCount === 1 ? 6 : 8;
    // 持久跨小局战绩与等级
    this.score = ctx.room.score || (ctx.room.score = Object.create(null));
    this.sj = ctx.room.sjState || (ctx.room.sjState = {
      teamLevels: [0, 0], // 0 -> 打2 ... 12 -> 打A
      bankerTeam: 0,
      bankerSeat: 0,
      roundNo: 1,
    });
    this.players = ctx.players().slice(0, 4).map((p, idx) => ({
      seat: p.seat,
      index: idx,
      team: idx % 2, // 0&2 为一队, 1&3 为一队
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      hand: [],
    }));
    this.phase = 'call'; // call | bury | play | done
    this.trump = 's';
    this.bidderSeat = -1;
    this.bidStrength = 0; // 1=单张级牌 2=对子级牌 3=双小王 4=双大王
    this.callPassed = new Set();
    this.bottom = [];
    this.trickLead = null; // { seat, cards, suit }
    this.trickPlays = []; // [{ seat, cards }]
    this.trickBest = null; // { seat, cards }
    this.turnIdx = 0;
    this.caughtPoints = 0;
    this.lastFx = null; // { kind: 'kill'|'lead_trump', bySeat, name, seq }
    this.fxSeq = 1;
    this.lastTrick = null; // 上一墩回看
    this.logs = [];
    this.notice = '';
    this.over = false;
    this.timers = new Set();
    this.botFast = false;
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

  addLog(text) {
    this.logs.push(text);
    if (this.logs.length > 24) this.logs.shift();
  }

  currentLevel() {
    return this.sj.teamLevels[this.sj.bankerTeam] || 0;
  }

  playerBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  start() {
    const deck = shuffle(newDecks(this.deckCount));
    for (let i = 0; i < 4; i++) {
      this.players[i].hand = deck.slice(i * this.handSize, (i + 1) * this.handSize);
      this.sortHand(this.players[i].hand);
    }
    this.bottom = deck.slice(4 * this.handSize);
    this.phase = 'call';
    this.trump = null;
    this.bidderSeat = -1;
    this.bidStrength = 0;
    this.callPassed.clear();
    this.caughtPoints = 0;
    this.trickLead = null;
    this.trickPlays = [];
    this.trickBest = null;
    this.lastFx = null;
    this.addLog(
      '第 ' + this.sj.roundNo + ' 局开始（' + (this.deckCount === 1 ? '单副牌·40/60/80分升1/2/3级' : '两副牌·80上台/120升级') +
      ' · 本局打 ' + RANKS[this.currentLevel()] + '）'
    );
    this.broadcastAll();
    this.driveCallPhase();
  }

  sortHand(hand) {
    const lv = this.currentLevel();
    const tr = this.trump || 's';
    hand.sort((a, b) => {
      const ea = effectiveSuit(a, lv, tr) === 'trump' ? 0 : 1 + SUITS.indexOf(a.s);
      const eb = effectiveSuit(b, lv, tr) === 'trump' ? 0 : 1 + SUITS.indexOf(b.s);
      if (ea !== eb) return ea - eb;
      return cardPower(b, lv, tr, tr) - cardPower(a, lv, tr, tr) || a.uid - b.uid;
    });
  }

  availableCallOptions(p) {
    const lv = this.currentLevel();
    const opts = [];
    if (this.bidStrength < 1) {
      for (const s of SUITS) {
        const match = p.hand.filter(c => c.s === s && c.r === lv);
        if (match.length >= 1) opts.push({ strength: 1, trump: s, label: '单亮 ' + SUIT_SYM[s] + RANKS[lv] });
      }
    }
    if (this.deckCount === 2) {
      if (this.bidStrength < 2) {
        for (const s of SUITS) {
          const match = p.hand.filter(c => c.s === s && c.r === lv);
          if (match.length >= 2) opts.push({ strength: 2, trump: s, label: '反主一对 ' + SUIT_SYM[s] + RANKS[lv] });
        }
      }
      if (this.bidStrength < 3 && p.hand.filter(c => c.r === 13).length >= 2) {
        opts.push({ strength: 3, trump: 'nt', label: '反无主（双小王）' });
      }
      if (this.bidStrength < 4 && p.hand.filter(c => c.r === 14).length >= 2) {
        opts.push({ strength: 4, trump: 'nt', label: '反无主（双大王）' });
      }
    }
    return opts;
  }

  progressHint() {
    const pts = this.caughtPoints;
    if (this.deckCount === 1) {
      // 单副牌（100分）：40升1级，60升2级，80升3级
      if (pts < 40) return { tag: '待上台', msg: '已抓 ' + pts + ' 分 · 距闲家上台升1级(40分)还差 ' + (40 - pts) + ' 分' };
      if (pts < 60) return { tag: '闲家升1级', msg: '已抓 ' + pts + ' 分（达40升1级）· 再抓 ' + (60 - pts) + ' 分升2级' };
      if (pts < 80) return { tag: '闲家升2级', msg: '已抓 ' + pts + ' 分（达60升2级）· 再抓 ' + (80 - pts) + ' 分升3级' };
      return { tag: '闲家升3级', msg: '已抓 ' + pts + ' 分（达80+ · 闲家满格升3级）' };
    }
    // 两副牌：80上台，120升一级，160升二级，200升三级
    if (pts < 80) return { tag: '待上台', msg: '已抓 ' + pts + ' 分 · 距闲家上台(80分)还差 ' + (80 - pts) + ' 分' };
    if (pts < 120) return { tag: '已上台轮庄', msg: '已抓 ' + pts + ' 分（达80上台）· 再抓 ' + (120 - pts) + ' 分升1级' };
    if (pts < 160) return { tag: '闲家升1级', msg: '已抓 ' + pts + ' 分（达120升1级）· 再抓 ' + (160 - pts) + ' 分升2级' };
    if (pts < 200) return { tag: '闲家升2级', msg: '已抓 ' + pts + ' 分（达160升2级）· 再抓 ' + (200 - pts) + ' 分升3级' };
    return { tag: '闲家升3级', msg: '已抓 ' + pts + ' 分（200分+·闲家升3级）' };
  }

  broadcastAll() {
    const lv = this.currentLevel();
    const tr = this.trump;
    const progress = this.progressHint();
    for (const viewer of this.players) {
      if (viewer.isBot || !viewer.player.conn) continue;
      this.sortHand(viewer.hand);
      this.ctx.sendTo(viewer.player, {
        t: 'Gstate',
        game: 'shengji',
        deckCount: this.deckCount,
        bottomSize: this.bottomSize,
        roundNo: this.sj.roundNo,
        yourSeat: viewer.seat,
        yourTeam: viewer.team,
        phase: this.phase,
        level: lv,
        levelLabel: RANKS[lv],
        teamLevels: this.sj.teamLevels.map(l => RANKS[l]),
        bankerTeam: this.sj.bankerTeam,
        bankerSeat: this.sj.bankerSeat,
        trump: tr,
        trumpName: tr ? SUIT_NAME[tr] : '未定',
        turnSeat: this.players[this.turnIdx].seat,
        hand: viewer.hand,
        caughtPoints: this.caughtPoints,
        progress,
        callOptions: this.phase === 'call' ? this.availableCallOptions(viewer) : [],
        passedCall: this.callPassed.has(viewer.seat),
        trickPlays: this.trickPlays,
        trickBestSeat: this.trickBest ? this.trickBest.seat : null,
        lastTrick: this.lastTrick,
        lastFx: this.lastFx,
        logs: this.logs.slice(-10),
        players: this.players.map(p => ({
          seat: p.seat,
          name: p.name,
          team: p.team,
          isBot: p.isBot,
          online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
          handCount: p.hand.length,
        })),
      });
    }
  }

  driveCallPhase() {
    if (this.over || this.phase !== 'call') return;
    // 机器人自动亮最强花色或跳过
    for (const p of this.players) {
      if (!p.isBot || this.callPassed.has(p.seat) || p.seat === this.bidderSeat) continue;
      const opts = this.availableCallOptions(p);
      if (opts.length && (!this.bidderSeat || this.bidderSeat < 0)) {
        const bestOpt = opts.slice().sort((a, b) => {
          if (a.strength !== b.strength) return b.strength - a.strength;
          const cntA = p.hand.filter(c => c.s === a.trump).length;
          const cntB = p.hand.filter(c => c.s === b.trump).length;
          return cntB - cntA;
        })[0];
        this.schedule(() => {
          if (this.phase === 'call' && bestOpt.strength > this.bidStrength) {
            this.applyCall(p, bestOpt.trump, bestOpt.strength);
          }
        }, this.botFast ? 15 : 400);
        return;
      }
      this.callPassed.add(p.seat);
    }
    this.checkCallEnd();
  }

  applyCall(p, trump, strength) {
    if (this.phase !== 'call' || strength <= this.bidStrength) return;
    this.trump = trump;
    this.bidderSeat = p.seat;
    this.bidStrength = strength;
    this.callPassed.clear();
    this.callPassed.add(p.seat);
    if (this.sj.roundNo === 1) {
      this.sj.bankerSeat = p.seat;
      this.sj.bankerTeam = p.team;
    }
    this.addLog('📢 ' + p.name + ' 亮主【' + SUIT_NAME[trump] + '】');
    this.broadcastAll();
    this.driveCallPhase();
  }

  checkCallEnd() {
    const canAnyHumanStillBid = this.players.some(p => {
      if (p.isBot || this.callPassed.has(p.seat) || p.seat === this.bidderSeat) return false;
      return this.availableCallOptions(p).length > 0;
    });
    if (!canAnyHumanStillBid && this.callPassed.size >= 3 && this.bidderSeat >= 0) {
      this.enterBuryPhase();
      return;
    }
    const allDone = this.players.every(p => p.seat === this.bidderSeat || this.callPassed.has(p.seat));
    if (allDone) {
      this.enterBuryPhase();
    }
  }

  enterBuryPhase() {
    this.clearTimers();
    if (!this.trump) {
      // 无人亮主，取底牌第 1 张非王牌花色为主，或无主
      const nonJoker = this.bottom.find(c => c.s !== 'j');
      this.trump = nonJoker ? nonJoker.s : 'nt';
      this.addLog('无人亮主，翻底牌定主为【' + SUIT_NAME[this.trump] + '】');
    }
    const banker = this.playerBySeat(this.sj.bankerSeat) || this.players[0];
    this.sj.bankerSeat = banker.seat;
    this.sj.bankerTeam = banker.team;
    banker.hand.push(...this.bottom);
    this.sortHand(banker.hand);
    this.bottom = [];
    this.phase = 'bury';
    this.turnIdx = banker.index;
    this.addLog('🎴 庄家 ' + banker.name + ' 拿进 ' + this.bottomSize + ' 张底牌，等待扣底');
    this.broadcastAll();
    if (banker.isBot) {
      this.schedule(() => this.botBury(banker), this.botFast ? 15 : 550);
    }
  }

  botBury(banker) {
    if (this.over || this.phase !== 'bury') return;
    const lv = this.currentLevel();
    const sorted = banker.hand.slice().sort((a, b) => {
      const ta = effectiveSuit(a, lv, this.trump) === 'trump' ? 1 : 0;
      const tb = effectiveSuit(b, lv, this.trump) === 'trump' ? 1 : 0;
      if (ta !== tb) return ta - tb; // 优先埋副牌
      const pa = cardPoints(a) > 0 ? 1 : 0;
      const pb = cardPoints(b) > 0 ? 1 : 0;
      if (pa !== pb) return pa - pb; // 尽量少埋分（无对时）
      return a.r - b.r;
    });
    const pickUids = sorted.slice(0, this.bottomSize).map(c => c.uid);
    this.applyBury(banker, pickUids);
  }

  applyBury(banker, uids) {
    if (this.phase !== 'bury' || banker.seat !== this.sj.bankerSeat) return;
    const set = new Set(uids);
    if (set.size !== this.bottomSize) {
      if (!banker.isBot) this.ctx.sendTo(banker.player, { t: 'Gerr', msg: '请选择刚好 ' + this.bottomSize + ' 张牌扣底' });
      return;
    }
    const buried = [];
    const rest = [];
    for (const c of banker.hand) {
      if (set.has(c.uid)) buried.push(c);
      else rest.push(c);
    }
    if (buried.length !== this.bottomSize) return;
    banker.hand = rest;
    this.bottom = buried;
    this.phase = 'play';
    this.turnIdx = banker.index;
    this.addLog('庄家 ' + banker.name + ' 完成扣底，正式开打！');
    this.broadcastAll();
    this.drivePlayBot();
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.playerBySeat(rawPlayer.seat);
    if (!p) return;

    if (this.phase === 'call') {
      if (data.passCall) {
        this.callPassed.add(p.seat);
        this.checkCallEnd();
        if (this.phase === 'call') this.broadcastAll();
        return;
      }
      if (data.callTrump) {
        const opts = this.availableCallOptions(p);
        const wanted = opts.find(o => o.trump === data.callTrump && (!data.strength || o.strength === data.strength)) ||
          opts.find(o => o.trump === data.callTrump);
        if (wanted) this.applyCall(p, wanted.trump, wanted.strength);
        return;
      }
    }

    if (this.phase === 'bury' && p.seat === this.sj.bankerSeat && Array.isArray(data.uids)) {
      this.applyBury(p, data.uids);
      return;
    }

    if (this.phase === 'play' && p.seat === this.players[this.turnIdx].seat && Array.isArray(data.uids)) {
      this.applyPlay(p, data.uids);
    }
  }

  applyPlay(p, uids) {
    const uniq = Array.from(new Set(uids));
    const cards = uniq.map(id => p.hand.find(c => c.uid === id)).filter(Boolean);
    if (!cards.length || cards.length !== uniq.length) return;
    const lv = this.currentLevel();
    const tr = this.trump;

    if (!this.trickLead) {
      // 首家出牌：仅支持单张 或 同牌面对子
      if (cards.length > 2) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '本规则仅支持单张或对子，无拖拉机与连对' });
        return;
      }
      if (cards.length === 2 && !sameCardFace(cards[0], cards[1])) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '两张出牌必须是完全相同的对子' });
        return;
      }
      const leadSuit = effectiveSuit(cards[0], lv, tr);
      this.removeCards(p, uniq);
      this.trickLead = { seat: p.seat, cards, suit: leadSuit };
      this.trickPlays = [{ seat: p.seat, cards }];
      this.trickBest = { seat: p.seat, cards };
      if (leadSuit === 'trump') {
        this.lastFx = { kind: 'lead_trump', bySeat: p.seat, name: p.name, seq: this.fxSeq++ };
        this.addLog('🔥 ' + p.name + ' 【调地主】打出主牌：' + this.fmtCards(cards));
      } else {
        this.lastFx = null;
        this.addLog(p.name + ' 首出 ' + this.fmtCards(cards));
      }
    } else {
      const err = validateFollow(p.hand, cards, this.trickLead.cards, lv, tr);
      if (err) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: err });
        return;
      }
      this.removeCards(p, uniq);
      this.trickPlays.push({ seat: p.seat, cards });
      const leadSuit = this.trickLead.suit;
      const playSuit = effectiveSuit(cards[0], lv, tr);
      const isKillAttempt = leadSuit !== 'trump' && cards.every(c => effectiveSuit(c, lv, tr) === 'trump');
      if (beatsPlay(cards, this.trickBest.cards, lv, tr, leadSuit)) {
        this.trickBest = { seat: p.seat, cards };
        if (isKillAttempt) {
          this.lastFx = { kind: 'kill', bySeat: p.seat, name: p.name, seq: this.fxSeq++ };
          this.addLog('⚔️ ' + p.name + ' 【杀】！用主牌压制：' + this.fmtCards(cards));
        } else {
          this.lastFx = null;
          this.addLog(p.name + ' 跟出 ' + this.fmtCards(cards) + (playSuit === 'trump' ? '' : ''));
        }
      } else {
        this.lastFx = null;
        this.addLog(p.name + ' 出牌 ' + this.fmtCards(cards));
      }
    }

    if (this.trickPlays.length < 4) {
      this.turnIdx = (this.turnIdx + 1) % 4;
      this.broadcastAll();
      this.drivePlayBot();
      return;
    }

    // 一墩 4 人出齐：结算本墩得分
    const winner = this.playerBySeat(this.trickBest.seat);
    const trickPts = this.trickPlays.reduce((sum, tp) =>
      sum + tp.cards.reduce((s, c) => s + cardPoints(c), 0), 0);
    if (winner.team !== this.sj.bankerTeam && trickPts > 0) {
      this.caughtPoints += trickPts;
      this.addLog('💰 ' + winner.name + '（闲家）赢下本墩 +' + trickPts + ' 分');
    } else {
      this.addLog('✓ ' + winner.name + ' 赢下本墩' + (trickPts ? '（庄家跑分 ' + trickPts + ' 分）' : ''));
    }

    this.lastTrick = {
      winnerSeat: winner.seat,
      plays: this.trickPlays,
      points: trickPts,
    };
    this.trickLead = null;
    this.trickPlays = [];
    this.trickBest = null;

    if (this.players.every(x => x.hand.length === 0)) {
      this.finishRound(winner);
      return;
    }

    this.turnIdx = winner.index;
    this.broadcastAll();
    this.drivePlayBot();
  }

  removeCards(p, uids) {
    const set = new Set(uids);
    p.hand = p.hand.filter(c => !set.has(c.uid));
  }

  fmtCards(cards) {
    return cards.map(c => c.r === 14 ? '大王' : c.r === 13 ? '小王' : SUIT_SYM[c.s] + RANKS[c.r]).join(' ');
  }

  finishRound(lastWinner) {
    this.over = true;
    this.phase = 'done';
    this.clearTimers();

    // 闲家抠底判定
    let kouDiPts = 0;
    if (lastWinner.team !== this.sj.bankerTeam) {
      const rawBottomPts = this.bottom.reduce((s, c) => s + cardPoints(c), 0);
      const mult = this.lastTrick && this.lastTrick.plays[0].cards.length === 2 ? 4 : 2;
      kouDiPts = rawBottomPts * mult;
      if (kouDiPts > 0) {
        this.caughtPoints += kouDiPts;
        this.addLog('🔥 闲家抠底成功！底分 ' + rawBottomPts + ' × ' + mult + ' = +' + kouDiPts + ' 分');
      }
    }

    const pts = this.caughtPoints;
    const prevBankerTeam = this.sj.bankerTeam;
    const idleTeam = 1 - prevBankerTeam;
    let winningTeam;
    let deltaLevel = 0;
    let nextBankerTeam = prevBankerTeam;
    let nextBankerSeat = this.sj.bankerSeat;
    let summary = '';

    if (this.deckCount === 1) {
      // 单副牌（100分制）：40 升1级，60 升2级，80 升3级
      if (pts >= 40) {
        winningTeam = idleTeam;
        nextBankerTeam = idleTeam;
        nextBankerSeat = (this.sj.bankerSeat + 1) % 4;
        deltaLevel = pts >= 80 ? 3 : pts >= 60 ? 2 : 1;
        summary = '闲家抓 ' + pts + ' 分（升 ' + deltaLevel + ' 级并上台）';
      } else {
        winningTeam = prevBankerTeam;
        nextBankerTeam = prevBankerTeam;
        nextBankerSeat = (this.sj.bankerSeat + 2) % 4; // 庄家对家轮庄
        deltaLevel = pts === 0 ? 3 : pts < 20 ? 2 : 1;
        summary = '闲家仅抓 ' + pts + ' 分（未满40分），庄家方升 ' + deltaLevel + ' 级';
      }
    } else {
      // 两副牌（200分制）：80 上台，120 升1级，160 升2级，200 升3级
      if (pts >= 80) {
        winningTeam = idleTeam;
        nextBankerTeam = idleTeam;
        nextBankerSeat = (this.sj.bankerSeat + 1) % 4;
        deltaLevel = pts >= 200 ? 3 : pts >= 160 ? 2 : pts >= 120 ? 1 : 0;
        summary = deltaLevel > 0 ? '闲家抓 ' + pts + ' 分（升 ' + deltaLevel + ' 级并上台）' : '闲家抓 ' + pts + ' 分（达80上台换庄）';
      } else {
        winningTeam = prevBankerTeam;
        nextBankerTeam = prevBankerTeam;
        nextBankerSeat = (this.sj.bankerSeat + 2) % 4;
        deltaLevel = pts === 0 ? 3 : pts < 40 ? 2 : 1;
        summary = '闲家仅抓 ' + pts + ' 分（未满80分），庄家方升 ' + deltaLevel + ' 级';
      }
    }

    const oldLv = this.sj.teamLevels[winningTeam];
    const nextLv = oldLv + deltaLevel;
    let grandClear = false;
    if (nextLv >= LEVEL_STEPS.length) {
      grandClear = true;
      this.sj.teamLevels = [0, 0];
      summary += ' · 🏆 已打过 A 大通关！下局重置回打 2';
    } else {
      this.sj.teamLevels[winningTeam] = nextLv;
    }
    this.sj.bankerTeam = nextBankerTeam;
    this.sj.bankerSeat = nextBankerSeat;
    this.sj.roundNo++;

    const winners = this.players.filter(p => p.team === winningTeam);
    winners.forEach(w => { this.score[w.name] = (this.score[w.name] || 0) + 1; });

    this.broadcastAll();
    this.ctx.finishRound({
      t: 'Gover',
      game: 'shengji',
      winnerTeam: winningTeam,
      caughtPoints: pts,
      grandClear,
      msg: summary + ' · 获胜方：' + winners.map(w => w.name).join('、') + '（每小局每人胜场 +1）',
    }, winners.map(w => w.seat));
    this.ctx.endGame();
  }

  drivePlayBot() {
    if (this.over || this.phase !== 'play') return;
    const p = this.players[this.turnIdx];
    if (!p || !p.isBot) return;
    this.schedule(() => {
      if (this.over || this.phase !== 'play' || this.players[this.turnIdx] !== p) return;
      const uids = this.botChoosePlay(p);
      this.applyPlay(p, uids);
    }, this.botFast ? 15 : 550);
  }

  botChoosePlay(p) {
    const lv = this.currentLevel();
    const tr = this.trump;
    if (!this.trickLead) {
      // 首出：若牌少或主极强则可调地主，否则出副牌最大单张/对子
      const sidePairs = this.deckCount === 2 ? findPairs(p.hand.filter(c => effectiveSuit(c, lv, tr) !== 'trump')) : [];
      if (sidePairs.length) return sidePairs[0].map(c => c.uid);
      const nonTrump = p.hand.filter(c => effectiveSuit(c, lv, tr) !== 'trump').sort((a, b) => b.r - a.r);
      if (nonTrump.length) return [nonTrump[0].uid];
      return [p.hand[0].uid];
    }

    const need = this.trickLead.cards.length;
    const leadSuit = this.trickLead.suit;
    const inSuit = p.hand.filter(c => effectiveSuit(c, lv, tr) === leadSuit);
    const partnerWinning = this.trickBest && this.playerBySeat(this.trickBest.seat).team === p.team;

    if (inSuit.length >= need) {
      if (need === 2) {
        const pairs = findPairs(inSuit);
        if (pairs.length) {
          const beater = pairs.find(pair => beatsPlay(pair, this.trickBest.cards, lv, tr, leadSuit));
          if (beater && !partnerWinning) return beater.map(c => c.uid);
          return pairs[pairs.length - 1].map(c => c.uid);
        }
        const sorted = inSuit.slice().sort((a, b) => cardPower(a, lv, tr, leadSuit) - cardPower(b, lv, tr, leadSuit));
        return [sorted[0].uid, sorted[1].uid];
      }
      const sorted = inSuit.slice().sort((a, b) => cardPower(a, lv, tr, leadSuit) - cardPower(b, lv, tr, leadSuit));
      const beater = sorted.find(c => beatsPlay([c], this.trickBest.cards, lv, tr, leadSuit));
      if (beater && !partnerWinning) return [beater.uid];
      if (partnerWinning) {
        const ptCard = sorted.find(c => cardPoints(c) > 0);
        if (ptCard) return [ptCard.uid];
      }
      return [sorted[0].uid];
    }

    // 缺门时
    const chosen = inSuit.slice();
    const remainNeed = need - chosen.length;
    const others = p.hand.filter(c => effectiveSuit(c, lv, tr) !== leadSuit);

    // 缺整门且对家没赢、且桌上有分或大牌，用主牌杀！
    if (inSuit.length === 0 && !partnerWinning) {
      const trumps = others.filter(c => effectiveSuit(c, lv, tr) === 'trump');
      if (need === 1 && trumps.length) {
        const sortedTr = trumps.sort((a, b) => cardPower(a, lv, tr, leadSuit) - cardPower(b, lv, tr, leadSuit));
        const killer = sortedTr.find(c => beatsPlay([c], this.trickBest.cards, lv, tr, leadSuit));
        if (killer) return [killer.uid];
      } else if (need === 2) {
        const tPairs = findPairs(trumps);
        const killer = tPairs.find(pair => beatsPlay(pair, this.trickBest.cards, lv, tr, leadSuit));
        if (killer) return killer.map(c => c.uid);
      }
    }

    // 垫垃圾牌
    const trash = others.slice().sort((a, b) => {
      const ta = effectiveSuit(a, lv, tr) === 'trump' ? 1 : 0;
      const tb = effectiveSuit(b, lv, tr) === 'trump' ? 1 : 0;
      if (ta !== tb) return ta - tb;
      if (partnerWinning) return cardPoints(b) - cardPoints(a);
      return cardPoints(a) - cardPoints(b) || a.r - b.r;
    });
    for (let i = 0; i < remainNeed; i++) chosen.push(trash[i]);
    return chosen.map(c => c.uid);
  }

  onPlayerLeave(rawPlayer) {
    const p = this.playerBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    this.over = true;
    this.clearTimers();
    this.ctx.broadcast({ t: 'Gover', msg: p.name + ' 离开牌桌，本局结束' });
    this.ctx.endGame();
  }

  onPlayerOffline(rawPlayer) {
    const p = this.playerBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    this.addLog(p.name + ' 暂时掉线，等待重连…');
    this.broadcastAll();
  }

  onPlayerRejoin() {
    if (!this.over) this.broadcastAll();
  }

  onPlayerJoin() {}
}

exports.meta = {
  id: 'shengji',
  name: '升级',
  category: 'board',
  seats: 4,
  minHumans: 1,
  fillTo: 4,
  allowBots: true,
  modes: [
    { id: 'double', name: '两副牌 (80分上台)', desc: '108张 · 80上台 / 120升1级' },
    { id: 'single', name: '单副牌 (40/60/80升级)', desc: '54张 · 40升1级 / 60升2级 / 80升3级' },
  ],
  desc: '4 人两两配合 · 单/双副可选 · 杀牌调主特效',
};
exports.Room = ShengjiRoom;
exports.logic = { effectiveSuit, cardPower, beatsPlay, validateFollow, newDecks };
