// 斗地主：发牌 / 叫分抢地主 / 完整牌型校验 / 规则 AI
// 牌编码: {r: 0..14, s: 0..3}; r: 3=0,4=1,...,A=11,2=12,小王=13,大王=14; 王的 s: 0=小 1=大
'use strict';

const RANK_NAMES = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2', '小王', '大王'];
const SUITS = ['♠', '♥', '♣', '♦'];

function newDeck() {
  const d = [];
  for (let r = 0; r < 13; r++) {
    for (let s = 0; s < 4; s++) d.push({ r: r, s: s });
  }
  d.push({ r: 13, s: 0 }); // 小王
  d.push({ r: 14, s: 1 }); // 大王
  return d;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

function cardKey(c) { return c.r + '-' + c.s; }
function sortByRank(cards) {
  return cards.slice().sort((a, b) => a.r - b.r || a.s - b.s);
}

// ---------- 牌型解析 ----------
// 返回 {type, rank, size, mainCount} 或 null
function parseCombo(cards) {
  const n = cards.length;
  if (n === 0) return null;
  const cnt = {};
  cards.forEach(c => { cnt[c.r] = (cnt[c.r] || 0) + 1; });
  const ranks = Object.keys(cnt).map(Number).sort((a, b) => a - b);

  if (n === 2 && cnt[13] === 1 && cnt[14] === 1) return { type: 'rocket', rank: 100, size: 2 };

  const quads = ranks.filter(r => cnt[r] === 4);
  const trios = ranks.filter(r => cnt[r] === 3);
  const pairs = ranks.filter(r => cnt[r] === 2);
  const singles = ranks.filter(r => cnt[r] === 1);

  if (n === 1) return { type: 'single', rank: cards[0].r, size: 1 };
  if (n === 2 && pairs.length === 1) return { type: 'pair', rank: pairs[0], size: 2 };
  if (n === 3 && trios.length === 1) return { type: 'trio', rank: trios[0], size: 3 };
  if (n === 4) {
    if (quads.length === 1) return { type: 'bomb', rank: quads[0], size: 4 };
    if (trios.length === 1) return { type: 'trio1', rank: trios[0], size: 4 };
  }
  if (n === 5 && trios.length === 1 && pairs.length === 1) {
    return { type: 'trio2', rank: trios[0], size: 5 };
  }
  // 顺子：>=5 连续，最大到 A(11)，不含 2/王
  if (n >= 5 && singles.length === n) {
    if (isConsecutive(ranks) && ranks[ranks.length - 1] <= 11) {
      return { type: 'straight', rank: ranks[0], size: n };
    }
  }
  // 连对：>=3 对连续，不含 2/王
  if (n >= 6 && n % 2 === 0 && pairs.length === n / 2 && singles.length === 0 && trios.length === 0) {
    if (isConsecutive(pairs) && pairs[pairs.length - 1] <= 11) {
      return { type: 'pairStraight', rank: pairs[0], size: n };
    }
  }
  // 飞机（不带/带单/带对）：连续三张组，不含 2
  const trioGroups = consecutiveRuns(trios.filter(r => r <= 11));
  for (const run of trioGroups) {
    const k = run.length;
    if (k >= 2) {
      const trioCards = k * 3;
      if (n === trioCards) return { type: 'airplane', rank: run[0], size: n, mainCount: k };
      if (n === trioCards + k && quads.length === 0) {
        // 带单：剩余为 k 张单（对子拆开也算单）
        return { type: 'plane1', rank: run[0], size: n, mainCount: k };
      }
      if (n === trioCards + k * 2 && quads.length === 0) {
        // 带对：剩余为 k 个对子
        const rest = {};
        cards.forEach(c => { if (run.indexOf(c.r) < 0 || cnt[c.r] > 3) rest[c.r] = (rest[c.r] || 0) + 1; });
        const restPairs = Object.keys(rest).filter(r => rest[r] === 2);
        // 简化：剩余全是对子且数量恰好 k
        const restCards = cards.filter(c => cnt[c.r] < 3 || run.indexOf(c.r) < 0);
        const rc = {};
        restCards.forEach(c => { rc[c.r] = (rc[c.r] || 0) + 1; });
        const allPairs = Object.keys(rc).every(r => rc[r] === 2);
        if (allPairs) return { type: 'plane2', rank: run[0], size: n, mainCount: k };
      }
      // 纯飞机带翅膀的连体形式不再细分
    }
  }
  // 四带二 / 四带两对
  if (n === 6 && quads.length === 1) {
    return { type: 'four2', rank: quads[0], size: 6 };
  }
  if (n === 8 && quads.length === 1) {
    const rest = cards.filter(c => c.r !== quads[0]);
    const rc = {};
    rest.forEach(c => { rc[c.r] = (rc[c.r] || 0) + 1; });
    const vals = Object.keys(rc).map(Number);
    if (vals.every(r => cnt[r] >= 2) && rest.length === 4) {
      // 两对（或一对+两单按严格规则不算，这里允许两对形式）
      const ok = vals.every(r => rc[r] === 2) || vals.every(r => rc[r] === 1);
      if (vals.every(r => rc[r] === 2)) return { type: 'four2pair', rank: quads[0], size: 8 };
    }
    return { type: 'four2', rank: quads[0], size: 6 }; // n=8 不可能，保守
  }
  return null;
}

function isConsecutive(sortedRanks) {
  for (let i = 1; i < sortedRanks.length; i++) {
    if (sortedRanks[i] !== sortedRanks[i - 1] + 1) return false;
  }
  return true;
}

function consecutiveRuns(sortedUnique) {
  const runs = [];
  let cur = [];
  for (const r of sortedUnique) {
    if (cur.length && r !== cur[cur.length - 1] + 1) {
      if (cur.length) runs.push(cur);
      cur = [];
    }
    cur.push(r);
  }
  if (cur.length) runs.push(cur);
  return runs;
}

// A 是否大过 B（B 为桌面牌型或 null）
function canBeat(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.type === 'rocket') return true;
  if (b.type === 'rocket') return false;
  if (a.type === 'bomb') {
    if (b.type === 'bomb') return a.rank > b.rank;
    return true;
  }
  if (b.type === 'bomb') return false;
  if (a.type !== b.type || a.size !== b.size) return false;
  return a.rank > b.rank;
}

