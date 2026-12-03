// 前端网络层 + 等待房间 UI（各游戏页共用）
'use strict';

const Net = (() => {
  let ws = null;
  let handlers = {};
  let reconnectTimer = null;
  let account = null;
  let helloReceived = false;
  let currentRoom = null; // {id, game, players, host, started}
  let leaving = false;
  const game = (/^\/games\/([a-z0-9]+)\.html$/.exec(location.pathname) || [])[1];
  let roomId = game && (new URLSearchParams(location.search).get('room') || sessionStorage.getItem('gh_room'));

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host);
    ws.onopen = () => send('hello');
    ws.onmessage = (e) => {
      let msg = null;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (!msg || !msg.t) return;
      if (msg.t === 'hello') {
        if (!msg.account && currentRoom) {
          currentRoom = null;
          fire('left', msg);
        }
        account = msg.account;
        helloReceived = true;
        fire('hello', msg);
        if (account && roomId) send('join', { roomId, game });
        return;
      }
      if (msg.t === 'room' || msg.t === 'joined') {
        currentRoom = msg;
        if (game) roomId = msg.id;
        sessionStorage.setItem('gh_room', msg.id);
      }
      if (msg.t === 'points' && account) {
        account = { ...account, points: msg.points };
        if (msg.gained) { toast('🏆 胜场积分 +1'); if (window.SFX) SFX.win(); }
        else if (msg.adminMsg) { toast(msg.adminMsg); if (window.SFX) SFX.notice(); }
      }
      if (msg.t === 'notice' && msg.msg) {
        toast(msg.msg);
        if (window.SFX) SFX.notice();
      }
      if (msg.t === 'Gover') {
        if (window.FX) FX.confetti();
        if (window.SFX) SFX.win();
      }
      if (msg.t === 'Gboom' && window.SFX) {
        SFX.boom();
      }
      if (msg.t === 'left') {
        currentRoom = null;
        roomId = null;
        sessionStorage.removeItem('gh_room');
        if (game && location.search) history.replaceState(null, '', location.pathname);
        if (leaving) {
          location.href = '/';
          return;
        }
      }
      if (msg.code === 'LOGIN_REQUIRED' && account) {
        ws.close();
      }
      if (msg.code === 'ROOM_UNAVAILABLE' && game && currentRoom) {
        currentRoom = null;
        fire('left', msg);
      }
      fire(msg.t, msg);
    };
    ws.onclose = () => {
      if (leaving) { location.href = '/'; return; }
      if (reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, 1500);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
  }

  function refreshSession() {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    ws.onclose = null;
    ws.onmessage = null;
    ws.close();
    connect();
  }

  let lastActionSound = 0;
  function send(t, d) {
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify({ t: t, d: d || null }));
    if (t === 'action' && window.SFX && d && d.move !== -1 && d.fire !== false) {
      const now = Date.now();
      if (now - lastActionSound > 90) {
        lastActionSound = now;
        SFX.move();
      }
    }
    return true;
  }

  function fire(type, msg) {
    const list = handlers[type];
    if (!list) return;
    list.slice().forEach(fn => {
      try { fn(msg); } catch (e) { console.error('handler ' + type + ' 出错', e); }
    });
  }

  function on(type, fn) {
    if (!handlers[type]) handlers[type] = [];
    handlers[type].push(fn);
  }

  connect();

  return {
    send: send,
    on: on,
    account: () => account,
    ready: () => helloReceived,
    refreshSession,
    room: () => currentRoom,
    seat: () => currentRoom ? currentRoom.yourSeat : -1,
    leave() {
      leaving = true;
      sessionStorage.removeItem('gh_room');
      if (!send('leave')) location.href = '/';
    },
  };
})();

