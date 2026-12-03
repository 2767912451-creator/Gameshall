// 中国象棋引擎：完整规则 + Alpha-Beta AI
// 棋盘: board[10][9]，r=0 黑方底线，r=9 红方底线。红大写，黑小写。
'use strict';

const COLS = 9, ROWS = 10;

function initialBoard() {
  const b = [];
  for (let r = 0; r < ROWS; r++) b.push(new Array(COLS).fill(null));
  const back = ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r'];
  for (let c = 0; c < 9; c++) {
    b[0][c] = back[c];
    b[9][c] = back[c].toUpperCase();
  }
  b[2][1] = 'c'; b[2][7] = 'c';
  b[7][1] = 'C'; b[7][7] = 'C';
  for (let c = 0; c < 9; c += 2) {
    b[3][c] = 'p';
    b[6][c] = 'P';
  }
  return b;
}

function isRed(pc) { return pc && pc === pc.toUpperCase(); }
function sideOf(pc) { return isRed(pc) ? 'r' : 'b'; }
function inPalace(r, c, side) {
  if (c < 3 || c > 5) return false;
  return side === 'r' ? r >= 7 : r <= 2;
}
function crossedRiver(r, side) {
  return side === 'r' ? r <= 4 : r >= 5;
}

// 伪合法走法（不检查送将）
function genPseudo(board, r, c) {
  const pc = board[r][c];
  if (!pc) return [];
  const side = sideOf(pc);
  const enemy = side === 'r' ? 'b' : 'r';
  const moves = [];
  const push = (tr, tc) => {
    if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) return;
    const t = board[tr][tc];
    if (t && sideOf(t) === side) return;
    moves.push([tr, tc]);
  };

  switch (pc.toLowerCase()) {
    case 'k': { // 帅/将
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      dirs.forEach(d => {
        const tr = r + d[0], tc = c + d[1];
        if (inPalace(tr, tc, side)) push(tr, tc);
      });
      break;
    }
    case 'a': { // 仕/士
      const dirs = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      dirs.forEach(d => {
        const tr = r + d[0], tc = c + d[1];
        if (inPalace(tr, tc, side)) push(tr, tc);
      });
      break;
    }
    case 'b': { // 相/象
      const dirs = [[2, 2], [2, -2], [-2, 2], [-2, -2]];
      dirs.forEach(d => {
        const tr = r + d[0], tc = c + d[1];
        const mr = r + d[0] / 2, mc = c + d[1] / 2;
        if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) return;
        if (board[mr][mc]) return; // 塞象眼
        if (!crossedRiverSide(tr, side)) return; // 不过河
        push(tr, tc);
      });
      break;
    }
    case 'n': { // 马
      const offs = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
      offs.forEach(o => {
        const tr = r + o[0], tc = c + o[1];
        // 蹩马腿：先走直方向再拐
        const legR = Math.abs(o[0]) === 2 ? r + o[0] / 2 : r;
        const legC = Math.abs(o[1]) === 2 ? c + o[1] / 2 : c;
        if (legR < 0 || legR >= ROWS || legC < 0 || legC >= COLS) return;
        if (board[legR][legC]) return;
        push(tr, tc);
      });
      break;
    }
    case 'r': { // 车
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      dirs.forEach(d => {
        for (let i = 1; ; i++) {
          const tr = r + d[0] * i, tc = c + d[1] * i;
          if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) break;
          const t = board[tr][tc];
          if (!t) { moves.push([tr, tc]); continue; }
          if (sideOf(t) === enemy) moves.push([tr, tc]);
          break;
        }
      });
      break;
    }
    case 'c': { // 炮
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      dirs.forEach(d => {
        let screened = false;
        for (let i = 1; ; i++) {
          const tr = r + d[0] * i, tc = c + d[1] * i;
          if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) break;
          const t = board[tr][tc];
          if (!screened) {
            if (!t) moves.push([tr, tc]);
            else screened = true;
          } else if (t) {
            if (sideOf(t) === enemy) moves.push([tr, tc]);
            break;
          }
        }
      });
      break;
    }
    case 'p': { // 兵/卒
      const fwd = side === 'r' ? -1 : 1;
      push(r + fwd, c);
      if (crossedRiver(r, side)) {
        push(r, c - 1);
        push(r, c + 1);
      }
      break;
    }
  }
  return moves;
}

