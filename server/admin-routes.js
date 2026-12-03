'use strict';
const { isAdminAccount, publicAccount, readToken, sameOrigin } = require('./accounts');

const MAX_BODY_BYTES = 4096;
const MAX_LOGS = 60;

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (bytes > MAX_BODY_BYTES) return null;
  if (!bytes) return {};
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  } catch (error) {
    return null;
  }
}

function adminRoutes({ accounts, registry, feedback, json, safeSend }) {
  const logs = [];
  const startedAt = Date.now();

  function addLog(actor, action, target, detail) {
    logs.unshift({
      at: Date.now(),
      actor: actor ? actor.name : '系统',
      action,
      target: target || '',
      detail: detail || '',
    });
    if (logs.length > MAX_LOGS) logs.length = MAX_LOGS;
  }

  function activeConnectionsByAccount() {
    const map = new Map();
    registry.conns.forEach((st, conn) => {
      if (conn.closed) return;
      const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
      if (!acc) return;
      if (!map.has(acc.id)) map.set(acc.id, []);
      map.get(acc.id).push({ conn, roomId: st ? st.roomId : null });
    });
    return map;
  }

  function disconnectAccount(userId, reason) {
    let closedCount = 0;
    registry.conns.forEach((st, conn) => {
      if (conn.closed) return;
      const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
      if (!acc || acc.id !== userId) return;
      if (st && st.roomId) registry.leaveRoom(conn, true);
      if (reason) safeSend(conn, { t: 'error', msg: reason });
      safeSend(conn, { t: 'left' });
      conn.close();
      closedCount++;
    });
    if (closedCount) registry.broadcastRooms();
    return closedCount;
  }

  function notifyUserPoints(userId, points, adminMsg) {
    registry.conns.forEach((st, conn) => {
      if (conn.closed) return;
      const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
      if (acc && acc.id === userId) {
        safeSend(conn, { t: 'points', points, adminMsg });
      }
    });
  }

  function buildOverview() {
    const byAcc = activeConnectionsByAccount();
    let wsConnections = 0;
    let guestConnections = 0;
    registry.conns.forEach((st, conn) => {
      if (conn.closed) return;
      wsConnections++;
      const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
      if (!acc) guestConnections++;
    });

    const rooms = [];
    let roomsWaiting = 0;
    let roomsPlaying = 0;
    let humansInRooms = 0;
    let botsInRooms = 0;
    const roomByUser = new Map();

    registry.rooms.forEach(room => {
      const started = Boolean(room.instance);
      if (started) roomsPlaying++;
      else roomsWaiting++;
      const players = room.players.map(p => {
        if (p.isBot) botsInRooms++;
        else {
          humansInRooms++;
          if (p.accountId) {
            roomByUser.set(p.accountId, { roomId: room.id, gameName: room.meta.name });
          }
        }
        return {
          seat: p.seat,
          name: p.name,
          accountId: p.accountId || null,
          isBot: Boolean(p.isBot),
          online: p.isBot ? true : Boolean(p.conn && !p.conn.closed),
        };
      });
      rooms.push({
        id: room.id,
        game: room.game,
        gameName: room.meta.name,
        category: room.meta.category,
        started,
        createdAt: room.createdAt,
        maxSeats: room.maxSeats(),
        hostSeat: room.hostSeat,
        players,
      });
    });

    const users = accounts.listUsers().map(u => {
      const conns = byAcc.get(u.id) || [];
      const inRoom = roomByUser.get(u.id);
      return {
        ...u,
        online: conns.length > 0,
        connections: conns.length,
        roomId: inRoom ? inRoom.roomId : null,
        gameName: inRoom ? inRoom.gameName : null,
      };
    });

    const totalPoints = users.reduce((sum, u) => sum + (u.points || 0), 0);
    const bannedUsers = users.filter(u => u.banned).length;
    const feedbackList = feedback ? feedback.list() : [];
    const openFeedback = feedbackList.filter(f => f.status === 'open').length;

    return {
      stats: {
        wsConnections,
        onlineUsers: byAcc.size,
        guestConnections,
        roomsTotal: rooms.length,
        roomsWaiting,
        roomsPlaying,
        humansInRooms,
        botsInRooms,
        registeredUsers: users.length,
        bannedUsers,
        totalPoints,
        openFeedback,
        totalFeedback: feedbackList.length,
        startedAt,
        uptimeSec: Math.floor(process.uptime()),
      },
      rooms,
      users,
      feedback: feedbackList,
      logs: logs.slice(),
    };
  }

  return async (req, res, pathname) => {
    const token = readToken(req);
    const account = accounts.session(token);

    if (req.method === 'GET' && pathname === '/api/admin/status') {
      return json(res, 200, {
        loggedIn: Boolean(account),
        isAdmin: isAdminAccount(account),
        hasAdmin: accounts.hasAnyAdmin(),
        account: account ? publicAccount(account) : null,
      });
    }

    if (req.method === 'POST' && pathname === '/api/admin/claim') {
      if (!sameOrigin(req)) return json(res, 403, { message: '请求来源不匹配。' });
      if (!account) return json(res, 401, { message: '请先登录账号后再认领管理员。' });
      if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') {
        return json(res, 415, { message: '请发送 JSON 数据。' });
      }
      const input = await readBody(req);
      if (!input) return json(res, 400, { message: '请求参数无效。' });
      const result = accounts.claimAdmin(account.id, input.key);
      if (result.message) return json(res, result.status, { message: result.message });
      addLog(result.account, '认领管理员', result.account.name, '通过认领密钥成为管理员');
      return json(res, 200, { account: publicAccount(result.account) });
    }

    if (!account) return json(res, 401, { message: '请先登录管理员账号。' });
    if (!isAdminAccount(account)) return json(res, 403, { message: '需要管理员权限才能操作。' });

    if (req.method === 'GET' && pathname === '/api/admin/overview') {
      return json(res, 200, buildOverview());
    }

    if (req.method !== 'POST') return json(res, 404, { message: '管理接口不存在。' });
    if (!sameOrigin(req)) return json(res, 403, { message: '请求来源不匹配。' });
    if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') {
      return json(res, 415, { message: '请发送 JSON 数据。' });
    }
    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      return json(res, 413, { message: '请求体过大。' });
    }
    const input = await readBody(req);
    if (!input) return json(res, 400, { message: '请求参数无效。' });

    if (pathname === '/api/admin/points') {
      const userId = String(input.userId || '').trim().toLowerCase();
      const target = accounts.user(userId);
      if (!target) return json(res, 404, { message: '用户不存在。' });
      const mode = input.mode === 'set' ? 'set' : 'delta';
      const val = Number(input.value);
      if (!Number.isFinite(val) || !Number.isInteger(val)) {
        return json(res, 400, { message: '分值必须是整数。' });
      }
      const nextPoints = mode === 'set' ? val : (target.points || 0) + val;
      const updated = accounts.setPoints(userId, nextPoints);
      const diff = updated.points - (target.points || 0);
      const adminMsg = diff === 0
        ? '管理员确认你的积分为 ' + updated.points
        : '管理员调整你的积分 ' + (diff > 0 ? '+' + diff : diff) + '（当前 ' + updated.points + ' 分）';
      notifyUserPoints(userId, updated.points, adminMsg);
      registry.broadcast({ t: 'leaderboard', leaders: accounts.leaderboard() });
      addLog(account, mode === 'set' ? '设置积分' : '调整积分', updated.name, (target.points || 0) + ' → ' + updated.points);
      return json(res, 200, { overview: buildOverview(), message: '已更新 ' + updated.name + ' 的积分为 ' + updated.points });
    }

    if (pathname === '/api/admin/points/reset-all') {
      const changed = accounts.resetAllPoints();
      registry.conns.forEach((st, conn) => {
        if (conn.closed) return;
        const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
        if (acc) safeSend(conn, { t: 'points', points: 0, adminMsg: '管理员已重置全服积分' });
      });
      registry.broadcast({ t: 'leaderboard', leaders: accounts.leaderboard() });
      addLog(account, '重置全服积分', '全部玩家', '影响 ' + changed + ' 个账号');
      return json(res, 200, { overview: buildOverview(), message: '已重置全服积分（共更新 ' + changed + ' 个账号）' });
    }

    if (pathname === '/api/admin/user/ban') {
      const userId = String(input.userId || '').trim().toLowerCase();
      if (userId === account.id) return json(res, 400, { message: '不能禁用当前登录的管理员账号。' });
      const target = accounts.user(userId);
      if (!target) return json(res, 404, { message: '用户不存在。' });
      const banned = Boolean(input.banned);
      const updated = accounts.setBanned(userId, banned);
      if (banned) disconnectAccount(userId, '该账号已被管理员禁用');
      registry.broadcast({ t: 'leaderboard', leaders: accounts.leaderboard() });
      addLog(account, banned ? '禁用账号' : '解除禁用', updated.name, '');
      return json(res, 200, { overview: buildOverview(), message: (banned ? '已禁用 ' : '已解封 ') + updated.name });
    }

    if (pathname === '/api/admin/user/role') {
      const userId = String(input.userId || '').trim().toLowerCase();
      const admin = Boolean(input.admin);
      const target = accounts.user(userId);
      if (!target) return json(res, 404, { message: '用户不存在。' });
      if (userId === account.id && !admin) return json(res, 400, { message: '不能取消自己的管理员权限。' });
      const updated = accounts.setRole(userId, admin);
      registry.conns.forEach((st, conn) => {
        if (conn.closed) return;
        const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
        if (acc && acc.id === userId) {
          safeSend(conn, { t: 'notice', msg: admin ? '你已被授予管理员权限，刷新页面即可打开控制台' : '你的管理员权限已被取消' });
        }
      });
      addLog(account, admin ? '设为管理员' : '取消管理员', updated.name, '');
      return json(res, 200, { overview: buildOverview(), message: (admin ? '已授予 ' : '已取消 ') + updated.name + ' 管理员权限' });
    }

    if (pathname === '/api/admin/user/password') {
      const userId = String(input.userId || '').trim().toLowerCase();
      const result = await accounts.resetPassword(userId, input.password);
      if (result.message) return json(res, result.status, { message: result.message });
      disconnectAccount(userId, '管理员重置了你的登录密码，请使用新密码重新登录');
      addLog(account, '重置密码', result.account.name, '并强制下线旧会话');
      return json(res, 200, { overview: buildOverview(), message: '已重置 ' + result.account.name + ' 的密码' });
    }

    if (pathname === '/api/admin/user/kick') {
      const userId = String(input.userId || '').trim().toLowerCase();
      if (userId === account.id) return json(res, 400, { message: '不能踢出自己。' });
      const target = accounts.user(userId);
      if (!target) return json(res, 404, { message: '用户不存在。' });
      const count = disconnectAccount(userId, '你已被管理员请出大厅');
      addLog(account, '强制下线', target.name, '断开 ' + count + ' 个连接');
      return json(res, 200, { overview: buildOverview(), message: '已断开 ' + target.name + ' 的 ' + count + ' 个在线连接' });
    }

    if (pathname === '/api/admin/room/close') {
      const roomId = String(input.roomId || '').trim().toUpperCase();
      const room = registry.rooms.get(roomId);
      if (!room) return json(res, 404, { message: '房间不存在或已解散。' });
      if (room.instance && room.instance.destroy) room.instance.destroy();
      room.instance = null;
      room.players.forEach(p => {
        if (p.conn && !p.conn.closed) {
          registry.conns.set(p.conn, { roomId: null });
          safeSend(p.conn, { t: 'left' });
          safeSend(p.conn, { t: 'error', msg: '房间 ' + roomId + ' 已被管理员解散' });
        }
      });
      registry.rooms.delete(roomId);
      registry.broadcastRooms();
      addLog(account, '解散房间', roomId, room.meta.name);
      return json(res, 200, { overview: buildOverview(), message: '已解散房间 ' + roomId });
    }

    if (pathname === '/api/admin/room/end-game') {
      const roomId = String(input.roomId || '').trim().toUpperCase();
      const room = registry.rooms.get(roomId);
      if (!room) return json(res, 404, { message: '房间不存在。' });
      if (!room.instance) return json(res, 400, { message: '该房间当前未在进行游戏。' });
      if (room.instance.destroy) room.instance.destroy();
      room.instance = null;
      room.players.forEach(p => {
        if (p.conn && !p.conn.closed) {
          safeSend(p.conn, { t: 'notice', msg: '管理员已提前结束本局游戏，回到房间等待区' });
        }
      });
      registry.sendRoomPlayers(room);
      registry.broadcastRooms();
      addLog(account, '结束对局', roomId, room.meta.name);
      return json(res, 200, { overview: buildOverview(), message: '已结束房间 ' + roomId + ' 的当前对局' });
    }

    if (pathname === '/api/admin/room/kick-seat') {
      const roomId = String(input.roomId || '').trim().toUpperCase();
      const seat = parseInt(input.seat, 10);
      const room = registry.rooms.get(roomId);
      if (!room) return json(res, 404, { message: '房间不存在。' });
      const removed = room.removeSeat(seat);
      if (!removed) return json(res, 404, { message: '座位不存在。' });
      if (room.instance && room.instance.onPlayerLeave) room.instance.onPlayerLeave(removed);
      if (removed.conn && !removed.conn.closed) {
        registry.conns.set(removed.conn, { roomId: null });
        safeSend(removed.conn, { t: 'left' });
        safeSend(removed.conn, { t: 'error', msg: '你已被管理员移出房间 ' + roomId });
      }
      if (room.players.every(p => p.isBot)) {
        if (room.instance && room.instance.destroy) room.instance.destroy();
        registry.rooms.delete(roomId);
      } else {
        if (room.hostSeat === removed.seat) {
          const hp = room.players.find(p => !p.isBot) || room.players[0];
          room.hostSeat = hp.seat;
        }
        registry.sendRoomPlayers(room);
      }
      registry.broadcastRooms();
      addLog(account, '移出房间座位', roomId, removed.name);
      return json(res, 200, { overview: buildOverview(), message: '已将 ' + removed.name + ' 移出房间 ' + roomId });
    }

    if (pathname === '/api/admin/broadcast') {
      const message = typeof input.message === 'string' ? input.message.trim() : '';
      if (!message || message.length > 120) {
        return json(res, 400, { message: '公告内容需在 1–120 字之间。' });
      }
      registry.broadcast({ t: 'notice', msg: '📢 管理员公告：' + message });
      addLog(account, '全服公告', '所有在线玩家', message);
      return json(res, 200, { overview: buildOverview(), message: '已向全服在线玩家发送公告' });
    }

    if (pathname === '/api/admin/feedback/status' && feedback) {
      const id = String(input.id || '').trim();
      const status = input.status === 'resolved' ? 'resolved' : 'open';
      const updated = feedback.setStatus(id, status, account);
      if (!updated) return json(res, 404, { message: '反馈记录不存在。' });
      addLog(account, status === 'resolved' ? '处理反馈' : '重开反馈', updated.authorName, updated.game + ' · ' + updated.content.slice(0, 24));
      return json(res, 200, { overview: buildOverview(), message: status === 'resolved' ? '已标记为已处理' : '已重新打开反馈' });
    }

    if (pathname === '/api/admin/feedback/delete' && feedback) {
      const id = String(input.id || '').trim();
      const removed = feedback.remove(id);
      if (!removed) return json(res, 404, { message: '反馈记录不存在。' });
      addLog(account, '删除反馈', removed.authorName, removed.content.slice(0, 24));
      return json(res, 200, { overview: buildOverview(), message: '已删除该条反馈' });
    }

    return json(res, 404, { message: '管理接口不存在。' });
  };
}

