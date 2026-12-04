// 坦克大战 PvP：最多 4 人（不足自动补 AI），服务器权威 30Hz 物理循环
// 地图格子: 0空 1砖(可炸) 2钢(不可炸) 3水(挡车不挡弹) 4草(装饰)
'use strict';

const TILE = 32;
const COLS = 22, ROWS = 16;
const TICK_MS = 33;
const SNAP_EVERY = 2; // 每 2 tick 广播一次（≈15Hz）
const TANK_SPEED = 110; // px/s
const BULLET_SPEED = 300;
const FIRE_COOLDOWN = 0.45;
const RESPAWN_SEC = 3;
const KILL_TARGET = 5;
const ROUND_SEC = 240;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // 上右下左

function genMap() {
  const m = [];
  for (let r = 0; r < ROWS; r++) {
    m.push(new Array(COLS).fill(0));
  }
  // 边框钢
  for (let c = 0; c < COLS; c++) { m[0][c] = 2; m[ROWS - 1][c] = 2; }
  for (let r = 0; r < ROWS; r++) { m[r][0] = 2; m[r][COLS - 1] = 2; }
  // 对称随机障碍
  for (let i = 0; i < 90; i++) {
    const r = 2 + Math.floor(Math.random() * (ROWS / 2 - 2));
    const c = 1 + Math.floor(Math.random() * (COLS - 2));
    const kind = Math.random();
    const t = kind < 0.72 ? 1 : (kind < 0.88 ? 2 : 3);
    // 保持出生点周围干净（四角）
    const corners = [[1.5, 1.5], [1.5, COLS - 2.5], [ROWS - 2.5, 1.5], [ROWS - 2.5, COLS - 2.5]];
    let nearSpawn = false;
    corners.forEach(cp => {
      if (Math.abs(r - cp[0]) <= 1.5 && Math.abs(c - cp[1]) <= 1.5) nearSpawn = true;
    });
    if (nearSpawn) continue;
    m[r][c] = t;
    m[ROWS - 1 - r][c] = t; // 上下对称
  }
  // 草丛
  for (let i = 0; i < 30; i++) {
    const r = 1 + Math.floor(Math.random() * (ROWS - 2));
    const c = 1 + Math.floor(Math.random() * (COLS - 2));
    if (m[r][c] === 0) m[r][c] = 4;
  }
  return m;
}

const SPAWNS = [
  [1.5, 1.5], [1.5, COLS - 2.5],
  [ROWS - 2.5, 1.5], [ROWS - 2.5, COLS - 2.5],
];

function tankBlocked(map, x, y) {
  // 坦克近似为 24×24 方块（中心 x,y）
  const half = 12;
  const minR = Math.floor((y - half) / TILE), maxR = Math.floor((y + half - 1) / TILE);
  const minC = Math.floor((x - half) / TILE), maxC = Math.floor((x + half - 1) / TILE);
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return true;
      const t = map[r][c];
      if (t === 1 || t === 2 || t === 3) return true;
    }
  }
  return false;
}

