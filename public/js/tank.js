// 坦克大战客户端：渲染 + 键盘输入
'use strict';

let map = null, tile = 32, W = 704, H = 512;
let snap = null;
let names = {}; // seat -> {name, isBot}
let mySeat = -1;
const TANK_COLORS = ['#e74c3c', '#3498db', '#f1c40f', '#2ecc71'];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');

RoomUI.mount(document.getElementById('roombar'));
Net.on('error', (m) => toast(m.msg || '出错', true));

Net.on('Ginit', (msg) => {
  map = msg.map; tile = msg.tile; W = msg.w; H = msg.h;
  canvas.width = W; canvas.height = H;
  msg.tanks.forEach(t => { names[t.seat] = t; });
  mySeat = Net.seat();
  document.getElementById('game-area').style.display = 'block';
  document.getElementById('roombar').style.display = 'none';
  renderScore(msg.tanks);
});

Net.on('Gsnap', (msg) => {
  snap = msg;
  render();
  renderStatus(msg);
  if (msg.tanks) renderScoreLive(msg.tanks);
});

Net.on('Gtile', (msg) => {
  if (map && map[msg.r] && map[msg.r][msg.c] !== undefined) {
    map[msg.r][msg.c] = msg.v;
    render();
  }
});

Net.on('Gboom', (msg) => {
  booms.push({ x: msg.x, y: msg.y, t: Date.now() });
});
Net.on('Gover', (m) => {
  document.getElementById('over-title').textContent = m.winner ? '🏆 ' + m.winner + ' 获胜' : '游戏结束';
  document.getElementById('over-msg').textContent = m.msg || '';
  document.getElementById('over-modal').style.display = 'flex';
});

const booms = [];
let lastFrame = 0;
function renderLoop(ts) {
  if (map && !document.hidden) render();
  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

function render() {
  if (!map) return;
  ctx.fillStyle = '#101820';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // 地图
  for (let r = 0; r < map.length; r++) {
    for (let c = 0; c < map[r].length; c++) {
      const t = map[r][c];
      if (t === 0) continue;
      const x = c * tile, y = r * tile;
      if (t === 1) { ctx.fillStyle = '#b3652f'; ctx.fillRect(x, y, tile, tile); ctx.fillStyle = '#8a4a1e'; ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4); }
      else if (t === 2) { ctx.fillStyle = '#95a5a6'; ctx.fillRect(x, y, tile, tile); ctx.fillStyle = '#bdc3c7'; ctx.fillRect(x + 3, y + 3, tile - 6, tile - 6); }
      else if (t === 3) { ctx.fillStyle = '#2980b9'; ctx.fillRect(x, y, tile, tile); }
      else if (t === 4) { ctx.fillStyle = 'rgba(39,174,96,.8)'; ctx.fillRect(x, y, tile, tile); }
    }
  }
  if (!snap) return;
  // 子弹
  ctx.fillStyle = '#fff';
  snap.bullets.forEach(b => {
    ctx.beginPath();
    ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
    ctx.fill();
  });
  // 坦克
  snap.tanks.forEach(t => {
    const color = TANK_COLORS[t.seat % 4];
    if (!t.alive) {
      if (t.respawnIn > 0) {
        ctx.fillStyle = color;
        ctx.font = '14px sans-serif';
        ctx.fillText(t.seat === mySeat ? '你 ' + t.respawnIn + 's 后重生' : names[t.seat] ? names[t.seat].name + ' 重生中' : '', t.x - 30, t.y - 20);
      }
      return;
    }
    drawTank(t.x, t.y, t.dir, color, t.seat === mySeat, t.shield);
    // 名字
    ctx.fillStyle = '#ecf0f1';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    const nm = names[t.seat] ? names[t.seat].name : ('P' + t.seat);
    ctx.fillText(nm, t.x, t.y - 18);
  });
  // 爆炸效果
  const now = Date.now();
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    const age = now - b.t;
    if (age > 600) { booms.splice(i, 1); continue; }
    ctx.fillStyle = 'rgba(231,76,60,' + (1 - age / 600) + ')';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 14 + age / 40, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTank(x, y, dir, color, isMe, shield) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir * Math.PI / 2);
  ctx.fillStyle = color;
  ctx.fillRect(-13, -13, 26, 26);
  // 左右履带（上下朝向即左右两侧）
  ctx.fillStyle = 'rgba(0,0,0,.38)';
  ctx.fillRect(-13, -13, 5, 26);
  ctx.fillRect(8, -13, 5, 26);
  // 炮塔与朝前方(-Y)的炮管
  ctx.fillStyle = '#ecf0f1';
  ctx.fillRect(-3, -16, 6, 16);
  ctx.beginPath();
  ctx.arc(0, 1, 6, 0, Math.PI * 2);
  ctx.fill();
  if (isMe) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(-13, -13, 26, 26);
  }
  ctx.restore();
  if (shield) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function renderStatus(msg) {
  const el = document.getElementById('statusbar');
  const me = snap.tanks.find(t => t.seat === mySeat);
  el.innerHTML =
    '<span>剩余时间: <b>' + msg.timeLeft + 's</b></span>' +
    (me ? '<span>我的战绩: ' + me.kills + ' 杀' + (me.alive ? '' : ' · ' + me.respawnIn + 's 后重生') + '</span>' : '');
}

