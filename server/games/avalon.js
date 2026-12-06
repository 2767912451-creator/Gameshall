// 阿瓦隆（The Resistance: Avalon）：5–10 人阵营任务推理 · 全员不淘汰 · 刺客翻盘 · AI 机器人补位
'use strict';
const { shuffle } = require('./duel');

const ROLES = {
  merlin:   { id: 'merlin',   name: '梅林',     camp: 'good', emoji: '🧙', desc: '好人阵营领袖：开局知道大部分坏人身份（莫德雷德除外），切勿暴露自己以防刺杀。' },
  percival: { id: 'percival', name: '派西维尔', camp: 'good', emoji: '🛡️', desc: '梅林守护者：开局看见两名【疑似梅林（含莫甘娜）】的人选，需分辨谁是真梅林。' },
  loyal:    { id: 'loyal',    name: '亚瑟忠臣', camp: 'good', emoji: '⚔️', desc: '蓝方普通好人：靠观察发言和投票阻拦坏人混入任务队伍。' },
  assassin: { id: 'assassin', name: '刺客',     camp: 'evil', emoji: '🗡️', desc: '红方核心：若好人先成功 3 次任务，刺客有权最后刺杀 1 人，刺中梅林即反败为胜。' },
  morgana:  { id: 'morgana',  name: '莫甘娜',   camp: 'evil', emoji: '🧪', desc: '红方伪装者：会在派西维尔视野里冒充成梅林迷惑好人。' },
  mordred:  { id: 'mordred',  name: '莫德雷德', camp: 'evil', emoji: '👑', desc: '深潜红方领袖：梅林无法在夜晚看见你的坏人身份。' },
  oberon:   { id: 'oberon',   name: '奥伯伦',   camp: 'evil', emoji: '🌫️', desc: '红方孤狼：不知道谁是红方队友，红方队友也看不见你（但梅林能看见你）。' },
  minion:   { id: 'minion',   name: '莫德雷德爪牙', camp: 'evil', emoji: '🦇', desc: '红方普通成员：互相认识队友并在任务中适时投出破坏票。' },
};

