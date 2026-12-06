// 飞行棋（2–4人，支持机器人陪玩）：6起飞再投 · 同色连跳(+4) · 超级航线(+12) · 撞机回库 · 精准入终点
'use strict';

// 52 格环形外圈坐标 [col, row] (15x15 棋盘，四色 90° 对称)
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
const START_RING_IDX = [1, 14, 27, 40]; // 红(左上) 黄(右上) 蓝(右下) 绿(左下)
const COLOR_NAMES = ['红方', '黄方', '蓝方', '绿方'];
const TURN_MS = 22000;

function ringIndexFor(seat, progress) {
  if (progress < 0 || progress > 50) return -1;
  return (START_RING_IDX[seat] + progress) % 52;
}

class LudoRoom {
  constructor(ctx) {
    this.ctx = ctx;
    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    this.players = raw.map((p, idx) => ({
      seat: p.seat,
      colorIdx: idx % 4,
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      // 4 架飞机进度：-1=停机坪，0..50=外圈，51..55=同色跑道，56=抵达终点
      planes: [-1, -1, -1, -1],
    }));

    this.turnIdx = 0;
    this.phase = 'roll'; // roll | move | done
    this.lastRoll = null;
    this.sixStreak = 0;
    this.movable = [];
    this.logs = [];
    this.over = false;
    this.timers = new Set();
    this.fastMode = false;
  }

