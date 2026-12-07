// 北方麻将（136张带风箭牌）：极简推倒胡 / 北方带混儿（赖子）/ 东北华北经典平胡（可吃碰杠算番）· AI 陪玩
'use strict';
const { shuffle } = require('./duel');

// 牌编码 0..33：0..8=1..9万，9..17=1..9条，18..26=1..9筒，27..30=东南西北，31..33=中发白
const NUM_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONORS = ['东', '南', '西', '北', '中', '发', '白'];

function tileLabel(code) {
  if (code >= 0 && code <= 8) return NUM_CN[code] + '万';
  if (code >= 9 && code <= 17) return NUM_CN[code - 9] + '条';
  if (code >= 18 && code <= 26) return NUM_CN[code - 18] + '筒';
  if (code >= 27 && code <= 33) return HONORS[code - 27];
  return '?';
}

function nextHunCode(ind) {
  if (ind >= 0 && ind <= 8) return (ind + 1) % 9;
  if (ind >= 9 && ind <= 17) return 9 + ((ind - 9 + 1) % 9);
  if (ind >= 18 && ind <= 26) return 18 + ((ind - 18 + 1) % 9);
  if (ind >= 27 && ind <= 30) return 27 + ((ind - 27 + 1) % 4);
  if (ind >= 31 && ind <= 33) return 31 + ((ind - 31 + 1) % 3);
  return 0;
}

function buildWall136() {
  const wall = [];
  for (let c = 0; c < 34; c++) {
    for (let k = 0; k < 4; k++) wall.push(c);
  }
  return shuffle(wall);
}

// 递归判断 counts[0..33] + wild 张万能牌是否可完全拆成面子（顺子/刻子）
function canFormSets(counts, wild, onlyPungs) {
  let i = -1;
  for (let k = 0; k < 34; k++) {
    if (counts[k] > 0) { i = k; break; }
  }
  if (i < 0) return wild % 3 === 0;

  // 1) 刻子 [i, i, i]
  const needPung = Math.max(0, 3 - counts[i]);
  if (wild >= needPung) {
    const used = Math.min(3, counts[i]);
    counts[i] -= used;
    if (canFormSets(counts, wild - needPung, onlyPungs)) {
      counts[i] += used;
      return true;
    }
    counts[i] += used;
  }

  // 2) 顺子（仅万条筒 0..26）
  if (!onlyPungs && i < 27) {
    const pos = i % 9;
    if (pos <= 6) {
      const has1 = counts[i + 1] > 0 ? 1 : 0;
      const has2 = counts[i + 2] > 0 ? 1 : 0;
      const needW = (1 - has1) + (1 - has2);
      if (wild >= needW) {
        counts[i] -= 1;
        if (has1) counts[i + 1] -= 1;
        if (has2) counts[i + 2] -= 1;
        if (canFormSets(counts, wild - needW, false)) {
          counts[i] += 1;
          if (has1) counts[i + 1] += 1;
          if (has2) counts[i + 2] += 1;
          return true;
        }
        counts[i] += 1;
        if (has1) counts[i + 1] += 1;
        if (has2) counts[i + 2] += 1;
      }
    } else if (pos === 7) {
      // [混(i-1), i, i+1] 处理 8+9 缺 7 的边缘情况
      const hasNext = counts[i + 1] > 0 ? 1 : 0;
      const needW = 1 + (1 - hasNext);
      if (wild >= needW) {
        counts[i] -= 1;
        if (hasNext) counts[i + 1] -= 1;
        if (canFormSets(counts, wild - needW, false)) {
          counts[i] += 1;
          if (hasNext) counts[i + 1] += 1;
          return true;
        }
        counts[i] += 1;
        if (hasNext) counts[i + 1] += 1;
      }
    }
  }
  return false;
}

function checkSevenPairs(counts, wild) {
  let odd = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] % 2 === 1) odd++;
  }
  return wild >= odd && (wild - odd) % 2 === 0;
}

function canFormStandardHu(counts, wild, onlyPungs) {
  // 先尝试以真实手牌作将
  for (let i = 0; i < 34; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const ok = canFormSets(counts, wild, onlyPungs);
      counts[i] += 2;
      if (ok) return true;
    } else if (counts[i] === 1 && wild >= 1) {
      counts[i] -= 1;
      const ok = canFormSets(counts, wild - 1, onlyPungs);
      counts[i] += 1;
      if (ok) return true;
    }
  }
  // 尝试两张混儿直接作将
  if (wild >= 2 && canFormSets(counts, wild - 2, onlyPungs)) return true;
  return false;
}

