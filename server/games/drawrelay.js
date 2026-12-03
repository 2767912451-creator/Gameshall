'use strict';
const { shuffle } = require('./duel');
const { wordsForBank, MAX_INK, validInk } = require('./drawing');

const CHOOSE_MS = 25_000;
const DRAW_MS = 75_000;
const DESCRIBE_MS = 40_000;
const REVIEW_MS = 15_000;
const VOTE_MS = 30_000;

class DrawRelay {
  constructor(ctx) {
    this.ctx = ctx;
    this.players = shuffle(ctx.players());
    this.present = new Set(this.players);
    const words = shuffle(wordsForBank(ctx.wordBank ? ctx.wordBank() : 'daily').map(({ answers }) => answers[0]));
    this.chains = this.players.map((player, index) => ({
      index, owner: player, choices: words.slice(index * 3, index * 3 + 3), word: '', entries: [],
    }));
    this.tasks = new Map();
    this.artworks = new Map();
    this.choices = new Map();
    this.phase = 'ready';
    this.revision = 0;
    this.step = -1;
    this.reviewIndex = -1;
  }

  start() { this.open('choose', CHOOSE_MS, () => this.nextStep()); }
  destroy() { clearTimeout(this.timer); }

  open(phase, duration, advance) {
    this.destroy();
    this.phase = phase;
    this.revision++;
    this.deadline = Date.now() + duration;
    this.advance = advance;
    this.timer = setTimeout(advance, duration);
    this.sendStates();
  }

  nextStep() {
    const count = this.players.length;
    if (this.phase === 'choose') {
      this.chains.forEach(chain => { chain.word = this.choices.get(chain.owner) || chain.choices[0]; });
    } else {
      this.tasks.forEach(task => { task.chain.entries.push(this.entry(task)); });
    }

    this.step++;
    if (this.step === count) return this.review(0);
    this.tasks.clear();
    for (let index = 0; index < count; index++) {
      const player = this.players[(index + this.step) % count];
      this.tasks.set(player, {
        player, chain: this.chains[index], ink: [], used: 0, text: '', submitted: false,
      });
    }
    const drawing = this.step % 2 === 0;
    this.open(drawing ? 'draw' : 'describe', drawing ? DRAW_MS : DESCRIBE_MS, () => this.nextStep());
    for (const player of this.present) this.sendSource(player);
  }

  entry(task) {
    const type = this.phase === 'draw' ? 'drawing' : 'description';
    const entry = { type, seat: task.player.seat, name: task.player.name, ink: task.ink, text: task.text };
    if (type === 'drawing' && task.ink.length) {
      entry.id = this.artworks.size + 1;
      this.artworks.set(entry.id, { player: task.player, chainIndex: task.chain.index, votes: new Set() });
    }
    return entry;
  }

  review(index) {
    this.reviewIndex = index;
    if (index === this.chains.length) {
      this.open('vote', VOTE_MS, () => this.finish());
      return;
    }
    this.open('review', REVIEW_MS, () => this.review(index + 1));
    for (const player of this.present) this.sendChain(player, index);
  }

  sendChain(player, index) {
    const chain = this.chains[index];
    if (!chain) return;
    this.ctx.sendTo(player, {
      t: 'Gchain', index, word: chain.word, entries: chain.entries,
    });
  }

  sendSource(player) {
    if (this.phase !== 'describe') return;
    const task = this.tasks.get(player);
    const previous = task.chain.entries[this.step - 1];
    this.ctx.sendTo(player, { t: 'Gsource', revision: this.revision, ink: previous.ink });
  }

  sendState(player) {
    const state = {
      t: 'Gstate', game: 'drawrelay', revision: this.revision, phase: this.phase,
      step: this.step + 1, total: this.players.length, remainingMs: Math.max(0, this.deadline - Date.now()),
      players: this.players.map(member => {
        const task = this.tasks.get(member);
        const ready = this.phase === 'choose' ? this.choices.has(member) : Boolean(task && task.submitted);
        return { seat: member.seat, name: member.name, present: this.present.has(member), online: Boolean(member.conn), ready };
      }),
    };
    if (this.phase === 'choose') {
      state.choices = this.chains.find(chain => chain.owner === player).choices;
      state.chosen = this.choices.get(player) || '';
    }
    if (this.phase === 'draw' || this.phase === 'describe') {
      const task = this.tasks.get(player);
      state.submitted = task.submitted;
      state.prompt = this.step === 0 ? task.chain.word : this.phase === 'draw' ? task.chain.entries[this.step - 1].text : '';
    }
    if (this.phase === 'review' || this.phase === 'vote') {
      state.chainIndex = Math.min(this.reviewIndex, this.chains.length - 1);
      state.artworks = [];
      this.artworks.forEach((art, id) => {
        if (art.chainIndex > this.reviewIndex) return;
        state.artworks.push({ id, likes: art.votes.size, liked: art.votes.has(player), own: art.player === player });
      });
    }
    this.ctx.sendTo(player, state);
  }

