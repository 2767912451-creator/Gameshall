// 中国象棋客户端：Canvas 渲染 + 走子交互
'use strict';

const CELL = 58, MARGIN = 44;
const PIECE_CN = {
  K: '帥', A: '仕', B: '相', N: '馬', R: '車', C: '炮', P: '兵',
  k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒',
};

let mySeat = -1;
let state = null; // 服务器状态
let selected = null; // {r,c}
let legalTargets = []; // [[r,c]]
let viewFlip = false; // 黑方视角翻转

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');

RoomUI.mount(document.getElementById('roombar'));
Net.on('error', (m) => toast(m.msg || '出错', true));

Net.on('Gstate', (msg) => {
  state = msg;
  document.getElementById('game-area').style.display = 'block';
  document.getElementById('roombar').style.display = 'none';
  mySeat = Net.seat();
  viewFlip = mySeat === 1;
  selected = null;
  legalTargets = [];
  render();
  renderStatus();
});

Net.on('Gmoves', (msg) => {
  legalTargets = msg.moves || [];
  render();
});

Net.on('Gerr', (m) => { /* 轻提示 */ renderStatus(m.msg); });
Net.on('Gover', (m) => {
  document.getElementById('over-title').textContent =
    m.winner === null ? '和棋' : (m.winner === 'r' ? '红方胜利' : '黑方胜利');
  document.getElementById('over-msg').textContent = m.msg || '';
  document.getElementById('over-modal').style.display = 'flex';
});

// r,c -> 画布坐标（考虑黑方视角翻转）
function toXY(r, c) {
  if (viewFlip) { r = 9 - r; c = 8 - c; }
  return [MARGIN + c * CELL, MARGIN + r * CELL];
}
function fromXY(x, y) {
  let c = Math.round((x - MARGIN) / CELL);
  let r = Math.round((y - MARGIN) / CELL);
  if (viewFlip) { r = 9 - r; c = 8 - c; }
  if (r < 0 || r > 9 || c < 0 || c > 8) return null;
  return { r: r, c: c };
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // 棋盘底色
  ctx.fillStyle = '#f2dfae';
  ctx.fillRect(MARGIN - 30, MARGIN - 30, canvas.width - 2 * (MARGIN - 30), canvas.height - 2 * (MARGIN - 30));
  ctx.strokeStyle = '#5a3d1e';

  // 横线 10 条
  for (let r = 0; r < 10; r++) {
    line(0, r, 8, r);
  }
  // 竖线（中间楚河汉界断开）
  for (let c = 0; c < 9; c++) {
    if (c === 0 || c === 8) line(c, 0, c, 9);
    else {
      line(c, 0, c, 4);
      line(c, 5, c, 9);
    }
  }
  // 九宫斜线
  diag(3, 0, 5, 2); diag(5, 0, 3, 2);
  diag(3, 7, 5, 9); diag(5, 7, 3, 9);
  // 外框加粗
  ctx.lineWidth = 3;
  ctx.strokeRect(MARGIN - 6, MARGIN - 6, 8 * CELL + 12, 9 * CELL + 12);
  ctx.lineWidth = 1;
  // 楚河汉界
  ctx.fillStyle = '#8a6a3a';
  ctx.font = '26px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const [rx1, ry1] = toXY(4, 1.5), [, ry2] = toXY(5, 1.5);
  ctx.fillText('楚  河', MARGIN + 2 * CELL, (ry1 + ry2) / 2);
  ctx.fillText('漢  界', MARGIN + 6 * CELL, (ry1 + ry2) / 2);

  // 兵/炮位标记
  mark(2, 1); mark(2, 7); mark(3, 0); mark(3, 2); mark(3, 4); mark(3, 6); mark(3, 8);
  mark(7, 1); mark(7, 7); mark(6, 0); mark(6, 2); mark(6, 4); mark(6, 6); mark(6, 8);

  // 棋子
  if (!state) return;
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 9; c++) {
      const pc = state.board[r][c];
      if (!pc) continue;
      drawPiece(r, c, pc, isMyPiece(pc));
    }
  }
  // 选中 & 合法点
  if (selected) {
    const [sx, sy] = toXY(selected.r, selected.c);
    ctx.strokeStyle = '#2ecc71';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, CELL * 0.52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  legalTargets.forEach(t => {
    const [x, y] = toXY(t[0], t[1]);
    ctx.fillStyle = 'rgba(46,204,113,.85)';
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
  });
}

