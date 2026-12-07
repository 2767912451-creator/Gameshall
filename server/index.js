// 兰花游戏厅 主服务器：HTTP 静态文件 + WebSocket 消息路由
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const wslib = require('./ws');
const { Registry, GAMES } = require('./rooms');
const { validWordBank } = require('./games/drawing');
const { getBoard, sanitizeCustomRoles } = require('./games/werewolf-roles');
const { Accounts, publicAccount, readToken, sameOrigin } = require('./accounts');
const { accountRoutes, json } = require('./account-routes');
const { adminRoutes, feedbackRoute } = require('./admin-routes');
const { FeedbackStore } = require('./feedback');

const PORT = parseInt(process.env.PORT || '8890', 10);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
  '.woff': 'font/woff', '.ttf': 'font/ttf',
};

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (error) {
    res.writeHead(400); res.end('Bad Request'); return;
  }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) || filePath.includes('\0')) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(data);
  });
}

const accountsFile = process.env.ACCOUNTS_FILE || path.join(__dirname, '..', 'data', 'accounts.json');
const accounts = new Accounts(accountsFile);
const feedback = new FeedbackStore(process.env.FEEDBACK_FILE || path.join(path.dirname(accountsFile), 'feedback.json'));
const registry = new Registry();
const handleAccounts = accountRoutes(accounts, token => {
  registry.conns.forEach((state, conn) => {
    if (conn.sessionToken === token) conn.close();
  });
});
const handleAdmin = adminRoutes({ accounts, registry, feedback, json, safeSend });
const handleFeedback = feedbackRoute({ accounts, registry, feedback, json, safeSend });
const server = http.createServer((req, res) => {
  const pathname = (req.url || '/').split('?')[0];
  if (!pathname.startsWith('/api/')) return serveStatic(req, res);
  if (pathname === '/api/feedback') {
    handleFeedback(req, res).catch(error => {
      console.error('[feedback]', error);
      if (!res.headersSent) json(res, 500, { message: '反馈服务暂时不可用。' });
    });
    return;
  }
  if (pathname.startsWith('/api/admin/')) {
    handleAdmin(req, res, pathname).catch(error => {
      console.error('[admin]', error);
      if (!res.headersSent) json(res, 500, { message: '管理服务暂时不可用。' });
    });
    return;
  }
  handleAccounts(req, res, pathname).catch(error => {
    console.error('[accounts]', error);
    if (!res.headersSent) json(res, 500, { message: '账号服务暂时不可用。' });
  });
});
const wss = wslib.attach(server, sameOrigin);

function safeSend(conn, msg) {
  if (conn && !conn.closed) conn.send(msg);
}