  sendStates() {
    for (const player of this.present) this.sendState(player);
  }

  onAction(player, data) {
    if (!this.present.has(player) || data.revision !== this.revision || !this.advance) return;
    if (Date.now() >= this.deadline) return this.advance();
    if (this.phase === 'choose') this.choose(player, data.choice);
    else if (this.phase === 'draw' || this.phase === 'describe') this.work(player, data);
    else if (this.phase === 'review' || this.phase === 'vote') this.react(player, data);
  }

  choose(player, word) {
    const { choices } = this.chains.find(chain => chain.owner === player);
    if (!choices.includes(word) || this.choices.has(player)) return;
    this.choices.set(player, word);
    this.checkReady();
  }

  work(player, data) {
    const task = this.tasks.get(player);
    if (task.submitted) return;
    if (this.phase === 'draw') {
      if (data.clear === true) {
        task.ink = [];
      } else if (validInk(data.ink)) {
        if (task.used + data.ink.length > MAX_INK) {
          this.ctx.sendTo(player, { t: 'Gcanvas', revision: this.revision, ink: task.ink });
          this.ctx.sendTo(player, { t: 'Gerr', msg: '这棒的画笔已用完，可以提交当前画作。' });
          return;
        }
        task.used += data.ink.length;
        task.ink.push(...data.ink);
      } else if (data.submit === true && task.ink.length) {
        task.submitted = true;
        this.checkReady();
      } else if (data.submit === true) {
        this.ctx.sendTo(player, { t: 'Gerr', msg: '先画几笔，再把画传给下一位。' });
      }
    } else if (typeof data.text === 'string') {
      const text = data.text.trim();
      if (!text || text.length > 100) return;
      task.text = text;
      task.submitted = true;
      this.checkReady();
    }
  }

  checkReady() {
    const complete = Array.from(this.present).every(player =>
      this.phase === 'choose' ? this.choices.has(player) : this.tasks.get(player).submitted);
    if (complete) this.advance();
    else this.sendStates();
  }

  react(player, data) {
    if (this.phase === 'review' && data.next === true && this.ctx.hostSeat() === player.seat) return this.advance();
    if (this.phase === 'vote' && Number.isInteger(data.view)) return this.sendChain(player, data.view);
    const artwork = this.artworks.get(data.like);
    if (!artwork || artwork.player === player || artwork.chainIndex > this.reviewIndex ||
        typeof data.liked !== 'boolean' || data.liked === artwork.votes.has(player)) return;
    if (data.liked) artwork.votes.add(player);
    else artwork.votes.delete(player);
    this.sendStates();
  }

  finish(cancelled = false) {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.advance = null;
    this.destroy();
    const entries = Array.from(this.artworks.values()).filter(art => this.present.has(art.player));
    const best = Math.max(0, ...entries.map(art => art.votes.size));
    const winners = cancelled || best === 0 ? [] : Array.from(new Set(
      entries.filter(art => art.votes.size === best).map(art => art.player),
    ));
    const names = winners.map(player => player.name).join('、');
    const message = cancelled ? '房间只剩一位玩家，本局结束。' : winners.length
      ? names + ' 的画作以 ' + best + ' 个赞获胜。' : '本局没有画作获得点赞。';
    const seats = winners.map(player => player.seat);
    this.ctx.finishRound({ t: 'Gover', game: 'drawrelay', winners: seats, msg: message }, seats);
    this.ctx.endGame();
  }

  onPlayerRejoin(player) {
    if (!this.advance) return;
    this.sendStates();
    this.sendSource(player);
    if (this.phase === 'draw') {
      this.ctx.sendTo(player, { t: 'Gcanvas', revision: this.revision, ink: this.tasks.get(player).ink });
    }
    if (this.phase === 'review' || this.phase === 'vote') {
      this.sendChain(player, Math.min(this.reviewIndex, this.chains.length - 1));
    }
  }

  onPlayerOffline() {
    if (this.advance) this.sendStates();
  }

  onPlayerLeave(player) {
    this.present.delete(player);
    if (this.present.size < 2) return this.finish(true);
    if (this.phase === 'choose' || this.phase === 'draw' || this.phase === 'describe') this.checkReady();
    else if (this.advance) this.sendStates();
  }
}

exports.meta = {
  id: 'drawrelay', name: '画画接龙', category: 'party', seats: 8,
  minHumans: 3, allowBots: false, wordBanks: true, desc: '3–8 人 · 图文交替 · 画作点赞',
};
exports.Room = DrawRelay;
