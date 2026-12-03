'use strict';

const gateEl = document.getElementById('admin-auth-gate');
const gateLoginEl = document.getElementById('gate-login');
const gateClaimEl = document.getElementById('gate-claim');
const dashEl = document.getElementById('admin-dashboard');
const logoutBtn = document.getElementById('admin-logout');

let overview = null;
let myAccount = null;
let refreshTimer = null;
let searchKeyword = '';
let sortMode = 'points';
let feedbackFilter = 'all';

async function api(url, method = 'GET', body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || '请求失败');
  return data;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return d + '天 ' + h + '小时';
  if (h > 0) return h + '小时 ' + m + '分';
  return m + '分 ' + (s % 60) + '秒';
}

function formatTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function renderStats(stats) {
  const cards = [
    { label: '在线账号（去重）', value: stats.onlineUsers, note: 'WS 总连接 ' + stats.wsConnections + '（游客 ' + stats.guestConnections + '）' },
    { label: '房间内玩家', value: stats.humansInRooms, note: '陪玩机器人 ' + stats.botsInRooms + ' 个' },
    { label: '活跃房间数', value: stats.roomsTotal, note: stats.roomsWaiting + ' 等待 · ' + stats.roomsPlaying + ' 对战中' },
    { label: '注册总人数', value: stats.registeredUsers, note: stats.bannedUsers ? '已禁用 ' + stats.bannedUsers + ' 人' : '全部正常' },
    { label: '全服积分总和', value: stats.totalPoints, note: '全服累计胜场积分' },
    { label: '待处理反馈', value: stats.openFeedback || 0, note: '累计收到 ' + (stats.totalFeedback || 0) + ' 条反馈' },
    { label: '连续运行时长', value: formatDuration(stats.uptimeSec), note: '启动于 ' + formatTime(stats.startedAt) },
  ];
  document.getElementById('admin-stats').innerHTML = cards.map(c =>
    '<div class="admin-stat">' +
      '<div class="admin-stat-label">' + escapeHtml(c.label) + '</div>' +
      '<div class="admin-stat-val">' + escapeHtml(c.value) + '</div>' +
      '<div class="admin-stat-note">' + escapeHtml(c.note) + '</div>' +
    '</div>'
  ).join('');
}

function renderRooms(rooms) {
  const el = document.getElementById('admin-rooms');
  document.getElementById('rooms-summary').textContent = rooms.length + ' 个活跃房间';
  if (!rooms.length) {
    el.innerHTML = '<p class="empty">当前没有正在等待或对战的房间。</p>';
    return;
  }
  el.innerHTML = rooms.map(r => {
    const seats = r.players.map(p => {
      const cls = p.isBot ? 'bot' : (p.online ? 'on' : 'off');
      const roleTag = p.seat === r.hostSeat ? ' [房主]' : '';
      const kindTag = p.isBot ? ' 🤖' : (p.online ? '' : ' (离线)');
      return '<span class="admin-seat ' + cls + '">' +
        escapeHtml(p.name + roleTag + kindTag) +
        ' <button type="button" class="seat-x" data-kick-room="' + escapeHtml(r.id) + '" data-kick-seat="' + p.seat + '" title="移出该座位">×</button>' +
      '</span>';
    }).join('');
    return '<div class="admin-room-row">' +
      '<div class="admin-room-meta">' +
        '<b class="rid">' + escapeHtml(r.id) + '</b>' +
        '<strong>' + escapeHtml(r.gameName) + '</strong>' +
        '<span class="admin-badge ' + (r.started ? 'live' : 'wait') + '">' + (r.started ? '对战中' : '等待中') + '</span>' +
        '<span class="admin-room-time">' + r.players.length + '/' + r.maxSeats + ' 人 · 创建于 ' + formatTime(r.createdAt) + '</span>' +
      '</div>' +
      '<div class="admin-room-seats">' + seats + '</div>' +
      '<div class="admin-room-actions">' +
        (r.started ? '<button type="button" class="mini" data-end-room="' + escapeHtml(r.id) + '">结束对局</button>' : '') +
        '<button type="button" class="mini danger" data-close-room="' + escapeHtml(r.id) + '">解散房间</button>' +
      '</div>' +
    '</div>';
  }).join('');
}