function crossedRiverSide(r, side) {
  // 相/象不允许过河：红在 5-9，黑在 0-4
  return side === 'r' ? r >= 5 : r <= 4;
}

function findKing(board, side) {
  const k = side === 'r' ? 'K' : 'k';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] === k) return [r, c];
    }
  }
  return null;
}

// side 的将是否被攻击（含将帅对脸）
function inCheck(board, side) {
  const kp = findKing(board, side);
  if (!kp) return true;
  const kr = kp[0], kc = kp[1];
  const enemy = side === 'r' ? 'b' : 'r';

  // 将帅对脸
  const ek = findKing(board, enemy);
  if (ek && ek[1] === kc) {
    let clear = true;
    for (let r = Math.min(kr, ek[0]) + 1; r < Math.max(kr, ek[0]); r++) {
      if (board[r][kc]) { clear = false; break; }
    }
    if (clear) return true;
  }

  // 车/炮扫描：车=第一个子是对方车；炮=恰好一个炮架后的第一个子是对方炮
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const d of dirs) {
    let i = 1, screened = false, done = false;
    while (!done) {
      const tr = kr + d[0] * i, tc = kc + d[1] * i;
      if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) break;
      const pc = board[tr][tc];
      if (pc) {
        const lower = pc.toLowerCase();
        if (!screened) {
          if (sideOf(pc) === enemy && lower === 'r') return true;
          screened = true; // 第一个子作炮架
        } else {
          // 炮架后的第一个子：是对方炮才算将军，之后这条线上不再有攻击
          if (sideOf(pc) === enemy && lower === 'c') return true;
          break;
        }
      }
      i++;
    }
  }
  // 兵攻击
  const fwdOf = (p) => isRed(p) ? -1 : 1;
  for (const d of dirs) {
    const tr = kr + d[0], tc = kc + d[1];
    if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) continue;
    const pc = board[tr][tc];
    if (!pc || sideOf(pc) !== enemy) continue;
    if (pc.toLowerCase() !== 'p') continue;
    if (tr === kr + fwdOf(pc) * -1 && tc === kc) return true; // 敌兵紧邻且在其行进方向可吃
    if (crossedRiver(tr, sideOf(pc)) && Math.abs(tc - kc) === 1 && tr === kr) return true; // 已过河敌兵横吃
  }
  // 马攻击
  const nOffs = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
  for (const o of nOffs) {
    const nr = kr + o[0], nc = kc + o[1];
    if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
    const pc = board[nr][nc];
    if (!pc || pc.toLowerCase() !== 'n' || sideOf(pc) !== enemy) continue;
    // 马从 (nr,nc) 跳到 (kr,kc)：马腿在马位与目标之间，直方向半程
    const legR = Math.abs(kr - nr) === 2 ? nr + (kr - nr) / 2 : nr;
    const legC = Math.abs(kc - nc) === 2 ? nc + (kc - nc) / 2 : nc;
    if (!board[legR][legC]) return true;
  }
  return false;
}

function makeMove(board, m) {
  const pc = board[m.fr][m.fc];
  board[m.tr][m.tc] = pc;
  board[m.fr][m.fc] = null;
}

function undoMove(board, m, captured) {
  board[m.fr][m.fc] = board[m.tr][m.tc];
  board[m.tr][m.tc] = captured;
}

// side 所有合法走法
function legalMoves(board, side) {
  const out = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const pc = board[r][c];
      if (!pc || sideOf(pc) !== side) continue;
      genPseudo(board, r, c).forEach(t => {
        const m = { fr: r, fc: c, tr: t[0], tc: t[1] };
        const cap = board[m.tr][m.tc];
        makeMove(board, m);
        const bad = inCheck(board, side);
        undoMove(board, m, cap);
        if (!bad) out.push(m);
      });
    }
  }
  return out;
}

