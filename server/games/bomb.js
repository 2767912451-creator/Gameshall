// 炸弹堂（Bomberman 形式实时对战）：格子地图、放炸弹炸墙、随机道具、最后存活者胜
// 格子: 0空 1砖(可炸,掉道具) 2钢(边界/柱子)
'use strict';

const TILE = 40;
const COLS = 15, ROWS = 13;
const TICK_MS = 33;
const SNAP_EVERY = 2;
const BASE_SPEED = 92;      // px/s
const BOMB_FUSE = 2500;     // ms
const EXPLODE_TTL = 420;    // ms 火焰停留
const SPAWN_PROTECT = 2200; // ms 出生保护
const ITEM_CHANCE = 0.42;
const ITEM_TYPES = ['💣+', '🔥+', '👟+']; // 炸弹数/火力/速度
const ITEM_CODES = { 0: 'bomb', 1: 'fire', 2: 'speed' };

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function genMap() {
  const m = [];
  for (let r = 0; r < ROWS; r++) {
    m.push(new Array(COLS).fill(0));
    for (let c = 0; c < COLS; c++) {
      if (r === 0 || r === ROWS - 1 || c === 0 || c === COLS - 1) m[r][c] = 2;
      else if (r % 2 === 0 && c % 2 === 0) m[r][c] = 2;
    }
  }
  // 随机砖块（保留出生角落干净）
  const spawnCells = [[1, 1], [1, COLS - 2], [ROWS - 2, 1], [ROWS - 2, COLS - 2],
                      [2, 1], [1, 2], [2, COLS - 2], [1, COLS - 3],
                      [ROWS - 3, 1], [ROWS - 2, 2], [ROWS - 3, COLS - 2], [ROWS - 2, COLS - 3]];
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      if (m[r][c] !== 0) continue;
      if (spawnCells.some(s => s[0] === r && s[1] === c)) continue;
      if (Math.random() < 0.55) m[r][c] = 1;
    }
  }
  return m;
}

const SPAWNS = [[1, 1], [1, COLS - 2], [ROWS - 2, 1], [ROWS - 2, COLS - 2]];

// 玩家方块碰撞（半宽 14）
function blockedCell(map, bombs, r, c, self) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return true;
  if (map[r][c] !== 0) return true;
  // 炸弹挡路（自己脚下的炸弹除外——刚放下的那一瞬间还能走开）
  for (const b of bombs) {
    if (b.gx === c && b.gy === r) {
      if (self && self.gx === c && self.gy === r && !self.leftBombCell) return false;
      return true;
    }
  }
  return false;
}

function canStand(map, r, c) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
  return map[r][c] === 0;
}

class BombGame {
  constructor(ctx) {
    this.ctx = ctx;
    this.score = ctx.room.score || (ctx.room.score = Object.create(null));
    this.players = ctx.players();
    this.round = 0;
    this.timers = [];
    this.interval = null;
  }

  start() { this.newRound(); }

  destroy() {
    if (this.interval) clearInterval(this.interval);
    this.timers.forEach(t => clearTimeout(t));
  }

  schedule(fn, ms) { this.timers.push(setTimeout(fn, ms)); }

  newRound() {
    this.round++;
    this.map = genMap();
    this.items = {}; // 'r-c' -> {type}
    this.bombs = [];
    this.explosions = []; // {cells:[[r,c]...], at}
    this.players.forEach((p, i) => {
      const sp = SPAWNS[i % 4];
      p.g = {
        seat: p.seat, name: p.name, isBot: p.isBot || !p.conn,
        x: sp[1] * TILE + TILE / 2, y: sp[0] * TILE + TILE / 2,
        gx: sp[1], gy: sp[0],
        alive: true, protectUntil: Date.now() + SPAWN_PROTECT,
        maxBombs: 1, power: 2, speed: BASE_SPEED,
        input: { up: false, down: false, left: false, right: false, bomb: false },
        aiTimer: 0,
      };
    });
    this.over = false;
    this.roundStart = Date.now();
    if (this.interval) clearInterval(this.interval);
    this.interval = setInterval(() => this.tick(), TICK_MS);
    this.ctx.broadcast({
      t: 'Ginit', map: this.map, tile: TILE, w: COLS * TILE, h: ROWS * TILE,
      round: this.round,
      players: this.players.map(p => ({ seat: p.seat, name: p.name, isBot: p.isBot })),
    });
    this.ctx.broadcast(this.snapshot());
  }

