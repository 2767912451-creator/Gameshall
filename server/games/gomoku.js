'use strict';
const { Duel, offset } = require('./duel');

const SIZE = 15;
const AXES = [[0, 1], [1, 0], [1, 1], [1, -1]];
const VALUE = [0, 1, 12, 90, 800, 100000];

function ray(board, at, dr, dc, side) {
  let length = 0;
  for (let next = offset(at, dr, dc, SIZE, SIZE); next >= 0; next = offset(next, dr, dc, SIZE, SIZE)) {
    if (!board[next] || board[next].side !== side) return { length, open: !board[next] };
    length++;
  }
  return { length, open: false };
}

function evaluate(board, at, side) {
  return AXES.reduce((score, [dr, dc]) => {
    const forward = ray(board, at, dr, dc, side);
    const backward = ray(board, at, -dr, -dc, side);
    const total = 1 + forward.length + backward.length;
    const openings = Number(forward.open) + Number(backward.open);
    return score + (total >= 5 ? VALUE[5] : VALUE[total] * openings);
  }, 0);
}

function wins(board, at, side) {
  return AXES.some(([dr, dc]) => ray(board, at, dr, dc, side).length + ray(board, at, -dr, -dc, side).length >= 4);
}

class Gomoku extends Duel {
  constructor(ctx) { super(ctx, 'gomoku', SIZE, SIZE); }

  legalMoves() {
    const moves = [];
    this.board.forEach((piece, to) => { if (!piece) moves.push({ to }); });
    return moves;
  }

  play({ to }) {
    this.board[to] = { side: this.turn };
    this.last = [to];
    if (wins(this.board, to, this.turn)) return this.finish(this.turn, '连成五子');
    if (this.board.every(Boolean)) return this.finish(null, '棋盘已满');
    this.turn = 1 - this.turn;
    this.advance();
  }

  pickMove(moves) {
    let best = moves[0];
    let bestValue = -Infinity;
    for (const move of moves) {
      const { to } = move;
      const centerDistance = Math.abs(Math.floor(to / SIZE) - 7) + Math.abs(to % SIZE - 7);
      const value = evaluate(this.board, to, this.turn) + evaluate(this.board, to, 1 - this.turn) * 0.85 - centerDistance * 0.1;
      if (value > bestValue) {
        bestValue = value;
        best = move;
      }
    }
    return best;
  }
}

exports.meta = { id: 'gomoku', name: '五子棋', category: 'board', seats: 2, desc: '15×15 棋盘 · 自由连五' };
exports.Room = Gomoku;