// 等待房间 UI：座位列表 + 房主操作（加机器人/开始/退出）
const RoomUI = (() => {
  let el = null;

  function render() {
    if (!el) return;
    const r = Net.room();
    if (r && r.started) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';
    if (!r) {
      const next = encodeURIComponent(location.pathname + location.search);
      el.innerHTML = !Net.ready() ? '<div class="room-card">正在连接大厅…</div>'
        : '<div class="room-card room-empty"><h3>等待加入房间</h3><p class="room-tip">从大厅创建或加入房间，也可以打开朋友分享的邀请链接。</p>' +
          (Net.account() ? '<a class="button-link primary" href="/">返回大厅</a>'
            : '<a class="button-link primary" href="/?login=1&amp;next=' + next + '">登录并加入</a>') +
          '</div>';
      return;
    }
    const isHost = r.host === Net.seat();
    const humans = r.players.filter(p => !p.isBot);
    const minHumans = r.minHumans || 1;
    const onlineHumans = humans.filter(p => p.online).length;
    const canStart = onlineHumans >= minHumans && (r.allowBots !== false || onlineHumans === humans.length);
    const canAddBot = r.allowBots !== false && r.players.length < (r.maxSeats || Infinity);
    const fillTip = r.allowBots === false
      ? '至少 ' + minHumans + ' 名在线真人才能开局。'
      : '开局时会用机器人补足 ' + (r.fillTo || 2) + ' 个座位。';
    const rows = r.players.map(p => {
      const tag = p.isBot ? '<span class="tag bot">机器人</span>' : '';
      const kick = (isHost && p.seat !== r.host)
        ? '<button class="mini danger" data-kick="' + p.seat + '">移出</button>' : '';
      return '<div class="seat-row">' +
        '<span class="seat-name">' + escapeHtml(p.name) + tag + (p.seat === r.host ? '<span class="tag host">房主</span>' : '') + '</span>' +
        '<span class="seat-status">' + (p.online ? '在线' : '离线') + '</span>' + kick + '</div>';
    }).join('');
    let bankHtml = '';
    if (Array.isArray(r.wordBanks) && r.wordBanks.length) {
      const curId = r.wordBank || 'daily';
      const curBank = r.wordBanks.find(b => b.id === curId) || r.wordBanks[0];
      if (isHost) {
        const opts = r.wordBanks.map(b =>
          '<option value="' + escapeHtml(b.id) + '"' + (b.id === curId ? ' selected' : '') + '>' +
          escapeHtml(b.name) + '（' + b.count + ' 词）</option>'
        ).join('');
        bankHtml += '<div class="room-wordbank"><label for="room-wordbank">词条库</label><select id="room-wordbank">' + opts + '</select></div>';
      } else if (curBank) {
        bankHtml += '<div class="room-wordbank"><span>词条库</span><b>' + escapeHtml(curBank.name) + '（' + curBank.count + ' 词）</b></div>';
      }
    }
    if (Array.isArray(r.modes) && r.modes.length) {
      const curModeId = r.gameMode || r.modes[0].id;
      const curMode = r.modes.find(m => m.id === curModeId) || r.modes[0];
      if (isHost) {
        const mOpts = r.modes.map(m =>
          '<option value="' + escapeHtml(m.id) + '"' + (m.id === curModeId ? ' selected' : '') + '>' +
          escapeHtml(m.name) + (m.desc ? ' — ' + escapeHtml(m.desc) : '') + '</option>'
        ).join('');
        bankHtml += '<div class="room-wordbank"><label for="room-mode">玩法模式</label><select id="room-mode">' + mOpts + '</select></div>';
      } else if (curMode) {
        bankHtml += '<div class="room-wordbank"><span>玩法模式</span><b>' + escapeHtml(curMode.name) + '</b></div>';
      }
    }
    el.innerHTML =
      '<div class="room-card">' +
      '<div class="room-head"><h3>房间 <b>' + r.id + '</b></h3>' +
      '<div class="room-head-actions">' +
      '<button class="mini" id="room-copy">📋 复制邀请链接</button>' +
      '<button class="mini danger" id="room-leave">退出房间</button>' +
      '</div></div>' +
      '<div class="room-tip">把当前页面链接或房间号 <b>' + r.id + '</b> 分享给朋友。' + fillTip + '</div>' +
      bankHtml +
      '<div class="seat-list">' + rows + '</div>' +
      '<div class="room-actions">' +
      (isHost && r.allowBots !== false ? '<button id="room-addbot"' + (canAddBot ? '' : ' disabled') + '>添加机器人</button>' : '') +
      (isHost ? '<button id="room-start" class="primary"' + (canStart ? '' : ' disabled') + '>开始游戏</button>' : '<div class="room-tip">等待房主开始…</div>') +
      '</div></div>';
    bind();
  }

  function copyInviteLink() {
    const url = location.href;
    const ok = () => toast('已复制房间邀请链接');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(ok).catch(() => fallbackCopy(url, ok));
    } else {
      fallbackCopy(url, ok);
    }
  }

  function fallbackCopy(text, onSuccess) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      onSuccess();
    } catch (_) {
      toast('复制失败，请手动复制地址栏链接');
    }
    document.body.removeChild(ta);
  }

  function bind() {
    if (!el) return;
    const bankSelect = document.getElementById('room-wordbank');
    const modeSelect = document.getElementById('room-mode');
    const copyBtn = document.getElementById('room-copy');
    const addbot = document.getElementById('room-addbot');
    const start = document.getElementById('room-start');
    const leave = document.getElementById('room-leave');
    if (bankSelect) bankSelect.onchange = () => Net.send('setWordBank', { wordBank: bankSelect.value });
    if (modeSelect) modeSelect.onchange = () => Net.send('setMode', { mode: modeSelect.value });
    if (copyBtn) copyBtn.onclick = copyInviteLink;
    if (addbot) addbot.onclick = () => Net.send('addBot');
    if (start) start.onclick = () => Net.send('start');
    if (leave) leave.onclick = () => Net.leave();
    el.querySelectorAll('[data-kick]').forEach(btn => {
      btn.onclick = () => Net.send('removeSeat', { seat: parseInt(btn.getAttribute('data-kick'), 10) });
    });
  }

  return {
    mount(element) {
      el = element;
      render();
      initHeaderLeave();
      Net.on('hello', () => { render(); syncHeaderLeave(); });
      Net.on('room', () => { render(); syncHeaderLeave(); });
      Net.on('joined', () => { render(); syncHeaderLeave(); });
      Net.on('left', () => {
        document.getElementById('game-area').style.display = 'none';
        document.getElementById('over-modal').style.display = 'none';
        render();
        syncHeaderLeave();
      });
    },
  };

  function initHeaderLeave() {
    const actions = document.querySelector('.game-head-actions');
    if (!actions) return;
    const backLink = actions.querySelector('a.back');
    if (backLink && !backLink.dataset.leaveBound) {
      backLink.dataset.leaveBound = '1';
      backLink.addEventListener('click', (e) => {
        const r = Net.room();
        if (!r) return;
        e.preventDefault();
        if (r.started && !confirm('对局正在进行中，确定退出房间返回大厅吗？')) return;
        Net.leave();
      });
    }
    if (!document.getElementById('nav-leave-game') && !document.getElementById('match-leave')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'nav-leave-game';
      btn.className = 'mini danger';
      btn.textContent = '退出游戏';
      btn.hidden = true;
      btn.addEventListener('click', () => {
        const r = Net.room();
        if (r && r.started && !confirm('确定退出当前游戏并返回大厅吗？')) return;
        Net.leave();
      });
      actions.appendChild(btn);
    }
    syncHeaderLeave();
  }

  function syncHeaderLeave() {
    const btn = document.getElementById('nav-leave-game');
    if (!btn) return;
    const r = Net.room();
    btn.hidden = !(r && r.started);
  }
})();

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// 非阻塞提示（替代 alert，避免卡死页面）
function toast(msg, isErr) {
  let box = document.getElementById('__toast');
  if (!box) {
    box = document.createElement('div');
    box.id = '__toast';
    box.className = 'gh-toast';
    document.body.appendChild(box);
  }
  box.className = 'gh-toast show' + (isErr ? ' err' : '');
  box.textContent = String(msg == null ? '' : msg).slice(0, 80);
  clearTimeout(box.__t);
  box.__t = setTimeout(() => { box.classList.remove('show'); }, 2400);
}