function feedbackRoute({ accounts, registry, feedback, json, safeSend }) {
  const rate = new Map();
  const WINDOW = 10 * 60 * 1000;
  let resetAt = Date.now() + WINDOW;

  return async (req, res) => {
    if (req.method !== 'POST') return json(res, 404, { message: '接口不存在。' });
    if (!sameOrigin(req)) return json(res, 403, { message: '请求来源不匹配。' });
    if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') {
      return json(res, 415, { message: '请发送 JSON 数据。' });
    }
    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      return json(res, 413, { message: '反馈内容过大。' });
    }
    const now = Date.now();
    if (now >= resetAt) {
      rate.clear();
      resetAt = now + WINDOW;
    }
    const remote = req.socket.remoteAddress;
    const localProxy = process.env.TRUST_LOOPBACK_PROXY === '1' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote);
    const client = localProxy ? req.headers['x-real-ip'] || remote : remote;
    const hits = rate.get(client) || 0;
    if (hits >= 10) return json(res, 429, { message: '提交反馈太频繁，请稍后再试。' });

    const input = await readBody(req);
    if (!input) return json(res, 400, { message: '反馈请求无效。' });
    const account = accounts.session(readToken(req));
    const result = feedback.create(input, account);
    if (result.message) return json(res, result.status, { message: result.message });
    rate.set(client, hits + 1);

    // 若有管理员在线，实时提醒收到新反馈
    registry.conns.forEach((st, conn) => {
      if (conn.closed) return;
      const acc = conn.sessionToken ? accounts.session(conn.sessionToken) : null;
      if (isAdminAccount(acc)) {
        safeSend(conn, {
          t: 'notice',
          msg: '📩 收到来自 ' + result.item.authorName + ' 的新反馈（' + result.item.game + '）',
        });
      }
    });
    return json(res, 200, { item: result.item, message: '感谢反馈！管理员将在控制台查看处理。' });
  };
}

module.exports = { adminRoutes, feedbackRoute };
