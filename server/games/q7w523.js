// 7王523：2-4 人，每人 5 张起手
// 规则（按用户描述实现）：
//  - 单张大小: 7 > 王 > 5 > 2 > 3 > A > K > Q > J > 10 > 9 > 8 > 6 > 4
//  - 可以出单张 / 对子 / 三张（同点数）
//  - 后手可以出"更大"的同数量牌（管），或"同点数"（跟），或不要
//  - 没人再出时，最后出牌者赢下这轮：先补牌到 5 张，然后其余人依次补牌，之后由他先出
//  - 牌库抽完后无法补牌，先出完手牌者获胜
// 牌编码: {r: 0..14, s: 0..3} 与斗地主一致；小王13 大王14 都算"王"
'use strict';

const HAND_SIZE = 5;

// 权力表：牌力（越大越强）
const POW = {
  1: 0,  // 4
  3: 1,  // 6
  5: 2,  // 8
  6: 3,  // 9
  7: 4,  // 10
  8: 5,  // J
  9: 6,  // Q
  10: 7, // K
  11: 8, // A
  0: 9,  // 3
  12: 10, // 2
  13: 12, // 王（大小王同权）
  14: 12,
  2: 11, // 5
  4: 13, // 7
};

const RANK_TEXT = {
  0: '3', 1: '4', 2: '5', 3: '6', 4: '7', 5: '8', 6: '9', 7: '10',
  8: 'J', 9: 'Q', 10: 'K', 11: 'A', 12: '2', 13: '王', 14: '王',
};

