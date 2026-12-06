// 贪吃蛇大乱斗（最多 8 人 · 不足补 AI 蛇）：服务器权威 25Hz 物理模拟 · 加速抢豆 · 截杀爆豆
'use strict';

const WORLD_W = 1400;
const WORLD_H = 960;
const TICK_MS = 40;
const SNAP_EVERY = 2; // 12.5Hz 快照广播
const SPEED_NORMAL = 165;
const SPEED_BOOST = 285;
const TURN_RATE = 4.6; // rad/s
const TARGET_SCORE = 160;
const ROUND_SEC = 120;
const MAX_FOOD = 110;
const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#f97316'];

function distSq(ax, ay, bx, by) {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
}

function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

class SnakeArenaRoom {
  constructor(ctx) {
    this.ctx = ctx;
    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    this.snakes = raw.map((p, idx) => ({
      seat: p.seat,
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      color: COLORS[idx % COLORS.length],
      alive: false,
      respawnAt: 0,
      score: 12,
      kills: 0,
      dir: 0,
      targetDir: 0,
      boost: false,
      pts: [], // [0] = head
      aiTurnAt: 0,
    }));

    this.foods = []; // { id, x, y, val, color }
    this.foodSeq = 1;
    this.tickCount = 0;
    this.timeLeft = ROUND_SEC;
    this.over = false;
    this.loop = null;
    this.fastMode = false;
  }

  start() {
    for (let i = 0; i < MAX_FOOD; i++) this.spawnFood();
    this.snakes.forEach((s, idx) => this.spawnSnake(s, idx));
    this.ctx.broadcast({
      t: 'Ginit',
      game: 'snake',
      worldW: WORLD_W,
      worldH: WORLD_H,
      targetScore: TARGET_SCORE,
    });
    this.broadcastSnap();
    this.loop = setInterval(() => this.step(), TICK_MS);
  }

  destroy() {
    this.over = true;
    if (this.loop) { clearInterval(this.loop); this.loop = null; }
  }

  spawnFood(x, y, val, color) {
    const fx = x !== undefined ? Math.max(24, Math.min(WORLD_W - 24, x)) : 32 + Math.random() * (WORLD_W - 64);
    const fy = y !== undefined ? Math.max(24, Math.min(WORLD_H - 24, y)) : 32 + Math.random() * (WORLD_H - 64);
    const palette = ['#fde047', '#38bdf8', '#fb7185', '#4ade80', '#c084fc'];
    this.foods.push({
      id: this.foodSeq++,
      x: Math.round(fx),
      y: Math.round(fy),
      val: val || 1,
      color: color || palette[this.foodSeq % palette.length],
    });
  }

  spawnSnake(s, idxHint) {
    const ang = ((idxHint || s.seat) / Math.max(1, this.snakes.length)) * Math.PI * 2;
    const cx = WORLD_W / 2 + Math.cos(ang) * 340;
    const cy = WORLD_H / 2 + Math.sin(ang) * 240;
    const dir = normAngle(ang + Math.PI);
    s.alive = true;
    s.score = Math.max(10, Math.floor(s.score * 0.65));
    s.dir = dir;
    s.targetDir = dir;
    s.boost = false;
    s.pts = [];
    const segs = Math.min(85, Math.max(7, Math.floor(s.score / 2) + 4));
    for (let i = 0; i < segs; i++) {
      s.pts.push({ x: cx - Math.cos(dir) * i * 10, y: cy - Math.sin(dir) * i * 10 });
    }
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const s = this.snakes.find(x => x.seat === rawPlayer.seat);
    if (!s) return;
    if (typeof data.angle === 'number' && Number.isFinite(data.angle)) {
      s.targetDir = normAngle(data.angle);
    }
    if (typeof data.boost === 'boolean') {
      s.boost = data.boost;
    }
  }

  updateBot(s, now) {
    if (!s.alive || now < s.aiTurnAt) return;
    s.aiTurnAt = now + 180 + Math.random() * 140;
    const head = s.pts[0];
    if (!head) return;

    // 1) 躲墙
    if (head.x < 110 || head.x > WORLD_W - 110 || head.y < 110 || head.y > WORLD_H - 110) {
      s.targetDir = Math.atan2(WORLD_H / 2 - head.y, WORLD_W / 2 - head.x);
      s.boost = false;
      return;
    }

    // 2) 避开附近敌蛇身体
    for (const other of this.snakes) {
      if (!other.alive || other.seat === s.seat) continue;
      for (let i = 0; i < other.pts.length; i += 2) {
        const pt = other.pts[i];
        if (distSq(head.x, head.y, pt.x, pt.y) < 115 * 115) {
          s.targetDir = Math.atan2(head.y - pt.y, head.x - pt.x);
          s.boost = s.score > 20;
          return;
        }
      }
    }

    // 3) 找最近/高价值豆子
    let best = null, bestMetric = 1e9;
    for (let i = 0; i < this.foods.length; i += 1) {
      const f = this.foods[i];
      const d = Math.hypot(f.x - head.x, f.y - head.y) / (f.val >= 3 ? 2.4 : 1);
      if (d < bestMetric) { bestMetric = d; best = f; }
    }
    if (best) {
      s.targetDir = Math.atan2(best.y - head.y, best.x - head.x);
      s.boost = best.val >= 3 && s.score > 16;
    }
  }