// ---------- AI ----------
const VAL = { k: 10000, r: 900, c: 450, n: 400, b: 200, a: 200, p: 100 };

function evaluate(board, forSide) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const pc = board[r][c];
      if (!pc) continue;
      const lower = pc.toLowerCase();
      let v = VAL[lower] || 0;
      if (lower === 'p') {
        const side = sideOf(pc);
        if (crossedRiver(r, side)) {
          const adv = side === 'r' ? (4 - r) : (r - 5);
          v += 60 + Math.max(0, adv) * 15;
        }
      } else if (lower === 'n' || lower === 'c') {
        if (c >= 2 && c <= 6) v += 10;
      } else if (lower === 'r') {
        if (c >= 1 && c <= 7) v += 6;
      }
      score += isRed(pc) ? v : -v;
    }
  }
  return forSide === 'r' ? score : -score;
}

function orderMoves(board, moves) {
  moves.sort((a, b) => {
    const va = board[a.tr][a.tc] ? VAL[board[a.tr][a.tc].toLowerCase()] : 0;
    const vb = board[b.tr][b.tc] ? VAL[board[b.tr][b.tc].toLowerCase()] : 0;
    return vb - va;
  });
  return moves;
}

function negamax(board, side, depth, alpha, beta) {
  const moves = legalMoves(board, side);
  if (moves.length === 0) return -100000 - depth; // 本方无子可动 → 输
  if (depth === 0) return evaluate(board, side);
  orderMoves(board, moves);
  let bestScore = -Infinity;
  for (const m of moves) {
    const cap = board[m.tr][m.tc];
    makeMove(board, m);
    const sc = -negamax(board, side === 'r' ? 'b' : 'r', depth - 1, -beta, -alpha);
    undoMove(board, m, cap);
    if (sc > bestScore) bestScore = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return bestScore;
}

function bestMove(board, side, depth) {
  const moves = legalMoves(board, side);
  if (!moves.length) return null;
  orderMoves(board, moves);
  let best = null, bestScore = -Infinity;
  let alpha = -Infinity, beta = Infinity;
  for (const m of moves) {
    const cap = board[m.tr][m.tc];
    makeMove(board, m);
    const sc = -negamax(board, side === 'r' ? 'b' : 'r', (depth || 3) - 1, -beta, -alpha);
    undoMove(board, m, cap);
    // 同分随机挑一个，避免每局完全一样
    if (sc > bestScore || (sc === bestScore && Math.random() < 0.3)) {
      bestScore = sc; best = m;
    }
    if (sc > alpha) alpha = sc;
  }
  return best;
}

// ---------- 房间逻辑 ----------
class XiangqiRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.board = initialBoard();
    this.turn = 'r'; // 红先
    this.moveNum = 0;
    this.log = [];
    this.over = false;
    this.botTimer = null;
  }

  seatSide(seat) { return seat === 0 ? 'r' : 'b'; }

  start() {
    this.broadcastState();
    this.maybeBot();
  }

  stateMsg(notice) {
    return {
      t: 'Gstate',
      board: this.board,
      turn: this.turn,
      moveNum: this.moveNum,
      log: this.log.slice(-30),
      players: this.ctx.players().map(p => ({ seat: p.seat, name: p.name, isBot: p.isBot })),
      over: this.over,
      notice: notice || null,
    };
  }

  broadcastState(notice) { this.ctx.broadcast(this.stateMsg(notice)); }

  onAction(player, d) {
    if (this.over) return;
    // 查询某棋子的合法走法（供客户端高亮）
    if (d.getMoves) {
      const side = this.seatSide(player.seat);
      const r = d.getMoves.r, c = d.getMoves.c;
      const pc = this.board[r] && this.board[r][c];
      if (!pc || sideOf(pc) !== side) { this.ctx.sendTo(player, { t: 'Gmoves', moves: [] }); return; }
      const moves = legalMoves(this.board, side)
        .filter(m => m.fr === r && m.fc === c)
        .map(m => [m.tr, m.tc]);
      this.ctx.sendTo(player, { t: 'Gmoves', moves: moves });
      return;
    }
    const side = this.seatSide(player.seat);
    if (side !== this.turn) return;
    const m = d.move;
    if (!m) return;
    const pc = this.board[m.fr] && this.board[m.fr][m.fc];
    if (!pc || sideOf(pc) !== side) return;
    const legal = legalMoves(this.board, side).some(x =>
      x.fr === m.fr && x.fc === m.fc && x.tr === m.tr && x.tc === m.tc);
    if (!legal) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '不合法的走法' });
      return;
    }
    this.applyMove(m, player.name);
    this.maybeBot();
  }

  applyMove(m, byName) {
    const cap = this.board[m.tr][m.tc];
    const pc = this.board[m.fr][m.fc];
    makeMove(this.board, m);
    this.moveNum++;
    const cn = { K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵', k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒' };
    this.log.push((isRed(pc) ? '红' : '黑') + ' ' + cn[pc] + ' ' +
      String.fromCharCode(97 + m.fc) + (9 - m.fr) + '→' + String.fromCharCode(97 + m.tc) + (9 - m.tr) +
      (cap ? ' 吃' + cn[cap] : ''));
    const next = this.turn === 'r' ? 'b' : 'r';
    const nextMoves = legalMoves(this.board, next);
    if (nextMoves.length === 0) {
      this.over = true;
      this.broadcastState();
      const winnerSide = next === 'r' ? 'b' : 'r';
      this.ctx.finishRound({
        t: 'Gover', winner: winnerSide,
        msg: (winnerSide === 'r' ? '红方' : '黑方') + '获胜' + (inCheck(this.board, next) ? '（绝杀）' : '（困毙）'),
      }, [winnerSide === 'r' ? 0 : 1]);
      this.ctx.endGame();
      return;
    }
    this.turn = next;
    if (this.moveNum > 300) {
      this.over = true;
      this.ctx.broadcast({ t: 'Gover', winner: null, msg: '超过 300 回合，和棋' });
      this.ctx.endGame();
      return;
    }
    this.broadcastState();
  }

  maybeBot() {
    if (this.over) return;
    const side = this.turn;
    const p = this.ctx.players().find(x => x.seat === (side === 'r' ? 0 : 1));
    if (p && p.isBot) {
      if (this.botTimer) clearTimeout(this.botTimer);
      this.botTimer = setTimeout(() => {
        const m = bestMove(this.board, side, 3);
        if (m) this.applyMove(m, p.name);
        else {
          this.over = true;
          this.ctx.finishRound({ t: 'Gover', winner: side === 'r' ? 'b' : 'r', msg: '机器人无子可动' }, [1 - p.seat]);
          this.ctx.endGame();
        }
      }, 400);
    }
  }

  onPlayerLeave(p) {
    this.ctx.finishRound({ t: 'Gover', winner: this.seatSide(p.seat) === 'r' ? 'b' : 'r', msg: p.name + ' 离开，对方获胜' }, [1 - p.seat]);
    this.ctx.endGame();
  }
  onPlayerOffline(p) {
    this.broadcastState(p.name + ' 掉线，等待重连…');
  }
  onPlayerRejoin(p) { this.broadcastState(); }

  destroy() { if (this.botTimer) clearTimeout(this.botTimer); }
}

exports.meta = {
  id: 'xiangqi', name: '中国象棋', category: 'board', seats: 2,
  desc: '经典规则 · 深度3 AI机器人',
};
exports.Room = XiangqiRoom;
exports.engine = { initialBoard, legalMoves, inCheck, makeMove, undoMove, genPseudo, bestMove, findKing };
