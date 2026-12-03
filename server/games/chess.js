// 国际象棋引擎：完整规则（王车易位/吃过路兵/兵升变）+ Alpha-Beta AI
// board[8][8]：r=0 黑方第8横线，r=7 白方第1横线。白大写，黑小写。
'use strict';

function initialBoard() {
  const b = [];
  for (let r = 0; r < 8; r++) b.push(new Array(8).fill(null));
  const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  for (let c = 0; c < 8; c++) {
    b[0][c] = back[c];
    b[1][c] = 'p';
    b[6][c] = 'P';
    b[7][c] = back[c].toUpperCase();
  }
  return b;
}

function isWhite(pc) { return pc && pc === pc.toUpperCase(); }
function sideOf(pc) { return isWhite(pc) ? 'w' : 'b'; }

// state: {board, turn, castle:{wK,wQ,bK,bQ}, ep:[r,c]|null, half, full}
function newState() {
  return { board: initialBoard(), turn: 'w', castle: { wK: true, wQ: true, bK: true, bQ: true }, ep: null, half: 0, full: 1 };
}

function cloneState(s) {
  return {
    board: s.board.map(row => row.slice()),
    turn: s.turn,
    castle: { wK: s.castle.wK, wQ: s.castle.wQ, bK: s.castle.bK, bQ: s.castle.bQ },
    ep: s.ep ? s.ep.slice() : null,
    half: s.half, full: s.full,
  };
}

function isSquareAttacked(state, r, c, bySide) {
  const b = state.board;
  // 兵
  const pd = bySide === 'w' ? 1 : -1; // 攻击方兵从 (r+pd) 方向看
  for (const dc of [-1, 1]) {
    const pr = r + pd, pc2 = c + dc;
    if (pr >= 0 && pr < 8 && pc2 >= 0 && pc2 < 8) {
      const p = b[pr][pc2];
      if (p && p.toLowerCase() === 'p' && sideOf(p) === bySide) return true;
    }
  }
  // 马
  for (const o of [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]) {
    const nr = r + o[0], nc = c + o[1];
    if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
    const p = b[nr][nc];
    if (p && p.toLowerCase() === 'n' && sideOf(p) === bySide) return true;
  }
  // 王
  for (const o of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nr = r + o[0], nc = c + o[1];
    if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
    const p = b[nr][nc];
    if (p && p.toLowerCase() === 'k' && sideOf(p) === bySide) return true;
  }
  // 滑子：车/后 直线，象/后 斜线
  const rays = [
    { dirs: [[1, 0], [-1, 0], [0, 1], [0, -1]], pcs: ['r', 'q'] },
    { dirs: [[1, 1], [1, -1], [-1, 1], [-1, -1]], pcs: ['b', 'q'] },
  ];
  for (const ray of rays) {
    for (const d of ray.dirs) {
      for (let i = 1; ; i++) {
        const nr = r + d[0] * i, nc = c + d[1] * i;
        if (nr < 0 || nr > 7 || nc < 0 || nc > 7) break;
        const p = b[nr][nc];
        if (p) {
          if (sideOf(p) === bySide && ray.pcs.indexOf(p.toLowerCase()) >= 0) return true;
          break;
        }
      }
    }
  }
  return false;
}

function findKing(state, side) {
  const k = side === 'w' ? 'K' : 'k';
  const b = state.board;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (b[r][c] === k) return [r, c];
  return null;
}

function inCheck(state, side) {
  const kp = findKing(state, side);
  if (!kp) return true;
  return isSquareAttacked(state, kp[0], kp[1], side === 'w' ? 'b' : 'w');
}

