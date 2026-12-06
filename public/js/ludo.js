// 飞行棋前端 Canvas + 交互
'use strict';
(() => {
  RoomUI.mount(document.getElementById('roombar'));
  const canvas = document.getElementById('ludo-canvas');
  const ctx = canvas.getContext('2d');
  const CELL = 36; // 15 * 36 = 540
  const COLORS = ['#ef4444', '#eab308', '#3b82f6', '#22c55e'];
  const COLOR_LIGHT = ['#fee2e2', '#fef9c3', '#dbeafe', '#dcfce7'];
  const COLOR_NAMES = ['红方', '黄方', '蓝方', '绿方'];

  const RING = [
    [0, 6], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
    [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [7, 0],
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
    [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6], [14, 7],
    [14, 8], [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
    [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14], [7, 14],
    [6, 14], [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
    [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8], [0, 7],
  ];
  const START_RING_IDX = [1, 14, 27, 40];
  const HANGAR_BASES = [
    [[1.4, 1.4], [3.6, 1.4], [1.4, 3.6], [3.6, 3.6]],
    [[10.4, 1.4], [12.6, 1.4], [10.4, 3.6], [12.6, 3.6]],
    [[10.4, 10.4], [12.6, 10.4], [10.4, 12.6], [12.6, 12.6]],
    [[1.4, 10.4], [3.6, 10.4], [1.4, 12.6], [3.6, 12.6]],
  ];
  const HOME_LANES = [
    [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
    [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
    [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
    [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  ];

  let st = null;
  let clickablePlanes = [];

  function planeGridCoord(colorIdx, planeIdx, prog) {
    if (prog < 0) return HANGAR_BASES[colorIdx][planeIdx];
    if (prog <= 50) {
      const r = RING[(START_RING_IDX[colorIdx] + prog) % 52];
      return [r[0] + 0.5, r[1] + 0.5];
    }
    const step = Math.min(5, prog - 51);
    const h = HOME_LANES[colorIdx][step];
    return [h[0] + 0.5, h[1] + 0.5];
  }

  function drawBoard() {
    ctx.clearRect(0, 0, 540, 540);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 540, 540);

    // 4 个基地停机坪
    const bases = [[0, 0], [9, 0], [9, 9], [0, 9]];
    bases.forEach(([bx, by], ci) => {
      ctx.fillStyle = COLOR_LIGHT[ci];
      ctx.strokeStyle = COLORS[ci];
      ctx.lineWidth = 3;
      ctx.fillRect(bx * CELL + 4, by * CELL + 4, 6 * CELL - 8, 6 * CELL - 8);
      ctx.strokeRect(bx * CELL + 4, by * CELL + 4, 6 * CELL - 8, 6 * CELL - 8);
      HANGAR_BASES[ci].forEach(([hx, hy]) => {
        ctx.beginPath();
        ctx.arc(hx * CELL, hy * CELL, 14, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS[ci];
        ctx.stroke();
      });
    });

    // 52 格环形轨道
    RING.forEach(([gx, gy], idx) => {
      const ci = (idx - 1 + 52) % 4;
      ctx.fillStyle = COLOR_LIGHT[ci];
      ctx.fillRect(gx * CELL + 1, gy * CELL + 1, CELL - 2, CELL - 2);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(gx * CELL + 1, gy * CELL + 1, CELL - 2, CELL - 2);
      // 起始出发格标三角
      const startSeat = START_RING_IDX.indexOf(idx);
      if (startSeat >= 0) {
        ctx.fillStyle = COLORS[startSeat];
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', (gx + 0.5) * CELL, (gy + 0.5) * CELL);
      }
    });

    // 4 条超级航线（虚线箭头从格 16 -> 28）
    for (let ci = 0; ci < 4; ci++) {
      const a = RING[(START_RING_IDX[ci] + 16) % 52];
      const b = RING[(START_RING_IDX[ci] + 28) % 52];
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = COLORS[ci];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo((a[0] + 0.5) * CELL, (a[1] + 0.5) * CELL);
      ctx.lineTo((b[0] + 0.5) * CELL, (b[1] + 0.5) * CELL);
      ctx.stroke();
      ctx.restore();
    }

    // 4 条终点直道
    HOME_LANES.forEach((lane, ci) => {
      lane.forEach(([gx, gy], idx) => {
        ctx.fillStyle = idx === 5 ? COLORS[ci] : COLOR_LIGHT[ci];
        ctx.fillRect(gx * CELL + 2, gy * CELL + 2, CELL - 4, CELL - 4);
        ctx.strokeStyle = COLORS[ci];
        ctx.lineWidth = 1.5;
        ctx.strokeRect(gx * CELL + 2, gy * CELL + 2, CELL - 4, CELL - 4);
      });
    });

    // 中心终点
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(6 * CELL, 6 * CELL, 3 * CELL, 3 * CELL);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏁 终点', 7.5 * CELL, 7.5 * CELL);
  }

  function render() {
    if (!st) return;
    document.getElementById('game-area').style.display = 'block';
    drawBoard();
    clickablePlanes = [];

    const cur = st.players.find(p => p.seat === st.turnSeat);
    const isMyTurn = st.turnSeat === st.yourSeat;
    document.getElementById('statusbar').innerHTML =
      '<span>你的颜色：<b>' + COLOR_NAMES[(st.players.find(p => p.seat === st.yourSeat) || { colorIdx: 0 }).colorIdx] + '</b></span>' +
      '<span class="turn">' + (isMyTurn ? (st.phase === 'roll' ? '🎲 轮到你掷骰子！' : '✈️ 请点击闪烁飞机起飞/移动！') : ('等待 ' + (cur ? escapeHtml(cur.name) : '') + '…')) + '</span>';

    const faces = ['-', '⚀ 1点', '⚁ 2点', '⚂ 3点', '⚃ 4点', '⚄ 5点', '⚅ 6点'];
    document.getElementById('ludo-dice').textContent = faces[st.lastRoll || 0] || '🎲 -';
    const rollBtn = document.getElementById('ludo-roll');
    rollBtn.disabled = !(isMyTurn && st.phase === 'roll');

    // 绘制所有玩家飞机
    st.players.forEach(p => {
      p.planes.forEach((prog, idx) => {
        const [gx, gy] = planeGridCoord(p.colorIdx, idx, prog);
        const px = gx * CELL + (idx % 2 - 0.5) * 4;
        const py = gy * CELL + (Math.floor(idx / 2) - 0.5) * 4;
        const canMove = isMyTurn && p.seat === st.yourSeat && st.phase === 'move' && st.movable.includes(idx);

        if (canMove) {
          ctx.beginPath();
          ctx.arc(px, py, 16, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.45)';
          ctx.fill();
          clickablePlanes.push({ idx, x: px, y: py });
        }
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.fillStyle = prog === 56 ? '#94a3b8' : COLORS[p.colorIdx];
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✈' + (idx + 1), px, py);
      });
    });

    const moveBox = document.getElementById('ludo-move-box');
    moveBox.innerHTML = '';
    if (isMyTurn && st.phase === 'move') {
      st.movable.forEach(idx => {
        const b = document.createElement('button');
        b.className = 'primary mini';
        b.textContent = '移动 ✈' + (idx + 1) + '号机';
        b.onclick = () => Net.send('action', { move: idx });
        moveBox.appendChild(b);
      });
    }

    document.getElementById('ludo-scores').innerHTML = st.players.map(p => {
      const done = p.planes.filter(v => v === 56).length;
      return '<div><b style="color:' + COLORS[p.colorIdx] + '">● ' + escapeHtml(p.name) + '</b>：已达终点 <b>' + done + '</b>/4</div>';
    }).join('');
    document.getElementById('ludo-logs').innerHTML = st.logs.map(l => '<div>' + escapeHtml(l) + '</div>').join('');
  }

  document.getElementById('ludo-roll').onclick = () => Net.send('action', { roll: true });
  canvas.addEventListener('click', (e) => {
    if (!st || st.turnSeat !== st.yourSeat || st.phase !== 'move') return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);
    let best = null, bestD = 26 * 26;
    clickablePlanes.forEach(cp => {
      const d = (cp.x - x) ** 2 + (cp.y - y) ** 2;
      if (d < bestD) { bestD = d; best = cp.idx; }
    });
    if (best !== null) Net.send('action', { move: best });
  });

  Net.on('Gstate', m => { if (m.game === 'ludo') { st = m; render(); } });
  Net.on('Gover', m => {
    const won = Array.isArray(m.winners) && m.winners.includes(Net.seat());
    document.getElementById('over-title').textContent = won ? '✈️ 夺冠啦！' : '🏁 棋局结束';
    document.getElementById('over-msg').textContent = m.msg || '';
    document.getElementById('over-modal').style.display = 'flex';
  });
})();
