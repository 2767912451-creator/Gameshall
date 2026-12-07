// 房间管理：游戏注册表 + 房间生命周期 + 消息路由
'use strict';
const { WORD_BANK_LIST } = require('./games/drawing');
const { BOARDS: WW_BOARDS, ROLES: WW_ROLES, ROLE_ORDER: WW_ROLE_ORDER, sanitizeCustomRoles } = require('./games/werewolf-roles');

const GAMES = [
  require('./games/xiangqi'),
  require('./games/chess'),
  require('./games/doudizhu'),
  require('./games/q7w523'),
  require('./games/tank'),
  require('./games/bomb'),
  require('./games/undercover'),
  require('./games/drawguess'),
  require('./games/drawrelay'),
  require('./games/uno'),
  require('./games/gomoku'),
  require('./games/junqi'),
  require('./games/jungle'),
  require('./games/kittens'),
  require('./games/shengji'),
  require('./games/werewolf'),
  require('./games/liarsbar'),
  require('./games/avalon'),
  require('./games/mahjong'),
  require('./games/ludo'),
  require('./games/snake'),
  require('./games/monopoly'),
  require('./games/sanguosha'),
];

class Room {
  constructor(id, gameMeta) {
    this.id = id;
    this.game = gameMeta.id;
    this.meta = gameMeta;
    this.players = []; // {seat, name, conn, isBot}
    this.hostSeat = 0;
    this.instance = null; // 游戏逻辑实例（start 后创建）
    this.createdAt = Date.now();
    this.wordBank = gameMeta.wordBanks ? 'daily' : null;
    this.gameMode = Array.isArray(gameMeta.modes) && gameMeta.modes.length ? gameMeta.modes[0].id : null;
    this.boardId = Array.isArray(gameMeta.boards) && gameMeta.boards.length ? 'p9_std' : null;
    this.customRoles = gameMeta.customRolesSupported ? { wolf: 2, seer: 1, witch: 1, villager: 2 } : null;
    this.sheriffEnabled = gameMeta.id === 'werewolf' ? false : null;
  }

  maxSeats() { return this.meta.seats; }

  fillToCount() {
    if (Array.isArray(this.meta.modes) && this.gameMode) {
      const m = this.meta.modes.find(x => x.id === this.gameMode);
      if (m && m.fillTo) return m.fillTo;
    }
    return this.meta.fillTo || this.maxSeats();
  }

  nextSeat() {
    const used = this.players.map(p => p.seat);
    for (let i = 0; i < this.maxSeats(); i++) if (used.indexOf(i) < 0) return i;
    return -1;
  }

  addPlayer(conn, account) {
    const seat = this.nextSeat();
    if (seat < 0) return null;
    const p = { seat, name: account.name, accountId: account.id, conn, isBot: false };
    this.players.push(p);
    return p;
  }

  addBot(name) {
    const seat = this.nextSeat();
    if (seat < 0) return null;
    const p = { seat: seat, name: name || ('机器人' + (seat + 1)), conn: null, isBot: true };
    this.players.push(p);
    return p;
  }

  removeByConn(conn) {
    const idx = this.players.findIndex(p => p.conn === conn);
    if (idx < 0) return null;
    return this.players.splice(idx, 1)[0];
  }

  removeSeat(seat) {
    const idx = this.players.findIndex(p => p.seat === seat);
    if (idx < 0) return null;
    return this.players.splice(idx, 1)[0];
  }

  seatList() {
    return this.players.map(p => ({
      seat: p.seat, name: p.name, isBot: p.isBot,
      online: p.isBot ? true : !!(p.conn && !p.conn.closed),
    }));
  }

  roomState(player) {
    const state = {
      id: this.id, game: this.game, gameName: this.meta.name, host: this.hostSeat,
      players: this.seatList(), yourSeat: player.seat, started: !!this.instance,
      maxSeats: this.maxSeats(), allowBots: this.meta.allowBots !== false,
      minHumans: this.meta.minHumans || 1, fillTo: this.fillToCount(),
    };
    if (this.meta.wordBanks) {
      state.wordBank = this.wordBank || 'daily';
      state.wordBanks = WORD_BANK_LIST;
    }
    if (Array.isArray(this.meta.modes) && this.meta.modes.length) {
      state.gameMode = this.gameMode || this.meta.modes[0].id;
      state.modes = this.meta.modes;
    }
    if (Array.isArray(this.meta.boards) && this.meta.boards.length) {
      state.boardId = this.boardId || 'p9_std';
      state.boards = this.meta.boards;
      state.customRoles = this.customRoles;
      state.sheriffEnabled = Boolean(this.sheriffEnabled);
      state.wwRoles = WW_ROLE_ORDER.map(id => ({ id, name: WW_ROLES[id].name, emoji: WW_ROLES[id].emoji, camp: WW_ROLES[id].camp }));
    }
    return state;
  }

  info() {
    return {
      id: this.id, game: this.game, gameName: this.meta.name,
      category: this.meta.category,
      players: this.players.length, maxSeats: this.maxSeats(),
      started: !!this.instance,
    };
  }
}

class Registry {
  constructor() {
    this.rooms = new Map(); // roomId -> Room
    this.conns = new Map(); // conn -> {roomId}
  }

  gameMeta(id) {
    const m = GAMES.find(g => g.meta.id === id);
    if (!m) return null;
    m.meta.Room = m.Room; // 方便 room.meta.Room 直接实例化
    return m.meta;
  }

