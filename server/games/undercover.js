'use strict';
const { shuffle } = require('./duel');

const WORDS = [
  ['豆浆', '牛奶'], ['火锅', '串串'], ['烧烤', '铁板烧'], ['饺子', '馄饨'],
  ['蛋挞', '布丁'], ['柚子', '橙子'], ['枕头', '抱枕'], ['雨衣', '雨伞'],
  ['冰箱', '冰柜'], ['耳机', '音箱'], ['围巾', '披肩'], ['帐篷', '睡袋'],
  ['雪人', '冰雕'], ['瀑布', '喷泉'], ['海豚', '鲸鱼'], ['企鹅', '海豹'],
  ['地图', '指南针'], ['书店', '图书馆'], ['地铁', '火车'], ['轮滑', '滑冰'],
  ['猪八戒', '沙和尚'], ['篮球', '排球'], ['太阳', '月亮'], ['奶茶', '咖啡'],
  ['蜡烛', '手电筒'], ['羽绒服', '棉袄'], ['钢琴', '电子琴'], ['生日', '纪念日'],
  ['公园', '动物园'], ['老虎', '狮子'], ['客机', '直升机'], ['照片', '画像'],
];

class Undercover {
  constructor(ctx) {
    this.ctx = ctx;
    this.players = ctx.players().sort((a, b) => a.seat - b.seat);
    this.words = shuffle(WORDS[Math.floor(Math.random() * WORDS.length)]);
    this.spies = new Set(shuffle(this.players).slice(0, this.players.length >= 7 ? 2 : 1).map(player => player.seat));
    this.active = this.players.map(player => player.seat);
    this.over = false;
    this.round = 0;
    this.history = [];
    this.notice = '';
  }

  start() { this.nextRound(); }

  nextRound() {
    this.round++;
    this.phase = 'describe';
    this.speakers = shuffle(this.active);
    this.clues = [];
    this.candidates = [];
    this.votes = new Map();
    this.ballot = 0;
    this.broadcast();
  }

  name(seat) { return this.players.find(player => player.seat === seat).name; }

  word(seat) { return this.words[Number(this.spies.has(seat))]; }

  sendState(player) {
    const seat = player.seat;
    const speaker = this.speakers[this.clues.length];
    const active = this.active.includes(seat);
    this.ctx.sendTo(player, {
      t: 'Gstate', game: 'undercover', phase: this.phase, round: this.round, ballot: this.ballot,
      word: this.word(seat), speaker, clues: this.clues, history: this.history, notice: this.notice,
      players: this.players.map(p => ({ seat: p.seat, name: p.name, active: this.active.includes(p.seat) })),
      canDescribe: !this.over && this.phase === 'describe' && speaker === seat,
      choices: this.phase === 'vote' && active && !this.votes.has(seat)
        ? this.candidates.filter(candidate => candidate !== seat) : [],
      voted: this.votes.has(seat), voteCount: this.votes.size,
      revealed: this.over ? { civilian: this.words[0], spy: this.words[1], spies: [...this.spies] } : null,
    });
  }

  broadcast() { this.players.forEach(player => this.sendState(player)); }

  onAction(player, data) {
    if (this.over || !this.active.includes(player.seat) || data.round !== this.round) return;
    if (this.phase === 'describe' && this.speakers[this.clues.length] === player.seat) {
      const text = typeof data.clue === 'string' ? data.clue.trim() : '';
      if (!text || text.length > 80 || text.includes(this.word(player.seat))) {
        return this.ctx.sendTo(player, { t: 'Gerr', msg: '描述需为 1–80 个字，且不能直接说出自己的词。' });
      }
      this.clues.push({ seat: player.seat, text });
      if (this.clues.length === this.speakers.length) return this.beginVote(this.active);
      this.broadcast();
      return;
    }
    if (this.phase !== 'vote' || data.ballot !== this.ballot ||
        this.votes.has(player.seat) || data.vote === player.seat || !this.candidates.includes(data.vote)) return;
    this.votes.set(player.seat, data.vote);
    if (this.votes.size === this.active.length) this.resolveVote();
    else this.broadcast();
  }

  beginVote(candidates) {
    this.phase = 'vote';
    this.ballot++;
    this.candidates = candidates;
    this.votes.clear();
    this.broadcast();
  }

  resolveVote() {
    const totals = [...this.votes.values()].reduce((counts, seat) => counts.set(seat, (counts.get(seat) || 0) + 1), new Map());
    const highest = Math.max(...totals.values());
    const tied = this.candidates.filter(seat => totals.get(seat) === highest);
    this.history = [...this.history.slice(-5), {
      round: this.round, ballot: this.ballot,
      counts: this.candidates.map(seat => ({ seat, count: totals.get(seat) || 0 })),
    }];
    if (tied.length > 1) {
      if (this.ballot === 1) {
        this.notice = '最高票平票，在 ' + tied.map(seat => this.name(seat)).join('、') + ' 中重新投票。';
        return this.beginVote(tied);
      }
      this.notice = '复投仍然平票，本轮无人出局。';
      return this.nextRound();
    }
    const eliminated = tied[0];
    this.active = this.active.filter(seat => seat !== eliminated);
    this.notice = this.name(eliminated) + ' 已出局。';
    const spiesLeft = this.active.filter(seat => this.spies.has(seat)).length;
    if (!spiesLeft) return this.finish('civilian', this.notice + ' 平民获胜');
    if (spiesLeft >= this.active.length - spiesLeft) return this.finish('spy', this.notice + ' 卧底获胜');
    this.nextRound();
  }

  finish(team, message) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.notice = message;
    this.broadcast();
    const winners = team ? this.players.filter(p => this.spies.has(p.seat) === (team === 'spy')).map(p => p.seat) : [];
    this.ctx.finishRound({ t: 'Gover', winner: team, msg: message }, winners);
    this.ctx.endGame();
  }

  onPlayerOffline(player) {
    if (!this.active.includes(player.seat)) return;
    this.notice = player.name + ' 已掉线，等待重连。';
    this.broadcast();
  }

  onPlayerRejoin(player) { this.sendState(player); }

  onPlayerLeave(player) {
    if (this.active.includes(player.seat)) this.finish(null, player.name + ' 离开，本局结束。');
  }
}

exports.meta = {
  id: 'undercover', name: '谁是卧底', category: 'party', seats: 8,
  minHumans: 4, allowBots: false, desc: '4–8 人 · 文字描述 · 投票找卧底',
};
exports.Room = Undercover;