// 轻量全屏彩带粒子特效（零外部依赖）
const FX = (() => {
  let running = false;
  function confetti() {
    if (running) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    running = true;
    const canvas = document.createElement('canvas');
    canvas.className = 'gh-fx-canvas';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
    };
    resize();
    const colors = ['#ff6b6b', '#feca57', '#48dbfb', '#1dd1a1', '#ff9ff3', '#7036d6'];
    const particles = Array.from({ length: 78 }, () => ({
      x: canvas.width * (0.2 + Math.random() * 0.6),
      y: canvas.height * (0.28 + Math.random() * 0.2),
      vx: (Math.random() - 0.5) * 14 * dpr,
      vy: (-Math.random() * 11 - 4) * dpr,
      size: (5 + Math.random() * 6) * dpr,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.24,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
    }));
    const start = performance.now();
    function frame(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        p.vy += 0.34 * dpr;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (elapsed > 1400) p.alpha = Math.max(0, 1 - (elapsed - 1400) / 700);
        if (p.alpha > 0.02 && p.y < canvas.height + 40) alive = true;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
        ctx.restore();
      }
      if (alive && elapsed < 2200) {
        requestAnimationFrame(frame);
      } else {
        canvas.remove();
        running = false;
      }
    }
    requestAnimationFrame(frame);
  }
  return { confetti };
})();
