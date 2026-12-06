// 骗子酒馆（Liar's Bar）：支持【扑克牌骗局】与【大话骰】双模式 · 俄罗斯左轮淘汰 · AI 机器人陪玩
'use strict';
const { shuffle } = require('./duel');

const CARD_DECK_TEMPLATE = [
  'Q', 'Q', 'Q', 'Q', 'Q', 'Q',
  'K', 'K', 'K', 'K', 'K', 'K',
  'A', 'A', 'A', 'A', 'A', 'A',
  'JOKER', 'JOKER',
];
const MAIN_RANKS = ['Q', 'K', 'A'];
const TURN_MS = 28000;

class LiarsBarRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.mode = (ctx.gameMode && ctx.gameMode() === 'dice') ? 'dice' : 'cards';
    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    this.players = raw.map(p => ({
      seat: p.seat,
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      alive: true,
      bulletPos: Math.floor(Math.random() * 6),
      shotsFired: 0,
      hand: [], // 扑克模式手牌
      dice: [], // 骰子模式骰子
    }));

    this.round = 0;
    this.turnIdx = 0; // players 数组下标
    this.phase = 'play'; // play | roulette | done
    this.targetRank = 'Q';
    this.lastPlay = null; // 扑克: { seat, name, cards: [...], count }
    this.curBid = null;   // 骰子: { seat, name, count, face }
    this.onesWild = true;
    this.lastReveal = null;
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
    if (this.logs.length > 35) this.logs.shift();
  }

  alivePlayers() {
    return this.players.filter(p => p.alive);
  }

  pBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  start() {
    this.startRound(0);
  }

  startRound(preferredSeatIdx) {
    this.clearTimers();
    const alive = this.alivePlayers();
    if (alive.length <= 1) {
      this.finishWinner();
      return;
    }

    this.round++;
    this.phase = 'play';
    this.lastPlay = null;
    this.curBid = null;
    this.onesWild = true;

    if (this.mode === 'cards') {
      this.targetRank = MAIN_RANKS[Math.floor(Math.random() * MAIN_RANKS.length)];
      // 每局最多 6 人各 5 张需要 30 张时按需扩充整副酒馆牌比例，保证人人满 5 张
      let pool = [];
      const setsNeeded = Math.max(1, Math.ceil((alive.length * 5) / CARD_DECK_TEMPLATE.length));
      for (let i = 0; i < setsNeeded; i++) pool.push(...CARD_DECK_TEMPLATE);
      const deck = shuffle(pool);
      for (const p of this.players) {
        p.hand = p.alive ? deck.splice(0, 5) : [];
      }
      this.addLog('🃏 第 ' + this.round + ' 轮开始！本轮主牌为【' + this.targetRank + '】（含 2 张小丑万能牌）');
    } else {
      for (const p of this.players) {
        p.dice = p.alive
          ? Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 6))
          : [];
      }
      this.addLog('🎲 第 ' + this.round + ' 轮开始！每人摇出 5 颗骰子（1 点初始作万能骰）');
    }

    // 找到有效起始行动座位
    let idx = (preferredSeatIdx % this.players.length + this.players.length) % this.players.length;
    for (let step = 0; step < this.players.length; step++) {
      const cand = (idx + step) % this.players.length;
      if (this.players[cand].alive) {
        this.turnIdx = cand;
        break;
      }
    }
    this.scheduleTurn();
  }

  nextPlayableIdx(fromIdx) {
    const n = this.players.length;
    for (let step = 1; step <= n; step++) {
      const cand = (fromIdx + step) % n;
      const p = this.players[cand];
      if (!p.alive) continue;
      if (this.mode === 'cards' && p.hand.length === 0) continue;
      return cand;
    }
    return fromIdx;
  }

  scheduleTurn() {
    this.clearTimers();
    if (this.over) return;
    const cur = this.players[this.turnIdx];
    if (!cur || !cur.alive) {
      this.startRound(this.turnIdx + 1);
      return;
    }
    // 扑克模式下若已无其他有手牌玩家且场上有 lastPlay，直接触发开牌
    if (this.mode === 'cards' && cur.hand.length === 0 && this.lastPlay) {
      this.resolveCardChallenge(cur);
      return;
    }
    this.broadcastAll();

    if (cur.isBot) {
      this.schedule(() => this.botAct(cur), this.fastMode ? 15 : 650);
    } else {
      this.schedule(() => this.autoTimeoutAct(cur), TURN_MS);
    }
  }

  autoTimeoutAct(cur) {
    if (this.over || this.players[this.turnIdx] !== cur) return;
    if (this.mode === 'cards') {
      if (this.lastPlay && this.players.filter(p => p.alive && p.hand.length > 0).length <= 1) {
        this.resolveCardChallenge(cur);
      } else {
        this.handlePlayCards(cur, [0]);
      }
    } else if (this.curBid) {
      this.resolveDiceChallenge(cur);
    } else {
      this.handleDiceBid(cur, { count: 2, face: 2 });
    }
  }

  botAct(bot) {
    if (this.over || this.players[this.turnIdx] !== bot) return;
    if (this.mode === 'cards') {
      const onlyOneWithCards = this.players.filter(p => p.alive && p.hand.length > 0).length <= 1;
      if (this.lastPlay && (onlyOneWithCards || (this.lastPlay.count >= 2 && Math.random() < 0.38))) {
        this.resolveCardChallenge(bot);
        return;
      }
      const trueIdxs = [];
      bot.hand.forEach((c, idx) => {
        if (c === this.targetRank || c === 'JOKER') trueIdxs.push(idx);
      });
      if (trueIdxs.length > 0 && Math.random() < 0.72) {
        this.handlePlayCards(bot, trueIdxs.slice(0, Math.min(2, trueIdxs.length)));
      } else {
        const take = Math.min(bot.hand.length, 1 + Math.floor(Math.random() * 2));
        this.handlePlayCards(bot, Array.from({ length: take }, (_, i) => i));
      }
      return;
    }

    // 骰子模式 AI
    const aliveDiceTotal = this.alivePlayers().length * 5;
    if (!this.curBid) {
      const f = 2 + Math.floor(Math.random() * 5);
      const ownMatch = bot.dice.filter(d => d === f || (this.onesWild && d === 1)).length;
      const cnt = Math.max(2, Math.min(4, ownMatch + Math.floor(aliveDiceTotal * 0.2)));
      this.handleDiceBid(bot, { count: cnt, face: f });
      return;
    }
    const ownHit = bot.dice.filter(d => d === this.curBid.face || (this.onesWild && this.curBid.face !== 1 && d === 1)).length;
    const estOther = (aliveDiceTotal - 5) * ((this.onesWild && this.curBid.face !== 1) ? 0.33 : 0.17);
    if (this.curBid.count > ownHit + estOther + 0.65 || (this.curBid.count >= Math.ceil(aliveDiceTotal * 0.45) && Math.random() < 0.7)) {
      this.resolveDiceChallenge(bot);
      return;
    }
    // 加注 1 个或提高点数
    if (this.curBid.face < 6 && this.curBid.face !== 1) {
      this.handleDiceBid(bot, { count: this.curBid.count, face: this.curBid.face + 1 });
    } else {
      this.handleDiceBid(bot, { count: this.curBid.count + 1, face: 2 });
    }
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.pBySeat(rawPlayer.seat);
    const cur = this.players[this.turnIdx];
    if (!p || !cur || p.seat !== cur.seat || !p.alive) return;

    if (this.mode === 'cards') {
      if (data.challenge && this.lastPlay) {
        this.resolveCardChallenge(p);
      } else if (Array.isArray(data.play)) {
        this.handlePlayCards(p, data.play);
      }
    } else {
      if (data.challenge && this.curBid) {
        this.resolveDiceChallenge(p);
      } else if (data.bid && typeof data.bid === 'object') {
        this.handleDiceBid(p, data.bid);
      }
    }
  }

  handlePlayCards(p, indices) {
    if (!Array.isArray(indices) || indices.length < 1 || indices.length > 3) return;
    const uniq = Array.from(new Set(indices.map(i => parseInt(i, 10)))).filter(i => i >= 0 && i < p.hand.length);
    if (!uniq.length || uniq.length > 3) return;
    uniq.sort((a, b) => b - a);
    const played = [];
    for (const idx of uniq) {
      played.push(p.hand.splice(idx, 1)[0]);
    }
    this.lastPlay = {
      seat: p.seat,
      name: p.name,
      cards: played,
      count: played.length,
    };
    this.addLog('🃏 ' + p.name + ' 扣出了 ' + played.length + ' 张「' + this.targetRank + '」' + (p.hand.length === 0 ? '（已清手牌！）' : ''));

    // 若除本家外再无人持有手牌，自动对本家开牌检验
    const othersWithCards = this.players.filter(x => x.alive && x.seat !== p.seat && x.hand.length > 0);
    if (othersWithCards.length === 0) {
      const nextAlive = this.alivePlayers().find(x => x.seat !== p.seat) || p;
      this.resolveCardChallenge(nextAlive);
      return;
    }

    this.turnIdx = this.nextPlayableIdx(this.turnIdx);
    this.scheduleTurn();
  }

  resolveCardChallenge(challenger) {
    if (!this.lastPlay) return;
    const accused = this.pBySeat(this.lastPlay.seat);
    const honest = this.lastPlay.cards.every(c => c === this.targetRank || c === 'JOKER');
    const loser = honest ? challenger : accused;
    const revealText = challenger.name + ' 开牌质疑 ' + accused.name + '（亮出：' +
      this.lastPlay.cards.join('、') + '）→ ' + (honest ? '✅ 实话！质疑失败' : '🤥 抓到撒谎！');
    this.lastReveal = {
      text: revealText,
      cards: this.lastPlay.cards.slice(),
      loserSeat: loser.seat,
    };
    this.addLog('🔍 ' + revealText);
    this.pullTrigger(loser);
  }

  bidRankValue(face) {
    return face === 1 ? 7 : face; // 2 < 3 < 4 < 5 < 6 < 1
  }

  isHigherBid(count, face) {
    if (!this.curBid) return count >= 1 && face >= 1 && face <= 6;
    if (count > this.curBid.count) return true;
    if (count < this.curBid.count) return false;
    return this.bidRankValue(face) > this.bidRankValue(this.curBid.face);
  }

  handleDiceBid(p, bid) {
    const count = parseInt(bid.count, 10);
    const face = parseInt(bid.face, 10);
    if (!Number.isFinite(count) || !Number.isFinite(face) || face < 1 || face > 6 || count < 1 || count > 40) return;
    if (!this.isHigherBid(count, face)) {
      if (!p.isBot && p.player.conn) {
        this.ctx.sendTo(p.player, { t: 'Gerr', msg: '叫牌必须高于上家（增加数量或提高点数）' });
      }
      return;
    }
    if (face === 1 && this.onesWild) {
      this.onesWild = false;
      this.addLog('⚡ ' + p.name + ' 叫斋 1 点，本轮 1 点不再作万能骰！');
    }
    this.curBid = { seat: p.seat, name: p.name, count, face };
    this.addLog('🎲 ' + p.name + ' 叫牌：至少 ' + count + ' 个 ' + face + ' 点');
    this.turnIdx = this.nextPlayableIdx(this.turnIdx);
    this.scheduleTurn();
  }

  resolveDiceChallenge(challenger) {
    if (!this.curBid) return;
    const bidder = this.pBySeat(this.curBid.seat);
    let total = 0;
    const allDice = [];
    for (const p of this.alivePlayers()) {
      const hits = p.dice.filter(d => d === this.curBid.face || (this.onesWild && this.curBid.face !== 1 && d === 1)).length;
      total += hits;
      allDice.push({ seat: p.seat, name: p.name, dice: p.dice.slice() });
    }
    const ok = total >= this.curBid.count;
    const loser = ok ? challenger : bidder;
    const revealText = challenger.name + ' 开骰！全场共 ' + total + ' 个 ' + this.curBid.face +
      ' 点（叫 ' + this.curBid.count + ' 个）→ ' + (ok ? '✅ 叫牌成立！' : '🤥 吹牛穿帮！');
    this.lastReveal = {
      text: revealText,
      allDice,
      loserSeat: loser.seat,
    };
    this.addLog('🔍 ' + revealText);
    this.pullTrigger(loser);
  }

  pullTrigger(loser) {
    if (!loser || !loser.alive) {
      this.startRound(this.turnIdx + 1);
      return;
    }
    const hit = loser.shotsFired >= loser.bulletPos;
    loser.shotsFired++;
    if (hit) {
      loser.alive = false;
      this.addLog('💥 砰！' + loser.name + ' 第 ' + loser.shotsFired + '/6 枪中弹淘汰！');
      this.ctx.broadcast({ t: 'Gboom' });
    } else {
      this.addLog('😮‍💨 咔哒（空枪）！' + loser.name + ' 逃过一劫（已扣 ' + loser.shotsFired + '/6 枪）');
    }

    const alive = this.alivePlayers();
    if (alive.length <= 1) {
      this.finishWinner();
      return;
    }
    this.broadcastAll();
    const nextIdx = this.players.indexOf(loser);
    this.schedule(() => this.startRound(hit ? nextIdx + 1 : nextIdx), this.fastMode ? 15 : 1500);
  }

  finishWinner() {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    const alive = this.alivePlayers();
    const winner = alive[0] || this.players[0];
    const winners = winner ? [winner.seat] : [];
    this.broadcastAll();
    const msg = winner ? ('🔫 ' + winner.name + ' 笑到最后，赢得骗子酒馆胜利！') : '本局结束';
    this.ctx.finishRound({ t: 'Gover', game: 'liarsbar', winners, msg }, winners);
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
      game: 'liarsbar',
      mode: this.mode,
      round: this.round,
      phase: this.phase,
      targetRank: this.targetRank,
      onesWild: this.onesWild,
      turnSeat: cur ? cur.seat : -1,
      yourSeat: viewer.seat,
      yourAlive: viewer.alive,
      yourHand: this.mode === 'cards' ? viewer.hand : [],
      yourDice: this.mode === 'dice' ? viewer.dice : [],
      lastPlay: this.lastPlay ? { seat: this.lastPlay.seat, name: this.lastPlay.name, count: this.lastPlay.count } : null,
      curBid: this.curBid,
      lastReveal: this.lastReveal,
      logs: this.logs.slice(-14),
      players: this.players.map(p => ({
        seat: p.seat,
        name: p.name,
        isBot: p.isBot,
        alive: p.alive,
        shotsFired: p.shotsFired,
        cardCount: p.hand.length,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    if (p.alive) {
      p.alive = false;
      this.addLog(p.name + ' 离开酒桌淘汰');
      if (this.alivePlayers().length <= 1) {
        this.finishWinner();
        return;
      }
      if (this.players[this.turnIdx] === p) {
        this.turnIdx = this.nextPlayableIdx(this.turnIdx);
        this.scheduleTurn();
        return;
      }
    }
    this.broadcastAll();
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
  id: 'liarsbar',
  name: '骗子酒馆',
  category: 'cards',
  seats: 6,
  fillTo: 4,
  minHumans: 1,
  allowBots: true,
  modes: [
    { id: 'cards', name: '扑克牌局（Liar\'s Deck）', desc: '轮流扣牌声称主牌并左轮赌命，质疑撒谎者开枪' },
    { id: 'dice', name: '大话骰局（Liar\'s Dice）', desc: '每人5颗骰子竞叫点数（1点初始万能），开骰赌命' },
  ],
  desc: '2–6人扑克/大话骰双模式 · 俄罗斯左轮开枪淘汰 · AI陪玩',
};
exports.Room = LiarsBarRoom;