// 综合胡牌与番型分析（返回 null 或 { fan, tags, points }）
function analyzeHu(handTiles, melds, hunCode, mode, flags) {
  const counts = new Array(34).fill(0);
  let wild = 0;
  for (const c of handTiles) {
    if (mode === 'hun' && c === hunCode) wild++;
    else counts[c]++;
  }
  const hasChiMeld = melds.some(m => m.type === 'chi');
  const isSevenPairs = melds.length === 0 && (handTiles.length === 14) && checkSevenPairs(counts, wild);
  const isNormal = canFormStandardHu(counts, wild, false);
  if (!isSevenPairs && !isNormal) return null;

  const isPungPung = !hasChiMeld && canFormStandardHu(counts, wild, true);
  // 判清一色 / 混一色（不含混儿）
  const suitsUsed = new Set();
  let hasHonor = false;
  for (let c = 0; c < 34; c++) {
    if (counts[c] > 0) {
      if (c >= 27) hasHonor = true;
      else suitsUsed.add(Math.floor(c / 9));
    }
  }
  for (const m of melds) {
    const t = m.tiles[0];
    if (t >= 27) hasHonor = true;
    else suitsUsed.add(Math.floor(t / 9));
  }
  const isQingYiSe = suitsUsed.size === 1 && !hasHonor;
  const isHunYiSe = suitsUsed.size === 1 && hasHonor;
  const menQing = melds.every(m => m.type === 'angang');

  const tags = [];
  let fan = 1;
  if (isSevenPairs) { tags.push('七小对'); fan += mode === 'pinghu' ? 2 : 1; }
  else if (isPungPung && mode === 'pinghu') { tags.push('碰碰胡'); fan += 2; }
  else tags.push('平胡');

  if (mode === 'pinghu') {
    if (isQingYiSe) { tags.push('清一色'); fan += 3; }
    else if (isHunYiSe) { tags.push('混一色'); fan += 2; }
    if (menQing) { tags.push('门前清'); fan += 1; }
  }
  if (mode === 'hun' && wild === 0) { tags.push('素胡(无混)'); fan += 1; }
  if (flags && flags.afterKong) { tags.push('杠上开花'); fan += mode === 'pinghu' ? 2 : 1; }
  if (flags && flags.zimo) { tags.push('自摸×2'); fan *= 2; }

  return { fan, tags, points: fan };
}

function getChiOptions(hand, tile, mode, hunCode) {
  if (mode !== 'pinghu' || tile >= 27) return [];
  const counts = new Array(34).fill(0);
  hand.forEach(c => { counts[c]++; });
  const pos = tile % 9;
  const opts = [];
  if (pos >= 2 && counts[tile - 2] > 0 && counts[tile - 1] > 0) opts.push([tile - 2, tile - 1]);
  if (pos >= 1 && pos <= 7 && counts[tile - 1] > 0 && counts[tile + 1] > 0) opts.push([tile - 1, tile + 1]);
  if (pos <= 6 && counts[tile + 1] > 0 && counts[tile + 2] > 0) opts.push([tile + 1, tile + 2]);
  // 平胡模式下不涉及 hunCode；以防万一过滤掉不存在情况
  return opts.filter(pair => pair.every(t => t !== hunCode));
}

const TURN_MS = 24000;
const CLAIM_MS = 14000;