function renderUsers(users) {
  const tbody = document.getElementById('admin-users');
  const kw = searchKeyword.trim().toLowerCase();
  const list = users.filter(u => !kw || u.name.toLowerCase().includes(kw) || u.id.includes(kw));
  list.sort((a, b) => {
    if (sortMode === 'online') {
      if (a.online !== b.online) return a.online ? -1 : 1;
    } else if (sortMode === 'recent') {
      return (b.lastLoginAt || 0) - (a.lastLoginAt || 0);
    }
    return (b.points - a.points) || a.id.localeCompare(b.id);
  });
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty">没有匹配的注册用户。</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(u => {
    const isSelf = myAccount && u.name === myAccount.name;
    const tags = [
      u.isAdmin ? '<span class="admin-badge live">管理员</span>' : '',
      u.envAdmin ? '<span class="admin-badge">环境变量</span>' : '',
      u.banned ? '<span class="admin-badge danger">已禁用</span>' : '',
      isSelf ? '<span class="admin-badge">当前</span>' : '',
    ].filter(Boolean).join(' ');

    const statusHtml = u.online
      ? (u.roomId
        ? '<span class="status-dot on"></span>在房间 <b>' + escapeHtml(u.roomId) + '</b> (' + escapeHtml(u.gameName) + ')'
        : '<span class="status-dot on"></span>大厅在线' + (u.connections > 1 ? ' ×' + u.connections : ''))
      : '<span class="status-dot off"></span>离线' + (u.lastLoginAt ? ' · 最近 ' + formatTime(u.lastLoginAt) : '');

    return '<tr class="' + (u.banned ? 'is-banned' : '') + '">' +
      '<td><div class="user-cell"><strong>' + escapeHtml(u.name) + '</strong> ' + tags + '</div></td>' +
      '<td><div class="status-cell">' + statusHtml + '</div></td>' +
      '<td><b class="pts-num">' + u.points + '</b></td>' +
      '<td><div class="btn-group">' +
        '<button type="button" class="mini" data-pt-uid="' + escapeHtml(u.id) + '" data-pt-delta="1">+1</button>' +
        '<button type="button" class="mini" data-pt-uid="' + escapeHtml(u.id) + '" data-pt-delta="-1">-1</button>' +
        '<button type="button" class="mini" data-pt-uid="' + escapeHtml(u.id) + '" data-pt-delta="5">+5</button>' +
        '<button type="button" class="mini" data-pt-set="' + escapeHtml(u.id) + '" data-pt-cur="' + u.points + '" data-pt-name="' + escapeHtml(u.name) + '">设分</button>' +
      '</div></td>' +
      '<td><div class="btn-group">' +
        '<button type="button" class="mini" data-pwd-uid="' + escapeHtml(u.id) + '" data-pwd-name="' + escapeHtml(u.name) + '">改密</button>' +
        (!u.envAdmin && !isSelf
          ? '<button type="button" class="mini" data-role-uid="' + escapeHtml(u.id) + '" data-role-next="' + (!u.isAdmin) + '">' + (u.isAdmin ? '撤管理' : '设管理') + '</button>'
          : '') +
        (u.online && !isSelf
          ? '<button type="button" class="mini" data-kick-uid="' + escapeHtml(u.id) + '">下线</button>'
          : '') +
        (!isSelf
          ? '<button type="button" class="mini ' + (u.banned ? 'primary' : 'danger') + '" data-ban-uid="' + escapeHtml(u.id) + '" data-ban-next="' + (!u.banned) + '">' + (u.banned ? '解封' : '禁用') + '</button>'
          : '') +
      '</div></td>' +
    '</tr>';
  }).join('');
}