function renderScore(tanks) {
  const el = document.getElementById('score-board');
  el.innerHTML = '<b>战绩板</b><br>' + tanks.map(t =>
    '<div>' + escapeHtml(t.name) + (t.isBot ? '<span class="tag bot">机器人</span>' : '') +
    ' · <b>' + t.kills + '</b>杀 ' + t.deaths + '死</div>').join('');
}
function renderScoreLive(tanks) {
  const el = document.getElementById('score-board');
  el.innerHTML = '<b>战绩板</b><br>' + tanks.map(t =>
    '<div>' + escapeHtml(names[t.seat] ? names[t.seat].name : 'P' + t.seat) +
    ' · <b>' + t.kills + '</b>杀 ' + t.deaths + '死</div>').join('');
}

// ---------- 输入 ----------
const KEY_DIR = {
  ArrowUp: 0, KeyW: 0, w: 0, W: 0,
  ArrowRight: 1, KeyD: 1, d: 1, D: 1,
  ArrowDown: 2, KeyS: 2, s: 2, S: 2,
  ArrowLeft: 3, KeyA: 3, a: 3, A: 3,
};
const heldOrder = [];
let lastDir = -1;
function resolveDir(e) {
  if (KEY_DIR[e.code] !== undefined) return KEY_DIR[e.code];
  if (KEY_DIR[e.key] !== undefined) return KEY_DIR[e.key];
  return undefined;
}
function keyToken(e) { return e.code || e.key; }
function syncMoveFromHeld() {
  const nextDir = heldOrder.length ? heldOrder[heldOrder.length - 1].dir : -1;
  if (lastDir !== nextDir) {
    lastDir = nextDir;
    Net.send('action', { move: lastDir });
  }
}
document.addEventListener('keydown', (e) => {
  const active = document.activeElement;
  if (active && (active.tagName === 'BUTTON' || active.tagName === 'SELECT')) active.blur();
  const dir = resolveDir(e);
  if (dir !== undefined) {
    e.preventDefault();
    const tok = keyToken(e);
    if (!heldOrder.some(item => item.tok === tok)) {
      heldOrder.push({ tok, dir });
    }
    syncMoveFromHeld();
  } else if (e.code === 'Space' || e.key === ' ') {
    e.preventDefault();
    Net.send('action', { fire: true });
  }
});
document.addEventListener('keyup', (e) => {
  const dir = resolveDir(e);
  if (dir !== undefined) {
    const tok = keyToken(e);
    const idx = heldOrder.findIndex(item => item.tok === tok || item.dir === dir);
    if (idx >= 0) heldOrder.splice(idx, 1);
    syncMoveFromHeld();
  } else if (e.code === 'Space' || e.key === ' ') {
    Net.send('action', { fire: false });
  }
});
window.addEventListener('blur', () => {
  heldOrder.length = 0;
  if (lastDir >= 0) { lastDir = -1; Net.send('action', { move: -1 }); }
  Net.send('action', { fire: false });
});

// 移动端触控虚拟按键
(function initTouchControls() {
  const pad = document.getElementById('touch-pad');
  if (!pad) return;
  pad.querySelectorAll('[data-dir]').forEach((btn) => {
    const dir = parseInt(btn.getAttribute('data-dir'), 10);
    const press = (e) => {
      e.preventDefault();
      btn.classList.add('active');
      if (lastDir !== dir) { lastDir = dir; Net.send('action', { move: dir }); }
    };
    const release = (e) => {
      e.preventDefault();
      btn.classList.remove('active');
      if (lastDir === dir) { lastDir = -1; Net.send('action', { move: -1 }); }
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  });
  const fireBtn = document.getElementById('touch-fire');
  if (fireBtn) {
    const startFire = (e) => { e.preventDefault(); fireBtn.classList.add('active'); Net.send('action', { fire: true }); };
    const stopFire = (e) => { e.preventDefault(); fireBtn.classList.remove('active'); Net.send('action', { fire: false }); };
    fireBtn.addEventListener('pointerdown', startFire);
    fireBtn.addEventListener('pointerup', stopFire);
    fireBtn.addEventListener('pointercancel', stopFire);
    fireBtn.addEventListener('pointerleave', stopFire);
  }
})();