// 伪合法（不查送将，但含易位过境检查）
function genPseudo(state, r, c) {
  const b = state.board;
  const pc = b[r][c];
  if (!pc) return [];
  const side = sideOf(pc);
  const enemy = side === 'w' ? 'b' : 'w';
  const moves = [];
  const push = (tr, tc, flags) => {
    if (tr < 0 || tr > 7 || tc < 0 || tc > 7) return;
    const t = b[tr][tc];
    if (t && sideOf(t) === side) return;
    moves.push(Object.assign({ fr: r, fc: c, tr: tr, tc: tc }, flags || {}));
  };
  const lower = pc.toLowerCase();

  if (lower === 'p') {
    const fwd = side === 'w' ? -1 : 1;
    const startR = side === 'w' ? 6 : 1;
    const promoR = side === 'w' ? 0 : 7;
    const pushPawn = (tr, tc, isCap) => {
      if (tr < 0 || tr > 7 || tc < 0 || tc > 7) return;
      const t = b[tr][tc];
      // 过路兵：捕获者必须与刚跳两格的敌兵同横线
      const epOk = isCap && state.ep && state.ep[0] === tr && state.ep[1] === tc &&
        (side === 'w' ? r === state.ep[0] + 1 : r === state.ep[0] - 1);
      if (isCap && (!t || sideOf(t) !== enemy) && !epOk) return;
      if (!isCap && t) return;
      if (tr === promoR) {
        ['q', 'r', 'b', 'n'].forEach(pp => push(tr, tc, { promo: pp }));
      } else {
        push(tr, tc, epOk ? { ep: true } : null);
      }
    };
    pushPawn(r + fwd, c, false);
    if (r === startR && !b[r + fwd][c] && !b[r + 2 * fwd][c]) push(r + 2 * fwd, c, { dbl: true });
    pushPawn(r + fwd, c - 1, true);
    pushPawn(r + fwd, c + 1, true);
  } else if (lower === 'n') {
    for (const o of [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]) push(r + o[0], c + o[1]);
  } else if (lower === 'k') {
    for (const o of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) push(r + o[0], c + o[1]);
    // 易位
    if (side === 'w' && r === 7 && c === 4 && pc === 'K') {
      if (state.castle.wK && !b[7][5] && !b[7][6] &&
          !isSquareAttacked(state, 7, 4, 'b') && !isSquareAttacked(state, 7, 5, 'b') && !isSquareAttacked(state, 7, 6, 'b')) {
        push(7, 6, { castle: 'K' });
      }
      if (state.castle.wQ && !b[7][1] && !b[7][2] && !b[7][3] &&
          !isSquareAttacked(state, 7, 4, 'b') && !isSquareAttacked(state, 7, 3, 'b') && !isSquareAttacked(state, 7, 2, 'b')) {
        push(7, 2, { castle: 'Q' });
      }
    }
    if (side === 'b' && r === 0 && c === 4 && pc === 'k') {
      if (state.castle.bK && !b[0][5] && !b[0][6] &&
          !isSquareAttacked(state, 0, 4, 'w') && !isSquareAttacked(state, 0, 5, 'w') && !isSquareAttacked(state, 0, 6, 'w')) {
        push(0, 6, { castle: 'K' });
      }
      if (state.castle.bQ && !b[0][1] && !b[0][2] && !b[0][3] &&
          !isSquareAttacked(state, 0, 4, 'w') && !isSquareAttacked(state, 0, 3, 'w') && !isSquareAttacked(state, 0, 2, 'w')) {
        push(0, 2, { castle: 'Q' });
      }
    }
  } else {
    const dirs = lower === 'r' ? [[1, 0], [-1, 0], [0, 1], [0, -1]]
      : lower === 'b' ? [[1, 1], [1, -1], [-1, 1], [-1, -1]]
      : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const d of dirs) {
      for (let i = 1; ; i++) {
        const tr = r + d[0] * i, tc = c + d[1] * i;
        if (tr < 0 || tr > 7 || tc < 0 || tc > 7) break;
        const t = b[tr][tc];
        if (!t) { moves.push({ fr: r, fc: c, tr: tr, tc: tc }); continue; }
        if (sideOf(t) === enemy) moves.push({ fr: r, fc: c, tr: tr, tc: tc });
        break;
      }
    }
  }
  return moves;
}

// 应用走法，返回新状态（不可变式：内部 clone）
function applyMove(state, m) {
  const s = cloneState(state);
  const b = s.board;
  const pc = b[m.fr][m.fc];
  const lower = pc.toLowerCase();
  s.ep = null;
  s.half++;
  if (b[m.tr][m.tc]) s.half = 0;
  if (lower === 'p') s.half = 0;

  b[m.tr][m.tc] = m.promo ? (sideOf(pc) === 'w' ? m.promo.toUpperCase() : m.promo) : pc;
  b[m.fr][m.fc] = null;

  if (m.ep) {
    // 吃掉过路兵
    const capR = m.fr, capC = m.tc;
    b[capR][capC] = null;
  }
  if (m.dbl) {
    s.ep = [(m.fr + m.tr) / 2, m.fc];
  }
  if (m.castle) {
    if (m.castle === 'K') {
      const rr = m.fr;
      b[rr][5] = b[rr][7]; b[rr][7] = null;
    } else {
      const rr = m.fr;
      b[rr][3] = b[rr][0]; b[rr][0] = null;
    }
  }
  // 易位权
  if (lower === 'k') {
    if (sideOf(pc) === 'w') { s.castle.wK = false; s.castle.wQ = false; }
    else { s.castle.bK = false; s.castle.bQ = false; }
  }
  if (m.fr === 7 && m.fc === 0 || m.tr === 7 && m.fc === 0) s.castle.wQ = false;
  if (m.fr === 7 && m.fc === 7 || m.tr === 7 && m.fc === 7) s.castle.wK = false;
  if (m.fr === 0 && m.fc === 0 || m.tr === 0 && m.fc === 0) s.castle.bQ = false;
  if (m.fr === 0 && m.fc === 7 || m.tr === 0 && m.fc === 7) s.castle.bK = false;

  s.turn = s.turn === 'w' ? 'b' : 'w';
  if (s.turn === 'w') s.full++;
  return s;
}