  gameList() {
    return GAMES.map(g => ({
      id: g.meta.id, name: g.meta.name, category: g.meta.category,
      seats: g.meta.seats, desc: g.meta.desc || '',
    }));
  }

  roomList() {
    return Array.from(this.rooms.values()).map(r => r.info());
  }

  broadcastRooms() {
    this.broadcast({ t: 'rooms', list: this.roomList() });
  }

  broadcast(msg) {
    this.conns.forEach((st, conn) => {
      if (conn.send) conn.send(msg);
    });
  }

  sendRoomPlayers(room) {
    room.players.forEach(p => {
      if (p.conn) p.conn.send({ t: 'room', ...room.roomState(p) });
    });
  }

  genRoomId() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    while (true) {
      let s = '';
      for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
      if (!this.rooms.has(s)) return s;
    }
  }

  createRoom(gameId, conn, account) {
    const meta = this.gameMeta(gameId);
    if (!meta) return { err: '没有这个游戏' };
    this.leaveRoom(conn, true);
    const room = new Room(this.genRoomId(), meta);
    this.rooms.set(room.id, room);
    const p = room.addPlayer(conn, account);
    room.hostSeat = p.seat;
    this.conns.set(conn, { roomId: room.id });
    return { room: room, player: p };
  }

  joinRoom(roomId, conn, account, gameId) {
    const room = this.rooms.get(roomId);
    if (!room || (gameId && room.game !== gameId)) return { err: '房间不存在或已解散' };
    if (this.reconnect(conn, account, roomId)) return { room };
    if (room.instance) return { err: '游戏已开始' };
    if (room.nextSeat() < 0) return { err: '房间已满' };
    this.leaveRoom(conn, true);
    const p = room.addPlayer(conn, account);
    if (!p) return { err: '房间已满' };
    this.conns.set(conn, { roomId: room.id });
    this.sendRoomPlayers(room);
    this.broadcastRooms();
    return { room: room, player: p };
  }

  leaveRoom(conn, silent) {
    const st = this.conns.get(conn);
    if (!st || !st.roomId) return;
    const room = this.rooms.get(st.roomId);
    this.conns.set(conn, { roomId: null });
    if (!room) return;
    const p = room.removeByConn(conn);
    if (room.instance && room.instance.onPlayerLeave && p) {
      room.instance.onPlayerLeave(p);
    }
    if (room.players.every(player => player.isBot)) {
      if (room.instance && room.instance.destroy) room.instance.destroy();
      this.rooms.delete(room.id);
    } else {
      // 房主转移
      if (room.hostSeat === (p && p.seat)) {
        const hp = room.players.find(x => !x.isBot);
        room.hostSeat = hp ? hp.seat : room.players[0].seat;
      }
      this.sendRoomPlayers(room);
    }
    if (!silent) this.broadcastRooms();
  }

  onConnClosed(conn) {
    const st = this.conns.get(conn);
    this.conns.delete(conn);
    if (st && st.roomId) {
      const room = this.rooms.get(st.roomId);
      if (room) {
        // 游戏中掉线：通知游戏模块（可能转机器人或结束）
        const p = room.players.find(x => x.conn === conn);
        if (!p) return;
        p.conn = null;
        p.offlineAt = Date.now();
        if (room.instance && room.instance.onPlayerOffline) room.instance.onPlayerOffline(p);
        this.sendRoomPlayers(room);
        this.broadcastRooms();
        return;
      }
    }
  }

  reconnect(conn, account, roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const p = room.players.find(x => x.accountId === account.id);
    if (!p) return null;
    const earlierRoom = this.conns.get(conn);
    if (earlierRoom && earlierRoom.roomId && earlierRoom.roomId !== roomId) this.leaveRoom(conn, true);
    if (p.conn && p.conn !== conn) {
      this.conns.set(p.conn, { roomId: null });
      p.conn.send({ t: 'left' });
    }
    p.conn = conn;
    delete p.offlineAt;
    this.conns.set(conn, { roomId });
    this.sendRoomPlayers(room);
    if (room.instance && room.instance.onPlayerRejoin) {
      room.instance.onPlayerRejoin(p);
    }
    if (earlierRoom && earlierRoom.roomId && earlierRoom.roomId !== roomId) this.broadcastRooms();
    return room;
  }

  // 周期清理：长时间离线的玩家移出房间
  sweep() {
    const now = Date.now();
    this.rooms.forEach(room => {
      const gone = room.players.filter(p => p.offlineAt && now - p.offlineAt > 60000);
      gone.forEach(p => room.removeSeat(p.seat));
      gone.forEach(p => {
        if (room.instance && room.instance.onPlayerLeave) room.instance.onPlayerLeave(p);
      });
      if (gone.length) {
        if (room.players.every(p => p.isBot)) {
          if (room.instance && room.instance.destroy) room.instance.destroy();
          this.rooms.delete(room.id);
        } else {
          // 房主掉线被清理时转移房主
          if (!room.players.some(p => p.seat === room.hostSeat)) {
            const hp = room.players.find(x => !x.isBot) || room.players[0];
            room.hostSeat = hp.seat;
          }
          this.sendRoomPlayers(room);
        }
        this.broadcastRooms();
      }
    });
  }
}

module.exports = { Registry, GAMES };