  snapshot() {
    return {
      t: 'Gsnap',
      players: this.players.map(p => ({
        seat: p.g.seat, x: Math.round(p.g.x), y: Math.round(p.g.y),
        alive: p.g.alive, maxBombs: p.g.maxBombs, power: p.g.power, speed: p.g.speed,
        protect: Date.now() < p.g.protectUntil,
      })),
      bombs: this.bombs.map(b => ({ gx: b.gx, gy: b.gy, fuse: Math.max(0, b.explodeAt - Date.now()) })),
      explosions: this.explosions.map(e => ({ cells: e.cells })),
      items: this.items,
      map: this.map,
      over: this.over,
      round: this.round,
    };
  }

  onAction(player, d) {
    const p = this.players.find(x => x.seat === player.seat);
    if (!p || !p.g || this.over) return;
    ['up', 'down', 'left', 'right'].forEach(k => {
      if (typeof d[k] === 'boolean') p.g.input[k] = d[k];
    });
    if (d.bomb === true) this.tryPlaceBomb(p.g);
  }

  tick() {
    if (this.over) return;
    const dt = TICK_MS / 1000;
    const now = Date.now();

    // 引爆到时的炸弹
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      if (now >= this.bombs[i].explodeAt) {
        this.explode(i);
      }
    }
    // 火焰过期
    this.explosions = this.explosions.filter(e => now - e.at < EXPLODE_TTL);
    const activeCells = {};
    this.explosions.forEach(e => e.cells.forEach(c => { activeCells[c[0] + '-' + c[1]] = true; }));

    // 玩家移动
    this.players.forEach(p => {
      const g = p.g;
      if (!g.alive) return;
      if (g.isBot) this.botThink(g, dt, now);
      else this.applyInput(g, dt);
      // 捡道具
      const key = g.gy + '-' + g.gx;
      if (this.items[key]) {
        const it = this.items[key];
        delete this.items[key];
        if (it === 'bomb') g.maxBombs = Math.min(6, g.maxBombs + 1);
        else if (it === 'fire') g.power = Math.min(8, g.power + 1);
        else g.speed = Math.min(BASE_SPEED * 1.9, g.speed + 18);
        this.ctx.broadcast({ t: 'Gitem', seat: g.seat, type: it, x: g.gx, y: g.gy });
      }
      // 被炸
      if (activeCells[g.gy + '-' + g.gx] && now >= g.protectUntil) {
        g.alive = false;
        this.ctx.broadcast({ t: 'Gboom', seat: g.seat, x: g.x, y: g.y });
      }
    });