function legalMoves(state, side) {
  const out = [];
  const b = state.board;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const pc = b[r][c];
      if (!pc || sideOf(pc) !== side) continue;
      genPseudo(state, r, c).forEach(m => {
        const ns = applyMove(state, m);
        if (!inCheck(ns, side)) out.push(m);
      });
    }
  }
  return out;
}

// ---------- AI ----------
const VAL = { k: 20000, q: 900, r: 500, b: 330, n: 320, p: 100 };
// 简单位置分：兵推进、马象中心化
function evaluate(state, forSide) {
  let score = 0;
  const b = state.board;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const pc = b[r][c];
      if (!pc) continue;
      const lower = pc.toLowerCase();
      let v = VAL[lower];
      const side = sideOf(pc);
      if (lower === 'p') {
        const adv = side === 'w' ? (6 - r) : (r - 1);
        v += adv * adv * 4;
      } else if (lower === 'n' || lower === 'b') {
        const cd = Math.abs(3.5 - c) + Math.abs(3.5 - r);
        v += Math.round((3.5 - cd) * 8);
      } else if (lower === 'k') {
        // 残局前王躲角落简单处理：前期小幅鼓励安全
      }
      score += side === 'w' ? v : -v;
    }
  }
  return forSide === 'w' ? score : -score;
}

function orderMoves(state, moves) {
  moves.sort((a, b) => {
    const va = state.board[a.tr][a.tc] ? VAL[state.board[a.tr][a.tc].toLowerCase()] : 0;
    const vb = state.board[b.tr][b.tc] ? VAL[state.board[b.tr][b.tc].toLowerCase()] : 0;
    return vb - va;
  });
  return moves;
}