class TankGame {
  constructor(ctx) {
    this.ctx = ctx;
    this.score = ctx.room.score || (ctx.room.score = Object.create(null));
    this.map = genMap();
    this.players = ctx.players(); // 含已补满的机器人
    this.tanks = this.players.map((p, i) => ({
      seat: p.seat, name: p.name, isBot: p.isBot || !p.conn,
      x: SPAWNS[i % 4][1] * TILE, y: SPAWNS[i % 4][0] * TILE,
      dir: i < 2 ? 2 : 0, alive: true, respawnAt: 0, protectUntil: Date.now() + 1500,
      kills: 0, deaths: 0, fireAt: 0,
      input: { move: -1, fire: false }, // 人类输入；机器人直接改 x/y
      aiState: null,
    }));
    this.bullets = [];
    this.over = false;
    this.tickCount = 0;
    this.startedAt = Date.now();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  start() { this.broadcastFull(); }

  destroy() { clearInterval(this.timer); }

  broadcastFull() {
    this.ctx.broadcast({ t: 'Ginit', map: this.map, tanks: this.snapTanks(), w: COLS * TILE, h: ROWS * TILE, tile: TILE });
    this.ctx.broadcast(this.snapshot());
  }

  snapTanks() {
    return this.tanks.map(t => ({
      seat: t.seat, name: t.name, isBot: t.isBot,
      kills: t.kills, deaths: t.deaths, alive: t.alive,
    }));
  }

  snapshot() {
    const now = Date.now();
    return {
      t: 'Gsnap',
      tanks: this.tanks.map(t => ({
        seat: t.seat, x: Math.round(t.x), y: Math.round(t.y), dir: t.dir,
        alive: t.alive, kills: t.kills, deaths: t.deaths,
        shield: Boolean(t.alive && t.protectUntil && now < t.protectUntil),
        respawnIn: t.alive ? 0 : Math.max(0, Math.ceil((t.respawnAt - now) / 1000)),
      })),
      bullets: this.bullets.map(b => ({ x: Math.round(b.x), y: Math.round(b.y), dir: b.dir })),
      timeLeft: Math.max(0, Math.ceil(ROUND_SEC - (now - this.startedAt) / 1000)),
      over: this.over,
    };
  }

  onAction(player, d) {
    const t = this.tanks.find(x => x.seat === player.seat);
    if (!t || this.over) return;
    if (typeof d.move === 'number') t.input.move = d.move;
    if (typeof d.fire === 'boolean') t.input.fire = d.fire;
  }

  tick() {
    if (this.over) return;
    const dt = TICK_MS / 1000;
    this.tickCount++;
    const now = Date.now();

    // 机器人 AI + 移动
    this.tanks.forEach(t => {
      if (!t.alive) {
        if (now >= t.respawnAt) {
          const sp = this.pickRespawn(t);
          t.x = sp[1] * TILE; t.y = sp[0] * TILE;
          t.dir = t.y < (ROWS * TILE / 2) ? 2 : 0;
          t.alive = true;
          t.protectUntil = now + 1500;
        }
        return;
      }
      if (t.isBot) this.botThink(t, dt, now);
      else {
        if (t.input.move >= 0 && t.input.move < 4) {
          this.moveTank(t, t.input.move, TANK_SPEED * dt);
        }
        if (t.input.fire) this.tryFire(t, now);
      }
    });

    // 子弹
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const steps = 3; // 分段防穿透
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        b.x += DIRS[b.dir][0] * BULLET_SPEED * dt / steps;
        b.y += DIRS[b.dir][1] * BULLET_SPEED * dt / steps;
        const c = Math.floor(b.x / TILE), r = Math.floor(b.y / TILE);
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) { dead = true; break; }
        const tile = this.map[r][c];
        if (tile === 1) {
          this.map[r][c] = 0;
          dead = true;
          this.ctx.broadcast({ t: 'Gtile', r, c, v: 0 });
        } else if (tile === 2) { dead = true; }
        // 水/草/空 透过
        if (!dead) {
          for (const t of this.tanks) {
            if (!t.alive) continue;
            if (t.protectUntil && now < t.protectUntil) continue;
            if (Math.abs(t.x - b.x) < 14 && Math.abs(t.y - b.y) < 14) {
              // 刚发射的子弹不伤自己（0.15s 内）
              if (t === b.owner && now - b.bornAt < 150) continue;
              t.alive = false;
              t.respawnAt = now + RESPAWN_SEC * 1000;
              t.deaths++;
              if (b.owner && b.owner !== t) b.owner.kills++;
              dead = true;
              this.ctx.broadcast({ t: 'Gboom', x: Math.round(t.x), y: Math.round(t.y), seat: t.seat });
              break;
            }
          }
        }
      }
      if (dead) this.bullets.splice(i, 1);
    }

    // 胜负
    const winner = this.tanks.find(t => t.kills >= KILL_TARGET);
    if (winner) { this.endGame(winner, '先达到 ' + KILL_TARGET + ' 杀'); return; }
    if (now - this.startedAt > ROUND_SEC * 1000) {
      const sorted = this.tanks.slice().sort((a, b) => b.kills - a.kills);
      this.endGame(sorted[0].kills === sorted[1].kills ? null : sorted[0], '时间到');
      return;
    }

    if (this.tickCount % SNAP_EVERY === 0) this.ctx.broadcast(this.snapshot());
  }

  pickRespawn(t) {
    let bestSp = SPAWNS[t.seat % 4];
    let bestScore = -1;
    for (const sp of SPAWNS) {
      const sx = sp[1] * TILE, sy = sp[0] * TILE;
      let minDist = Infinity;
      this.tanks.forEach(o => {
        if (o !== t && o.alive) {
          minDist = Math.min(minDist, Math.abs(o.x - sx) + Math.abs(o.y - sy));
        }
      });
      if (minDist > bestScore) { bestScore = minDist; bestSp = sp; }
    }
    return bestSp;
  }

  moveTank(t, dir, dist) {
    t.dir = dir;
    const prevX = t.x, prevY = t.y;
    const d = DIRS[dir];
    const nx = t.x + d[0] * dist;
    const ny = t.y + d[1] * dist;
    if (!tankBlocked(this.map, nx, t.y)) t.x = nx;
    if (!tankBlocked(this.map, t.x, ny)) t.y = ny;
    // 与其他坦克不重叠，且防止被挤进墙体
    this.tanks.forEach(o => {
      if (o === t || !o.alive) return;
      const dx = o.x - t.x, dy = o.y - t.y;
      const dist2 = Math.sqrt(dx * dx + dy * dy);
      if (dist2 < 24 && dist2 > 0) {
        const pushX = t.x - (dx / dist2) * (24 - dist2);
        const pushY = t.y - (dy / dist2) * (24 - dist2);
        if (!tankBlocked(this.map, pushX, pushY)) {
          t.x = pushX; t.y = pushY;
        } else {
          t.x = prevX; t.y = prevY;
        }
      }
    });
    // 仅对垂直于移动方向的轴做网格居中吸附，避免把沿前进轴刚迈出的位移吸回原点
    const snapX = Math.round((t.x - TILE / 2) / TILE) * TILE + TILE / 2;
    const snapY = Math.round((t.y - TILE / 2) / TILE) * TILE + TILE / 2;
    if (d[0] === 0 && Math.abs(snapX - t.x) < 6 && !tankBlocked(this.map, snapX, t.y)) t.x = snapX;
    if (d[1] === 0 && Math.abs(snapY - t.y) < 6 && !tankBlocked(this.map, t.x, snapY)) t.y = snapY;
    t.x = Math.max(TILE, Math.min(COLS * TILE - TILE, t.x));
    t.y = Math.max(TILE, Math.min(ROWS * TILE - TILE, t.y));
    if (tankBlocked(this.map, t.x, t.y)) { t.x = prevX; t.y = prevY; }
  }

  tryFire(t, now) {
    if (now - t.fireAt < FIRE_COOLDOWN * 1000) return;
    t.fireAt = now;
    this.bullets.push({
      x: t.x + DIRS[t.dir][0] * 16,
      y: t.y + DIRS[t.dir][1] * 16,
      dir: t.dir, owner: t, bornAt: now,
    });
    if (this.bullets.length > 40) this.bullets.shift();
  }

  // ---------- 机器人 ----------
  botThink(t, dt, now) {
    // 找最近敌人
    let target = null, bestD = Infinity;
    this.tanks.forEach(o => {
      if (o === t || !o.alive) return;
      const d = Math.abs(o.x - t.x) + Math.abs(o.y - t.y);
      if (d < bestD) { bestD = d; target = o; }
    });
    if (!target) return;
    // 对齐开火
    const alignedX = Math.abs(target.x - t.x) < 14;
    const alignedY = Math.abs(target.y - t.y) < 14;
    if (alignedX) {
      const wantDir = target.y > t.y ? 2 : 0;
      t.dir = wantDir;
      this.tryFire(t, now);
    } else if (alignedY) {
      const wantDir = target.x > t.x ? 1 : 3;
      t.dir = wantDir;
      this.tryFire(t, now);
    } else {
      // 朝目标移动：优先距离更大的轴
      const dx = target.x - t.x, dy = target.y - t.y;
      const prefer = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
      const alt = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 2 : 0) : (dx > 0 ? 1 : 3);
      const oldX = t.x, oldY = t.y;
      this.moveTank(t, prefer, TANK_SPEED * dt);
      if (Math.abs(t.x - oldX) < 0.1 && Math.abs(t.y - oldY) < 0.1) {
        this.moveTank(t, alt, TANK_SPEED * dt);
        if (Math.abs(t.x - oldX) < 0.1 && Math.abs(t.y - oldY) < 0.1) {
          // 卡住了：随机转向
          this.moveTank(t, Math.floor(Math.random() * 4), TANK_SPEED * dt);
        }
      }
      // 距离不远就随机开火
      if (Math.random() < 0.02) this.tryFire(t, now);
    }
  }

  endGame(winner, why) {
    if (this.over) return;
    this.over = true;
    if (winner) this.score[winner.name] = (this.score[winner.name] || 0) + 1;
    this.ctx.broadcast(this.snapshot());
    this.ctx.finishRound({
      t: 'Gover',
      winner: winner ? winner.name : null,
      msg: (winner ? '🏆 ' + winner.name + ' 获胜（' + why + '）' : why) +
        ' · 累计: ' + Object.keys(this.score).map(n => n + ' ' + this.score[n] + '胜').join('  '),
    }, winner && !winner.isBot ? [winner.seat] : []);
    clearInterval(this.timer);
    this.ctx.endGame();
  }

  onPlayerLeave(p) {
    this.endGame(null, p.name + ' 离开，游戏结束');
  }
  onPlayerOffline(p) { /* 坦克继续由机器人接管？简化：机器人接管掉线玩家 */
    const t = this.tanks.find(x => x.seat === p.seat);
    if (t) t.isBot = true;
    this.broadcastFull();
  }
  onPlayerRejoin(p) {
    const t = this.tanks.find(x => x.seat === p.seat);
    if (t) t.isBot = p.isBot;
    this.broadcastFull();
  }
  onPlayerJoin() { this.broadcastFull(); }
}

exports.meta = {
  id: 'tank', name: '坦克大战', category: 'arcade', seats: 4,
  desc: 'PvP 混战 · 最多4人 · AI补位 · 先到5杀',
};
exports.Room = TankGame;
exports.consts = { TILE, COLS, ROWS, genMap, tankBlocked, SPAWNS, DIRS };