// ---------- AI ----------
function handValue(hand) {
  const cnt = {};
  hand.forEach(c => { cnt[c.r] = (cnt[c.r] || 0) + 1; });
  let v = 0;
  if (cnt[14]) v += 4;
  if (cnt[13]) v += 3;
  Object.keys(cnt).forEach(r => {
    const n = cnt[r];
    if (n === 4) v += 3;
    if (Number(r) === 12) v += n * 0.5;
    if (Number(r) === 11) v += n * 0.3;
  });
  return v;
}

// 手牌拆解（贪心，供 AI 出牌与整手评估）
function decompose(hand) {
  const cnt = {};
  hand.forEach(c => { cnt[c.r] = (cnt[c.r] || 0) + 1; });
  const combos = [];
  const use = (r, n) => {
    const cards = hand.filter(c => c.r === r).slice(0, n);
    return cards;
  };
  const avail = {};
  Object.keys(cnt).forEach(r => avail[r] = cnt[r]);

  // 王炸
  if (avail[13] && avail[14]) {
    combos.push({ type: 'rocket', rank: 100, size: 2, cards: hand.filter(c => c.r >= 13) });
    avail[13] = 0; avail[14] = 0;
  }
  // 连对
  const pairRanks = Object.keys(avail).map(Number).filter(r => avail[r] >= 2 && r <= 11).sort((a, b) => a - b);
  const runs = consecutiveRuns(pairRanks);
  runs.forEach(run => {
    for (let start = 0; start + 3 <= run.length; start++) {
      // 只拆最长的
    }
  });
  // 简化：取最长连段全部
  runs.forEach(run => {
    if (run.length >= 3) {
      const cards = [];
      for (const r of run) cards.push(...hand.filter(c => c.r === r).slice(0, 2));
      if (cards.length >= 6) {
        combos.push({ type: 'pairStraight', rank: run[0], size: cards.length, cards: cards });
        for (const r of run) avail[r] -= 2;
      }
    }
  });
  // 顺子
  const singleRanks = Object.keys(avail).map(Number).filter(r => avail[r] >= 1 && r <= 11).sort((a, b) => a - b);
  let run = [];
  for (const r of singleRanks) {
    if (run.length && r !== run[run.length - 1] + 1) {
      if (run.length >= 5) takeStraight(run);
      run = [];
    }
    run.push(r);
  }
  if (run.length >= 5) takeStraight(run);
  function takeStraight(rr) {
    const cards = [];
    for (const r of rr) cards.push(hand.find(c => c.r === r));
    if (cards.length >= 5) {
      combos.push({ type: 'straight', rank: rr[0], size: cards.length, cards: cards });
      for (const r of rr) avail[r]--;
    }
  }
  // 三条 / 飞机
  const trioRanks = Object.keys(avail).map(Number).filter(r => avail[r] >= 3 && r <= 11).sort((a, b) => a - b);
  const trioRuns = consecutiveRuns(trioRanks);
  trioRuns.forEach(tr => {
    if (tr.length >= 2) {
      const cards = [];
      for (const r of tr) cards.push(...hand.filter(c => c.r === r).slice(0, 3));
      combos.push({ type: 'airplane', rank: tr[0], size: cards.length, cards: cards });
      for (const r of tr) avail[r] -= 3;
    } else if (tr.length === 1) {
      const cards = hand.filter(c => c.r === tr[0]).slice(0, 3);
      combos.push({ type: 'trio', rank: tr[0], size: 3, cards: cards });
      avail[tr[0]] -= 3;
    }
  });
  // 三带一（把最小单挂上去）
  combos.filter(c => c.type === 'trio').forEach(c => {
    const singleRanks2 = Object.keys(avail).map(Number).filter(r => avail[r] >= 1 && r !== c.rank).sort((a, b) => a - b);
    if (singleRanks2.length) {
      const extra = hand.find(x => x.r === singleRanks2[0] && avail[x.r] > 0);
      if (extra) {
        c.cards.push(extra);
        c.type = 'trio1'; c.size = 4;
        avail[extra.r]--;
      }
    }
  });
  // 剩余：对子、单张
  Object.keys(avail).map(Number).sort((a, b) => a - b).forEach(r => {
    while (avail[r] >= 2) {
      combos.push({ type: 'pair', rank: r, size: 2, cards: hand.filter(c => c.r === r).slice(0, 2) });
      avail[r] -= 2;
    }
    if (avail[r] === 1) {
      combos.push({ type: 'single', rank: r, size: 1, cards: [hand.find(c => c.r === r)] });
      avail[r] -= 1;
    }
  });
  // 炸弹保留单独列出
  Object.keys(cnt).map(Number).forEach(r => {
    if (cnt[r] === 4) {
      combos.push({ type: 'bomb', rank: r, size: 4, cards: hand.filter(c => c.r === r) });
    }
  });
  return combos;
}