function newDeck() {
  const d = [];
  for (let r = 0; r < 13; r++) for (let s = 0; s < 4; s++) d.push({ r: r, s: s });
  d.push({ r: 13, s: 0 });
  d.push({ r: 14, s: 1 });
  return d;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// 牌的有效点数（大小王合并为 13）
function effRank(c) { return c.r >= 13 ? 13 : c.r; }

// cards 是否是合法组合：同点数 1/2/3 张
function parseCombo(cards) {
  if (!cards || cards.length < 1 || cards.length > 3) return null;
  const er = effRank(cards[0]);
  for (const c of cards) {
    if (effRank(c) !== er) return null;
  }
  // 对子/三张用同一个 deck 时可能点数相同但花色不同——大小王只有两张，三张王不可能
  if (er === 13 && cards.length === 3) return null;
  return { size: cards.length, rank: er, pow: POW[er] };
}

function canFollow(combo, table) {
  // table: {size, pow} —— 必须同数量：更大(管) 或 同点数(跟)
  if (combo.size !== table.size) return false;
  return combo.pow >= table.pow;
}

function sortHand(cards) {
  return cards.slice().sort((a, b) => (POW[effRank(a)] - POW[effRank(b)]) || (a.r - b.r) || (a.s - b.s));
}

// ---------- AI ----------
// 找出手里某点数的所有同点数牌
function findCombos(hand) {
  const byEr = {};
  hand.forEach(c => {
    const er = effRank(c);
    (byEr[er] = byEr[er] || []).push(c);
  });
  return byEr;
}

// 领出：优先出牌力最小的组合；王/7 尽量留（除非只剩它们）
function botLead(hand) {
  const byEr = findCombos(hand);
  const ranks = Object.keys(byEr).map(Number).sort((a, b) => POW[a] - POW[b]);
  for (const er of ranks) {
    const group = byEr[er];
    if (POW[er] <= 8) { // A 及以下随便出，优先出多张
      const size = Math.min(3, group.length);
      return group.slice(0, size);
    }
  }
  // 只剩大牌：出最小的
  const er = ranks[0];
  return byEr[er].slice(0, Math.min(3, byEr[er].length));
}

// 跟牌：找最小的可管/可跟组合
function botFollow(hand, table) {
  const byEr = findCombos(hand);
  const ranks = Object.keys(byEr).map(Number).sort((a, b) => POW[a] - POW[b]);
  let best = null;
  for (const er of ranks) {
    const group = byEr[er];
    if (group.length < table.size) continue;
    const combo = parseCombo(group.slice(0, table.size));
    if (canFollow(combo, table)) {
      best = { combo: combo, cards: group.slice(0, table.size) };
      break;
    }
  }
  if (!best) return null;
  // 策略：跟大牌（王/7）时要慎重——除非桌面就是大牌，或自己快出完了
  const pow = best.combo.pow;
  const handAlmost = hand.length <= best.combo.size + 1;
  if (pow >= 12 && table.pow < 12 && !handAlmost) return null;
  return best;
}

// ---------- 房间 ----------
class Q7w523Room {
  constructor(ctx) {
    this.ctx = ctx;
    this.score = ctx.room.score || (ctx.room.score = Object.create(null));
    this.over = false;
    this.timers = [];
  }

  start() {
    this.players = this.ctx.players();
    this.n = this.players.length;
    this.deck = shuffle(newDeck());
    this.hands = this.players.map(() => []);
    for (let i = 0; i < HAND_SIZE; i++) {
      this.players.forEach((p, idx) => this.hands[idx].push(this.deck.pop()));
    }
    this.hands.forEach(h => sortHand(h));
    this.leader = Math.floor(Math.random() * this.n); // 首轮随机先出
    this.table = null; // {size, pow, rank, cards, player}
    this.passCount = 0;
    this.turn = this.leader;
    this.phase = 'play';
    this.over = false;
    this.broadcastAll('游戏开始，' + this.players[this.leader].name + ' 先出');
    this.botStep();
  }

  destroy() { this.timers.forEach(t => clearTimeout(t)); }
  schedule(fn, ms) { this.timers.push(setTimeout(fn, ms)); }

  later(seat) { return (seat + 1) % this.n; }

  broadcastAll(notice) {
    this.players.forEach((p, i) => {
      this.ctx.sendTo(p, {
        t: 'Gstate',
        yourIndex: i,
        hands: this.hands.map((h, j) => j === i ? sortHand(h) : h.map(() => ({ r: -1, s: 0 }))),
        handCounts: this.hands.map(h => h.length),
        names: this.players.map(p2 => p2.name),
        isBot: this.players.map(p2 => p2.isBot),
        deckLeft: this.deck.length,
        table: this.table ? { cards: this.table.cards, player: this.table.player, size: this.table.size } : null,
        turn: this.turn,
        leader: this.leader,
        over: this.over,
        score: this.score,
        notice: notice || null,
      });
    });
  }

  onAction(player, d) {
    if (this.over) return;
    const idx = this.players.indexOf(player);
    if (idx < 0 || idx !== this.turn) return;
    if (d.play) this.onPlay(idx, d.play, player);
    else if (d.pass) this.onPass(idx, player);
  }

  onPlay(idx, cards, player) {
    const hand = this.hands[idx];
    const chosenKeys = {};
    const chosen = [];
    let bad = false;
    for (const c of cards) {
      const found = hand.find(h => h.r === c.r && h.s === c.s && !chosenKeys[h.r + '-' + h.s]);
      if (!found) { bad = true; break; }
      chosenKeys[found.r + '-' + found.s] = true;
      chosen.push(found);
    }
    if (bad || !chosen.length) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '手牌不对' });
      return;
    }
    const combo = parseCombo(chosen);
    if (!combo) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '必须是同点数的 1/2/3 张' });
      return;
    }
    if (this.table && !canFollow(combo, this.table)) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '管不上（需同数量且更大，或同点数“跟”）' });
      return;
    }
    const isFollow = this.table && combo.pow === this.table.pow && combo.rank === this.table.rank;
    // 出牌
    const rest = [];
    const used = {};
    chosen.forEach(c => used[c.r + '-' + c.s] = true);
    hand.forEach(c => { if (!used[c.r + '-' + c.s]) rest.push(c); });
    this.hands[idx] = rest;
    this.table = { size: combo.size, pow: combo.pow, rank: combo.rank, cards: chosen, player: idx, follow: !!isFollow };
    this.passCount = 0;
    // 出完手牌且牌库空 → 胜利
    if (this.hands[idx].length === 0 && this.deck.length === 0) {
      this.win(idx, '出完手牌');
      return;
    }
    this.turn = this.later(idx);
    this.broadcastAll();
    this.botStep();
  }

  onPass(idx, player) {
    if (this.table && this.table.player === idx) {
      // 轮到自己跟自己的牌？不可能（passCount 达标后已清桌），防御
      return;
    }
    if (!this.table) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '你是本轮首家，必须出牌' });
      return;
    }
    this.passCount++;
    if (this.passCount >= this.n - 1) {
      // 本轮结束：最后出牌者赢，先补牌
      const winner = this.table.player;
      this.leader = winner;
      this.table = null;
      this.passCount = 0;
      this.refill(winner);
      if (this.checkDeckEmptyWin()) return;
      this.turn = winner;
      this.broadcastAll(this.players[winner].name + ' 拿下本轮，开始补牌');
      this.botStep();
      return;
    }
    this.broadcastAll(this.players[idx].name + ' 不要');
    this.turn = this.later(idx);
    this.botStep();
  }

  // 从赢家开始按座次补牌到 5 张
  refill(winner) {
    for (let k = 0; k < this.n; k++) {
      const idx = (winner + k) % this.n;
      while (this.hands[idx].length < HAND_SIZE && this.deck.length > 0) {
        this.hands[idx].push(this.deck.pop());
      }
      sortHand(this.hands[idx]);
    }
  }

  // 牌库空且有人手牌为空 → 结束
  checkDeckEmptyWin() {
    if (this.deck.length > 0) return false;
    const empty = this.hands.findIndex(h => h.length === 0);
    if (empty >= 0) {
      this.win(empty, '牌库抽完，先出完手牌');
      return true;
    }
    return false;
  }

  win(idx, why) {
    this.over = true;
    const name = this.players[idx].name;
    this.score[name] = (this.score[name] || 0) + 1;
    this.broadcastAll();
    this.ctx.finishRound({
      t: 'Gover',
      winner: idx,
      msg: name + ' 获胜（' + why + '）  ·  累计胜场: ' +
        Object.keys(this.score).map(n => n + ' ' + this.score[n] + '胜').join('  '),
    }, [this.players[idx].seat]);
    this.ctx.endGame();
  }

  botStep() {
    if (this.over) return;
    const idx = this.turn;
    const p = this.players[idx];
    if (p && p.isBot) {
      this.schedule(() => {
        if (this.over || this.turn !== idx) return;
        if (!this.table || this.table.player === idx) {
          // 自由领出
          this.onPlay(idx, botLead(this.hands[idx]), p);
        } else {
          const f = botFollow(this.hands[idx], this.table);
          if (f) this.onPlay(idx, f.cards, p);
          else this.onPass(idx, p);
        }
      }, 600);
    }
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
  id: 'q7w523', name: '7王523', category: 'board', seats: 4,
  desc: '2-4人 · 7>王>5>2>3 · 管与跟 · 补牌到5张',
};
exports.Room = Q7w523Room;
exports.logic = { parseCombo, canFollow, POW, RANK_TEXT, newDeck, sortHand, effRank, botLead, botFollow };