function renderLogs(logs) {
  const el = document.getElementById('admin-logs');
  if (!logs || !logs.length) {
    el.innerHTML = '<p class="empty">暂无管理操作记录。</p>';
    return;
  }
  el.innerHTML = '<ul class="admin-log-list">' + logs.map(l =>
    '<li><span class="log-t">' + formatTime(l.at) + '</span>' +
    '<b>' + escapeHtml(l.actor) + '</b> ' +
    '<span class="admin-badge">' + escapeHtml(l.action) + '</span> ' +
    '<span>' + escapeHtml(l.target) + '</span>' +
    (l.detail ? ' <small>(' + escapeHtml(l.detail) + ')</small>' : '') +
    '</li>'
  ).join('') + '</ul>';
}

function renderFeedback(items) {
  const el = document.getElementById('admin-feedback');
  const summary = document.getElementById('feedback-summary');
  if (!el) return;
  const all = items || [];
  const openCount = all.filter(x => x.status === 'open').length;
  if (summary) summary.textContent = openCount + ' 待处理 / 共 ' + all.length + ' 条';
  const list = all.filter(x => feedbackFilter === 'all' || x.status === feedbackFilter);
  if (!list.length) {
    el.innerHTML = '<p class="empty">暂无符合条件的玩家反馈。</p>';
    return;
  }
  el.innerHTML = list.map(f => {
    const resolved = f.status === 'resolved';
    return '<div class="admin-fb-item ' + (resolved ? 'is-resolved' : '') + '">' +
      '<div class="admin-fb-head">' +
        '<span class="admin-badge ' + (resolved ? 'wait' : 'live') + '">' + (resolved ? '已处理' : '待处理') + '</span>' +
        '<span class="admin-badge">' + escapeHtml(f.typeLabel || f.type) + '</span>' +
        '<span class="admin-badge">' + escapeHtml(f.game || '大厅首页') + '</span>' +
        '<strong>' + escapeHtml(f.authorName || '游客') + '</strong>' +
        (f.contact ? '<small>联系: ' + escapeHtml(f.contact) + '</small>' : '') +
        '<span class="admin-room-time">' + formatTime(f.createdAt) + '</span>' +
      '</div>' +
      '<p class="admin-fb-body">' + escapeHtml(f.content) + '</p>' +
      '<div class="admin-fb-foot">' +
        (resolved && f.resolvedBy ? '<small>处理人: ' + escapeHtml(f.resolvedBy) + ' · ' + formatTime(f.resolvedAt) + '</small>' : '<span></span>') +
        '<div class="btn-group">' +
          '<button type="button" class="mini ' + (resolved ? '' : 'primary') + '" data-fb-id="' + escapeHtml(f.id) + '" data-fb-status="' + (resolved ? 'open' : 'resolved') + '">' + (resolved ? '重开' : '标记已处理') + '</button>' +
          '<button type="button" class="mini danger" data-fb-del="' + escapeHtml(f.id) + '">删除</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('');
}

function renderOverview(data) {
  overview = data;
  renderStats(data.stats);
  renderRooms(data.rooms);
  renderUsers(data.users);
  renderFeedback(data.feedback);
  renderLogs(data.logs);
}

async function refreshOverview(silent) {
  try {
    const data = await api('/api/admin/overview');
    renderOverview(data);
  } catch (err) {
    if (!silent) toast(err.message, true);
  }
}

function scheduleRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    const auto = document.getElementById('auto-refresh');
    if (auto && auto.checked && !document.hidden) {
      refreshOverview(true);
    }
  }, 3000);
}