function botBid(hand) {
  const v = handValue(hand);
  if (v >= 7) return 3;
  if (v >= 5) return 2;
  if (v >= 3) return 1;
  return 0;
}

// ---------- 房间 ----------
class DoudizhuRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.score = ctx.room.score || (ctx.room.score = Object.create(null)); // 跨局累计
    this.over = false;
    this.phase = null;
    this.timers = [];
  }

  later(seat) { return (seat + 1) % 3; }

  start() {
    this.deal();
  }

  destroy() { this.timers.forEach(t => clearTimeout(t)); }

  schedule(fn, ms) { this.timers.push(setTimeout(fn, ms)); }

  deal() {
    this.over = false;
    this.mult = 1;
    this.lastPlay = null; // {combo, cards, player}
    this.passCount = 0;
    this.turn = null;
    this.players = this.ctx.players().slice(0, 3);
    while (this.players.length < 3) {
      // 理论上 start 前已补满，防御
      this.players.push({ seat: this.players.length, name: '机器人', isBot: true, conn: null });
    }
    const deck = shuffle(newDeck());
    this.hands = [deck.slice(0, 17), deck.slice(17, 34), deck.slice(34, 51)];
    this.bottom = deck.slice(51, 54);
    this.hands.forEach(h => sortByRank(h));
    this.landlord = null;
    this.bidTurn = Math.floor(Math.random() * 3);
    this.bids = [null, null, null];
    this.highestBid = 0;
    this.phase = 'bid';
    this.broadcastAll();
    this.botBidStep();
  }

  broadcastAll(notice) {
    this.players.forEach((p, i) => {
      const msg = {
        t: 'Gstate',
        yourIndex: i,
        phase: this.phase,
        hands: this.hands.map((h, j) => j === i ? sortByRank(h) : h.map(() => ({ r: -1, s: 0 }))),
        handCounts: this.hands.map(h => h.length),
        bottom: this.bottom,
        landlord: this.landlord,
        turn: this.phase === 'bid' ? this.bidTurn : this.turn,
        bids: this.bids,
        highestBid: this.highestBid,
        lastPlay: this.lastPlay ? { cards: this.lastPlay.cards, player: this.lastPlay.player, comboType: this.lastPlay.combo.type } : null,
        tableCards: this.lastPlay ? this.lastPlay.cards : [],
        names: this.players.map(p => p.name),
        isBot: this.players.map(p => p.isBot),
        mult: this.mult,
        score: this.score,
        over: this.over,
        notice: notice || null,
      };
      this.ctx.sendTo(p, msg);
    });
  }

  botBidStep() {
    const i = this.bidTurn;
    const p = this.players[i];
    if (p && p.isBot) {
      this.schedule(() => {
        if (this.over || this.phase !== 'bid' || this.bidTurn !== i) return;
        const bid = Math.min(3, botBid(this.hands[i]));
        this.onAction(p, { bid: bid > this.highestBid ? bid : 0 });
      }, 600);
    }
  }

  onAction(player, d) {
    if (this.over) return;
    const idx = this.players.findIndex(p => p === player);
    if (idx < 0) return;
    if (this.phase === 'bid') {
      this.onBid(idx, d.bid || 0);
    } else if (this.phase === 'play') {
      if (d.play) this.onPlay(idx, d.play, player);
      else if (d.pass) this.onPass(idx, player);
      else if (d.getHint) this.sendHint(idx, player);
    }
  }

  onBid(idx, bid) {
    if (idx !== this.bidTurn) return;
    if (bid > 0 && bid <= this.highestBid) bid = 0;
    if (bid > this.highestBid) this.highestBid = bid;
    this.bids[idx] = bid;
    this.broadcastAll();
    // 找下一个叫分者
    let next = this.later(idx);
    let allBid = this.bids.every(b => b !== null);
    if (this.highestBid === 3 || (allBid && this.highestBid > 0)) {
      this.setLandlord(this.bids.indexOf(this.highestBid));
      return;
    }
    if (allBid) {
      // 全不叫 → 重发
      this.broadcastAll('全部不叫，重新发牌');
      this.schedule(() => this.deal(), 1200);
      return;
    }
    this.bidTurn = next;
    this.broadcastAll();
    this.botBidStep();
  }

  setLandlord(idx) {
    this.landlord = idx;
    this.mult = Math.max(1, this.highestBid);
    this.hands[idx] = this.hands[idx].concat(this.bottom);
    sortByRank(this.hands[idx]);
    this.phase = 'play';
    this.turn = idx;
    this.lastPlay = null;
    this.passCount = 0;
    this.broadcastAll('地主: ' + this.players[idx].name + '（' + this.highestBid + ' 分）');
    this.botStep();
  }

  sendHint(idx, player) {
    const hint = this.findHint(idx);
    if (player.conn) this.ctx.sendTo(player, { t: 'Ghint', cards: hint || [] });
  }

  onPlay(idx, cards, player) {
    if (idx !== this.turn) return;
    const hand = this.hands[idx];
    const keys = {};
    hand.forEach(c => keys[cardKey(c)] = true);
    const chosen = [];
    for (const c of cards) {
      const k = (c.r) + '-' + (c.s);
      if (!keys[k]) {
        if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '手牌里没有这张牌' });
        return;
      }
      chosen.push(c);
    }
    if (chosen.length !== cards.length) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '牌重复' });
      return;
    }
    const combo = parseCombo(chosen);
    if (!combo) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '不合法的牌型' });
      return;
    }
    if (this.lastPlay && this.lastPlay.player !== idx) {
      if (!canBeat(combo, this.lastPlay.combo)) {
        if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '管不上上家的牌' });
        return;
      }
    } else if (this.lastPlay && this.lastPlay.player === idx) {
      // 不可能：两人不要后回到自己，lastPlay 清空
    }
    // 出牌
    const chosenKeys = {};
    chosen.forEach(c => chosenKeys[cardKey(c)] = true);
    this.hands[idx] = hand.filter(c => !chosenKeys[cardKey(c)]);
    if (combo.type === 'bomb' || combo.type === 'rocket') this.mult *= 2;
    this.lastPlay = { combo: combo, cards: chosen, player: idx };
    this.passCount = 0;
    if (this.hands[idx].length === 0) { this.win(idx); return; }
    this.turn = this.later(idx);
    this.broadcastAll();
    this.botStep();
  }

  onPass(idx, player) {
    if (idx !== this.turn) return;
    if (!this.lastPlay) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '你是首轮出牌，不能不要' });
      return;
    }
    this.passCount++;
    if (this.passCount >= 2) {
      // 两家不要 → 清空桌面，由最后出牌者继续
      this.turn = this.lastPlay.player;
      this.lastPlay = null;
      this.passCount = 0;
      this.broadcastAll(this.players[idx].name + ' 不要，新一轮');
      this.botStep();
      return;
    }
    this.turn = this.later(idx);
    this.broadcastAll(this.players[idx].name + ' 不要');
    this.botStep();
  }

  findHint(idx) {
    const hand = this.hands[idx];
    if (!this.lastPlay || this.lastPlay.player === idx) {
      // 自由出：选最小组合
      const combos = decompose(hand).filter(c => c.type !== 'bomb' && c.type !== 'rocket');
      combos.sort((a, b) => a.rank - b.rank || a.size - b.size);
      return combos.length ? combos[0].cards : (decompose(hand)[0] || { cards: hand.slice(0, 1) }).cards;
    }
    // 尝试所有单张/对子/组合找到能管的
    const target = this.lastPlay.combo;
    const byRank = {};
    hand.forEach(c => { (byRank[c.r] = byRank[c.r] || []).push(c); });
    // 同类型
    const candidates = [];
    if (target.type === 'single') {
      Object.keys(byRank).map(Number).forEach(r => {
        if (r > target.rank) candidates.push({ combo: { type: 'single', rank: r, size: 1 }, cards: [byRank[r][0]] });
      });
    } else if (target.type === 'pair') {
      Object.keys(byRank).map(Number).forEach(r => {
        if (r > target.rank && byRank[r].length >= 2) candidates.push({ combo: { type: 'pair', rank: r, size: 2 }, cards: byRank[r].slice(0, 2) });
      });
    } else {
      // 复杂牌型：尝试手牌所有子集里的同型组合（枚举拆解）
      const combos = decompose(hand);
      combos.forEach(c => {
        if (c.type === target.type && c.size === target.size && c.rank > target.rank) {
          candidates.push({ combo: c, cards: c.cards });
        }
      });
    }
    candidates.sort((a, b) => a.combo.rank - b.combo.rank);
    if (candidates.length) return candidates[0].cards;
    // 炸弹
    const combos = decompose(hand);
    const bomb = combos.find(c => c.type === 'bomb');
    if (bomb && (target.rank >= 10 || hand.length <= 6)) return bomb.cards;
    const rocket = combos.find(c => c.type === 'rocket');
    if (rocket && hand.length <= 6) return rocket.cards;
    return null;
  }

  botStep() {
    if (this.over) return;
    const idx = this.turn;
    const p = this.players[idx];
    if (p && p.isBot) {
      this.schedule(() => {
        if (this.over || this.turn !== idx || !this.hands[idx] || !this.hands[idx].length) return;
        if (!this.lastPlay || this.lastPlay.player === idx) {
          // 自由出牌
          const combos = decompose(this.hands[idx]);
          const normal = combos.filter(c => c.type !== 'bomb' && c.type !== 'rocket');
          // 一手出完直接赢
          const finisher = combos.find(c => c.cards.length === this.hands[idx].length);
          if (finisher) { this.onPlay(idx, finisher.cards, p); return; }
          normal.sort((a, b) => a.rank - b.rank || a.size - b.size);
          if (normal.length) {
            // 剩两手时先出大的
            const c = (normal.length === 2 && this.hands[idx].length <= 4) ? normal[normal.length - 1] : normal[0];
            this.onPlay(idx, c.cards, p);
          } else {
            const c = combos[0];
            this.onPlay(idx, c.cards, p);
          }
        } else {
          const hint = this.findHint(idx);
          if (hint) this.onPlay(idx, hint, p);
          else this.onPass(idx, p);
        }
      }, 700);
    }
  }

  win(winnerIdx) {
    this.over = true;
    const landlordWin = winnerIdx === this.landlord;
    let s = this.mult;
    const names = this.players.map(p => p.name);
    names.forEach((n, i) => {
      this.score[n] = (this.score[n] || 0);
      const isLandlord = i === this.landlord;
      if (landlordWin) this.score[n] += isLandlord ? 2 * s : -s;
      else this.score[n] += isLandlord ? -2 * s : s;
    });
    const winners = this.players.filter((p, i) => (i === this.landlord) === landlordWin);
    const winnerNames = winners.map(p => p.name).join('、');
    this.broadcastAll();
    this.ctx.finishRound({
      t: 'Gover',
      winner: landlordWin ? 'landlord' : 'farmer',
      msg: (landlordWin ? '地主' : '农民') + '胜利: ' + winnerNames + '（底分' + this.highestBid + ' × 倍数' + this.mult + '）',
    }, winners.map(p => p.seat));
    this.ctx.endGame();
  }

  onPlayerLeave(p) {
    const idx = this.players.indexOf(p);
    if (idx < 0) return;
    this.over = true;
    this.broadcastAll();
    this.ctx.broadcast({ t: 'Gover', msg: p.name + ' 离开，游戏结束' });
    this.ctx.endGame();
  }
  onPlayerOffline(p) { this.broadcastAll(p.name + ' 掉线，等待重连…'); }
  onPlayerRejoin(p) { this.broadcastAll(); }
  onPlayerJoin() {}
}

exports.meta = {
  id: 'doudizhu', name: '斗地主', category: 'board', seats: 3,
  desc: '叫分制 · 全牌型 · AI补位',
};
exports.Room = DoudizhuRoom;
exports.logic = { parseCombo, canBeat, newDeck, decompose, botBid, RANK_NAMES, SUITS };
