// 炸弹堂客户端：渲染 + 键盘输入
'use strict';

let map = null, tile = 40, W = 600, H = 520;
let snap = null;
let playerMeta = {}; // seat -> {name,isBot}
let mySeat = -1;
const COLORS = ['#e74c3c', '#3498db', '#f1c40f', '#2ecc71'];
const ITEM_LABEL = { bomb: '💣', fire: '🔥', speed: '👟' };

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const booms = [];

RoomUI.mount(document.getElementById('roombar'));
Net.on('error', (m) => toast(m.msg || '出错', true));

Net.on('Ginit', (msg) => {
  map = msg.map; tile = msg.tile; W = msg.w; H = msg.h;
  canvas.width = W; canvas.height = H;
  playerMeta = {};
  msg.players.forEach(p => { playerMeta[p.seat] = p; });
  mySeat = Net.seat();
  document.getElementById('over-modal').style.display = 'none';
  document.getElementById('game-area').style.display = 'block';
  document.getElementById('roombar').style.display = 'none';
  renderScore();
  const banner = document.getElementById('round-banner');
  banner.textContent = '第 ' + msg.round + ' 局开始！';
  banner.style.display = 'block';
  setTimeout(() => { banner.style.display = 'none'; }, 2500);
});

Net.on('Gsnap', (msg) => {
  snap = msg;
  map = msg.map;
  render();
  renderStatus();
});

Net.on('Gexpl', (msg) => {
  (msg.cells || []).forEach(c => {
    booms.push({ x: c[1] * tile + tile / 2, y: c[0] * tile + tile / 2, t: Date.now() });
  });
});
Net.on('Gboom', (msg) => {
  booms.push({ x: msg.x, y: msg.y, t: Date.now(), big: true });
});
Net.on('Gitem', (msg) => {
  if (msg.seat === mySeat) renderStatus();
});

Net.on('Gover', (m) => {
  document.getElementById('over-title').textContent = m.winner ? '🏆 ' + m.winner + ' 拿下一局' : '平局';
  document.getElementById('over-msg').textContent = m.msg || '';
  document.getElementById('over-modal').style.display = 'flex';
});

function renderLoop() {
  if (map && !document.hidden) render();
  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

function render() {
  if (!map) return;
  ctx.fillStyle = '#2f3640';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let r = 0; r < map.length; r++) {
    for (let c = 0; c < map[r].length; c++) {
      const t = map[r][c];
      const x = c * tile, y = r * tile;
      if (t === 2) {
        ctx.fillStyle = '#7f8c8d';
        ctx.fillRect(x, y, tile, tile);
        ctx.fillStyle = '#95a5a6';
        ctx.fillRect(x + 3, y + 3, tile - 6, tile - 6);
      } else if (t === 1) {
        ctx.fillStyle = '#8d5524';
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
        ctx.strokeStyle = '#6e3d12';
        ctx.strokeRect(x + 2, y + 2, tile - 4, tile - 4);
      }
      // 道具
      const it = snap && snap.items[r + '-' + c];
      if (it) {
        ctx.font = '20px serif';
        ctx.textAlign = 'center';
        ctx.fillText(ITEM_LABEL[it] || '?', x + tile / 2, y + tile / 2 + 7);
      }
    }
  }
  if (!snap) return;
  // 炸弹
  snap.bombs.forEach(b => {
    const x = b.gx * tile + tile / 2, y = b.gy * tile + tile / 2;
    const pulse = 1 + 0.12 * Math.sin(Date.now() / 90);
    ctx.fillStyle = '#2c2c2c';
    ctx.beginPath();
    ctx.arc(x, y, tile * 0.32 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e74c3c';
    ctx.fillRect(x - 2, y - tile * 0.32 - 5, 4, 6);
  });
  // 火焰
  const now = Date.now();
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    const age = now - b.t;
    if (age > 420) { booms.splice(i, 1); continue; }
    ctx.fillStyle = 'rgba(243,156,18,' + (1 - age / 420) + ')';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.big ? 16 + age / 20 : tile * 0.36, 0, Math.PI * 2);
    ctx.fill();
  }
  // 玩家
  snap.players.forEach(p => {
    if (!p.alive) return;
    const x = p.x, y = p.y;
    ctx.fillStyle = COLORS[p.seat % 4];
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fill();
    // 眼睛
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x - 4, y - 4, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 4, y - 4, 3.4, 0, Math.PI * 2); ctx.fill();
    if (p.protect) {
      ctx.strokeStyle = 'rgba(241,196,15,.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1;
    }
    if (p.seat === mySeat) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.fillStyle = '#ecf0f1';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(playerMeta[p.seat] ? playerMeta[p.seat].name : 'P' + p.seat, x, y - 20);
  });
}

function renderStatus(err) {
  const el = document.getElementById('statusbar');
  const me = snap && snap.players.find(t => t.seat === mySeat);
  const alive = snap ? snap.players.filter(p => p.alive).length : 0;
  el.innerHTML =
    '<span>存活: <b>' + alive + '</b> 人</span>' +
    (me ? '<span>我的能力: 💣' + me.maxBombs + ' 🔥' + me.power + ' 👟' + Math.round(me.speed / 92 * 10) / 10 + '</span>' : '') +
    (err ? '<span style="color:#e74c3c">' + escapeHtml(err) + '</span>' : '');
  renderScore();
}

function renderScore() {
  const el = document.getElementById('score-board');
  const parts = Object.keys(playerMeta).map(seat => {
    const p = playerMeta[seat];
    return '<div>' + escapeHtml(p.name) + (p.isBot ? '<span class="tag bot">机器人</span>' : '') + '</div>';
  });
  // 从 snap 里拿名字对应的战绩不可得（Gover msg 里有），这里显示存活状态
  el.innerHTML = '<b>玩家</b><br>' + parts.join('');
}

// ---------- 输入 ----------
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};
const held = {};
document.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) {
    e.preventDefault();
    if (!held[KEYMAP[e.code]]) {
      held[KEYMAP[e.code]] = true;
      Net.send('action', heldSnapshot());
    }
  } else if (e.code === 'Space') {
    e.preventDefault();
    Net.send('action', { bomb: true });
  }
});
document.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) {
    held[KEYMAP[e.code]] = false;
    Net.send('action', heldSnapshot());
  }
});
function heldSnapshot() {
  return { up: !!held.up, down: !!held.down, left: !!held.left, right: !!held.right };
}
window.addEventListener('blur', () => {
  ['up', 'down', 'left', 'right'].forEach(k => held[k] = false);
  Net.send('action', heldSnapshot());
});

// 移动端触控虚拟按键
(function initTouchControls() {
  const pad = document.getElementById('touch-pad');
  if (!pad) return;
  pad.querySelectorAll('[data-key]').forEach((btn) => {
    const key = btn.getAttribute('data-key');
    const press = (e) => {
      e.preventDefault();
      btn.classList.add('active');
      if (!held[key]) { held[key] = true; Net.send('action', heldSnapshot()); }
    };
    const release = (e) => {
      e.preventDefault();
      btn.classList.remove('active');
      if (held[key]) { held[key] = false; Net.send('action', heldSnapshot()); }
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  });
  const bombBtn = document.getElementById('touch-bomb');
  if (bombBtn) {
    bombBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      bombBtn.classList.add('active');
      Net.send('action', { bomb: true });
    });
    const unpress = () => bombBtn.classList.remove('active');
    bombBtn.addEventListener('pointerup', unpress);
    bombBtn.addEventListener('pointercancel', unpress);
    bombBtn.addEventListener('pointerleave', unpress);
  }
})();
