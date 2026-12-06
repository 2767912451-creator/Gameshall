// 贪吃蛇大乱斗前端（Canvas 视野跟踪 + 鼠标/触控/键盘操舵 + 小地图）
'use strict';
(() => {
  RoomUI.mount(document.getElementById('roombar'));
  const canvas = document.getElementById('sn-canvas');
  const ctx = canvas.getContext('2d');

  let worldW = 1400, worldH = 960, targetScore = 160;
  let snap = null;
  let lastAngleSent = 0;
  let desiredAngle = null;
  let boosting = false;
  const keys = new Set();

  function updateKeyAngle() {
    let dx = 0, dy = 0;
    if (keys.has('ArrowUp') || keys.has('KeyW')) dy -= 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) dy += 1;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) dx -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) dx += 1;
    if (dx !== 0 || dy !== 0) {
      desiredAngle = Math.atan2(dy, dx);
      sendInput(true);
    }
  }

  let lastSentAt = 0;
  function sendInput(force) {
    const now = Date.now();
    if (!force && now - lastSentAt < 50) return;
    lastSentAt = now;
    const payload = { boost: boosting };
    if (desiredAngle !== null && (force || Math.abs(desiredAngle - lastAngleSent) > 0.04)) {
      payload.angle = desiredAngle;
      lastAngleSent = desiredAngle;
    }
    Net.send('action', payload);
  }

  canvas.addEventListener('pointermove', (e) => {
    if (!snap) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    if (dx * dx + dy * dy > 100) {
      desiredAngle = Math.atan2(dy, dx);
      sendInput(false);
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    boosting = true;
    sendInput(true);
  });
  window.addEventListener('pointerup', () => {
    if (boosting) { boosting = false; sendInput(true); }
  });

  const boostBtn = document.getElementById('sn-boost');
  boostBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); boosting = true; sendInput(true); });
  boostBtn.addEventListener('pointerup', () => { boosting = false; sendInput(true); });
  boostBtn.addEventListener('pointercancel', () => { boosting = false; sendInput(true); });

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      e.preventDefault();
      keys.add(e.code);
      updateKeyAngle();
    } else if (e.code === 'Space' || e.code === 'ShiftLeft') {
      e.preventDefault();
      if (!boosting) { boosting = true; sendInput(true); }
    }
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'Space' || e.code === 'ShiftLeft') {
      boosting = false;
      sendInput(true);
    }
  });

  function draw() {
    requestAnimationFrame(draw);
    if (!snap) return;
    const me = snap.snakes.find(s => s.seat === Net.seat());
    let camX = worldW / 2, camY = worldH / 2;
    if (me && me.alive && me.pts.length) {
      camX = me.pts[0][0];
      camY = me.pts[0][1];
    }
    const vw = canvas.width, vh = canvas.height;
    const ox = Math.max(0, Math.min(worldW - vw, camX - vw / 2));
    const oy = Math.max(0, Math.min(worldH - vh, camY - vh / 2));

    ctx.fillStyle = '#090d1a';
    ctx.fillRect(0, 0, vw, vh);

    ctx.save();
    ctx.translate(-ox, -oy);

    // 网格底纹与竞技场边界
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    const gx0 = Math.floor(ox / 40) * 40;
    const gy0 = Math.floor(oy / 40) * 40;
    for (let x = gx0; x <= ox + vw; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + vh); ctx.stroke();
    }
    for (let y = gy0; y <= oy + vh; y += 40) {
      ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + vw, y); ctx.stroke();
    }
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, worldW - 8, worldH - 8);

    // 能量豆
    for (const [fx, fy, val, color] of snap.foods) {
      if (fx < ox - 15 || fx > ox + vw + 15 || fy < oy - 15 || fy > oy + vh + 15) continue;
      ctx.beginPath();
      ctx.arc(fx, fy, val >= 3 ? 8 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    // 蛇身与蛇头
    for (const s of snap.snakes) {
      if (!s.alive || !s.pts.length) continue;
      for (let i = s.pts.length - 1; i >= 0; i--) {
        const [px, py] = s.pts[i];
        ctx.beginPath();
        ctx.arc(px, py, i === 0 ? 11 : 9, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? '#fff' : s.color;
        ctx.fill();
        if (i === 0) {
          ctx.lineWidth = 3;
          ctx.strokeStyle = s.color;
          ctx.stroke();
        }
      }
      const [hx, hy] = s.pts[0];
      ctx.fillStyle = '#0f172a';
      const ex = Math.cos(s.dir) * 4, ey = Math.sin(s.dir) * 4;
      const px = -Math.sin(s.dir) * 4, py = Math.cos(s.dir) * 4;
      ctx.beginPath(); ctx.arc(hx + ex + px, hy + ey + py, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + ex - px, hy + ey - py, 2.2, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(s.name + ' (' + s.score + ')', hx, hy - 17);
    }
    ctx.restore();

    // 右上小地图
    const mw = 120, mh = 82, mx = vw - mw - 10, my = 10;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mx, my, mw, mh);
    for (const s of snap.snakes) {
      if (!s.alive || !s.pts.length) continue;
      const sx = mx + (s.pts[0][0] / worldW) * mw;
      const sy = my + (s.pts[0][1] / worldH) * mh;
      ctx.beginPath();
      ctx.arc(sx, sy, s.seat === Net.seat() ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = s.seat === Net.seat() ? '#fde047' : s.color;
      ctx.fill();
    }
  }
  requestAnimationFrame(draw);

  Net.on('Ginit', (m) => {
    if (m.game !== 'snake') return;
    worldW = m.worldW || 1400;
    worldH = m.worldH || 960;
    targetScore = m.targetScore || 160;
    document.getElementById('game-area').style.display = 'block';
  });

  Net.on('Gsnap', (m) => {
    if (m.game !== 'snake') return;
    snap = m;
    document.getElementById('game-area').style.display = 'block';
    const me = m.snakes.find(s => s.seat === Net.seat());
    document.getElementById('statusbar').innerHTML =
      '<span>你的得分：<b>' + (me ? me.score : 0) + '</b> / ' + targetScore + '（击杀 ' + (me ? me.kills : 0) + '）</span>' +
      '<span class="turn">⏱️ 剩余 ' + m.timeLeft + 's</span>';

    const sorted = m.snakes.slice().sort((a, b) => b.score - a.score);
    document.getElementById('sn-board').innerHTML = sorted.map((s, idx) =>
      '<div class="sn-row"><span>' + (idx + 1) + '. <b style="color:' + s.color + '">' + escapeHtml(s.name) + '</b></span>' +
      '<span><b>' + s.score + '</b>分 (' + s.kills + '杀)</span></div>'
    ).join('');
  });

  Net.on('Gover', (m) => {
    const won = Array.isArray(m.winners) && m.winners.includes(Net.seat());
    document.getElementById('over-title').textContent = won ? '🏆 称霸贪吃蛇！' : '🐍 大乱斗结束';
    document.getElementById('over-msg').textContent = m.msg || '';
    document.getElementById('over-modal').style.display = 'flex';
  });
})();
