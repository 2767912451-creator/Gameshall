'use strict';
const { Duel, neighbors, offset } = require('./duel');

const ROWS = 9;
const COLS = 7;
const DENS = [3, 59];
const TRAPS = [[2, 4, 10], [52, 58, 60]];
const WATER = new Set([22, 23, 25, 26, 29, 30, 32, 33, 36, 37, 39, 40]);
const ANIMALS = ['', '鼠', '猫', '狗', '狼', '豹', '虎', '狮', '象'];
const START = [[0, 7], [6, 6], [8, 3], [12, 2], [14, 1], [16, 5], [18, 4], [20, 8]];
const TILES = Array.from({ length: ROWS * COLS }, (_, i) => {
  if (WATER.has(i)) return 'water';
  if (DENS.includes(i)) return 'den-' + DENS.indexOf(i);
  const owner = TRAPS.findIndex(squares => squares.includes(i));
  return owner < 0 ? '' : 'trap-' + owner;
});

function canCapture(piece, target, from, to) {
  if (piece.side === target.side || WATER.has(from) !== WATER.has(to)) return false;
  if (TRAPS[piece.side].includes(to)) return true;
  if (TRAPS[target.side].includes(from)) return false;
  if (piece.rank === 1 && target.rank === 8) return true;
  if (piece.rank === 8 && target.rank === 1) return false;
  return piece.rank >= target.rank;
}

class Jungle extends Duel {
  constructor(ctx) {
    super(ctx, 'jungle', ROWS, COLS);
    for (const [at, rank] of START) {
      this.board[at] = { side: 0, rank };
      this.board[this.board.length - 1 - at] = { side: 1, rank };
    }
  }

  stateFor(seat, moves) {
    const board = this.board.map(piece => piece && { side: piece.side, label: ANIMALS[piece.rank] });
    return { ...super.stateFor(seat, moves), board, tiles: TILES };
  }

  legalMoves(side) {
    const moves = [];
    this.board.forEach((piece, from) => {
      if (!piece || piece.side !== side) return;
      for (const [dr, dc] of neighbors) {
        let to = offset(from, dr, dc, ROWS, COLS);
        if (WATER.has(to) && (piece.rank === 6 || piece.rank === 7)) {
          while (WATER.has(to) && !this.board[to]) to = offset(to, dr, dc, ROWS, COLS);
        }
        if (to < 0 || to === DENS[side] || (WATER.has(to) && piece.rank !== 1)) continue;
        const target = this.board[to];
        if (!target || canCapture(piece, target, from, to)) moves.push({ from, to });
      }
    });
    return moves;
  }

  play({ from, to }) {
    const target = this.board[to];
    const piece = this.board[from];
    this.board[to] = piece;
    this.board[from] = null;
    this.last = [from, to];
    this.notice = target ? ANIMALS[piece.rank] + ' 吃掉了 ' + ANIMALS[target.rank] : '';
    this.quietTurns = target ? 0 : this.quietTurns + 1;
    if (to === DENS[1 - this.turn]) return this.finish(this.turn, '进入对方兽穴');
    if (this.quietTurns >= 100) return this.finish(null, '连续 100 手未吃子');
    this.turn = 1 - this.turn;
    this.advance();
  }

  pickMove(moves) {
    const den = DENS[1 - this.turn];
    function distance(at) { return Math.abs(Math.floor(at / COLS) - Math.floor(den / COLS)) + Math.abs(at % COLS - den % COLS); }
    let best = moves[0];
    let bestValue = -Infinity;
    for (const move of moves) {
      const target = this.board[move.to];
      const value = (move.to === den ? 100 : 0) + (target ? 9 + target.rank : 0) + distance(move.from) - distance(move.to) + Math.random();
      if (value > bestValue) {
        best = move;
        bestValue = value;
      }
    }
    return best;
  }
}

exports.meta = { id: 'jungle', name: '斗兽棋', category: 'board', seats: 2, desc: '兽穴 · 陷阱 · 虎狮跳河' };
exports.Room = Jungle;