const MISSION_TABLE = {
  5:  { sizes: [2, 3, 2, 3, 3], roles: ['merlin', 'percival', 'loyal', 'assassin', 'morgana'] },
  6:  { sizes: [2, 3, 4, 3, 4], roles: ['merlin', 'percival', 'loyal', 'loyal', 'assassin', 'morgana'] },
  7:  { sizes: [2, 3, 3, 4, 4], twoFail4: true, roles: ['merlin', 'percival', 'loyal', 'loyal', 'assassin', 'morgana', 'oberon'] },
  8:  { sizes: [3, 4, 4, 5, 5], twoFail4: true, roles: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'assassin', 'morgana', 'minion'] },
  9:  { sizes: [3, 4, 4, 5, 5], twoFail4: true, roles: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal', 'assassin', 'morgana', 'mordred'] },
  10: { sizes: [3, 4, 4, 5, 5], twoFail4: true, roles: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal', 'assassin', 'morgana', 'mordred', 'oberon'] },
};

const PHASE_MS = 28000;

class AvalonRoom {
  constructor(ctx) {
    this.ctx = ctx;
    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    const n = Math.max(5, Math.min(10, raw.length));
    const cfg = MISSION_TABLE[n] || MISSION_TABLE[6];
    const deck = shuffle(cfg.roles);

    this.players = raw.map((p, idx) => {
      const roleId = deck[idx] || 'loyal';
      const meta = ROLES[roleId];
      return {
        seat: p.seat,
        no: idx + 1,
        name: p.name,
        player: p,
        isBot: Boolean(p.isBot),
        role: roleId,
        camp: meta.camp,
      };
    });

    this.missionSizes = cfg.sizes;
    this.twoFailRound4 = Boolean(cfg.twoFail4);
    this.round = 0; // 0..4 (共5轮)
    this.leaderIdx = 0;
    this.rejectCount = 0; // 连续否决次数（满5次红方直接胜）
    this.missions = []; // [{ ok, fails, size, teamSeats }]
    this.phase = 'team'; // team | vote | quest | assassinate | done
    this.proposedTeam = [];
    this.teamVotes = new Map(); // seat -> true(赞成) | false(反对)
    this.questVotes = new Map(); // seat -> true(成功) | false(破坏)
    this.chat = [];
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
    if (this.logs.length > 40) this.logs.shift();
  }

  pBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  pLabel(seat) {
    const p = this.pBySeat(seat);
    return p ? p.no + '号 ' + p.name : '未知';
  }

  goodWins() {
    return this.missions.filter(m => m.ok).length;
  }

  evilWins() {
    return this.missions.filter(m => !m.ok).length;
  }

  start() {
    this.addLog('⚔️ 阿瓦隆开启（' + this.players.length + ' 人局），第 1 轮需要选派 ' + this.missionSizes[0] + ' 名队员！');
    this.enterTeamPhase();
  }

  enterTeamPhase() {
    this.clearTimers();
    this.phase = 'team';
    this.proposedTeam = [];
    this.teamVotes.clear();
    this.questVotes.clear();
    this.broadcastAll();
    const leader = this.players[this.leaderIdx];
    if (leader && leader.isBot) {
      this.schedule(() => this.botProposeTeam(leader), this.fastMode ? 15 : 700);
    } else {
      this.schedule(() => {
        if (this.phase === 'team') this.botProposeTeam(leader);
      }, PHASE_MS);
    }
  }

  botProposeTeam(leader) {
    if (this.over || this.phase !== 'team') return;
    const need = this.missionSizes[this.round];
    const pool = shuffle(this.players.filter(p => p.seat !== leader.seat).map(p => p.seat));
    const team = [leader.seat, ...pool.slice(0, need - 1)];
    this.handlePropose(leader, team);
  }

  enterVotePhase() {
    this.clearTimers();
    this.phase = 'vote';
    this.teamVotes.clear();
    this.broadcastAll();
    this.players.filter(p => p.isBot).forEach((bot, idx) => {
      this.schedule(() => {
        if (this.phase === 'vote' && !this.teamVotes.has(bot.seat)) {
          const approve = this.rejectCount >= 4 ? (bot.camp === 'good') : Math.random() < 0.72;
          this.handleTeamVote(bot, approve);
        }
      }, this.fastMode ? 15 : 400 + idx * 120);
    });
    this.schedule(() => {
      if (this.phase === 'vote') {
        for (const p of this.players) {
          if (!this.teamVotes.has(p.seat)) this.teamVotes.set(p.seat, true);
        }
        this.finishTeamVote();
      }
    }, PHASE_MS);
  }

  enterQuestPhase() {
    this.clearTimers();
    this.phase = 'quest';
    this.questVotes.clear();
    this.broadcastAll();
    this.proposedTeam.forEach((seat, idx) => {
      const p = this.pBySeat(seat);
      if (p && p.isBot) {
        this.schedule(() => {
          if (this.phase === 'quest' && !this.questVotes.has(p.seat)) {
            const success = p.camp === 'good' ? true : (Math.random() > 0.72 ? true : false);
            this.handleQuestVote(p, success);
          }
        }, this.fastMode ? 15 : 450 + idx * 140);
      }
    });
    this.schedule(() => {
      if (this.phase === 'quest') {
        for (const seat of this.proposedTeam) {
          if (!this.questVotes.has(seat)) this.questVotes.set(seat, true);
        }
        this.finishQuest();
      }
    }, PHASE_MS);
  }

  enterAssassinatePhase() {
    this.clearTimers();
    this.phase = 'assassinate';
    this.addLog('🎯 蓝方完成 3 次任务！红方刺客请睁眼，刺杀你认为的【梅林】！');
    this.broadcastAll();
    const assassin = this.players.find(p => p.role === 'assassin') || this.players.find(p => p.camp === 'evil');
    if (assassin && assassin.isBot) {
      this.schedule(() => {
        const goods = this.players.filter(p => p.camp === 'good');
        const tgt = goods.length ? goods[Math.floor(Math.random() * goods.length)].seat : this.players[0].seat;
        this.handleAssassinate(assassin, tgt);
      }, this.fastMode ? 15 : 1000);
    } else {
      this.schedule(() => {
        if (this.phase === 'assassinate') {
          const goods = this.players.filter(p => p.camp === 'good');
          this.handleAssassinate(assassin, goods[0] ? goods[0].seat : 0);
        }
      }, PHASE_MS);
    }
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.pBySeat(rawPlayer.seat);
    if (!p) return;

    if (typeof data.chat === 'string') {
      const txt = data.chat.trim().slice(0, 120);
      if (!txt) return;
      this.chat.push({ at: Date.now(), no: p.no, name: p.name, text: txt });
      if (this.chat.length > 50) this.chat.shift();
      this.broadcastAll();
      return;
    }

    if (this.phase === 'team' && Array.isArray(data.propose)) {
      this.handlePropose(p, data.propose);
    } else if (this.phase === 'vote' && typeof data.vote === 'boolean') {
      this.handleTeamVote(p, data.vote);
    } else if (this.phase === 'quest' && typeof data.quest === 'boolean') {
      this.handleQuestVote(p, data.quest);
    } else if (this.phase === 'assassinate' && data.assassinate !== undefined) {
      this.handleAssassinate(p, parseInt(data.assassinate, 10));
    }
  }

  handlePropose(p, teamSeats) {
    if (this.players[this.leaderIdx] !== p) return;
    const need = this.missionSizes[this.round];
    const uniq = Array.from(new Set(teamSeats.map(s => parseInt(s, 10))))
      .filter(s => this.pBySeat(s));
    if (uniq.length !== need) {
      if (!p.isBot && p.player.conn) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '第 ' + (this.round + 1) + ' 轮需选满 ' + need + ' 名队员' });
      return;
    }
    this.proposedTeam = uniq.sort((a, b) => a - b);
    this.addLog('🚩 队长 ' + this.pLabel(p.seat) + ' 提名出征队员：' + this.proposedTeam.map(s => this.pLabel(s)).join('、'));
    this.enterVotePhase();
  }

  handleTeamVote(p, approve) {
    if (this.teamVotes.has(p.seat)) return;
    this.teamVotes.set(p.seat, Boolean(approve));
    if (this.teamVotes.size >= this.players.length) {
      this.finishTeamVote();
    } else {
      this.broadcastAll();
    }
  }

  finishTeamVote() {
    let yes = 0, no = 0;
    const detail = [];
    for (const p of this.players) {
      const ok = Boolean(this.teamVotes.get(p.seat));
      if (ok) yes++; else no++;
      detail.push(p.no + '号' + (ok ? '✓' : '✗'));
    }
    const passed = yes > no;
    this.addLog('🗳️ 出征投票：赞成 ' + yes + ' vs 反对 ' + no + '（' + detail.join(' ') + '）→ ' + (passed ? '✅ 队车出发！' : '❌ 被否决'));
    if (passed) {
      this.rejectCount = 0;
      this.enterQuestPhase();
      return;
    }
    this.rejectCount++;
    if (this.rejectCount >= 5) {
      this.finishCamp('evil', '💀 连续 5 次组队被否决，混乱降临，红方阵营直接获胜！');
      return;
    }
    this.leaderIdx = (this.leaderIdx + 1) % this.players.length;
    this.enterTeamPhase();
  }

  handleQuestVote(p, success) {
    if (!this.proposedTeam.includes(p.seat) || this.questVotes.has(p.seat)) return;
    const actual = p.camp === 'good' ? true : Boolean(success);
    this.questVotes.set(p.seat, actual);
    if (this.questVotes.size >= this.proposedTeam.length) {
      this.finishQuest();
    } else {
      this.broadcastAll();
    }
  }

  finishQuest() {
    let fails = 0;
    for (const s of this.proposedTeam) {
      if (!this.questVotes.get(s)) fails++;
    }
    const needFails = (this.twoFailRound4 && this.round === 3) ? 2 : 1;
    const ok = fails < needFails;
    this.missions.push({
      round: this.round + 1,
      size: this.proposedTeam.length,
      fails,
      ok,
      teamSeats: this.proposedTeam.slice(),
    });
    this.addLog((ok ? '🛡️ 任务成功！' : '🔥 任务失败！') + '第 ' + (this.round + 1) + ' 轮出现 ' + fails + ' 张破坏票');

    if (this.evilWins() >= 3) {
      this.finishCamp('evil', '🔥 红方破坏了 3 次任务，红方阵营获胜！');
      return;
    }
    if (this.goodWins() >= 3) {
      this.enterAssassinatePhase();
      return;
    }
    this.round++;
    this.leaderIdx = (this.leaderIdx + 1) % this.players.length;
    this.enterTeamPhase();
  }

  handleAssassinate(p, targetSeat) {
    const assassin = this.players.find(x => x.role === 'assassin') || this.players.find(x => x.camp === 'evil');
    if (!assassin || p.seat !== assassin.seat) return;
    const tgt = this.pBySeat(targetSeat);
    if (!tgt || tgt.camp === 'evil') return;
    if (tgt.role === 'merlin') {
      this.finishCamp('evil', '🗡️ 刺客精准刺杀 ' + this.pLabel(tgt.seat) + '（真梅林）！红方反败为胜！');
    } else {
      this.finishCamp('good', '🗡️ 刺客刺错了 ' + this.pLabel(tgt.seat) + '（' + ROLES[tgt.role].name + '），蓝方阵营守住荣耀获胜！');
    }
  }

  finishCamp(camp, msg) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    this.addLog('🏆 ' + msg);
    this.broadcastAll();
    const winners = this.players.filter(p => p.camp === camp).map(p => p.seat);
    const reveal = this.players.map(p => p.no + '号 ' + p.name + '【' + ROLES[p.role].name + '】').join(' · ');
    this.ctx.finishRound({
      t: 'Gover',
      game: 'avalon',
      winnerCamp: camp,
      winners,
      msg: msg + '\n全员身份：' + reveal,
    }, winners);
    this.ctx.endGame();
  }

  broadcastAll() {
    for (const p of this.players) {
      if (p.isBot || !p.player.conn) continue;
      this.ctx.sendTo(p.player, this.buildStateFor(p));
    }
  }

  visibleTagFor(viewer, target) {
    if (viewer.seat === target.seat) return ROLES[target.role].emoji + ROLES[target.role].name;
    if (this.over) return ROLES[target.role].emoji + ROLES[target.role].name;
    if (viewer.role === 'merlin') {
      if (target.camp === 'evil' && target.role !== 'mordred') return '👿 红方坏人';
    } else if (viewer.role === 'percival') {
      if (target.role === 'merlin' || target.role === 'morgana') return '🔮 疑似梅林';
    } else if (viewer.camp === 'evil' && viewer.role !== 'oberon') {
      if (target.camp === 'evil' && target.role !== 'oberon') return '😈 红方队友';
    }
    return null;
  }

  buildStateFor(viewer) {
    const leader = this.players[this.leaderIdx];
    const assassin = this.players.find(x => x.role === 'assassin') || this.players.find(x => x.camp === 'evil');
    return {
      t: 'Gstate',
      game: 'avalon',
      round: this.round,
      missionSizes: this.missionSizes,
      twoFailRound4: this.twoFailRound4,
      missions: this.missions,
      rejectCount: this.rejectCount,
      phase: this.phase,
      leaderSeat: leader ? leader.seat : 0,
      proposedTeam: this.proposedTeam,
      hasVotedTeam: this.teamVotes.has(viewer.seat),
      hasVotedQuest: this.questVotes.has(viewer.seat),
      canAssassinate: Boolean(this.phase === 'assassinate' && assassin && assassin.seat === viewer.seat),
      yourSeat: viewer.seat,
      yourNo: viewer.no,
      yourRole: ROLES[viewer.role],
      chat: this.chat.slice(-25),
      logs: this.logs.slice(-16),
      players: this.players.map(p => ({
        seat: p.seat,
        no: p.no,
        name: p.name,
        isBot: p.isBot,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
        visionTag: this.visibleTagFor(viewer, p),
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    // 转由托管逻辑推进，避免多人局卡死
    p.isBot = true;
    this.addLog(p.name + ' 离开房间，已转为智能托管');
    if (this.phase === 'team' && this.players[this.leaderIdx] === p) {
      this.botProposeTeam(p);
    } else if (this.phase === 'vote' && !this.teamVotes.has(p.seat)) {
      this.handleTeamVote(p, true);
    } else if (this.phase === 'quest' && this.proposedTeam.includes(p.seat) && !this.questVotes.has(p.seat)) {
      this.handleQuestVote(p, true);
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
  id: 'avalon',
  name: '阿瓦隆',
  category: 'party',
  seats: 10,
  fillTo: 6,
  minHumans: 1,
  allowBots: true,
  desc: '5–10人经典阵营推理 · 梅林/派西维尔/刺客/莫甘娜 · AI陪玩',
};
exports.Room = AvalonRoom;
exports.ROLES = ROLES;
exports.MISSION_TABLE = MISSION_TABLE;