class MahjongRoom {
  constructor(ctx) {
    this.ctx = ctx;
    const gm = ctx.gameMode ? ctx.gameMode() : 'tui';
    this.mode = ['tui', 'hun', 'pinghu'].includes(gm) ? gm : 'tui';

    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    this.players = raw.map(p => ({
      seat: p.seat,
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      hand: [],
      melds: [],    // [{ type:'chi'|'pong'|'gang'|'angang', tiles:[...] }]
      discards: [], // 打出的牌
    }));

    this.wall = buildWall136();
    this.hunIndicator = this.mode === 'hun' ? this.wall.pop() : null;
    this.hunCode = this.mode === 'hun' ? nextHunCode(this.hunIndicator) : -1;

    this.dealerIdx = 0;
    this.turnIdx = 0;
    this.phase = 'play'; // play | claim | done
    this.lastDiscard = null; // { seat, tile }
    this.justDrawn = null;   // 当轮刚摸到的牌（供高亮）
    this.afterKongFlag = false;
    this.pendingClaims = null; // { fromSeat, tile, choices: Map<seat, {...}>, replies: Map<seat, action> }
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

  sortHand(p) {
    p.hand.sort((a, b) => {
      const aH = this.mode === 'hun' && a === this.hunCode ? -1 : a;
      const bH = this.mode === 'hun' && b === this.hunCode ? -1 : b;
      return aH - bH;
    });
  }

  start() {
    // 庄家发 14 张，其余 13 张（或全发 13 张后庄家开局摸 1 张，更清晰）
    for (let i = 0; i < this.players.length; i++) {
      this.players[i].hand = this.wall.splice(0, 13);
      this.sortHand(this.players[i]);
    }
    const modeNames = { tui: '极简推倒胡', hun: '北方带混儿（混=' + tileLabel(this.hunCode) + '）', pinghu: '东北/华北经典平胡' };
    this.addLog('🀄 北方麻将开局！玩法：【' + modeNames[this.mode] + '】，共 136 张带风箭牌');
    this.turnIdx = this.dealerIdx;
    this.drawForTurn(false);
  }

  drawForTurn(fromTail) {
    this.clearTimers();
    if (this.over) return;
    if (this.wall.length === 0) {
      this.finishDraw();
      return;
    }
    const p = this.players[this.turnIdx];
    const tile = fromTail ? this.wall.pop() : this.wall.shift();
    p.hand.push(tile);
    this.sortHand(p);
    this.justDrawn = tile;
    this.afterKongFlag = Boolean(fromTail);
    this.phase = 'play';
    this.pendingClaims = null;
    this.broadcastAll();

    if (p.isBot) {
      this.schedule(() => this.botPlayTurn(p), this.fastMode ? 15 : 550);
    } else {
      this.schedule(() => this.autoDiscardTimeout(p), TURN_MS);
    }
  }

  availableSelfKongs(p) {
    const counts = new Array(34).fill(0);
    p.hand.forEach(c => { counts[c]++; });
    const res = [];
    for (let c = 0; c < 34; c++) {
      if (this.mode === 'hun' && c === this.hunCode) continue;
      if (counts[c] === 4) res.push({ type: 'angang', tile: c });
      else if (counts[c] >= 1 && p.melds.some(m => m.type === 'pong' && m.tiles[0] === c)) {
        res.push({ type: 'jiagang', tile: c });
      }
    }
    return res;
  }

  botPlayTurn(bot) {
    if (this.over || this.phase !== 'play' || this.players[this.turnIdx] !== bot) return;
    const hu = analyzeHu(bot.hand, bot.melds, this.hunCode, this.mode, { zimo: true, afterKong: this.afterKongFlag });
    if (hu) {
      this.finishWin(bot, null, hu, true);
      return;
    }
    const kongs = this.availableSelfKongs(bot);
    if (kongs.length && Math.random() < 0.75) {
      this.handleSelfKong(bot, kongs[0].tile);
      return;
    }
    const tile = this.chooseBotDiscard(bot);
    this.handleDiscard(bot, tile);
  }

  chooseBotDiscard(bot) {
    // 优先打孤立风字/边张，保留混儿和对子顺子
    const counts = new Array(34).fill(0);
    bot.hand.forEach(c => { counts[c]++; });
    let bestTile = bot.hand[bot.hand.length - 1];
    let bestScore = Infinity;
    for (const c of bot.hand) {
      if (this.mode === 'hun' && c === this.hunCode) continue;
      let score = 0;
      score += (counts[c] - 1) * 18;
      if (c < 27) {
        const pos = c % 9;
        if (pos > 0 && counts[c - 1] > 0) score += 10;
        if (pos < 8 && counts[c + 1] > 0) score += 10;
        if (pos > 1 && counts[c - 2] > 0) score += 4;
        if (pos < 7 && counts[c + 2] > 0) score += 4;
        score += 3;
      }
      if (score < bestScore) {
        bestScore = score;
        bestTile = c;
      }
    }
    return bestTile;
  }

  autoDiscardTimeout(p) {
    if (this.over || this.phase !== 'play' || this.players[this.turnIdx] !== p) return;
    const tile = this.justDrawn !== null && p.hand.includes(this.justDrawn)
      ? this.justDrawn
      : p.hand[p.hand.length - 1];
    this.handleDiscard(p, tile);
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.pBySeat(rawPlayer.seat);
    if (!p) return;

    if (this.phase === 'play' && this.players[this.turnIdx] === p) {
      if (data.zimo) {
        const hu = analyzeHu(p.hand, p.melds, this.hunCode, this.mode, { zimo: true, afterKong: this.afterKongFlag });
        if (hu) this.finishWin(p, null, hu, true);
        return;
      }
      if (data.kongTile !== undefined) {
        this.handleSelfKong(p, parseInt(data.kongTile, 10));
        return;
      }
      if (data.discard !== undefined) {
        this.handleDiscard(p, parseInt(data.discard, 10));
      }
      return;
    }

    if (this.phase === 'claim' && this.pendingClaims && this.pendingClaims.choices.has(p.seat)) {
      if (this.pendingClaims.replies.has(p.seat)) return;
      const choice = this.pendingClaims.choices.get(p.seat);
      const act = data.claim || 'pass';
      if (act === 'hu' && choice.hu) {
        this.pendingClaims.replies.set(p.seat, { type: 'hu', hu: choice.hu });
      } else if (act === 'kong' && choice.kong) {
        this.pendingClaims.replies.set(p.seat, { type: 'kong' });
      } else if (act === 'pong' && choice.pong) {
        this.pendingClaims.replies.set(p.seat, { type: 'pong' });
      } else if (act === 'chi' && choice.chi.length) {
        const pairIdx = Math.max(0, Math.min(choice.chi.length - 1, parseInt(data.chiIdx, 10) || 0));
        this.pendingClaims.replies.set(p.seat, { type: 'chi', pair: choice.chi[pairIdx] });
      } else {
        this.pendingClaims.replies.set(p.seat, { type: 'pass' });
      }
      this.checkResolveClaims();
    }
  }

  handleSelfKong(p, tile) {
    const valid = this.availableSelfKongs(p).find(k => k.tile === tile);
    if (!valid || this.wall.length === 0) return;
    if (valid.type === 'angang') {
      for (let k = 0; k < 4; k++) {
        const idx = p.hand.indexOf(tile);
        if (idx >= 0) p.hand.splice(idx, 1);
      }
      p.melds.push({ type: 'angang', tiles: [tile, tile, tile, tile] });
      this.addLog('🀄 ' + p.name + ' 暗杠【' + tileLabel(tile) + '】');
    } else {
      const idx = p.hand.indexOf(tile);
      if (idx >= 0) p.hand.splice(idx, 1);
      const m = p.melds.find(x => x.type === 'pong' && x.tiles[0] === tile);
      if (m) { m.type = 'gang'; m.tiles.push(tile); }
      this.addLog('🀄 ' + p.name + ' 补杠【' + tileLabel(tile) + '】');
    }
    this.drawForTurn(true);
  }

  handleDiscard(p, tile) {
    const idx = p.hand.indexOf(tile);
    if (idx < 0) return;
    p.hand.splice(idx, 1);
    p.discards.push(tile);
    this.justDrawn = null;
    this.lastDiscard = { seat: p.seat, tile };
    this.addLog('🎴 ' + p.name + ' 打出【' + tileLabel(tile) + '】');

    // 检查其他 3 家是否有 胡/杠/碰/吃 响应
    const choices = new Map();
    const nextSeat = this.players[(this.turnIdx + 1) % this.players.length].seat;
    for (const other of this.players) {
      if (other.seat === p.seat) continue;
      const hu = analyzeHu(other.hand.concat([tile]), other.melds, this.hunCode, this.mode, { zimo: false });
      const nonHunCount = (this.mode === 'hun' && tile === this.hunCode) ? 0
        : other.hand.filter(c => c === tile).length;
      const pong = nonHunCount >= 2;
      const kong = nonHunCount >= 3 && this.wall.length > 0;
      const chi = other.seat === nextSeat ? getChiOptions(other.hand, tile, this.mode, this.hunCode) : [];
      if (hu || pong || kong || chi.length) {
        choices.set(other.seat, { hu, pong, kong, chi });
      }
    }

    if (choices.size === 0) {
      this.turnIdx = (this.turnIdx + 1) % this.players.length;
      this.drawForTurn(false);
      return;
    }

    this.clearTimers();
    this.phase = 'claim';
    this.pendingClaims = { fromSeat: p.seat, tile, choices, replies: new Map() };
    this.broadcastAll();

    // 机器人即刻响应（优先胡 > 杠 > 碰 > 吃）
    choices.forEach((ch, seat) => {
      const op = this.pBySeat(seat);
      if (op && op.isBot) {
        this.schedule(() => {
          if (this.phase !== 'claim' || !this.pendingClaims || this.pendingClaims.replies.has(seat)) return;
          if (ch.hu) this.pendingClaims.replies.set(seat, { type: 'hu', hu: ch.hu });
          else if (ch.kong) this.pendingClaims.replies.set(seat, { type: 'kong' });
          else if (ch.pong && Math.random() < 0.85) this.pendingClaims.replies.set(seat, { type: 'pong' });
          else if (ch.chi.length && Math.random() < 0.65) this.pendingClaims.replies.set(seat, { type: 'chi', pair: ch.chi[0] });
          else this.pendingClaims.replies.set(seat, { type: 'pass' });
          this.checkResolveClaims();
        }, this.fastMode ? 15 : 420);
      }
    });

    this.schedule(() => {
      if (this.phase === 'claim' && this.pendingClaims) {
        this.pendingClaims.choices.forEach((_, seat) => {
          if (!this.pendingClaims.replies.has(seat)) this.pendingClaims.replies.set(seat, { type: 'pass' });
        });
        this.checkResolveClaims();
      }
    }, CLAIM_MS);
  }

  checkResolveClaims() {
    if (!this.pendingClaims) return;
    if (this.pendingClaims.replies.size < this.pendingClaims.choices.size) {
      this.broadcastAll();
      return;
    }
    this.clearTimers();
    const { fromSeat, tile, replies } = this.pendingClaims;
    const fromIdx = this.players.findIndex(p => p.seat === fromSeat);

    // 按出牌下家顺位寻找最高优先级动作：hu > kong > pong > chi
    const orderedSeats = [1, 2, 3].map(off => this.players[(fromIdx + off) % this.players.length].seat);
    for (const s of orderedSeats) {
      const r = replies.get(s);
      if (r && r.type === 'hu') {
        const winner = this.pBySeat(s);
        winner.hand.push(tile);
        this.sortHand(winner);
        this.finishWin(winner, this.pBySeat(fromSeat), r.hu, false);
        return;
      }
    }
    const discarder = this.pBySeat(fromSeat);
    const takeDiscardedTile = () => {
      if (discarder && discarder.discards[discarder.discards.length - 1] === tile) {
        discarder.discards.pop();
      }
    };

    for (const s of orderedSeats) {
      const r = replies.get(s);
      if (r && (r.type === 'kong' || r.type === 'pong')) {
        const p = this.pBySeat(s);
        const removeCnt = r.type === 'kong' ? 3 : 2;
        for (let k = 0; k < removeCnt; k++) {
          const i = p.hand.indexOf(tile);
          if (i >= 0) p.hand.splice(i, 1);
        }
        takeDiscardedTile();
        p.melds.push({ type: r.type === 'kong' ? 'gang' : 'pong', tiles: r.type === 'kong' ? [tile, tile, tile, tile] : [tile, tile, tile] });
        this.turnIdx = this.players.indexOf(p);
        this.addLog((r.type === 'kong' ? '🀄 明杠 ' : '🀄 碰！') + p.name + ' 收下【' + tileLabel(tile) + '】');
        if (r.type === 'kong') {
          this.drawForTurn(true);
        } else {
          this.phase = 'play';
          this.pendingClaims = null;
          this.justDrawn = null;
          this.afterKongFlag = false;
          this.broadcastAll();
          if (p.isBot) this.schedule(() => this.botPlayTurn(p), this.fastMode ? 15 : 500);
          else this.schedule(() => this.autoDiscardTimeout(p), TURN_MS);
        }
        return;
      }
    }

    for (const s of orderedSeats) {
      const r = replies.get(s);
      if (r && r.type === 'chi') {
        const p = this.pBySeat(s);
        r.pair.forEach(t => {
          const i = p.hand.indexOf(t);
          if (i >= 0) p.hand.splice(i, 1);
        });
        takeDiscardedTile();
        const triad = [r.pair[0], r.pair[1], tile].sort((a, b) => a - b);
        p.melds.push({ type: 'chi', tiles: triad });
        this.turnIdx = this.players.indexOf(p);
        this.addLog('🥢 ' + p.name + ' 吃牌【' + triad.map(tileLabel).join(' ') + '】');
        this.phase = 'play';
        this.pendingClaims = null;
        this.justDrawn = null;
        this.afterKongFlag = false;
        this.broadcastAll();
        if (p.isBot) this.schedule(() => this.botPlayTurn(p), this.fastMode ? 15 : 500);
        else this.schedule(() => this.autoDiscardTimeout(p), TURN_MS);
        return;
      }
    }

    // 全部过牌，轮到下家摸牌
    this.pendingClaims = null;
    this.turnIdx = (fromIdx + 1) % this.players.length;
    this.drawForTurn(false);
  }

  finishWin(winner, fromPlayer, hu, isZimo) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    const via = isZimo ? '自摸胡牌' : ('胡了 ' + fromPlayer.name + ' 打出的【' + tileLabel(this.lastDiscard.tile) + '】');
    const msg = '🀄 ' + winner.name + ' ' + via + '！（' + hu.tags.join(' · ') + '，' + hu.fan + '番）';
    this.addLog('🏆 ' + msg);
    this.broadcastAll();
    const winners = [winner.seat];
    this.ctx.finishRound({ t: 'Gover', game: 'mahjong', winners, msg }, winners);
    this.ctx.endGame();
  }

