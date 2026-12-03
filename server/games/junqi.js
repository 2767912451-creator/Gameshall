'use strict';
const { Duel, neighbors, offset, shuffle } = require('./duel');

const ROWS = 12;
const COLS = 5;
const CAMPS = new Set([11, 13, 17, 21, 23, 36, 38, 42, 46, 48]);
const HQ = new Set([1, 3, 56, 58]);
const RANKS = ['旗', '雷', '炸', '工', '排', '连', '营', '团', '旅', '师', '军', '司'];
const INVENTORY = [0, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 11];
const TRACK = new Set([5, 6, 7, 8, 9, 10, 14, 15, 19, 20, 24, 25, 26, 27, 28, 29,
  30, 31, 32, 33, 34, 35, 39, 40, 44, 45, 49, 50, 51, 52, 53, 54]);
const TILES = Array.from({ length: ROWS * COLS }, (_, index) => {
  if (CAMPS.has(index)) return 'camp';
  if (HQ.has(index)) return 'hq';
  return TRACK.has(index) ? 'rail' : '';
});

function railLink(from, to) {
  if (!TRACK.has(from) || !TRACK.has(to)) return false;
  const crosses = Math.floor(from / 30) !== Math.floor(to / 30);
  return !crosses || (from % COLS) % 2 === 0;
}

function localRow(side, index) {
  const row = Math.floor(index / COLS);
  return side === 0 ? row : ROWS - 1 - row;
}

function canPlace(piece, index) {
  const row = localRow(piece.side, index);
  if (row >= 6 || CAMPS.has(index)) return false;
  if (piece.rank === 0) return HQ.has(index);
  if (piece.rank === 1) return row < 2;
  if (piece.rank === 2) return row !== 5;
  return true;
}

function combat(attacker, defender) {
  if (defender.rank === 0) return attacker;
  if (attacker.rank === 2 || defender.rank === 2) return null;
  if (defender.rank === 1) return attacker.rank === 3 ? attacker : defender;
  if (attacker.rank === defender.rank) return null;
  return attacker.rank > defender.rank ? attacker : defender;
}

class Junqi extends Duel {
  constructor(ctx) {
    super(ctx, 'junqi', ROWS, COLS);
    this.ready = [false, false];
    this.setup = true;
    this.flagsVisible = [false, false];
    this.arrange(0);
    this.arrange(1);
  }

  arrange(side) {
    const open = shuffle(this.board.map((_, index) => index).filter(index => localRow(side, index) < 6 && !CAMPS.has(index)));
    INVENTORY.forEach(rank => {
      const piece = { side, rank };
      const index = open.findIndex(at => canPlace(piece, at));
      this.board[open.splice(index, 1)[0]] = piece;
    });
  }

  start() {
    this.players.forEach(player => { this.ready[player.seat] = player.isBot; });
    this.sendStates([]);
  }

  stateFor(seat, moves) {
    const board = this.board.map(piece => {
      if (!piece) return null;
      const visible = piece.side === seat || this.over || (piece.rank === 0 && this.flagsVisible[piece.side]);
      return { side: piece.side, label: visible ? RANKS[piece.rank] : '?' };
    });
    return { ...super.stateFor(seat, moves), board, tiles: TILES, setup: this.setup, ready: this.ready };
  }

  onAction(player, data) {
    if (!this.setup) return super.onAction(player, data);
    if (this.over || this.ready[player.seat]) return;
    if (data.shuffle === true) {
      this.arrange(player.seat);
    } else if (data.ready === true) {
      this.ready[player.seat] = true;
      if (this.ready.every(Boolean)) {
        this.setup = false;
        return this.advance();
      }
    } else {
      const first = Number.isInteger(data.from) && this.board[data.from];
      const second = Number.isInteger(data.to) && this.board[data.to];
      if (!first || !second || first.side !== player.seat || second.side !== player.seat ||
          !canPlace(first, data.to) || !canPlace(second, data.from)) {
        return this.ctx.sendTo(player, { t: 'Gerr', msg: '军旗只能在大本营，地雷限后两排，炸弹不能在前线。' });
      }
      [this.board[data.from], this.board[data.to]] = [second, first];
    }
    this.sendStates([]);
  }

  legalMoves(side) {
    if (this.setup || this.over) return [];
    const moves = [];
    this.board.forEach((piece, from) => {
      if (!piece || piece.side !== side || piece.rank <= 1 || HQ.has(from)) return;
      const destinations = new Set();
      for (const [dr, dc] of neighbors) {
        const to = offset(from, dr, dc, ROWS, COLS);
        if (to < 0) continue;
        if (Math.floor(from / 30) === Math.floor(to / 30) || railLink(from, to)) destinations.add(to);
      }
      for (const dr of [-1, 1]) {
        for (const dc of [-1, 1]) {
          const to = offset(from, dr, dc, ROWS, COLS);
          if (to >= 0 && (CAMPS.has(from) || CAMPS.has(to))) destinations.add(to);
        }
      }
      if (TRACK.has(from)) this.railMoves(from, piece.rank === 3, destinations);
      for (const to of destinations) {
        const target = this.board[to];
        if (!target || (target.side !== side && !CAMPS.has(to))) moves.push({ from, to });
      }
    });
    return moves;
  }

  railMoves(from, engineer, destinations) {
    if (engineer) {
      const seen = new Set([from]);
      const open = [from];
      for (const at of open) {
        for (const [dr, dc] of neighbors) {
          const to = offset(at, dr, dc, ROWS, COLS);
          if (!railLink(at, to) || seen.has(to)) continue;
          seen.add(to);
          destinations.add(to);
          if (!this.board[to]) open.push(to);
        }
      }
      return;
    }
    for (const [dr, dc] of neighbors) {
      let at = from;
      let to = offset(at, dr, dc, ROWS, COLS);
      while (railLink(at, to)) {
        destinations.add(to);
        if (this.board[to]) break;
        at = to;
        to = offset(at, dr, dc, ROWS, COLS);
      }
    }
  }

  play({ from, to }) {
    const attacker = this.board[from];
    const defender = this.board[to];
    const survivor = defender ? combat(attacker, defender) : attacker;
    this.board[from] = null;
    this.board[to] = survivor;
    this.last = [from, to];
    this.quietTurns = defender ? 0 : this.quietTurns + 1;
    this.notice = defender ? survivor === attacker ? '进攻方取胜' : survivor ? '防守方取胜' : '双方同归于尽' : '';
    if (attacker.rank === 11 && survivor !== attacker) this.flagsVisible[attacker.side] = true;
    if (defender && defender.rank === 11 && survivor !== defender) this.flagsVisible[defender.side] = true;
    if (defender && defender.rank === 0) return this.finish(this.turn, '夺取军旗');
    if (this.quietTurns >= 100) return this.finish(null, '连续 100 手未交战');
    this.turn = 1 - this.turn;
    this.advance();
  }

  pickMove(moves) {
    const scored = moves.map(move => {
      const target = this.board[move.to];
      const progress = localRow(this.turn, move.to) - localRow(this.turn, move.from);
      return { move, score: (target ? 8 : 0) + progress * 0.7 + Math.random() * 3 };
    });
    return scored.reduce((best, item) => item.score > best.score ? item : best).move;
  }

  onPlayerLeave(player) {
    if (this.setup) this.finish(null, player.name + ' 在布阵时离开');
    else super.onPlayerLeave(player);
  }
}

exports.meta = { id: 'junqi', name: '军棋', category: 'board', seats: 2, desc: '双人暗棋 · 自由布阵 · 夺军旗' };
exports.Room = Junqi;
