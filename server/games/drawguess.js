'use strict';
const { shuffle } = require('./duel');
const { wordsForBank, MAX_INK, validInk } = require('./drawing');

const DRAW_MS = 60_000;
const REVEAL_MS = 4_000;
function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{Punctuation}]/gu, '');
}

class DrawGuess {
  constructor(ctx) {
    this.ctx = ctx;
    this.players = shuffle(ctx.players()).map(player => ({ player, score: 0, present: true }));
    this.words = shuffle(wordsForBank(ctx.wordBank ? ctx.wordBank() : 'daily'));
    this.round = 0;
    this.drawerIndex = -1;
    this.phase = 'ready';
    this.timer = null;
  }

  start() { this.nextRound(); }
  destroy() { clearTimeout(this.timer); }

  nextRound() {
    this.drawerIndex = this.players.findIndex((entry, index) => index > this.drawerIndex && entry.present);
    if (this.drawerIndex === -1) return this.finish();

    this.drawer = this.players[this.drawerIndex];
    this.prompt = this.words[this.round++];
    this.phase = 'draw';
    this.deadline = Date.now() + DRAW_MS;
    this.ink = [];
    this.usedSegments = 0;
    this.guessed = new Set();
    this.lastGuess = new Map();
    this.feed = [];
    this.notice = '';
    this.sendStates();
    this.timer = setTimeout(() => this.reveal('时间到'), DRAW_MS);
  }

  sendState(player) {
    this.ctx.sendTo(player, {
      t: 'Gstate', game: 'drawguess', round: this.round, phase: this.phase,
      totalRounds: this.round + this.players.slice(this.drawerIndex + 1).filter(entry => entry.present).length,
      drawer: this.drawer.player.seat, category: this.prompt.category,
      length: Array.from(this.prompt.answers[0]).length,
      remainingMs: Math.max(0, this.deadline - Date.now()),
      word: this.phase === 'reveal' || player === this.drawer.player ? this.prompt.answers[0] : null,
      players: this.players.map(({ player: member, score, present }) => ({
        seat: member.seat, name: member.name, score, present, online: Boolean(member.conn),
        guessed: this.guessed.has(member.seat),
      })),
      feed: this.feed, notice: this.notice,
    });
  }

  sendStates() {
    for (const { player, present } of this.players) if (present) this.sendState(player);
  }

  onAction(player, data) {
    if (this.phase !== 'draw' || data.round !== this.round) return;
    if (Date.now() >= this.deadline) return this.reveal('时间到');
    if (player === this.drawer.player) {
      if (data.clear === true) {
        this.ink = [];
        this.ctx.broadcastOthers(player, { t: 'Gclear', round: this.round });
      } else if (Array.isArray(data.ink)) {
        this.addInk(player, data.ink);
      }
    } else if (typeof data.guess === 'string' && !this.guessed.has(player.seat)) {
      this.guess(player, data.guess.trim());
    }
  }

  addInk(player, ink) {
    if (!validInk(ink)) return;
    if (this.usedSegments + ink.length > MAX_INK) {
      this.syncInk(player);
      return this.ctx.sendTo(player, { t: 'Gerr', msg: '本轮画笔已用完。' });
    }
    this.usedSegments += ink.length;
    this.ink.push(...ink);
    this.ctx.broadcastOthers(player, { t: 'Gink', round: this.round, ink });
  }

  syncInk(player) {
    this.ctx.sendTo(player, { t: 'Gcanvas', round: this.round, ink: this.ink });
  }

  guess(player, text) {
    if (!text || text.length > 32) return;
    const now = Date.now();
    if (now >= this.deadline) return this.reveal('时间到');
    if (now - (this.lastGuess.get(player.seat) || 0) < 650) return;
    const guess = normalize(text);
    if (!guess) return;
    this.lastGuess.set(player.seat, now);
    const answers = this.prompt.answers.map(normalize);
    if (answers.includes(guess)) {
      const points = 50 + Math.ceil((this.deadline - now) / 1000);
      this.guessed.add(player.seat);
      this.players.find(entry => entry.player === player).score += points;
      this.drawer.score += 30;
      this.addFeed({ name: player.name, points });
      if (this.allGuessed()) return this.reveal('大家都猜中了');
    } else {
      if (answers.some(answer => guess.includes(answer))) {
        return this.ctx.sendTo(player, { t: 'Gerr', msg: '请单独提交你猜的词。' });
      }
      this.addFeed({ name: player.name, text });
    }
    this.sendStates();
  }

  addFeed(entry) {
    this.feed.push(entry);
    if (this.feed.length > 20) this.feed.shift();
  }

  allGuessed() {
    return this.players.every(entry => !entry.present || entry === this.drawer || this.guessed.has(entry.player.seat));
  }

  reveal(notice) {
    clearTimeout(this.timer);
    this.phase = 'reveal';
    this.notice = notice;
    this.deadline = Date.now() + REVEAL_MS;
    this.sendStates();
    this.timer = setTimeout(() => this.nextRound(), REVEAL_MS);
  }

  finish(cancelled = false) {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.destroy();
    const available = this.players.filter(entry => entry.present);
    const best = Math.max(0, ...available.map(entry => entry.score));
    const winners = cancelled || best === 0 ? [] : available.filter(entry => entry.score === best);
    const names = winners.map(({ player }) => player.name).join('、');
    const winnerSeats = winners.map(({ player }) => player.seat);
    const msg = cancelled ? '房间只剩一位玩家，本局结束。' :
      winners.length ? names + ' 以 ' + best + ' 分' + (winners.length > 1 ? '并列获胜' : '获胜') + '。' :
        '这一局还没有人猜中。';
    this.ctx.finishRound({ t: 'Gover', game: 'drawguess', winners: winnerSeats, msg }, winnerSeats);
    this.ctx.endGame();
  }

  onPlayerOffline() {
    if (this.round && this.phase !== 'done') this.sendStates();
  }

  onPlayerRejoin(player) {
    this.sendStates();
    this.syncInk(player);
  }

  onPlayerLeave(player) {
    const entry = this.players.find(member => member.player === player);
    entry.present = false;
    if (this.players.filter(member => member.present).length < 2) return this.finish(true);
    if (this.phase === 'draw' && entry === this.drawer) return this.reveal(player.name + ' 已离开');
    if (this.phase === 'draw' && this.allGuessed()) return this.reveal('本轮结束');
    this.sendStates();
  }
}

exports.meta = {
  id: 'drawguess', name: '你画我猜', category: 'party', seats: 8,
  minHumans: 3, allowBots: false, wordBanks: true, desc: '3–8 人 · 限时画图 · 抢答竞猜',
};
exports.Room = DrawGuess;
