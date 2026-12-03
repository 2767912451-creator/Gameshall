'use strict';

const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function offset(index, dr, dc, rows, cols) {
  const row = Math.floor(index / cols) + dr;
  const col = index % cols + dc;
  return row >= 0 && row < rows && col >= 0 && col < cols ? row * cols + col : -1;
}

function shuffle(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class Duel {
  constructor(ctx, game, rows, cols) {
    this.ctx = ctx;
    this.game = game;
    this.rows = rows;
    this.cols = cols;
    this.board = Array(rows * cols).fill(null);
    this.turn = 0;
    this.over = false;
    this.last = [];
    this.notice = '';
    this.quietTurns = 0;
    this.timer = null;
    this.players = ctx.players();
  }

  start() { this.advance(); }
  destroy() { clearTimeout(this.timer); }

  stateFor(seat, moves) {
    return {
      t: 'Gstate', game: this.game, rows: this.rows, cols: this.cols, board: this.board,
      turn: this.turn, last: this.last, notice: this.notice, moves: seat === this.turn ? moves : [],
      players: this.players.map(({ seat, name, isBot }) => ({ seat, name, isBot })),
    };
  }

  sendStates(moves = this.legalMoves(this.turn)) {
    for (const player of this.players) this.ctx.sendTo(player, this.stateFor(player.seat, moves));
  }

  advance() {
    const moves = this.legalMoves(this.turn);
    if (!moves.length) return this.finish(1 - this.turn, '当前一方无棋可走');
    this.sendStates(moves);
    const bot = this.players.find(player => player.seat === this.turn && player.isBot);
    if (bot) this.timer = setTimeout(() => this.play(this.pickMove(moves)), 475);
  }

  pickMove(moves) {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  onAction(player, data) {
    if (this.over || player.seat !== this.turn) return;
    const move = this.legalMoves(this.turn).find(candidate => candidate.to === data.to && candidate.from === data.from);
    if (move) this.play(move);
    else this.ctx.sendTo(player, { t: 'Gerr', msg: '这个位置不能走。' });
  }

  finish(winner, reason) {
    if (this.over) return;
    this.over = true;
    this.sendStates([]);
    const name = this.players.find(player => player.seat === winner);
    this.ctx.finishRound({
      t: 'Gover', winner, msg: (name ? name.name + ' 获胜' : '平局') + ' · ' + reason,
    }, name ? [winner] : []);
    this.ctx.endGame();
  }

  onPlayerLeave(player) { this.finish(1 - player.seat, '对方离开了对局'); }
  onPlayerRejoin(player) { this.ctx.sendTo(player, this.stateFor(player.seat, this.legalMoves(this.turn))); }
  onPlayerOffline(player) {
    this.notice = player.name + ' 已掉线，等待重连。';
    this.sendStates();
  }
}

module.exports = { Duel, neighbors, offset, shuffle };
