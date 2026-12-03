'use strict';
const { shuffle } = require('./duel');

const COLORS = ['red', 'yellow', 'green', 'blue'];
const LABELS = { skip: '跳过', reverse: '反转', draw2: '+2', wild: '变色', draw4: '+4' };
const COLOR_NAMES = { red: '红色', yellow: '黄色', green: '绿色', blue: '蓝色' };

function deck() {
  const cards = [];
  const add = (color, face) => cards.push({ id: cards.length, color, face });
  for (const color of COLORS) {
    add(color, '0');
    for (const face of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2']) {
      add(color, face);
      add(color, face);
    }
  }
  for (let i = 0; i < 4; i++) {
    add(null, 'wild');
    add(null, 'draw4');
  }
  return shuffle(cards);
}

class Uno {
  constructor(ctx) {
    this.ctx = ctx;
    this.players = ctx.players().sort((a, b) => a.seat - b.seat);
    this.hands = this.players.map(() => []);
    this.stock = deck();
    this.discard = [];
    this.turn = 0;
    this.direction = 1;
    this.drawn = null;
    this.dryTurns = 0;
    this.over = false;
    this.notice = '';
    this.timer = null;
  }

  start() {
    this.hands.forEach(hand => this.draw(hand, 7));
    const first = this.stock.findIndex(card => /^[0-9]$/.test(card.face));
    const card = this.stock.splice(first, 1)[0];
    this.discard.push(card);
    this.color = card.color;
    this.advance();
  }

  destroy() { clearTimeout(this.timer); }
  top() { return this.discard[this.discard.length - 1]; }

  draw(hand, count) {
    let drawn = 0;
    while (drawn < count) {
      if (!this.stock.length && this.discard.length > 1) {
        this.stock = shuffle(this.discard.splice(0, this.discard.length - 1));
      }
      if (!this.stock.length) break;
      hand.push(this.stock.pop());
      drawn++;
    }
    return drawn;
  }

  playable(card) {
    if (card.face === 'draw4') return !this.hands[this.turn].some(item => item.color === this.color);
    return !card.color || card.color === this.color || card.face === this.top().face;
  }

  playableCards() {
    return this.hands[this.turn].filter(card => (this.drawn === null || card.id === this.drawn) && this.playable(card));
  }

  sendState(player) {
    const index = this.players.indexOf(player);
    const mine = index === this.turn && !this.over;
    this.ctx.sendTo(player, {
      t: 'Gstate', game: 'uno', turn: this.players[this.turn].seat, direction: this.direction,
      players: this.players.map(({ name, seat, isBot }, i) => ({ name, seat, isBot, count: this.hands[i].length })),
      hand: this.hands[index], top: this.top(), color: this.color, notice: this.notice,
      playable: mine ? this.playableCards().map(card => card.id) : [],
      canDraw: mine && this.drawn === null, canPass: mine && this.drawn !== null,
    });
  }

  advance() {
    this.players.forEach(player => this.sendState(player));
    const player = this.players[this.turn];
    if (!this.over && player.isBot) {
      this.timer = setTimeout(() => {
        const card = this.playableCards()[0];
        if (card) this.play(card, card.color || this.chooseColor());
        else if (this.drawn !== null) this.next();
        else this.takeCard();
      }, 650);
    }
  }

  chooseColor() {
    const counts = COLORS.map(color => this.hands[this.turn].filter(card => card.color === color).length);
    return COLORS[counts.indexOf(Math.max(...counts))];
  }

  onAction(player, data) {
    if (this.over || player !== this.players[this.turn]) return;
    if (data.draw === true && this.drawn === null) return this.takeCard();
    if (data.pass === true && this.drawn !== null) return this.next();
    const card = this.playableCards().find(item => item.id === data.cardId);
    if (!card || (!card.color && !COLORS.includes(data.color))) {
      return this.ctx.sendTo(player, { t: 'Gerr', msg: '当前不能出这张牌。' });
    }
    this.play(card, card.color || data.color);
  }

  takeCard() {
    const hand = this.hands[this.turn];
    const gained = this.draw(hand, 1);
    this.dryTurns = gained ? 0 : this.dryTurns + 1;
    this.notice = this.players[this.turn].name + (gained ? ' 摸了一张牌' : ' 无牌可摸');
    if (this.dryTurns >= this.players.length) return this.finish(null, '牌堆耗尽');
    const card = hand[hand.length - 1];
    if (!gained || !this.playable(card)) return this.next();
    this.drawn = card.id;
    this.advance();
  }

  nextIndex(steps) {
    const count = this.players.length;
    return (this.turn + steps * this.direction + count) % count;
  }

  next(steps = 1) {
    this.turn = this.nextIndex(steps);
    this.drawn = null;
    this.advance();
  }

  play(card, color) {
    const hand = this.hands[this.turn];
    hand.splice(hand.indexOf(card), 1);
    this.color = color;
    this.discard.push(card);
    this.dryTurns = 0;
    const name = this.players[this.turn].name;
    this.notice = name + ' 打出 ' + (LABELS[card.face] || card.face) + (card.color ? '' : '，选择' + COLOR_NAMES[color]);
    if (hand.length === 1) this.notice += ' · UNO！';
    let skip = card.face === 'skip';
    if (card.face === 'reverse') {
      this.direction *= -1;
      skip = this.players.length === 2;
    }
    if (card.face === 'draw2' || card.face === 'draw4') {
      const count = this.draw(this.hands[this.nextIndex(1)], card.face === 'draw2' ? 2 : 4);
      this.notice += ' · ' + this.players[this.nextIndex(1)].name + ' 摸 ' + count + ' 张';
      skip = true;
    }
    if (!hand.length) return this.finish(this.players[this.turn], '率先出完手牌');
    this.next(skip ? 2 : 1);
  }

  finish(player, reason) {
    if (this.over) return;
    this.over = true;
    this.players.forEach(current => this.sendState(current));
    this.ctx.finishRound({
      t: 'Gover', winner: player ? player.seat : null, msg: player ? player.name + ' 获胜 · ' + reason : reason,
    }, player ? [player.seat] : []);
    this.ctx.endGame();
  }

  onPlayerRejoin(player) { this.sendState(player); }
  onPlayerLeave(player) { this.finish(null, player.name + ' 离开，牌局结束。'); }
}

exports.meta = { id: 'uno', name: 'UNO', category: 'board', seats: 6, fillTo: 2, desc: '2–6 人 · 颜色数字接龙 · 功能牌' };
exports.Room = Uno;