  step() {
    if (this.over) return;
    const dt = TICK_MS / 1000;
    const now = Date.now();
    this.tickCount++;
    if (this.tickCount % 25 === 0) {
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      if (this.timeLeft <= 0) {
        this.finishByScore();
        return;
      }
    }

    while (this.foods.length < MAX_FOOD) this.spawnFood();

    for (const s of this.snakes) {
      if (!s.alive) {
        if (now >= s.respawnAt) this.spawnSnake(s);
        continue;
      }
      if (s.isBot) this.updateBot(s, now);

      // 转向平滑
      const diff = normAngle(s.targetDir - s.dir);
      const maxTurn = TURN_RATE * dt;
      s.dir = normAngle(s.dir + Math.max(-maxTurn, Math.min(maxTurn, diff)));

      const boosting = s.boost && s.score > 10;
      const spd = boosting ? SPEED_BOOST : SPEED_NORMAL;
      const head = s.pts[0];
      const nx = head.x + Math.cos(s.dir) * spd * dt;
      const ny = head.y + Math.sin(s.dir) * spd * dt;

      // 加速消耗积分并偶发尾部掉豆
      if (boosting && this.tickCount % 8 === 0) {
        s.score = Math.max(10, s.score - 1);
        const tail = s.pts[s.pts.length - 1];
        if (tail && this.foods.length < 180) this.spawnFood(tail.x, tail.y, 1, s.color);
      }

      // 移动身体段（保持段距 ~10px）
      s.pts.unshift({ x: nx, y: ny });
      const targetSegs = Math.min(85, Math.max(7, Math.floor(s.score / 2) + 4));
      while (s.pts.length > targetSegs) s.pts.pop();

      // 吃豆
      for (let i = this.foods.length - 1; i >= 0; i--) {
        const f = this.foods[i];
        const eatR = f.val >= 3 ? 22 : 18;
        if (distSq(nx, ny, f.x, f.y) <= eatR * eatR) {
          s.score += f.val;
          this.foods.splice(i, 1);
          if (s.score >= TARGET_SCORE) {
            this.finishWinner(s, '🐍 ' + s.name + ' 率先达到 ' + TARGET_SCORE + ' 分称霸全场！');
            return;
          }
        }
      }
    }

    // 碰撞检测：撞边界或撞其他蛇身体
    for (const s of this.snakes) {
      if (!s.alive) continue;
      const head = s.pts[0];
      if (head.x < 14 || head.x > WORLD_W - 14 || head.y < 14 || head.y > WORLD_H - 14) {
        this.killSnake(s, null);
        if (this.over) return;
        continue;
      }
      for (const other of this.snakes) {
        if (!other.alive || other.seat === s.seat) continue;
        let hit = false;
        for (let i = 0; i < other.pts.length; i++) {
          if (distSq(head.x, head.y, other.pts[i].x, other.pts[i].y) < 15 * 15) {
            hit = true;
            break;
          }
        }
        if (hit) {
          this.killSnake(s, other);
          if (this.over) return;
          break;
        }
      }
    }

    if (this.tickCount % SNAP_EVERY === 0) this.broadcastSnap();
  }

  killSnake(victim, killer) {
    victim.alive = false;
    victim.respawnAt = Date.now() + 2500;
    victim.pts.forEach((pt, idx) => {
      if (idx % 2 === 0 && this.foods.length < 220) {
        this.spawnFood(pt.x + (Math.random() - 0.5) * 14, pt.y + (Math.random() - 0.5) * 14, 3, victim.color);
      }
    });
    victim.pts = [];
    if (killer) {
      killer.kills++;
      killer.score += 12;
      if (killer.score >= TARGET_SCORE) {
        this.finishWinner(killer, '🐍 ' + killer.name + ' 截杀并率先突破 ' + TARGET_SCORE + ' 分赢得大乱斗！');
      }
    }
  }

  finishByScore() {
    const sorted = this.snakes.slice().sort((a, b) => b.score - a.score || b.kills - a.kills);
    const top = sorted[0];
    this.finishWinner(top, '⏱️ 时间到！' + top.name + ' 以 ' + top.score + ' 分夺得贪吃蛇王！');
  }

  finishWinner(winner, msg) {
    if (this.over) return;
    this.over = true;
    if (this.loop) { clearInterval(this.loop); this.loop = null; }
    this.broadcastSnap();
    const winners = winner ? [winner.seat] : [];
    this.ctx.finishRound({ t: 'Gover', game: 'snake', winners, msg }, winners);
    this.ctx.endGame();
  }

  broadcastSnap() {
    const snap = {
      t: 'Gsnap',
      game: 'snake',
      timeLeft: this.timeLeft,
      targetScore: TARGET_SCORE,
      foods: this.foods.map(f => [f.x, f.y, f.val, f.color]),
      snakes: this.snakes.map(s => ({
        seat: s.seat,
        name: s.name,
        isBot: s.isBot,
        color: s.color,
        alive: s.alive,
        score: s.score,
        kills: s.kills,
        dir: Number(s.dir.toFixed(2)),
        pts: s.pts.map(pt => [Math.round(pt.x), Math.round(pt.y)]),
      })),
    };
    this.ctx.broadcast(snap);
  }

  onPlayerLeave(rawPlayer) {
    const s = this.snakes.find(x => x.seat === rawPlayer.seat);
    if (s) s.isBot = true;
  }

  onPlayerOffline() {}

  onPlayerRejoin(rawPlayer) {
    if (!this.over) {
      this.ctx.sendTo(rawPlayer, {
        t: 'Ginit',
        game: 'snake',
        worldW: WORLD_W,
        worldH: WORLD_H,
        targetScore: TARGET_SCORE,
      });
    }
  }

  onPlayerJoin() {}
}

exports.meta = {
  id: 'snake',
  name: '贪吃蛇大乱斗',
  category: 'arcade',
  seats: 8,
  fillTo: 6,
  minHumans: 1,
  allowBots: true,
  desc: '2–8人实时竞技 · 加速超车截杀爆豆 · 先达160分或限时最高胜',
};
exports.Room = SnakeArenaRoom;
exports.WORLD_W = WORLD_W;
exports.WORLD_H = WORLD_H;