    // 胜负
    const alive = this.players.filter(p => p.g.alive);
    if (alive.length <= 1) {
      this.endRound(alive[0] || null);
    }
    if (this.tickCount === undefined) this.tickCount = 0;
    this.tickCount++;
    if (this.tickCount % SNAP_EVERY === 0) this.ctx.broadcast(this.snapshot());
  }

  applyInput(g, dt) {
    let dx = 0, dy = 0;
    if (g.input.up) dy = -1;
    else if (g.input.down) dy = 1;
    if (g.input.left) dx = -1;
    else if (g.input.right) dx = 1;
    if (dx && dy) { dx *= 0.72; dy *= 0.72; }
    this.movePlayer(g, dx * g.speed * dt, dy * g.speed * dt);
  }

  movePlayer(g, mx, my) {
    const half = 14;
    const tryMove = (nx, ny) => {
      // 目标中心所在格
      const nc = Math.floor(nx / TILE), nr = Math.floor(ny / TILE);
      // 检查目标格四角
      const corners = [
        [nx - half, ny - half], [nx + half, ny - half],
        [nx - half, ny + half], [nx + half, ny + half],
      ];
      for (const corner of corners) {
        const cr = Math.floor(corner[1] / TILE), cc = Math.floor(corner[0] / TILE);
        if (blockedCell(this.map, this.bombs, cr, cc, g)) return false;
      }
      // 挡住的目标格本身
      if (blockedCell(this.map, this.bombs, nr, nc, g) &&
          (nr !== g.gy || nc !== g.gx)) return false;
      return true;
    };
    if (mx) {
      const nx = g.x + mx;
      if (tryMove(nx, g.y)) g.x = nx;
    }
    if (my) {
      const ny = g.y + my;
      if (tryMove(g.x, ny)) g.y = ny;
    }
    g.x = Math.max(half, Math.min(COLS * TILE - half, g.x));
    g.y = Math.max(half, Math.min(ROWS * TILE - half, g.y));
    g.gx = Math.floor(g.x / TILE);
    g.gy = Math.floor(g.y / TILE);
  }

  tryPlaceBomb(g) {
    if (!g.alive || this.over) return;
    const exist = this.bombs.find(b => b.gx === g.gx && b.gy === g.gy);
    if (exist) return;
    const mine = this.bombs.filter(b => b.owner === g).length;
    if (mine >= g.maxBombs) return;
    this.bombs.push({ gx: g.gx, gy: g.gy, owner: g, power: g.power, explodeAt: Date.now() + BOMB_FUSE, exploded: false });
  }

  explode(index) {
    const b = this.bombs[index];
    if (!b || b.exploded) return;
    b.exploded = true;
    this.bombs.splice(index, 1);
    const cells = [[b.gy, b.gx]];
    for (const d of DIRS) {
      for (let i = 1; i <= b.power; i++) {
        const r = b.gy + d[0] * i, c = b.gx + d[1] * i;
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) break;
        if (this.map[r][c] === 2) break; // 钢墙挡火焰
        cells.push([r, c]);
        if (this.map[r][c] === 1) {
          // 炸掉砖块，可能掉道具
          this.map[r][c] = 0;
          if (Math.random() < ITEM_CHANCE) {
            this.items[r + '-' + c] = ITEM_CODES[Math.floor(Math.random() * 3)];
          }
          break; // 火焰被砖挡住
        }
        // 连锁引爆
        const other = this.bombs.find(x => !x.exploded && x.gx === c && x.gy === r);
        if (other) {
          const oi = this.bombs.indexOf(other);
          this.explode(oi);
        }
      }
    }
    this.explosions.push({ cells: cells, at: Date.now() });
    this.ctx.broadcast({ t: 'Gexpl', cells: cells });
  }

  endRound(winner) {
    if (this.over) return;
    this.over = true;
    if (winner) {
      this.score[winner.name] = (this.score[winner.name] || 0) + 1;
    }
    this.ctx.broadcast(this.snapshot());
    this.ctx.finishRound({
      t: 'Gover',
      winner: winner ? winner.name : null,
      msg: (winner ? '🏆 ' + winner.name + ' 拿下第 ' + this.round + ' 局' : '平局') +
        ' · 累计: ' + Object.keys(this.score).map(n => n + ' ' + this.score[n] + '胜').join('  '),
    }, winner && !winner.g.isBot ? [winner.seat] : [], this.round);
    clearInterval(this.interval);
    this.interval = null;
    // 5 秒后自动开下一局
    this.schedule(() => { this.newRound(); }, 5000);
  }

  // ---------- 机器人 ----------
  botThink(g, dt, now) {
    // 1. 危险躲避（炸弹存在期间其范围始终危险）
    if (this.dangerAt(g.gx, g.gy, now)) {
      this.flee(g, now, dt);
      return;
    }
    // 2. 放炸弹：邻近砖块或敌人（随机延迟避免开局集体自爆）
    if (this.bombs.filter(b => b.owner === g).length < g.maxBombs &&
        this.worthBomb(g) && Math.random() < 0.07) {
      this.tryPlaceBomb(g);
      // 放完立刻逃出爆炸范围
      if (this.bombs.some(b => b.owner === g && b.gx === g.gx && b.gy === g.gy)) {
        this.flee(g, now, dt);
        return;
      }
    }
    // 3. 找目标移动：最近敌人 或 砖块
    const target = this.findTarget(g);
    if (target) {
      this.stepToward(g, target[0], target[1], dt);
    } else {
      this.wander(g, dt);
    }
  }

  dangerAt(cx, cy, now) {
    // 该格是否在炸弹杀伤范围内（炸弹存在期间始终危险）或已有火焰
    for (const e of this.explosions) {
      if (e.cells.some(c => c[1] === cx && c[0] === cy)) return true;
    }
    for (const b of this.bombs) {
      if (b.gx === cx && b.gy === cy) return true;
      for (const d of DIRS) {
        for (let i = 1; i <= b.power; i++) {
          const r = b.gy + d[0] * i, c = b.gx + d[1] * i;
          if (r < 0 || r >= ROWS || c < 0 || c >= COLS || this.map[r][c] !== 0) break;
          if (c === cx && r === cy) return true;
        }
      }
    }
    return false;
  }

  // BFS 找最近的非危险可站格
  flee(g, now, dt) {
    const start = g.gx + ',' + g.gy;
    const queue = [[g.gx, g.gy]];
    const prev = {};
    prev[start] = null;
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    let goal = null;
    while (queue.length) {
      const [cx, cy] = queue.shift();
      if (!(cx === g.gx && cy === g.gy) && !this.dangerAt(cx, cy, now)) {
        goal = [cx, cy];
        break;
      }
      for (const d of dirs) {
        const nx = cx + d[0], ny = cy + d[1];
        const key = nx + ',' + ny;
        if (prev[key] !== undefined) continue;
        if (!canStand(this.map, ny, nx)) continue;
        if (this.bombs.some(b => b.gx === nx && b.gy === ny)) continue;
        if (this.dangerAt(nx, ny, now)) continue;
        prev[key] = [cx, cy];
        queue.push([nx, ny]);
      }
    }
    if (!goal) return; // 被围死，听天由命
    // 回溯路径第一步
    let cur = goal.join(',');
    const startKey = start;
    let first = null;
    while (cur !== startKey && prev[cur]) {
      first = cur;
      cur = prev[cur].join(',');
    }
    if (!first) return;
    const [fx, fy] = first.split(',').map(Number);
    // 朝该格中心全速移动
    const tx = fx * TILE + TILE / 2, ty = fy * TILE + TILE / 2;
    const dx = tx - g.x, dy = ty - g.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    this.movePlayer(g, dx / len * g.speed * dt, dy / len * g.speed * dt);
  }

  worthBomb(g) {
    // 邻格有砖或敌人
    for (const d of DIRS) {
      const r = g.gy + d[0], c = g.gx + d[1];
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
      if (this.map[r][c] === 1) return true;
      const enemy = this.players.find(p => p.g.alive && p.g !== g && p.g.gx === c && p.g.gy === r);
      if (enemy) return true;
    }
    return false;
  }

  findTarget(g) {
    // 最近可炸砖或敌人（曼哈顿）
    let best = null, bestD = Infinity;
    this.players.forEach(p => {
      if (!p.g.alive || p.g === g) return;
      const d = Math.abs(p.g.gx - g.gx) + Math.abs(p.g.gy - g.gy);
      if (d < bestD) { bestD = d; best = [p.g.gx, p.g.gy]; }
    });
    // 找附近砖
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        if (this.map[r][c] === 1) {
          const d = Math.abs(c - g.gx) + Math.abs(r - g.gy);
          if (d < bestD) { bestD = d; best = [c, r]; }
        }
      }
    }
    return best;
  }

  stepToward(g, tx, ty, dt) {
    const tcx = tx * TILE + TILE / 2, tcy = ty * TILE + TILE / 2;
    const dx = tcx - g.x, dy = tcy - g.y;
    const oldX = g.x, oldY = g.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      this.movePlayer(g, Math.sign(dx) * g.speed * dt, 0);
      if (Math.abs(g.x - oldX) < 0.01) this.movePlayer(g, 0, Math.sign(dy) * g.speed * dt);
    } else {
      this.movePlayer(g, 0, Math.sign(dy) * g.speed * dt);
      if (Math.abs(g.y - oldY) < 0.01) this.movePlayer(g, Math.sign(dx) * g.speed * dt, 0);
    }
  }

  wander(g, dt) {
    const d = DIRS[Math.floor(Math.random() * 4)];
    const oldX = g.x, oldY = g.y;
    this.movePlayer(g, d[0] * g.speed * dt, d[1] * g.speed * dt);
    if (Math.abs(g.x - oldX) < 0.01 && Math.abs(g.y - oldY) < 0.01) {
      this.movePlayer(g, DIRS[Math.floor(Math.random() * 4)][0] * g.speed * dt, DIRS[Math.floor(Math.random() * 4)][1] * g.speed * dt);
    }
  }

  onPlayerLeave(p) {
    if (this.interval) { clearInterval(this.interval); this.interval = null; }
    this.over = true;
    this.ctx.broadcast({ t: 'Gover', msg: p.name + ' 离开，游戏结束' });
    this.ctx.endGame();
  }
  onPlayerOffline(p) {
    const g = p.g;
    if (g) g.isBot = true;
    this.ctx.broadcast(this.snapshot());
  }
  onPlayerRejoin(p) {
    const g = p.g;
    if (g) g.isBot = p.isBot;
    this.ctx.broadcast({ t: 'Ginit', map: this.map, tile: TILE, w: COLS * TILE, h: ROWS * TILE, round: this.round, players: this.players.map(pp => ({ seat: pp.seat, name: pp.name, isBot: pp.isBot })) });
    this.ctx.broadcast(this.snapshot());
  }
  onPlayerJoin() {}
}

exports.meta = {
  id: 'bomb', name: '炸弹堂', category: 'arcade', seats: 4,
  desc: 'Bomberman 实时对战 · 炸墙掉道具 · 多局制',
};
exports.Room = BombGame;
exports.consts = { TILE, COLS, ROWS, genMap, SPAWNS, DIRS };