function negamax(state, depth, alpha, beta) {
  const side = state.turn;
  const moves = legalMoves(state, side);
  if (!moves.length) return inCheck(state, side) ? -100000 - depth : 0; // 将死 / 逼和
  if (depth === 0) return evaluate(state, side);
  orderMoves(state, moves);
  let best = -Infinity;
  for (const m of moves) {
    const sc = -negamax(applyMove(state, m), depth - 1, -beta, -alpha);
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return best;
}

function bestMove(state, depth) {
  const moves = legalMoves(state, state.turn);
  if (!moves.length) return null;
  orderMoves(state, moves);
  let best = null, bestScore = -Infinity;
  let alpha = -Infinity, beta = Infinity;
  for (const m of moves) {
    const sc = -negamax(applyMove(state, m), (depth || 3) - 1, -beta, -alpha);
    if (sc > bestScore || (sc === bestScore && Math.random() < 0.25)) { bestScore = sc; best = m; }
    if (sc > alpha) alpha = sc;
  }
  return best;
}

// ---------- 房间逻辑 ----------
class ChessRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.state = newState();
    this.log = [];
    this.over = false;
    this.botTimer = null;
  }
  seatSide(seat) { return seat === 0 ? 'w' : 'b'; }
  start() { this.broadcastState(); this.maybeBot(); }

  stateMsg(notice) {
    return {
      t: 'Gstate',
      state: this.state,
      log: this.log.slice(-30),
      players: this.ctx.players().map(p => ({ seat: p.seat, name: p.name, isBot: p.isBot })),
      over: this.over,
      notice: notice || null,
    };
  }
  broadcastState(notice) { this.ctx.broadcast(this.stateMsg(notice)); }

  onAction(player, d) {
    if (this.over) return;
    if (d.getMoves) {
      const side = this.seatSide(player.seat);
      const sq = d.getMoves;
      const pc = this.state.board[sq.r] && this.state.board[sq.r][sq.c];
      if (!pc || sideOf(pc) !== side) { this.ctx.sendTo(player, { t: 'Gmoves', moves: [] }); return; }
      const moves = legalMoves(this.state, side)
        .filter(m => m.fr === sq.r && m.fc === sq.c)
        .map(m => ({ tr: m.tr, tc: m.tc, promo: m.promo || null }));
      // 升变去重：同一目标格保留全部升变选项由客户端选择
      this.ctx.sendTo(player, { t: 'Gmoves', moves: moves });
      return;
    }
    const side = this.seatSide(player.seat);
    if (side !== this.state.turn) return;
    const m = d.move;
    if (!m) return;
    const legal = legalMoves(this.state, side).find(x =>
      x.fr === m.fr && x.fc === m.fc && x.tr === m.tr && x.tc === m.tc);
    if (!legal) {
      if (player.conn) this.ctx.sendTo(player, { t: 'Gerr', msg: '不合法的走法' });
      return;
    }
    // 升变选择
    if (legal.promo && m.promo && ['q', 'r', 'b', 'n'].indexOf(m.promo) >= 0) {
      legal.promo = m.promo;
    } else if (legal.promo) {
      legal.promo = 'q';
    }
    this.applyMove(legal, player.name);
    this.maybeBot();
  }

  applyMove(m, byName) {
    const b = this.state.board;
    const pc = b[m.fr][m.fc];
    const cap = b[m.tr][m.tc];
    this.state = applyMove(this.state, m);
    const cn = { k: '王', q: '后', r: '车', b: '象', n: '马', p: '兵' };
    this.log.push((sideOf(pc) === 'w' ? '白' : '黑') + ' ' + (byName || '') + ' ' +
      cn[pc.toLowerCase()] + ' ' + String.fromCharCode(97 + m.fc) + (8 - m.fr) + '→' +
      String.fromCharCode(97 + m.tc) + (8 - m.tr) + (cap ? ' 吃' + cn[cap.toLowerCase()] : '') +
      (m.promo ? ' 升变' + cn[m.promo] : '') + (m.castle ? ' 易位' : ''));

    const next = this.state.turn;
    const moves = legalMoves(this.state, next);
    if (!moves.length) {
      this.over = true;
      this.broadcastState();
      const checked = inCheck(this.state, next);
      const winnerSide = next === 'w' ? 'b' : 'w';
      this.ctx.finishRound({
        t: 'Gover',
        winner: checked ? winnerSide : null,
        msg: checked ? (next === 'w' ? '黑方' : '白方') + '将死获胜' : '逼和（和棋）',
      }, checked ? [winnerSide === 'w' ? 0 : 1] : []);
      this.ctx.endGame();
      return;
    }
    if (this.state.half >= 100) {
      this.over = true;
      this.ctx.broadcast({ t: 'Gover', winner: null, msg: '50 回合无吃子无兵动，和棋' });
      this.ctx.endGame();
      return;
    }
    this.broadcastState();
  }

  maybeBot() {
    if (this.over) return;
    const side = this.state.turn;
    const p = this.ctx.players().find(x => x.seat === (side === 'w' ? 0 : 1));
    if (p && p.isBot) {
      if (this.botTimer) clearTimeout(this.botTimer);
      this.botTimer = setTimeout(() => {
        const m = bestMove(this.state, 3);
        if (m) this.applyMove(m, p.name);
        else {
          this.over = true;
          const checked = inCheck(this.state, side);
          const winner = checked ? (side === 'w' ? 'b' : 'w') : null;
          this.ctx.finishRound({ t: 'Gover', winner, msg: checked ? '机器人被将死' : '逼和（和棋）' }, checked ? [1 - p.seat] : []);
          this.ctx.endGame();
        }
      }, 400);
    }
  }

  onPlayerLeave(p) {
    this.ctx.finishRound({ t: 'Gover', winner: this.seatSide(p.seat) === 'w' ? 'b' : 'w', msg: p.name + ' 离开，对方获胜' }, [1 - p.seat]);
    this.ctx.endGame();
  }
  onPlayerOffline(p) { this.broadcastState(p.name + ' 掉线，等待重连…'); }
  onPlayerRejoin(p) { this.broadcastState(); }
  destroy() { if (this.botTimer) clearTimeout(this.botTimer); }
}

exports.meta = {
  id: 'chess', name: '国际象棋', category: 'board', seats: 2,
  desc: '完整规则 · 易位/过路兵/升变 · AI',
};
exports.Room = ChessRoom;
exports.engine = { newState, applyMove, legalMoves, inCheck, bestMove, genPseudo };
