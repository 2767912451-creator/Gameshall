// 国际象棋客户端
'use strict';

const CELL = 64, MARGIN = 4;
const GLYPH = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};

let mySeat = -1;
let state = null;
let selected = null;
let legalTargets = [];
let pendingPromo = null; // {fr,fc,tr,tc,promos:[]}

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');

RoomUI.mount(document.getElementById('roombar'));
Net.on('error', (m) => toast(m.msg || '出错', true));

Net.on('Gstate', (msg) => {
  state = msg;
  document.getElementById('game-area').style.display = 'block';
  document.getElementById('roombar').style.display = 'none';
  mySeat = Net.seat();
  selected = null;
  legalTargets = [];
  pendingPromo = null;
  render();
  renderStatus();
});

Net.on('Gmoves', (msg) => {
  // 同一目标格多种升变 → 记录
  const map = {};
  legalTargets = [];
  (msg.moves || []).forEach(m => {
    const key = m.tr + ',' + m.tc;
    if (!map[key]) { map[key] = { tr: m.tr, tc: m.tc, promos: [] }; legalTargets.push(map[key]); }
    if (m.promo) map[key].promos.push(m.promo);
  });
  render();
});

Net.on('Gerr', (m) => renderStatus(m.msg));
Net.on('Gover', (m) => {
  document.getElementById('over-title').textContent =
    m.winner === null ? '和棋' : (m.winner === 'w' ? '白方胜利' : '黑方胜利');
  document.getElementById('over-msg').textContent = m.msg || '';
  document.getElementById('over-modal').style.display = 'flex';
});

function toXY(r, c) {
  if (mySeat === 1) { r = 7 - r; c = 7 - c; }
  return [MARGIN + c * CELL, MARGIN + r * CELL];
}
function fromXY(x, y) {
  let c = Math.floor((x - MARGIN) / CELL);
  let r = Math.floor((y - MARGIN) / CELL);
  if (mySeat === 1) { r = 7 - r; c = 7 - c; }
  if (r < 0 || r > 7 || c < 0 || c > 7) return null;
  return { r: r, c: c };
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const dark = (vr + vc) % 2 === 1;
      ctx.fillStyle = dark ? '#8b5a2b' : '#e8d0aa';
      ctx.fillRect(MARGIN + vc * CELL, MARGIN + vr * CELL, CELL, CELL);
    }
  }
  if (!state) return;
  const b = state.state.board;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const pc = b[r][c];
      if (!pc) continue;
      const [x, y] = toXY(r, c);
      ctx.fillStyle = pc === pc.toUpperCase() ? '#fff' : '#222';
      ctx.strokeStyle = pc === pc.toUpperCase() ? '#222' : '#fff';
      ctx.font = Math.floor(CELL * 0.72) + 'px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2;
      ctx.strokeText(GLYPH[pc], x + CELL / 2, y + CELL / 2 + 2);
      ctx.fillText(GLYPH[pc], x + CELL / 2, y + CELL / 2 + 2);
    }
  }
  // 坐标
  ctx.fillStyle = '#ecf0f1';
  ctx.font = '11px sans-serif';
  for (let i = 0; i < 8; i++) {
    const [x] = toXY(7, i);
    ctx.fillText(String.fromCharCode(65 + i), x + CELL / 2, canvas.height - 2);
    const [, y] = toXY(i, 0);
    ctx.fillText(8 - i, 4, y + CELL / 2);
  }
  // 选中高亮
  if (selected) {
    const [x, y] = toXY(selected.r, selected.c);
    ctx.strokeStyle = '#2ecc71';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, CELL - 4, CELL - 4);
    ctx.lineWidth = 1;
  }
  legalTargets.forEach(t => {
    const [x, y] = toXY(t.tr, t.tc);
    ctx.fillStyle = 'rgba(46,204,113,.9)';
    ctx.beginPath();
    ctx.arc(x + CELL / 2, y + CELL / 2, 10, 0, Math.PI * 2);
    ctx.fill();
  });
}

function renderStatus(err) {
  const el = document.getElementById('statusbar');
  if (!state) return;
  const myTurn = state.state.turn === (mySeat === 0 ? 'w' : 'b') && !state.over;
  let turnTxt = state.over ? '已结束' : (state.state.turn === 'w' ? '白方走子' : '黑方走子');
  el.innerHTML =
    '<span>我方: <b>' + (mySeat === 0 ? '白' : '黑') + '</b></span>' +
    '<span class="' + (myTurn ? 'turn' : '') + '">' + (err ? err : (myTurn ? '轮到你走子' : turnTxt)) + '</span>' +
    '<span>第 ' + state.state.full + ' 回合</span>' +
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
  const myTurn = state.state.turn === (mySeat === 0 ? 'w' : 'b');
  const target = legalTargets.find(t => t.tr === pos.r && t.tc === pos.c);
  if (selected && target) {
    if (target.promos && target.promos.length > 1) {
      // 升变选择条（非阻塞）：点击后发送
      showPromoBar(target, selected);
      return;
    }
    Net.send('action', { move: { fr: selected.r, fc: selected.c, tr: pos.r, tc: pos.c } });
    selected = null;
    legalTargets = [];
    return;
  }
  const pc = state.state.board[pos.r][pos.c];
  if (pc && myTurn) {
    const mine = mySeat === 0 ? pc === pc.toUpperCase() : pc === pc.toLowerCase();
    if (mine) {
      selected = pos;
      Net.send('action', { getMoves: { r: pos.r, c: pos.c } });
      return;
    }
  }
  selected = null;
  legalTargets = [];
  render();
});

// 升变选择条（非阻塞）
function showPromoBar(target, from) {
  let bar = document.getElementById('__promo');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = '__promo';
    bar.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:9999;' +
      'background:#223348;border:1px solid #46647f;border-radius:10px;padding:10px 14px;display:flex;gap:10px;';
    document.body.appendChild(bar);
  }
  bar.innerHTML = '<span style="color:#bdc3c7;font-size:13px;line-height:34px">升变为：</span>';
  [['q', '后'], ['r', '车'], ['b', '象'], ['n', '马']].forEach(pp => {
    const btn = document.createElement('button');
    btn.textContent = pp[1];
    btn.className = 'mini primary';
    btn.onclick = () => {
      Net.send('action', { move: { fr: from.r, fc: from.c, tr: target.tr, tc: target.tc, promo: pp[0] } });
      bar.remove();
      selected = null;
      legalTargets = [];
    };
    bar.appendChild(btn);
  });
}

document.getElementById('resign').onclick = () => {
  if (confirm('确定认输？')) {
    Net.leave();
  }
};