  schedule(fn, ms) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.over) fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  clearTimers() {
    this.timers.forEach(t => clearTimeout(t));
    this.timers.clear();
  }

  destroy() {
    this.over = true;
    this.clearTimers();
  }

  addLog(txt) {
    this.logs.push(txt);
    if (this.logs.length > 35) this.logs.shift();
  }

  pBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  start() {
    this.addLog('✈️ 飞行棋起飞！掷出 6 点可派飞机出库并再投一次');
    this.scheduleTurn();
  }

  scheduleTurn() {
    this.clearTimers();
    if (this.over) return;
    this.broadcastAll();
    const cur = this.players[this.turnIdx];
    if (!cur) return;
    if (cur.isBot) {
      this.schedule(() => this.botAct(cur), this.fastMode ? 15 : 520);
    } else {
      this.schedule(() => {
        if (!this.over && this.players[this.turnIdx] === cur) {
          if (this.phase === 'roll') this.handleRoll(cur);
          else if (this.phase === 'move' && this.movable.length) this.handleMove(cur, this.movable[0]);
        }
      }, TURN_MS);
    }
  }

  legalPlanesFor(p, roll) {
    const res = [];
    p.planes.forEach((prog, i) => {
      if (prog === 56) return;
      if (prog === -1) {
        if (roll === 6) res.push(i);
      } else {
        res.push(i);
      }
    });
    return res;
  }

  botAct(bot) {
    if (this.over || this.players[this.turnIdx] !== bot) return;
    if (this.phase === 'roll') {
      this.handleRoll(bot);
      return;
    }
    if (this.phase === 'move' && this.movable.length) {
      // 优先能撞机 / 直接进终点 / 走快捷航线 / 起飞
      let best = this.movable[0];
      let bestScore = -1e9;
      for (const idx of this.movable) {
        const curProg = bot.planes[idx];
        const sim = this.simulateLanding(bot, curProg, this.lastRoll);
        let sc = sim.newProg;
        if (sim.newProg === 56) sc += 500;
        if (curProg === -1) sc += 260;
        if (sim.captured > 0) sc += 320 * sim.captured;
        if (sim.shortcut) sc += 180;
        if (sim.jumped) sc += 80;
        if (sc > bestScore) { bestScore = sc; best = idx; }
      }
      this.handleMove(bot, best);
    }
  }

  simulateLanding(p, curProg, roll) {
    if (curProg === -1) {
      return { newProg: 0, jumped: false, shortcut: false, captured: 0 };
    }
    let next = curProg + roll;
    if (next > 56) next = 56 - (next - 56); // 超出终点反弹

    let jumped = false;
    let shortcut = false;
    // 外圈落点：16号位直通超级航线(+12)，其余同色格向前连跳(+4)
    if (next > 0 && next <= 49) {
      const rIdx = ringIndexFor(p.colorIdx, next);
      if ((rIdx - 1 + 52) % 4 === p.colorIdx) {
        if (next === 16) {
          shortcut = true;
          next = 28;
        } else if (next + 4 <= 49) {
          jumped = true;
          next += 4;
          if (next === 16) {
            shortcut = true;
            next = 28;
          }
        }
      }
    }
    let captured = 0;
    if (next >= 0 && next <= 50) {
      const landRing = ringIndexFor(p.colorIdx, next);
      for (const other of this.players) {
        if (other.seat === p.seat) continue;
        other.planes.forEach(op => {
          if (op >= 0 && op <= 50 && ringIndexFor(other.colorIdx, op) === landRing) captured++;
        });
      }
    }
    return { newProg: next, jumped, shortcut, captured };
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const cur = this.players[this.turnIdx];
    if (!cur || cur.seat !== rawPlayer.seat) return;
    if (data.roll && this.phase === 'roll') {
      this.handleRoll(cur);
    } else if (data.move !== undefined && this.phase === 'move') {
      this.handleMove(cur, parseInt(data.move, 10));
    }
  }

  handleRoll(p) {
    if (this.phase !== 'roll') return;
    const roll = 1 + Math.floor(Math.random() * 6);
    this.lastRoll = roll;
    if (roll === 6) this.sixStreak++;
    else this.sixStreak = 0;

    // 连续三次 6 点强制换手，避免刷屏
    if (this.sixStreak >= 3) {
      this.addLog('🎲 ' + p.name + ' 连续掷出 3 个 6 点，轮转给下一位玩家！');
      this.sixStreak = 0;
      this.turnIdx = (this.turnIdx + 1) % this.players.length;
      this.phase = 'roll';
      this.movable = [];
      this.scheduleTurn();
      return;
    }

    const movable = this.legalPlanesFor(p, roll);
    if (!movable.length) {
      this.addLog('🎲 ' + p.name + ' 掷出 ' + roll + ' 点（无可起飞或可移动飞机）');
      this.turnIdx = (this.turnIdx + 1) % this.players.length;
      this.phase = 'roll';
      this.movable = [];
      this.scheduleTurn();
      return;
    }

    this.movable = movable;
    this.phase = 'move';
    this.addLog('🎲 ' + p.name + ' 掷出 ' + roll + ' 点');
    this.scheduleTurn();
  }

  handleMove(p, planeIdx) {
    if (this.phase !== 'move' || !this.movable.includes(planeIdx)) return;
    const curProg = p.planes[planeIdx];
    const roll = this.lastRoll;
    const sim = this.simulateLanding(p, curProg, roll);
    p.planes[planeIdx] = sim.newProg;

    let msg = '✈️ ' + COLOR_NAMES[p.colorIdx] + ' ' + p.name + ' #' + (planeIdx + 1) + '号机';
    if (curProg === -1) msg += ' 起飞出库！';
    else if (sim.newProg === 56) msg += ' 顺利抵达终点！🏁';
    else msg += ' 前进至格 ' + sim.newProg;
    if (sim.jumped) msg += '（同色跳跃+4）';
    if (sim.shortcut) msg += '（🚀 飞越超级航线！）';

    // 撞机回库判定
    if (sim.newProg >= 0 && sim.newProg <= 50) {
      const landRing = ringIndexFor(p.colorIdx, sim.newProg);
      for (const other of this.players) {
        if (other.seat === p.seat) continue;
        other.planes.forEach((op, oi) => {
          if (op >= 0 && op <= 50 && ringIndexFor(other.colorIdx, op) === landRing) {
            other.planes[oi] = -1;
            msg += ' 💥 撞回 ' + other.name + ' 的飞机！';
          }
        });
      }
    }
    this.addLog(msg);

    if (p.planes.every(v => v === 56)) {
      this.finishWinner(p);
      return;
    }

    if (roll === 6) {
      this.addLog('🎲 掷出 6 点奖励再投一次！');
      this.phase = 'roll';
      this.movable = [];
    } else {
      this.turnIdx = (this.turnIdx + 1) % this.players.length;
      this.phase = 'roll';
      this.movable = [];
    }
    this.scheduleTurn();
  }

  finishWinner(winner) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    this.broadcastAll();
    const winners = [winner.seat];
    const msg = '✈️ ' + COLOR_NAMES[winner.colorIdx] + ' ' + winner.name + ' 的 4 架飞机全部飞抵终点，赢得飞行棋胜利！';
    this.ctx.finishRound({ t: 'Gover', game: 'ludo', winners, msg }, winners);
    this.ctx.endGame();
  }

  broadcastAll() {
    for (const p of this.players) {
      if (p.isBot || !p.player.conn) continue;
      this.ctx.sendTo(p.player, this.buildStateFor(p));
    }
  }

  buildStateFor(viewer) {
    const cur = this.players[this.turnIdx];
    return {
      t: 'Gstate',
      game: 'ludo',
      phase: this.phase,
      turnSeat: cur ? cur.seat : -1,
      lastRoll: this.lastRoll,
      movable: (cur && cur.seat === viewer.seat) ? this.movable : [],
      yourSeat: viewer.seat,
      logs: this.logs.slice(-14),
      players: this.players.map(p => ({
        seat: p.seat,
        colorIdx: p.colorIdx,
        name: p.name,
        isBot: p.isBot,
        planes: p.planes,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    p.isBot = true;
    this.addLog(p.name + ' 离开棋局，由机器人接管');
    if (this.players[this.turnIdx] === p) {
      this.scheduleTurn();
    } else {
      this.broadcastAll();
    }
  }

  onPlayerOffline(rawPlayer) {
    this.addLog(rawPlayer.name + ' 暂时掉线…');
    this.broadcastAll();
  }

  onPlayerRejoin() {
    if (!this.over) this.broadcastAll();
  }

  onPlayerJoin() {}
}

exports.meta = {
  id: 'ludo',
  name: '飞行棋',
  category: 'board',
  seats: 4,
  fillTo: 4,
  minHumans: 1,
  allowBots: true,
  desc: '2–4人经典四色飞行棋 · 6起飞连投/同色跳/飞航线/撞机 · AI陪玩',
};
exports.Room = LudoRoom;
exports.RING = RING;
exports.START_RING_IDX = START_RING_IDX;