function line(r1, c1, r2, c2) {
  const [x1, y1] = toXY(r1, c1);
  const [x2, y2] = toXY(r2, c2);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}
function diag(r1, c1, r2, c2) {
  const [x1, y1] = toXY(r1, c1);
  const [x2, y2] = toXY(r2, c2);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}
function mark(r, c) {
  // 画小角标
  const [x, y] = toXY(r, c);
  const o = 7, l = 13;
  ctx.strokeStyle = '#8a6a3a';
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(d => {
    ctx.beginPath();
    ctx.moveTo(x + d[0] * o, y + d[0] * o);
    ctx.lineTo(x + d[0] * (o + l), y + d[0] * o);
    ctx.moveTo(x + d[0] * o, y + d[1] * o);
    ctx.lineTo(x + d[0] * o, y + d[1] * (o + l));
    ctx.stroke();
  });
}

function isMyPiece(pc) {
  if (mySeat < 0) return false;
  const mySide = mySeat === 0 ? 'r' : 'b';
  return (pc === pc.toUpperCase() ? 'r' : 'b') === mySide;
}

function drawPiece(r, c, pc, mine) {
  const [x, y] = toXY(r, c);
  ctx.beginPath();
  ctx.arc(x, y, CELL * 0.44, 0, Math.PI * 2);
  ctx.fillStyle = '#fdf6e3';
  ctx.fill();
  ctx.strokeStyle = mine ? '#e67e22' : '#7f8c8d';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = pc === pc.toUpperCase() ? '#c0392b' : '#2c3e50';
  ctx.font = 'bold ' + Math.floor(CELL * 0.5) + 'px "KaiTi", "STKaiti", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(PIECE_CN[pc] || pc, x, y + 1);
}

function renderStatus(err) {
  const el = document.getElementById('statusbar');
  if (!state) return;
  const myTurn = state.turn === (mySeat === 0 ? 'r' : 'b') && !state.over;
  let turnTxt = state.over ? '已结束' : (state.turn === 'r' ? '红方走子' : '黑方走子');
  el.innerHTML =
    '<span>我方: <b>' + (mySeat === 0 ? '红' : '黑') + '</b></span>' +
    '<span class="' + (myTurn ? 'turn' : '') + '">' + (err ? err : (myTurn ? '轮到你走子' : turnTxt)) + '</span>' +
    '<span>回合: ' + state.moveNum + '</span>' +
    (state.notice ? '<span style="color:#e74c3c">' + escapeHtml(state.notice) + '</span>' : '');
  const log = document.getElementById('log');
  log.innerHTML = state.log.map(l => '<div>' + escapeHtml(l) + '</div>').join('') || '<div>对局开始</div>';
  log.scrollTop = log.scrollHeight;
}

canvas.addEventListener('click', (e) => {
  if (!state || state.over) return;
  const rect = canvas.getBoundingClientRect();
  const scale = canvas.width / rect.width;
  const x = (e.clientX - rect.left) * scale;
  const y = (e.clientY - rect.top) * scale;
  const pos = fromXY(x, y);
  if (!pos) return;
  const pc = state.board[pos.r][pos.c];
  const myTurn = state.turn === (mySeat === 0 ? 'r' : 'b');
  if (selected && legalTargets.some(t => t[0] === pos.r && t[1] === pos.c)) {
    Net.send('action', { move: { fr: selected.r, fc: selected.c, tr: pos.r, tc: pos.c } });
    selected = null;
    legalTargets = [];
    return;
  }
  if (pc && isMyPiece(pc) && myTurn) {
    selected = pos;
    Net.send('action', { getMoves: { r: pos.r, c: pos.c } });
  } else {
    selected = null;
    legalTargets = [];
    render();
  }
});

document.getElementById('resign').onclick = () => {
  if (confirm('确定认输？')) {
    Net.leave();
  }
};