wss.on('connection', (conn, req) => {
  conn.sessionToken = readToken(req);
  conn.on('message', (text) => {
    let msg = null;
    try { msg = JSON.parse(text); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { dispatch(conn, msg); } catch (err) {
      console.error('[dispatch err]', err && err.stack || err);
      safeSend(conn, { t: 'error', msg: '服务器处理出错' });
    }
  });
  conn.on('close', () => registry.onConnClosed(conn));
});

function dispatch(conn, msg) {
  const account = accounts.session(conn.sessionToken);
  // 兼容两种消息结构：{t, d:{...}}（网页）与 {t, key:...}（测试客户端）
  const q = (msg.d && typeof msg.d === 'object' && !(msg.d instanceof Array)) ? msg.d : msg;
  if (msg.t === 'hello') {
    if (!registry.conns.has(conn)) registry.conns.set(conn, { roomId: null });
    safeSend(conn, {
      t: 'hello', account: account ? publicAccount(account) : null,
      games: registry.gameList(), rooms: registry.roomList(), leaders: accounts.leaderboard(),
    });
    if (account && typeof q.rejoinRoom === 'string') {
      registry.reconnect(conn, account, q.rejoinRoom);
    }
    return;
  }
  if (!account && msg.t !== 'list') {
    safeSend(conn, { t: 'error', code: 'LOGIN_REQUIRED', msg: '请先登录再开始游戏。' });
    return;
  }
  switch (msg.t) {
    case 'list': {
      safeSend(conn, { t: 'rooms', list: registry.roomList() });
      break;
    }
    case 'create': {
      const r = registry.createRoom(String(q.game || ''), conn, account);
      if (r.err) { safeSend(conn, { t: 'error', msg: r.err }); return; }
      const room = r.room;
      safeSend(conn, {
        t: 'joined', ...room.roomState(r.player),
      });
      registry.broadcastRooms();
      break;
    }
    case 'join': {
      const r = registry.joinRoom(String(q.roomId || ''), conn, account, q.game);
      if (r.err) { safeSend(conn, { t: 'error', code: 'ROOM_UNAVAILABLE', msg: r.err }); return; }
      break; // joinRoom 内部已发 room / rooms
    }
    case 'rejoin': {
      const room = registry.reconnect(conn, account, String(q.roomId || ''));
      if (!room) safeSend(conn, { t: 'error', msg: '重连失败，房间可能已解散' });
      break;
    }
    case 'addBot': {
      const room = currentRoom(conn);
      if (!room) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能加机器人' }); return; }
      if (room.instance) { safeSend(conn, { t: 'error', msg: '游戏已开始' }); return; }
      if (room.meta.allowBots === false) { safeSend(conn, { t: 'error', msg: '这个游戏只支持真人玩家' }); return; }
      if (room.nextSeat() < 0) { safeSend(conn, { t: 'error', msg: '座位已满' }); return; }
      const names = ['机器人甲', '机器人乙', '机器人丙', '机器人丁'];
      room.addBot(names[room.nextSeat()]);
      registry.sendRoomPlayers(room);
      registry.broadcastRooms();
      break;
    }
    case 'removeSeat': {
      const room = currentRoom(conn);
      if (!room) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能移除玩家' }); return; }
      if (room.instance) { safeSend(conn, { t: 'error', msg: '游戏已开始' }); return; }
      const seat = parseInt(q.seat, 10);
      if (seat === room.hostSeat) return;
      const p = room.removeSeat(seat);
      if (p && p.conn) {
        registry.conns.set(p.conn, { roomId: null });
        safeSend(p.conn, { t: 'left' });
        safeSend(p.conn, { t: 'error', msg: '你被房主移出了房间' });
      }
      registry.sendRoomPlayers(room);
      registry.broadcastRooms();
      break;
    }
    case 'start': {
      const room = currentRoom(conn);
      if (!room) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能开始游戏' }); return; }
      if (room.instance) { safeSend(conn, { t: 'error', msg: '游戏已开始' }); return; }
      const need = room.meta.minHumans || 1;
      const humans = room.players.filter(p => !p.isBot && p.conn && !p.conn.closed);
      if (humans.length < need) {
        safeSend(conn, { t: 'error', msg: '至少需要 ' + need + ' 名在线真人玩家' });
        return;
      }
      if (room.meta.allowBots === false && room.players.some(p => !p.conn || p.conn.closed)) {
        safeSend(conn, { t: 'error', msg: '请等离线玩家返回，或移出离线玩家后开局' });
        return;
      }
      // 狼人杀：面杀需 1 法官 + 板子人数；网杀按所选板子人数补齐机器人
      const botNames = ['机器人甲', '机器人乙', '机器人丙', '机器人丁', '机器人戊', '机器人己', '机器人庚', '机器人辛', '机器人壬', '机器人癸', '机器人子', '机器人丑', '机器人寅'];
      if (room.meta.id === 'werewolf') {
        const boardTotal = room.boardId === 'custom'
          ? sanitizeCustomRoles(room.customRoles).total
          : getBoard(room.boardId).count;
        if (boardTotal < 3) {
          safeSend(conn, { t: 'error', msg: '自定义板子至少需要 3 个角色' });
          return;
        }
        if (room.gameMode === 'face') {
          if (room.players.length !== 1 + boardTotal) {
            safeSend(conn, {
              t: 'error',
              msg: '面杀所选板子需 1 位房主法官 + ' + boardTotal + ' 名玩家（共 ' + (1 + boardTotal) + ' 人），当前房内 ' + room.players.length + ' 人',
            });
            return;
          }
        } else {
          if (room.players.length > boardTotal) {
            safeSend(conn, {
              t: 'error',
              msg: '当前房内有 ' + room.players.length + ' 人，超过所选板子（' + boardTotal + ' 人），请切换更大板子或移出多余玩家',
            });
            return;
          }
          while (room.players.length < boardTotal) {
            const seat = room.nextSeat();
            room.addBot(botNames[seat] || ('机器人' + (seat + 1)));
          }
        }
      } else {
        // 自动补满机器人（支持按子模式 fillTo 人数开局）
        const fillTo = room.fillToCount();
        const modeObj = Array.isArray(room.meta.modes) && room.gameMode
          ? room.meta.modes.find(m => m.id === room.gameMode) : null;
        if (modeObj && modeObj.fillTo && room.players.length > fillTo) {
          safeSend(conn, {
            t: 'error',
            msg: '当前房内有 ' + room.players.length + ' 人，超过【' + modeObj.name + '】所需的 ' + fillTo + ' 人',
          });
          return;
        }
        while (room.meta.allowBots !== false && room.players.length < fillTo) {
          const seat = room.nextSeat();
          room.addBot(botNames[seat] || ('机器人' + (seat + 1)));
        }
      }
      room.instance = new room.meta.Room(gameCtx(room));
      registry.sendRoomPlayers(room);
      room.instance.start();
      registry.broadcastRooms();
      break;
    }
    case 'action': {
      const room = currentRoom(conn);
      if (!room || !room.instance) return;
      const p = room.players.find(x => x.conn === conn);
      if (p) room.instance.onAction(p, msg.d || {});
      break;
    }
    case 'setWordBank': {
      const room = currentRoom(conn);
      if (!room) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能切换词条库' }); return; }
      if (room.instance) { safeSend(conn, { t: 'error', msg: '游戏已开始，无法切换词条库' }); return; }
      if (!room.meta.wordBanks) return;
      room.wordBank = validWordBank(String(q.wordBank || ''));
      registry.sendRoomPlayers(room);
      break;
    }
    case 'setMode': {
      const room = currentRoom(conn);
      if (!room) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能切换游戏模式' }); return; }
      if (room.instance) { safeSend(conn, { t: 'error', msg: '游戏已开始，无法切换游戏模式' }); return; }
      if (!Array.isArray(room.meta.modes)) return;
      const wanted = String(q.mode || '');
      if (room.meta.modes.some(m => m.id === wanted)) {
        room.gameMode = wanted;
        registry.sendRoomPlayers(room);
      }
      break;
    }
    case 'setBoard': {
      const room = currentRoom(conn);
      if (!room || !Array.isArray(room.meta.boards)) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能切换板子' }); return; }
      if (room.instance) { safeSend(conn, { t: 'error', msg: '游戏已开始，无法切换板子' }); return; }
      const bId = String(q.boardId || '');
      if (bId === 'custom') {
        room.boardId = 'custom';
      } else {
        const b = getBoard(bId);
        room.boardId = b.id;
        room.sheriffEnabled = b.defaultSheriff;
      }
      registry.sendRoomPlayers(room);
      break;
    }
    case 'setCustomRoles': {
      const room = currentRoom(conn);
      if (!room || !room.meta.customRolesSupported) return;
      if (room.hostSeat !== seatOf(room, conn)) { safeSend(conn, { t: 'error', msg: '只有房主能修改自定义板子' }); return; }
      if (room.instance) return;
      room.customRoles = sanitizeCustomRoles(q.roles).roles;
      room.boardId = 'custom';
      registry.sendRoomPlayers(room);
      break;
    }
    case 'setSheriff': {
      const room = currentRoom(conn);
      if (!room || room.meta.id !== 'werewolf') return;
      if (room.hostSeat !== seatOf(room, conn)) return;
      if (room.instance) return;
      room.sheriffEnabled = Boolean(q.enabled);
      registry.sendRoomPlayers(room);
      break;
    }
    case 'voiceStart':
    case 'voiceEnd': {
      const room = currentRoom(conn);
      if (!room) return;
      const sender = room.players.find(x => x.conn === conn);
      if (!sender) return;
      const payload = { t: msg.t, fromSeat: sender.seat, fromName: sender.name };
      room.players.forEach(p => {
        if (p !== sender && !p.isBot && p.conn && !p.conn.closed) safeSend(p.conn, payload);
      });
      break;
    }
    case 'voiceChunk': {
      const room = currentRoom(conn);
      if (!room) return;
      const sender = room.players.find(x => x.conn === conn);
      if (!sender || typeof q.pcm !== 'string' || !q.pcm.length || q.pcm.length > 24000) return;
      const rate = Math.max(8000, Math.min(48000, parseInt(q.rate, 10) || 16000));
      const payload = { t: 'voiceChunk', fromSeat: sender.seat, fromName: sender.name, pcm: q.pcm, rate };
      room.players.forEach(p => {
        if (p !== sender && !p.isBot && p.conn && !p.conn.closed) safeSend(p.conn, payload);
      });
      break;
    }
    case 'leave': {
      registry.leaveRoom(conn, false);
      safeSend(conn, { t: 'left' });
      break;
    }
    default: break;
  }
}

function currentRoom(conn) {
  const st = registry.conns.get(conn);
  if (!st || !st.roomId) return null;
  return registry.rooms.get(st.roomId) || null;
}

function seatOf(room, conn) {
  const p = room.players.find(x => x.conn === conn);
  return p ? p.seat : -1;
}

// 游戏实例拿到的上下文
function gameCtx(room) {
  let lastSettledRound = 0;
  return {
    room: room,
    registry: registry,
    players: () => room.players.slice(),
    seatCount: () => room.meta.seats,
    sendTo: (player, msg) => { if (player && player.conn) safeSend(player.conn, msg); },
    broadcast: (msg) => { room.players.forEach(p => { if (p.conn) safeSend(p.conn, msg); }); },
    broadcastOthers: (player, msg) => {
      room.players.forEach(p => { if (p.conn && p !== player) safeSend(p.conn, msg); });
    },
    hostSeat: () => room.hostSeat,
    wordBank: () => room.wordBank || 'daily',
    gameMode: () => room.gameMode || null,
    boardId: () => room.boardId || null,
    customRoles: () => room.customRoles || null,
    sheriffEnabled: () => Boolean(room.sheriffEnabled),
    finishRound: (result, winnerSeats, round = 1) => {
      if (round <= lastSettledRound) return;
      lastSettledRound = round;
      const winners = room.players.filter(p => p.accountId && winnerSeats.includes(p.seat));
      try {
        const awarded = accounts.award(winners.map(p => p.accountId));
        if (awarded.length) {
          winners.forEach(p => {
            const account = awarded.find(a => a.id === p.accountId);
            if (account) safeSend(p.conn, { t: 'points', points: account.points, gained: 1 });
          });
          registry.broadcast({ t: 'leaderboard', leaders: accounts.leaderboard() });
        }
      } catch (error) {
        console.error('[award]', error);
        winners.forEach(p => safeSend(p.conn, { t: 'error', msg: '本局积分保存失败。' }));
      }
      room.players.forEach(p => safeSend(p.conn, result));
    },
    // 游戏结束时调用：销毁实例、回到房间等待界面
    endGame: () => {
      if (room.instance && room.instance.destroy) room.instance.destroy();
      room.instance = null;
      registry.sendRoomPlayers(room);
      registry.broadcastRooms();
    },
    destroyRoom: () => {
      if (room.instance && room.instance.destroy) room.instance.destroy();
      room.instance = null;
      registry.rooms.delete(room.id);
      registry.broadcastRooms();
    },
  };
}

// 心跳与清理
const cleanup = setInterval(() => {
  registry.conns.forEach((st, conn) => {
    if (conn.closed) { registry.conns.delete(conn); return; }
    if (!conn.isAlive) { conn.close(); return; }
    if (conn.sessionToken && !accounts.session(conn.sessionToken)) { conn.close(); return; }
    conn.isAlive = false;
    try { conn._sendRaw(0x9, Buffer.alloc(0)); } catch (e) { /* ignore */ }
  });
  registry.sweep();
}, 30000);
cleanup.unref();

if (require.main === module) {
  server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log('兰花游戏厅已启动: http://127.0.0.1:' + PORT);
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const info of ifaces[name]) {
        if (info.family === 'IPv4' && !info.internal) {
          console.log('局域网访问地址: http://' + info.address + ':' + PORT);
        }
      }
    }
    console.log('已加载游戏: ' + GAMES.map(g => g.meta.name).join('、'));
    if (!accounts.hasAnyAdmin()) {
      accounts.ensureSetupKey();
      console.log('管理员认领密钥文件: ' + accounts.setupKeyPath + '（登录账号后访问 /admin.html 输入即可）');
    }
  });
}

module.exports = server;