  finishDraw() {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    const msg = '🀄 牌山摸完，本局流局（荒庄）！';
    this.addLog(msg);
    this.broadcastAll();
    this.ctx.finishRound({ t: 'Gover', game: 'mahjong', winners: [], msg }, []);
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
    const isMyTurn = this.phase === 'play' && cur && cur.seat === viewer.seat;
    const canZimo = isMyTurn ? analyzeHu(viewer.hand, viewer.melds, this.hunCode, this.mode, { zimo: true, afterKong: this.afterKongFlag }) : null;
    const selfKongs = isMyTurn ? this.availableSelfKongs(viewer) : [];
    const claimChoice = (this.phase === 'claim' && this.pendingClaims && !this.pendingClaims.replies.has(viewer.seat))
      ? this.pendingClaims.choices.get(viewer.seat) || null : null;

    return {
      t: 'Gstate',
      game: 'mahjong',
      mode: this.mode,
      hunIndicator: this.hunIndicator,
      hunCode: this.hunCode,
      wallCount: this.wall.length,
      phase: this.phase,
      turnSeat: cur ? cur.seat : -1,
      lastDiscard: this.lastDiscard,
      justDrawn: isMyTurn ? this.justDrawn : null,
      yourSeat: viewer.seat,
      yourHand: viewer.hand,
      canZimo,
      selfKongs,
      claimChoice: claimChoice ? {
        tile: this.pendingClaims.tile,
        fromSeat: this.pendingClaims.fromSeat,
        hu: claimChoice.hu,
        pong: claimChoice.pong,
        kong: claimChoice.kong,
        chi: claimChoice.chi,
      } : null,
      logs: this.logs.slice(-14),
      players: this.players.map(p => ({
        seat: p.seat,
        name: p.name,
        isBot: p.isBot,
        handCount: p.hand.length,
        melds: p.melds,
        discards: p.discards,
        revealedHand: this.over ? p.hand : null,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    p.isBot = true;
    this.addLog(p.name + ' 离开牌桌，已转为机器人托管');
    if (this.phase === 'play' && this.players[this.turnIdx] === p) {
      this.botPlayTurn(p);
    } else if (this.phase === 'claim' && this.pendingClaims && this.pendingClaims.choices.has(p.seat) && !this.pendingClaims.replies.has(p.seat)) {
      this.pendingClaims.replies.set(p.seat, { type: 'pass' });
      this.checkResolveClaims();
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
  id: 'mahjong',
  name: '北方麻将',
  category: 'board',
  seats: 4,
  fillTo: 4,
  minHumans: 1,
  allowBots: true,
  modes: [
    { id: 'tui', name: '极简推倒胡（136张带风箭）', desc: '只碰杠不吃，凑够牌型直接胡，自摸加倍，上手最快' },
    { id: 'hun', name: '北方带混儿（赖子牌）', desc: '开局翻 1 张万能混儿牌可替代任意牌，只碰杠不吃' },
    { id: 'pinghu', name: '东北/华北经典平胡', desc: '可吃可碰可杠，支持清一色/混一色/碰碰胡/七小对/门清算番' },
  ],
  desc: '4人136张带风箭 · 推倒胡/带混儿/平胡三模式 · 吃碰杠胡全支持 · AI陪玩',
};
exports.Room = MahjongRoom;
exports.analyzeHu = analyzeHu;
exports.tileLabel = tileLabel;
exports.nextHunCode = nextHunCode;