async function init() {
  try {
    const st = await api('/api/admin/status');
    myAccount = st.account;
    logoutBtn.hidden = !st.loggedIn;
    if (!st.loggedIn) {
      gateEl.hidden = false;
      gateLoginEl.hidden = false;
      gateClaimEl.hidden = true;
      dashEl.hidden = true;
      return;
    }
    if (!st.isAdmin) {
      gateEl.hidden = false;
      gateLoginEl.hidden = true;
      gateClaimEl.hidden = false;
      dashEl.hidden = true;
      document.getElementById('claim-desc').textContent = st.hasAdmin
        ? '当前账号（' + st.account.name + '）暂无管理员权限。请让已有管理员授权，或输入服务器认领密钥提权：'
        : '尚未配置管理员！请输入服务器文件 data/admin-setup.key 中的密钥激活「' + st.account.name + '」为管理员：';
      return;
    }
    gateEl.hidden = true;
    dashEl.hidden = false;
    document.getElementById('admin-who').textContent = '当前管理员：' + st.account.name + ' · 实时同步房间与全服积分';
    await refreshOverview(false);
    scheduleRefresh();
  } catch (err) {
    toast(err.message || '初始化控制台失败', true);
  }
}

document.getElementById('claim-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('claim-error');
  errEl.textContent = '';
  try {
    await api('/api/admin/claim', 'POST', { key: document.getElementById('claim-key').value });
    toast('已成功激活管理员权限');
    await init();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

logoutBtn.addEventListener('click', async () => {
  await api('/api/logout', 'POST');
  location.href = '/';
});

document.getElementById('refresh-btn').addEventListener('click', () => refreshOverview(false));

document.getElementById('user-search').addEventListener('input', (e) => {
  searchKeyword = e.target.value;
  if (overview) renderUsers(overview.users);
});

document.getElementById('user-sort').addEventListener('change', (e) => {
  sortMode = e.target.value;
  if (overview) renderUsers(overview.users);
});

const fbFilterEl = document.getElementById('feedback-filter');
if (fbFilterEl) {
  fbFilterEl.addEventListener('change', (e) => {
    feedbackFilter = e.target.value;
    if (overview) renderFeedback(overview.feedback);
  });
}

const adminFeedbackEl = document.getElementById('admin-feedback');
if (adminFeedbackEl) {
  adminFeedbackEl.addEventListener('click', async (e) => {
    const statusBtn = e.target.closest('[data-fb-status]');
    const delBtn = e.target.closest('[data-fb-del]');
    try {
      if (statusBtn) {
        const res = await api('/api/admin/feedback/status', 'POST', {
          id: statusBtn.getAttribute('data-fb-id'),
          status: statusBtn.getAttribute('data-fb-status'),
        });
        toast(res.message);
        renderOverview(res.overview);
      } else if (delBtn) {
        if (!confirm('确认删除这条反馈记录吗？')) return;
        const res = await api('/api/admin/feedback/delete', 'POST', {
          id: delBtn.getAttribute('data-fb-del'),
        });
        toast(res.message);
        renderOverview(res.overview);
      }
    } catch (err) {
      toast(err.message, true);
    }
  });
}

document.getElementById('broadcast-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('broadcast-msg');
  const message = input.value.trim();
  if (!message) return;
  try {
    const res = await api('/api/admin/broadcast', 'POST', { message });
    input.value = '';
    toast(res.message);
    renderOverview(res.overview);
  } catch (err) {
    toast(err.message, true);
  }
});

document.getElementById('reset-all-points').addEventListener('click', async () => {
  if (!confirm('确定要将所有玩家的胜场积分清零吗？此操作不可撤销！')) return;
  try {
    const res = await api('/api/admin/points/reset-all', 'POST', {});
    toast(res.message);
    renderOverview(res.overview);
  } catch (err) {
    toast(err.message, true);
  }
});

document.getElementById('admin-rooms').addEventListener('click', async (e) => {
  const kickBtn = e.target.closest('[data-kick-room]');
  const endBtn = e.target.closest('[data-end-room]');
  const closeBtn = e.target.closest('[data-close-room]');
  try {
    if (kickBtn) {
      const roomId = kickBtn.getAttribute('data-kick-room');
      const seat = parseInt(kickBtn.getAttribute('data-kick-seat'), 10);
      const res = await api('/api/admin/room/kick-seat', 'POST', { roomId, seat });
      toast(res.message);
      renderOverview(res.overview);
    } else if (endBtn) {
      const roomId = endBtn.getAttribute('data-end-room');
      if (!confirm('提前结束房间 ' + roomId + ' 当前对局？')) return;
      const res = await api('/api/admin/room/end-game', 'POST', { roomId });
      toast(res.message);
      renderOverview(res.overview);
    } else if (closeBtn) {
      const roomId = closeBtn.getAttribute('data-close-room');
      if (!confirm('确认强制解散房间 ' + roomId + '？')) return;
      const res = await api('/api/admin/room/close', 'POST', { roomId });
      toast(res.message);
      renderOverview(res.overview);
    }
  } catch (err) {
    toast(err.message, true);
  }
});

document.getElementById('admin-users').addEventListener('click', async (e) => {
  const deltaBtn = e.target.closest('[data-pt-uid]');
  const setBtn = e.target.closest('[data-pt-set]');
  const pwdBtn = e.target.closest('[data-pwd-uid]');
  const roleBtn = e.target.closest('[data-role-uid]');
  const kickBtn = e.target.closest('[data-kick-uid]');
  const banBtn = e.target.closest('[data-ban-uid]');
  try {
    if (deltaBtn) {
      const userId = deltaBtn.getAttribute('data-pt-uid');
      const value = parseInt(deltaBtn.getAttribute('data-pt-delta'), 10);
      const res = await api('/api/admin/points', 'POST', { userId, mode: 'delta', value });
      toast(res.message);
      renderOverview(res.overview);
    } else if (setBtn) {
      const userId = setBtn.getAttribute('data-pt-set');
      const cur = setBtn.getAttribute('data-pt-cur');
      const name = setBtn.getAttribute('data-pt-name');
      const raw = prompt('设置「' + name + '」的新积分（非负整数）：', cur);
      if (raw === null) return;
      const value = Number(raw.trim());
      if (!Number.isInteger(value) || value < 0) return toast('请输入非负整数', true);
      const res = await api('/api/admin/points', 'POST', { userId, mode: 'set', value });
      toast(res.message);
      renderOverview(res.overview);
    } else if (pwdBtn) {
      const userId = pwdBtn.getAttribute('data-pwd-uid');
      const name = pwdBtn.getAttribute('data-pwd-name');
      const password = prompt('为「' + name + '」设置新密码（8–128 位）：');
      if (password === null) return;
      const res = await api('/api/admin/user/password', 'POST', { userId, password });
      toast(res.message);
      renderOverview(res.overview);
    } else if (roleBtn) {
      const userId = roleBtn.getAttribute('data-role-uid');
      const admin = roleBtn.getAttribute('data-role-next') === 'true';
      const res = await api('/api/admin/user/role', 'POST', { userId, admin });
      toast(res.message);
      renderOverview(res.overview);
    } else if (kickBtn) {
      const userId = kickBtn.getAttribute('data-kick-uid');
      const res = await api('/api/admin/user/kick', 'POST', { userId });
      toast(res.message);
      renderOverview(res.overview);
    } else if (banBtn) {
      const userId = banBtn.getAttribute('data-ban-uid');
      const banned = banBtn.getAttribute('data-ban-next') === 'true';
      if (banned && !confirm('确定禁用该账号并强制下线吗？')) return;
      const res = await api('/api/admin/user/ban', 'POST', { userId, banned });
      toast(res.message);
      renderOverview(res.overview);
    }
  } catch (err) {
    toast(err.message, true);
  }
});

init();
