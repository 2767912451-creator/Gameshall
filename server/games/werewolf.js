// 狼人杀：网杀（网易全流程：夜晚顺位行动/警长竞选/发言自爆/骑士决斗/投票屠边） & 面杀（房主法官上帝控制台）
'use strict';
const { shuffle } = require('./duel');
const {
  ROLES, ROLE_ORDER, BOARDS, NIGHT_STEP_ORDER,
  getBoard, sanitizeCustomRoles, expandRoles,
} = require('./werewolf-roles');

const STEP_MS = 20000;
const SPEECH_MS = 35000;
const SIGNUP_MS = 12000;
const VOTE_MS = 22000;

class WerewolfRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.mode = (ctx.gameMode && ctx.gameMode() === 'face') ? 'face' : 'online';
    const boardId = ctx.boardId ? ctx.boardId() : 'p9_std';
    this.isCustomBoard = boardId === 'custom';
    this.board = this.isCustomBoard ? null : getBoard(boardId);
    const rawCustom = ctx.customRoles ? ctx.customRoles() : null;
    this.customInfo = sanitizeCustomRoles(rawCustom);
    this.roleMap = this.isCustomBoard ? this.customInfo.roles : this.board.roles;
    this.winRule = this.isCustomBoard ? 'side' : this.board.winRule;
    this.openReveal = this.isCustomBoard ? false : Boolean(this.board && this.board.openReveal);
    this.sheriffEnabled = ctx.sheriffEnabled ? ctx.sheriffEnabled() : (this.board ? this.board.defaultSheriff : true);

    const allRoomPlayers = ctx.players().slice().sort((a, b) => a.seat - b.seat);
    this.judgeSeat = this.mode === 'face' ? ctx.hostSeat() : -1;
    const actors = this.mode === 'face'
      ? allRoomPlayers.filter(p => p.seat !== this.judgeSeat)
      : allRoomPlayers;

    const deck = shuffle(expandRoles(this.roleMap));
    this.judgePlayer = this.mode === 'face'
      ? allRoomPlayers.find(p => p.seat === this.judgeSeat) || null
      : null;

    this.players = actors.map((p, idx) => {
      const roleId = deck[idx] || 'villager';
      return {
        seat: p.seat,
        no: idx + 1, // 1号..N号玩家
        name: p.name,
        player: p,
        isBot: Boolean(p.isBot),
        role: roleId,
        alive: true,
        canVote: true,
        idiotRevealed: false,
        knightUsed: false,
        // 女巫 / 炼金魔女状态
        hasAntidote: roleId === 'witch',
        hasPoison: roleId === 'witch',
        hasAlchemistFog: roleId === 'alchemist',
        hasAlchemistSave: roleId === 'alchemist',
        // 新狼人与神职觉醒/被动状态
        crowAwakened: false,
        crowSlashUsed: false,
        gargoyleAwakened: false,
        evilReflectUsed: false,
        // 奇迹商人赐福
        miracleGift: null, // 'seer' | 'witch_poison' | 'guard'
        // 机械狼学习
        mechLearnedRole: null,
        mechLearnedSeat: null,
        // 白天状态
        revealedDeadCause: null,
      };
    });

    this.day = 0; // 1 = 第1晚 / 第1天
    this.phase = 'night'; // night | sheriff_signup | sheriff_speech | sheriff_vote | day_speech | day_vote | shoot | badge | done
    this.nightIdx = 0;
    this.nightSteps = [];
    this.nightActions = this.emptyNightActions();
    this.lastGuardTarget = null;
    this.lastDreamTarget = null;
    this.lastMagicPair = null; // [s1, s2]
    this.lastGargoyleTarget = null;
    this.lastDayExiledInfo = null; // { seat, no, name, campLabel }
    this.lovers = null; // [seat1, seat2]
    this.charmedSeat = null; // 狼美人当前魅惑
    this.wolfVotes = new Map(); // seat -> targetSeat | -1(空刀)

    // 警长状态
    this.sheriffSeat = null;
    this.sheriffCandidates = [];
    this.sheriffExited = new Set();
    this.sheriffSigned = new Set();

    // 发言 / 投票 / 射杀 / 移交警徽队列
    this.speechQueue = [];
    this.speechIdx = 0;
    this.votes = new Map();
    this.revoteCandidates = null;
    this.pendingShots = []; // [{ seat, cause }]
    this.pendingBadgeFrom = null;
    this.pendingAfterInterrupt = null; // 'day' | 'night'

    // 面杀法官专用提醒流（记录玩家提交的夜操作）
    this.faceSubmissions = []; // [{ at, stepId, actorSeat, actorNo, actorName, roleName, summary, payload }]
    this.faceStepIdx = 0;
    this.faceLastDawnText = '';

    this.chat = []; // { at, name, no, text, wolfOnly }
    this.logs = [];
    this.over = false;
    this.timers = new Set();
    this.fastMode = false;
  }

  emptyNightActions() {
    return {
      magicianPair: null,   // [seatA, seatB]
      cupidPair: null,      // [seatA, seatB]
      guardTarget: null,
      dreamTarget: null,
      alchemistFogSeats: null, // [s1, s2, s3] 炼金魔女未明之雾
      mechTarget: null,
      miracleTarget: null,
      miracleSkill: null,   // 'seer' | 'witch_poison' | 'guard'
      gargoyleTarget: null,
      gargoyleResult: null,
      wolfTarget: null,     // seat or -1(空刀)
      crowTarget: null,     // 狼鸦之爪绝杀
      beautyTarget: null,
      wolfWitchTarget: null,
      wolfWitchResult: null,
      pureWhiteTarget: null,
      pureWhiteResult: null,
      witchSave: false,
      witchPoison: null,
      witchActorSeat: null,
      seerTarget: null,
      seerResult: null,
      seerActorSeat: null,
      psychicTarget: null,
      psychicResult: null,
      giftTarget: null,     // 奇迹幸运儿夜间技能
    };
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

  addLog(text, publicVisible = true) {
    this.logs.push({ text, publicVisible });
    if (this.logs.length > 50) this.logs.shift();
  }

  pBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  hasSeat(s) {
    return typeof s === 'number' && s >= 0;
  }

  pLabel(p) {
    return p ? p.no + '号 ' + p.name : '未知';
  }

  alivePlayers() {
    return this.players.filter(p => p.alive);
  }

  isWolfCamp(p) {
    return ROLES[p.role].camp === 'wolf';
  }

  isPackWolf(p) {
    if (p.role === 'wolf' || p.role === 'wolf_king' || p.role === 'white_wolf' ||
        p.role === 'wolf_beauty' || p.role === 'wolf_witch' || p.role === 'evil_knight') return true;
    if (p.role === 'wolf_crow' && p.crowAwakened) return true;
    if (p.role === 'gargoyle' && p.gargoyleAwakened) return true;
    return false;
  }

  canWolfBoom(p) {
    return this.isPackWolf(p) && p.role !== 'wolf_beauty' && p.role !== 'evil_knight' && p.role !== 'gargoyle';
  }

  checkWolfAwakenings() {
    const aliveWolves = this.players.filter(x => x.alive && this.isWolfCamp(x));
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.role === 'wolf_crow' && !p.crowAwakened && aliveWolves.length < 3) {
        p.crowAwakened = true;
        this.addLog('🪶 场上存活狼人少于3人，狼鸦之爪封印解除觉醒！', false);
        if (!p.isBot && p.player.conn) {
          this.ctx.sendTo(p.player, { t: 'notice', msg: '🪶 封印解除！你已觉醒：恢复狼队视野，并获得 1 次无视防御的【鸦爪绝杀】' });
        }
      }
      if (p.role === 'gargoyle' && !p.gargoyleAwakened) {
        const otherWolves = aliveWolves.filter(x => x.seat !== p.seat);
        if (otherWolves.length === 0) {
          p.gargoyleAwakened = true;
          this.addLog('🗿 其他狼同伴已全部出局，石像鬼觉醒接管狼刀权！', false);
          if (!p.isBot && p.player.conn) {
            this.ctx.sendTo(p.player, { t: 'notice', msg: '🗿 其余狼人已全灭，石像鬼觉醒：今晚起由你接管狼人袭击权！' });
          }
        }
      }
    }
  }

  hasRole(roleId) {
    return this.players.some(p => p.role === roleId);
  }

  start() {
    this.day = 1;
    if (this.mode === 'face') {
      this.startFaceNight();
    } else {
      this.addLog('天黑请闭眼，第 1 夜开始');
      this.startOnlineNight();
    }
  }

  // ==================== 面杀模式 ====================
  computeFaceNightSteps() {
    const first = this.day === 1;
    const steps = [];
    for (const st of NIGHT_STEP_ORDER) {
      if (st.firstNightOnly && !first) continue;
      if (st.id === 'wolves') {
        if (this.players.some(p => p.alive && this.isPackWolf(p))) steps.push(st);
      } else if (st.id === 'alchemist_fog') {
        if (this.players.some(p => p.alive && p.role === 'alchemist' && p.hasAlchemistFog)) steps.push(st);
      } else if (st.id === 'alchemist') {
        if (this.players.some(p => p.alive && p.role === 'alchemist' && p.hasAlchemistSave)) steps.push(st);
      } else if (st.id === 'wolf_crow') {
        if (this.players.some(p => p.alive && p.role === 'wolf_crow' && p.crowAwakened && !p.crowSlashUsed)) steps.push(st);
      } else if (st.id === 'gravedigger') {
        if (!first && this.lastDayExiledInfo && this.players.some(p => p.alive && p.role === 'gravedigger')) steps.push(st);
      } else if (this.players.some(p => p.alive && p.role === st.id)) {
        steps.push(st);
      }
    }
    return steps;
  }

  startFaceNight() {
    this.checkWolfAwakenings();
    this.phase = 'night';
    this.nightActions = this.emptyNightActions();
    this.faceSubmissions = [];
    this.nightSteps = this.computeFaceNightSteps();
    this.faceStepIdx = 0;
    this.faceLastDawnText = '';
    this.addLog('【面杀】第 ' + this.day + ' 夜开始，请法官按步骤引导', false);
    this.broadcastAll();
  }

  recordFaceSubmission(p, stepId, summary, payload) {
    const roleMeta = ROLES[p.role];
    this.faceSubmissions.unshift({
      at: Date.now(),
      stepId,
      actorSeat: p.seat,
      actorNo: p.no,
      actorName: p.name,
      roleName: roleMeta.name,
      summary,
      payload,
    });
    if (this.faceSubmissions.length > 30) this.faceSubmissions.length = 30;
    if (this.judgePlayer && this.judgePlayer.conn) {
      this.ctx.sendTo(this.judgePlayer, {
        t: 'notice',
        msg: '📩 ' + p.no + '号（' + roleMeta.name + '）：' + summary,
      });
    }
    this.broadcastAll();
  }

  faceJudgePrompts() {
    const step = this.nightSteps[this.faceStepIdx];
    const tips = [];
    const na = this.nightActions;
    const wolvesKilled = this.hasSeat(na.wolfTarget) ? this.pBySeat(na.wolfTarget) : null;
    if (step) {
      if (step.id === 'witch') {
        const w = this.players.find(p => p.role === 'witch');
        tips.push(wolvesKilled
          ? '今晚狼人袭击了 ' + this.pLabel(wolvesKilled) + '（请比手势告诉女巫倒牌对象）'
          : '今晚狼人空刀，无人倒牌');
        if (w) tips.push('女巫当前：解药' + (w.hasAntidote ? '【可用】' : '【已用完】') + ' · 毒药' + (w.hasPoison ? '【可用】' : '【已用完】'));
      } else if (step.id === 'seer' && this.hasSeat(na.seerTarget)) {
        const tgt = this.pBySeat(this.mapNightTarget(na.seerTarget));
        if (tgt) {
          const looksWolf = this.isWolfCamp(tgt) && tgt.role !== 'mech_wolf';
          tips.push('预言家查验 ' + this.pLabel(tgt) + ' → 结果为【' + (looksWolf ? '🐺 狼人' : '😇 好人') + '】');
        }
      } else if (step.id === 'psychic' && this.hasSeat(na.psychicTarget)) {
        const tgt = this.pBySeat(this.mapNightTarget(na.psychicTarget));
        if (tgt) tips.push('通灵师查验 ' + this.pLabel(tgt) + ' → 真实身份是【' + ROLES[tgt.role].name + '】');
      } else if (step.id === 'guard' && this.hasSeat(this.lastGuardTarget)) {
        const lg = this.pBySeat(this.lastGuardTarget);
        if (lg) tips.push('提醒：守卫昨晚已守过 ' + this.pLabel(lg) + '，今晚不能连续守他');
      } else if (step.id === 'dreamer' && this.hasSeat(this.lastDreamTarget)) {
        const ld = this.pBySeat(this.lastDreamTarget);
        if (ld) tips.push('提醒：摄梦人昨晚梦过 ' + this.pLabel(ld) + '，今晚若再梦他将直接梦死');
      } else if (step.id === 'alchemist_fog') {
        if (na.alchemistFogSeats) tips.push('未明之雾已圈定：' + na.alchemistFogSeats.map(s => this.pLabel(this.pBySeat(s))).join('、') + '，今晚狼队只能从中袭击');
      } else if (step.id === 'wolves' && na.alchemistFogSeats) {
        tips.push('⚗️ 炼金魔女已施放未明之雾！狼人今晚只能选择：' + na.alchemistFogSeats.map(s => this.pLabel(this.pBySeat(s))).join('、'));
      } else if (step.id === 'alchemist') {
        const alc = this.players.find(p => p.role === 'alchemist');
        tips.push(wolvesKilled
          ? '今晚狼人袭击了 ' + this.pLabel(wolvesKilled) + '（请告诉炼金魔女刀口）'
          : '今晚狼人空刀，无人倒牌');
        if (alc) tips.push('炼金魔女法老之蛇解药：' + (alc.hasAlchemistSave ? '【可用】' : '【已用完】'));
      } else if (step.id === 'wolf_crow') {
        tips.push('🪶 狼鸦之爪已觉醒，今晚可发动无视防御的【鸦爪绝杀】带走 1 人');
      } else if (step.id === 'gargoyle') {
        if (this.hasSeat(this.lastGargoyleTarget)) {
          const lg = this.pBySeat(this.lastGargoyleTarget);
          if (lg) tips.push('提醒：石像鬼昨晚查验过 ' + this.pLabel(lg) + '，今晚不可连续查同一人');
        }
        if (na.gargoyleResult) tips.push('石像鬼查验：' + na.gargoyleResult);
      } else if (step.id === 'wolf_witch' && na.wolfWitchResult) {
        tips.push('狼巫查验：' + na.wolfWitchResult + (this.day >= 2 ? '（若为纯白之女将直接出局）' : ''));
      } else if (step.id === 'pure_white' && na.pureWhiteResult) {
        tips.push('纯白之女查验：' + na.pureWhiteResult + (this.day >= 2 ? '（若为狼人将直接出局）' : ''));
      } else if (step.id === 'gravedigger' && this.lastDayExiledInfo) {
        tips.push('⚰️ 请比手势告知守墓人：昨天被放逐的 ' + this.lastDayExiledInfo.no + '号 是【' + this.lastDayExiledInfo.campLabel + '】');
      }
    }
    return tips;
  }

  // ==================== 网杀自动流程 ====================
  startOnlineNight() {
    this.checkWolfAwakenings();
    this.clearTimers();
    this.phase = 'night';
    this.nightActions = this.emptyNightActions();
    this.wolfVotes.clear();
    this.nightSteps = this.computeFaceNightSteps();
    // 奇迹幸运儿第2夜+可使用赐予的技能
    if (this.day >= 2 && this.players.some(p => p.alive && p.miracleGift)) {
      this.nightSteps.push({ id: 'miracle_gift', title: '✨ 幸运儿使用奇迹技能', hint: '使用奇迹商人赐予的一次性技能' });
    }
    this.nightIdx = 0;
    this.runCurrentNightStep();
  }

  runCurrentNightStep() {
    this.clearTimers();
    if (this.over || this.phase !== 'night') return;
    while (this.nightIdx < this.nightSteps.length) {
      const step = this.nightSteps[this.nightIdx];
      const holders = this.stepActors(step.id);
      if (!holders.length) {
        this.nightIdx++;
        continue;
      }
      this.broadcastAll();
      // 若持有者全是机器人，快速 AI 决策
      if (holders.every(h => h.isBot)) {
        this.schedule(() => this.botDoNightStep(step.id, holders), this.fastMode ? 15 : 450);
      } else {
        // 有真人持有者，其他机器人先行动或等待，并设定超时自动推进
        holders.filter(h => h.isBot).forEach(bot => {
          this.schedule(() => this.botDoNightStep(step.id, [bot]), this.fastMode ? 15 : 500);
        });
        this.schedule(() => {
          if (this.phase === 'night' && this.nightSteps[this.nightIdx] === step) {
            if (step.id === 'wolves' && this.wolfVotes.size > 0 && this.nightActions.wolfTarget === null) {
              const tally = new Map();
              this.wolfVotes.forEach(t => tally.set(t, (tally.get(t) || 0) + 1));
              let chosen = -1, maxV = -1;
              tally.forEach((v, k) => { if (v > maxV) { maxV = v; chosen = k; } });
              this.nightActions.wolfTarget = chosen;
            }
            this.advanceOnlineNightStep();
          }
        }, STEP_MS);
      }
      return;
    }
    // 全部夜步骤完毕 -> 结算天亮
    this.resolveNightAndDawn();
  }

  stepActors(stepId) {
    if (stepId === 'wolves') return this.players.filter(p => p.alive && this.isPackWolf(p));
    if (stepId === 'alchemist_fog') return this.players.filter(p => p.alive && p.role === 'alchemist' && p.hasAlchemistFog);
    if (stepId === 'alchemist') return this.players.filter(p => p.alive && p.role === 'alchemist' && p.hasAlchemistSave);
    if (stepId === 'wolf_crow') return this.players.filter(p => p.alive && p.role === 'wolf_crow' && p.crowAwakened && !p.crowSlashUsed);
    if (stepId === 'gravedigger') return (!this.lastDayExiledInfo || this.day < 2) ? [] : this.players.filter(p => p.alive && p.role === 'gravedigger');
    if (stepId === 'miracle_gift') return this.players.filter(p => p.alive && p.miracleGift);
    return this.players.filter(p => p.alive && p.role === stepId);
  }

  advanceOnlineNightStep() {
    this.nightIdx++;
    this.runCurrentNightStep();
  }

  // ==================== 夜晚结算（网杀 & 面杀共用核心物理法则） ====================
  mapNightTarget(seat) {
    if (!this.hasSeat(seat) || !this.nightActions.magicianPair) return seat;
    const [a, b] = this.nightActions.magicianPair;
    if (seat === a) return b;
    if (seat === b) return a;
    return seat;
  }

  resolveNightDeaths() {
    const na = this.nightActions;
    const guardT = this.hasSeat(na.guardTarget) ? this.mapNightTarget(na.guardTarget) : null;
    const dreamT = this.hasSeat(na.dreamTarget) ? this.mapNightTarget(na.dreamTarget) : null;
    const wolfT = this.hasSeat(na.wolfTarget) ? this.mapNightTarget(na.wolfTarget) : null;
    const crowT = this.hasSeat(na.crowTarget) ? this.mapNightTarget(na.crowTarget) : null;
    const poisonT = this.hasSeat(na.witchPoison) ? this.mapNightTarget(na.witchPoison) : null;
    const seerT = this.hasSeat(na.seerTarget) ? this.mapNightTarget(na.seerTarget) : null;

    const deadList = []; // [{ seat, cause }]
    const markDead = (seat, cause) => {
      const p = this.pBySeat(seat);
      if (!p || !p.alive || deadList.some(d => d.seat === seat)) return;
      deadList.push({ seat, cause });
    };

    // 1. 狼刀 + 守卫 + 女巫/炼金魔女解药 + 摄梦人免疫（含同守同救奶穿！）
    if (wolfT !== null) {
      const milkDoubleKill = (guardT === wolfT && na.witchSave);
      if (milkDoubleKill) {
        markDead(wolfT, 'milk_穿'); // 同守同救奶穿必死
      } else {
        const savedByGuard = guardT === wolfT;
        const savedByWitch = na.witchSave;
        const savedByDream = dreamT === wolfT;
        if (!savedByGuard && !savedByWitch && !savedByDream) {
          markDead(wolfT, 'wolf');
        }
      }
    }

    // 1b. 狼鸦之爪觉醒绝杀（无视守护/解药/梦游防御）
    if (crowT !== null) {
      markDead(crowT, 'wolf_crow');
    }

    // 1c. 第2晚起：纯白之女查中狼人直接出局；狼巫查中纯白之女直接出局（不受守护/解药保护）
    if (this.day >= 2 && this.hasSeat(na.pureWhiteTarget)) {
      const pwTarget = this.pBySeat(this.mapNightTarget(na.pureWhiteTarget));
      if (pwTarget && pwTarget.alive && this.isWolfCamp(pwTarget)) {
        markDead(pwTarget.seat, 'pure_white');
      }
    }
    if (this.day >= 2 && this.hasSeat(na.wolfWitchTarget)) {
      const wwTarget = this.pBySeat(this.mapNightTarget(na.wolfWitchTarget));
      if (wwTarget && wwTarget.alive && wwTarget.role === 'pure_white') {
        markDead(wwTarget.seat, 'wolf_witch');
      }
    }

    // 1d. 恶灵骑士夜间被动反伤（限1次：预言家查验优先触发反伤，其次女巫毒杀触发并免疫该次毒药）
    let poisonBlockedByReflect = false;
    const seerPlayer = this.hasSeat(na.seerActorSeat)
      ? this.pBySeat(na.seerActorSeat) : this.players.find(p => p.role === 'seer' && p.alive);
    const witchPlayer = this.hasSeat(na.witchActorSeat)
      ? this.pBySeat(na.witchActorSeat) : this.players.find(p => p.role === 'witch' && p.alive);

    const seerTargetP = seerT !== null ? this.pBySeat(seerT) : null;
    const poisonTargetP = poisonT !== null ? this.pBySeat(poisonT) : null;
    if (seerTargetP && seerTargetP.alive && seerTargetP.role === 'evil_knight' && !seerTargetP.evilReflectUsed && seerPlayer) {
      seerTargetP.evilReflectUsed = true;
      markDead(seerPlayer.seat, 'evil_reflect');
    } else if (poisonTargetP && poisonTargetP.alive && poisonTargetP.role === 'evil_knight' && !poisonTargetP.evilReflectUsed && witchPlayer) {
      poisonTargetP.evilReflectUsed = true;
      poisonBlockedByReflect = true;
      markDead(witchPlayer.seat, 'evil_reflect');
    }

    // 2. 女巫毒药（摄梦人梦游者免疫毒药，恶灵骑士触发反伤时免疫）
    if (poisonT !== null && poisonT !== dreamT && !poisonBlockedByReflect) {
      markDead(poisonT, 'poison');
    }

    // 3. 摄梦人连续两晚梦同一人 -> 梦死
    if (dreamT !== null && this.lastDreamTarget !== null && dreamT === this.lastDreamTarget) {
      markDead(dreamT, 'dream');
    }

    // 4. 奇迹商人首夜赐狼 -> 殉职
    if (this.day === 1 && this.hasSeat(na.miracleTarget)) {
      const target = this.pBySeat(this.mapNightTarget(na.miracleTarget));
      const miracleP = this.players.find(p => p.role === 'miracle' && p.alive);
      if (target && this.isWolfCamp(target) && miracleP) {
        markDead(miracleP.seat, 'miracle_fail');
      } else if (target && na.miracleSkill) {
        target.miracleGift = na.miracleSkill;
      }
    }

    // 5. 机械狼首夜学习
    if (this.day === 1 && this.hasSeat(na.mechTarget)) {
      const mech = this.players.find(p => p.role === 'mech_wolf');
      const learned = this.pBySeat(this.mapNightTarget(na.mechTarget));
      if (mech && learned) {
        mech.mechLearnedSeat = learned.seat;
        mech.mechLearnedRole = learned.role;
      }
    }

    // 6. 狼美人魅惑记录
    if (this.hasSeat(na.beautyTarget)) {
      this.charmedSeat = this.mapNightTarget(na.beautyTarget);
    }

    // 更新跨夜记忆
    this.lastGuardTarget = this.hasSeat(na.guardTarget) ? na.guardTarget : null;
    this.lastDreamTarget = dreamT !== null ? dreamT : null;
    this.lastMagicPair = na.magicianPair ? na.magicianPair.slice() : null;
    if (this.hasSeat(na.gargoyleTarget)) this.lastGargoyleTarget = na.gargoyleTarget;
    this.lastDayExiledInfo = null;

    // 7. 连锁殉情/梦连死（摄梦人死则当夜梦游者同死；狼美人死则被魅惑者殉情；情侣死则另一半殉情）
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const d of deadList.slice()) {
        const dp = this.pBySeat(d.seat);
        if (!dp) continue;
        if (dp.role === 'dreamer' && dreamT !== null && !deadList.some(x => x.seat === dreamT)) {
          markDead(dreamT, 'dream_link');
          expanded = true;
        }
        if (dp.role === 'wolf_beauty' && this.hasSeat(this.charmedSeat) && !deadList.some(x => x.seat === this.charmedSeat)) {
          markDead(this.charmedSeat, 'beauty_link');
          expanded = true;
        }
        if (this.lovers && this.lovers.includes(d.seat)) {
          const other = this.lovers.find(s => s !== d.seat);
          if (other && !deadList.some(x => x.seat === other)) {
            markDead(other, 'lover_link');
            expanded = true;
          }
        }
      }
    }

    // 应用死亡并触发遗留技能队列（猎人/狼王/警徽）
    const actualDead = [];
    for (const d of deadList) {
      const dp = this.pBySeat(d.seat);
      if (dp && dp.alive) {
        dp.alive = false;
        dp.revealedDeadCause = d.cause;
        actualDead.push(dp);
      }
    }
    return { deadList, actualDead };
  }

  resolveNightAndDawn() {
    this.clearTimers();
    const { deadList, actualDead } = this.resolveNightDeaths();

    if (!actualDead.length) {
      this.addLog('☀️ 第 ' + this.day + ' 天天亮了，昨晚是【平安夜】！');
    } else {
      const names = actualDead.map(p => this.pLabel(p)).sort();
      this.addLog('☀️ 第 ' + this.day + ' 天天亮了，昨晚倒牌的是：' + names.join('、'));
    }

    if (this.checkVictory()) return;

    // 检查是否触发警长竞选（仅第1天且开启警长且存活>=4）
    if (this.day === 1 && this.sheriffEnabled && this.alivePlayers().length >= 4) {
      this.startSheriffSignup(deadList);
      return;
    }

    this.queueDeathTriggers(deadList, 'day');
  }

  // ==================== 死亡连锁技能队列（猎人开枪 / 狼王开枪 / 警徽移交） ====================
  queueDeathTriggers(deadList, nextAfter) {
    this.pendingShots = [];
    this.pendingBadgeFrom = null;
    this.pendingAfterInterrupt = nextAfter;

    for (const d of deadList) {
      const p = this.pBySeat(d.seat);
      if (!p) continue;
      // 毒死和梦死不能开枪
      const canShootCause = d.cause !== 'poison' && d.cause !== 'dream' && d.cause !== 'dream_link';
      if (p.role === 'hunter' && canShootCause) {
        this.pendingShots.push({ seat: p.seat, role: 'hunter' });
      }
      if (p.role === 'wolf_king' && (d.cause === 'vote' || d.cause === 'hunter' || d.cause === 'wolf')) {
        this.pendingShots.push({ seat: p.seat, role: 'wolf_king' });
      }
      if (this.sheriffSeat === p.seat) {
        this.pendingBadgeFrom = p.seat;
      }
    }
    this.processPendingTriggers();
  }

  processPendingTriggers() {
    this.clearTimers();
    if (this.checkVictory()) return;
    if (this.pendingBadgeFrom !== null) {
      const holder = this.pBySeat(this.pendingBadgeFrom);
      this.phase = 'badge';
      this.broadcastAll();
      if (holder && holder.isBot) {
        this.schedule(() => {
          const alive = this.alivePlayers();
          const target = alive.length ? alive[0].seat : -1;
          this.handleBadgeTransfer(holder, target);
        }, this.fastMode ? 15 : 500);
      } else {
        this.schedule(() => this.handleBadgeTransfer(holder, -1), STEP_MS);
      }
      return;
    }
    if (this.pendingShots.length) {
      const shot = this.pendingShots[0];
      const shooter = this.pBySeat(shot.seat);
      this.phase = 'shoot';
      this.broadcastAll();
      if (shooter && shooter.isBot) {
        this.schedule(() => {
          const alive = this.alivePlayers();
          const tgt = alive.length ? alive[Math.floor(Math.random() * alive.length)].seat : -1;
          this.handleShoot(shooter, tgt);
        }, this.fastMode ? 15 : 500);
      } else {
        this.schedule(() => this.handleShoot(shooter, -1), STEP_MS);
      }
      return;
    }

    if (this.pendingAfterInterrupt === 'night') {
      this.day++;
      this.addLog('🌙 天黑请闭眼，第 ' + this.day + ' 夜开始');
      this.startOnlineNight();
    } else {
      this.startDaySpeech();
    }
  }

  handleBadgeTransfer(holder, targetSeat) {
    this.pendingBadgeFrom = null;
    const tgt = this.pBySeat(targetSeat);
    if (tgt && tgt.alive) {
      this.sheriffSeat = tgt.seat;
      this.addLog('🎖️ ' + this.pLabel(holder) + ' 将警徽移交给了 ' + this.pLabel(tgt));
    } else {
      this.sheriffSeat = null;
      this.addLog('🎖️ 警徽被撕毁流失');
    }
    this.processPendingTriggers();
  }

  handleShoot(shooter, targetSeat) {
    this.pendingShots.shift();
    const tgt = this.pBySeat(targetSeat);
    if (tgt && tgt.alive) {
      const extraDead = this.killPlayerWithCascades(tgt.seat, shooter.role === 'hunter' ? 'hunter' : 'wolf_king');
      this.addLog('🔫 ' + this.pLabel(shooter) + ' 临终开枪带走了 ' + this.pLabel(tgt) + '！');
      extraDead.forEach(ed => {
        if (ed.seat !== tgt.seat) {
          this.addLog('💔 ' + this.pLabel(ed.player) + ' 随之殉情出局');
        }
        if (ed.seat === this.sheriffSeat) this.pendingBadgeFrom = ed.seat;
        if (ed.player.role === 'hunter' || ed.player.role === 'wolf_king') {
          if (ed.seat !== shooter.seat) this.pendingShots.push({ seat: ed.seat, role: ed.player.role });
        }
      });
    } else {
      this.addLog('🔫 ' + this.pLabel(shooter) + ' 选择压枪不开');
    }
    this.processPendingTriggers();
  }

  killPlayerWithCascades(seat, cause) {
    const res = [];
    const queue = [{ seat, cause }];
    while (queue.length) {
      const item = queue.shift();
      const p = this.pBySeat(item.seat);
      if (!p || !p.alive) continue;
      p.alive = false;
      p.revealedDeadCause = item.cause;
      res.push({ seat: p.seat, cause: item.cause, player: p });
      if (p.role === 'wolf_beauty' && this.charmedSeat) {
        queue.push({ seat: this.charmedSeat, cause: 'beauty_link' });
      }
      if (this.lovers && this.lovers.includes(p.seat)) {
        const other = this.lovers.find(s => s !== p.seat);
        if (other !== undefined) queue.push({ seat: other, cause: 'lover_link' });
      }
    }
    return res;
  }

  // ==================== 警长竞选流程 ====================
  startSheriffSignup(pendingDawnDeaths) {
    this.pendingDawnDeathsAfterSheriff = pendingDawnDeaths;
    this.phase = 'sheriff_signup';
    this.sheriffCandidates = [];
    this.sheriffExited.clear();
    this.sheriffSigned.clear();
    this.addLog('🎖️ 进入第 1 天警长竞选，请选择是否上警！');
    this.broadcastAll();

    this.players.filter(p => p.isBot).forEach(bot => {
      this.schedule(() => {
        if (this.phase !== 'sheriff_signup') return;
        const join = bot.role === 'seer' || bot.role === 'psychic' || (this.isWolfCamp(bot) && Math.random() < 0.45);
        this.onAction(bot.player, { signupSheriff: join });
      }, this.fastMode ? 15 : 400);
    });

    this.schedule(() => {
      if (this.phase === 'sheriff_signup') this.finishSheriffSignup();
    }, SIGNUP_MS);
  }

  finishSheriffSignup() {
    this.clearTimers();
    if (!this.sheriffCandidates.length) {
      this.addLog('🎖️ 无人上警，警徽流失');
      this.queueDeathTriggers(this.pendingDawnDeathsAfterSheriff || [], 'day');
      return;
    }
    if (this.sheriffCandidates.length === 1) {
      this.sheriffSeat = this.sheriffCandidates[0];
      this.addLog('🎖️ ' + this.pLabel(this.pBySeat(this.sheriffSeat)) + ' 唯一上警，直接当选警长！');
      this.queueDeathTriggers(this.pendingDawnDeathsAfterSheriff || [], 'day');
      return;
    }
    this.phase = 'sheriff_speech';
    this.speechQueue = shuffle(this.sheriffCandidates.slice());
    this.speechIdx = 0;
    this.addLog('🎖️ 上警玩家：' + this.speechQueue.map(s => this.pBySeat(s).no + '号').join('、') + '，开始轮流竞选发言');
    this.advanceSpeechTurn();
  }

  startSheriffVote() {
    this.clearTimers();
    const remain = this.sheriffCandidates.filter(s => !this.sheriffExited.has(s));
    if (!remain.length) {
      this.addLog('🎖️ 所有候选人全部退水，警徽流失');
      this.queueDeathTriggers(this.pendingDawnDeathsAfterSheriff || [], 'day');
      return;
    }
    if (remain.length === 1) {
      this.sheriffSeat = remain[0];
      this.addLog('🎖️ 其余候选人退水，' + this.pLabel(this.pBySeat(this.sheriffSeat)) + ' 自动当选警长！');
      this.queueDeathTriggers(this.pendingDawnDeathsAfterSheriff || [], 'day');
      return;
    }
    this.phase = 'sheriff_vote';
    this.votes.clear();
    this.revoteCandidates = remain;
    this.addLog('🎖️ 进入警长投票（警下玩家投票给：' + remain.map(s => this.pBySeat(s).no + '号').join(' / ') + '）');
    this.broadcastAll();

    const voters = this.players.filter(p => !this.sheriffCandidates.includes(p.seat));
    if (!voters.length) {
      this.addLog('🎖️ 全部玩家均已上警，警下无人可投，警徽流失');
      this.queueDeathTriggers(this.pendingDawnDeathsAfterSheriff || [], 'day');
      return;
    }
    voters.filter(v => v.isBot).forEach(bot => {
      this.schedule(() => {
        if (this.phase !== 'sheriff_vote') return;
        const pick = remain[Math.floor(Math.random() * remain.length)];
        this.onAction(bot.player, { vote: pick });
      }, this.fastMode ? 15 : 400);
    });
    this.schedule(() => {
      if (this.phase === 'sheriff_vote') this.resolveSheriffVote();
    }, VOTE_MS);
  }

  resolveSheriffVote() {
    this.clearTimers();
    const counts = new Map();
    this.revoteCandidates.forEach(s => counts.set(s, 0));
    this.votes.forEach(tgt => {
      if (counts.has(tgt)) counts.set(tgt, counts.get(tgt) + 1);
    });
    const best = Math.max(0, ...counts.values());
    const top = this.revoteCandidates.filter(s => counts.get(s) === best);
    if (best > 0 && top.length === 1) {
      this.sheriffSeat = top[0];
      this.addLog('🎖️ ' + this.pLabel(this.pBySeat(this.sheriffSeat)) + ' 以 ' + best + ' 票当选首任警长（投票权重 1.5 票）！');
    } else {
      this.addLog('🎖️ 警长投票平票或全弃，警徽流失');
    }
    this.queueDeathTriggers(this.pendingDawnDeathsAfterSheriff || [], 'day');
  }

  // ==================== 白天发言 & 投票 ====================
  startDaySpeech() {
    this.clearTimers();
    this.phase = 'day_speech';
    this.speechQueue = this.alivePlayers().map(p => p.seat);
    this.speechIdx = 0;
    this.addLog('💬 进入第 ' + this.day + ' 天白天发言阶段');
    this.advanceSpeechTurn();
  }

  advanceSpeechTurn() {
    this.clearTimers();
    if (this.over) return;
    while (this.speechIdx < this.speechQueue.length) {
      const seat = this.speechQueue[this.speechIdx];
      const sp = this.pBySeat(seat);
      if (!sp || !sp.alive || (this.phase === 'sheriff_speech' && this.sheriffExited.has(seat))) {
        this.speechIdx++;
        continue;
      }
      this.broadcastAll();
      if (sp.isBot) {
        this.schedule(() => {
          if (this.phase !== 'day_speech' && this.phase !== 'sheriff_speech') return;
          if (this.speechQueue[this.speechIdx] !== sp.seat) return;
          this.chat.push({ at: Date.now(), no: sp.no, name: sp.name, text: this.botSpeechText(sp) });
          if (this.chat.length > 60) this.chat.shift();
          this.speechIdx++;
          this.advanceSpeechTurn();
        }, this.fastMode ? 15 : 700);
      } else {
        this.schedule(() => {
          if ((this.phase === 'day_speech' || this.phase === 'sheriff_speech') && this.speechQueue[this.speechIdx] === sp.seat) {
            this.speechIdx++;
            this.advanceSpeechTurn();
          }
        }, SPEECH_MS);
      }
      return;
    }
    if (this.phase === 'sheriff_speech') this.startSheriffVote();
    else this.startDayVote(null);
  }

  botSpeechText(sp) {
    if (sp.role === 'seer') return '我是真预言家，昨晚验人情况大家听我归票！';
    if (this.isWolfCamp(sp)) return '我是好人平民，今天先走逻辑出狼。';
    return '我是好人牌，跟着真预言家走，过了。';
  }

  startDayVote(candidates) {
    this.clearTimers();
    this.phase = 'day_vote';
    this.votes.clear();
    this.revoteCandidates = candidates ? candidates.slice() : this.alivePlayers().map(p => p.seat);
    const label = candidates ? '平票 PK 投票' : '白天放逐投票';
    this.addLog('🗳️ 进入' + label + '（候选：' + this.revoteCandidates.map(s => this.pBySeat(s).no + '号').join(' / ') + '）');
    this.broadcastAll();

    const voters = this.alivePlayers().filter(p => p.canVote && !(candidates && candidates.includes(p.seat)));
    if (!voters.length) {
      this.resolveDayVote();
      return;
    }
    voters.filter(v => v.isBot).forEach(bot => {
      this.schedule(() => {
        if (this.phase !== 'day_vote') return;
        const pool = this.revoteCandidates.filter(s => s !== bot.seat);
        const target = pool.length ? pool[Math.floor(Math.random() * pool.length)] : -1;
        this.onAction(bot.player, { vote: target });
      }, this.fastMode ? 15 : 450);
    });
    this.schedule(() => {
      if (this.phase === 'day_vote') this.resolveDayVote();
    }, VOTE_MS);
  }

  resolveDayVote() {
    this.clearTimers();
    const counts = new Map();
    this.revoteCandidates.forEach(s => counts.set(s, 0));
    this.votes.forEach((tgt, voterSeat) => {
      if (!counts.has(tgt)) return;
      const weight = voterSeat === this.sheriffSeat ? 1.5 : 1;
      counts.set(tgt, counts.get(tgt) + weight);
    });
    const best = Math.max(0, ...counts.values());
    const top = this.revoteCandidates.filter(s => counts.get(s) === best);
    if (best <= 0) {
      this.addLog('🗳️ 全部弃票，今天无人出局');
      this.enterNextNight();
      return;
    }
    if (top.length > 1) {
      if (this.revoteCandidates.length === this.alivePlayers().length) {
        this.addLog('🗳️ 平票（' + top.map(s => this.pBySeat(s).no + '号').join('、') + '），进入平票 PK 复投！');
        this.startDayVote(top);
        return;
      }
      this.addLog('🗳️ 复投仍平票，今天无人放逐（平安日）');
      this.enterNextNight();
      return;
    }

    const exiled = this.pBySeat(top[0]);
    if (exiled.role === 'idiot' && !exiled.idiotRevealed) {
      exiled.idiotRevealed = true;
      exiled.canVote = false;
      this.addLog('🤡 ' + this.pLabel(exiled) + ' 被放逐时翻牌亮出【白痴】身份免于出局，失去后续投票权！');
      this.enterNextNight();
      return;
    }

    const deadList = this.killPlayerWithCascades(exiled.seat, 'vote');
    this.lastDayExiledInfo = {
      seat: exiled.seat,
      no: exiled.no,
      name: exiled.name,
      campLabel: this.isWolfCamp(exiled) ? '🐺 狼人阵营' : '😇 好人阵营',
    };
    this.addLog('🗳️ ' + this.pLabel(exiled) + ' 被投票放逐出局！');
    deadList.forEach(d => {
      if (d.seat !== exiled.seat) this.addLog('💔 ' + this.pLabel(d.player) + ' 殉情出局！');
    });
    if (this.checkVictory()) return;
    this.queueDeathTriggers(deadList, 'night');
  }

  enterNextNight() {
    if (this.checkVictory()) return;
    this.day++;
    this.addLog('🌙 天黑请闭眼，第 ' + this.day + ' 夜开始');
    this.startOnlineNight();
  }

  // ==================== 胜负判定 ====================
  checkVictory() {
    if (this.over) return true;
    const alive = this.alivePlayers();
    // 1. 人狼恋第三方情侣胜：仅剩两名情侣且分属狼人与好人（或场上仅剩情侣）
    if (this.lovers) {
      const l1 = this.pBySeat(this.lovers[0]);
      const l2 = this.pBySeat(this.lovers[1]);
      if (l1 && l2 && l1.alive && l2.alive && this.isWolfCamp(l1) !== this.isWolfCamp(l2)) {
        if (alive.length <= 2) {
          this.finishGame('lovers', [l1.seat, l2.seat], '💘 第三方人狼情侣消灭其余所有玩家，情侣阵营获胜！');
          return true;
        }
      }
    }

    const aliveWolves = alive.filter(p => this.isWolfCamp(p));
    const aliveGods = alive.filter(p => ROLES[p.role].camp === 'god');
    const aliveVillagers = alive.filter(p => ROLES[p.role].camp === 'villager');
    const aliveGood = alive.filter(p => !this.isWolfCamp(p));

    if (aliveWolves.length === 0) {
      const winners = this.players.filter(p => !this.isWolfCamp(p)).map(p => p.seat);
      this.finishGame('good', winners, '☀️ 所有狼人已全部出局，好人阵营获胜！');
      return true;
    }

    if (this.winRule === 'city') {
      if (aliveGood.length === 0) {
        const winners = this.players.filter(p => this.isWolfCamp(p)).map(p => p.seat);
        this.finishGame('wolf', winners, '🐺 好人已全部出局（屠城），狼人阵营获胜！');
        return true;
      }
    } else {
      if (aliveGods.length === 0 || aliveVillagers.length === 0) {
        const reason = aliveGods.length === 0 ? '所有神职已出局（屠神）' : '所有平民已出局（屠民）';
        const winners = this.players.filter(p => this.isWolfCamp(p)).map(p => p.seat);
        this.finishGame('wolf', winners, '🐺 ' + reason + '，狼人阵营获胜！');
        return true;
      }
    }
    return false;
  }

  finishGame(winnerCamp, winnerSeats, msg) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    this.addLog('🏆 ' + msg);
    this.broadcastAll();
    const reveal = this.players.map(p => p.no + '号 ' + p.name + '【' + ROLES[p.role].name + '】').join(' · ');
    this.ctx.finishRound({
      t: 'Gover',
      game: 'werewolf',
      winnerCamp,
      winners: winnerSeats,
      msg: msg + '\n身份揭晓：' + reveal,
    }, winnerSeats);
    this.ctx.endGame();
  }

  // ==================== 机器人夜操作 AI ====================
  botDoNightStep(stepId, bots) {
    if (this.over || this.phase !== 'night') return;
    const alive = this.alivePlayers();
    for (const bot of bots) {
      const nonSelf = alive.filter(p => p.seat !== bot.seat);
      const nonWolves = alive.filter(p => !this.isWolfCamp(p));
      if (stepId === 'magician' && nonSelf.length >= 2) {
        this.onAction(bot.player, { nightAction: { stepId, targets: [nonSelf[0].seat, nonSelf[1].seat] } });
      } else if (stepId === 'cupid' && alive.length >= 2) {
        this.onAction(bot.player, { nightAction: { stepId, targets: [alive[0].seat, alive[1].seat] } });
      } else if (stepId === 'guard') {
        const pool = alive.filter(p => p.seat !== this.lastGuardTarget);
        const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)].seat : null;
        this.onAction(bot.player, { nightAction: { stepId, target: pick } });
      } else if (stepId === 'dreamer') {
        const pool = nonSelf.filter(p => p.seat !== this.lastDreamTarget);
        const pick = pool.length ? pool[0].seat : alive[0].seat;
        this.onAction(bot.player, { nightAction: { stepId, target: pick } });
      } else if (stepId === 'alchemist_fog') {
        if (alive.length >= 3) {
          const picked = alive.slice(0, 3).map(p => p.seat);
          this.onAction(bot.player, { nightAction: { stepId, targets: picked } });
        } else {
          this.onAction(bot.player, { nightAction: { stepId, skip: true } });
        }
      } else if (stepId === 'mech_wolf' && nonSelf.length) {
        this.onAction(bot.player, { nightAction: { stepId, target: nonSelf[0].seat } });
      } else if (stepId === 'miracle' && nonSelf.length) {
        this.onAction(bot.player, { nightAction: { stepId, target: nonSelf[0].seat, skill: 'seer' } });
      } else if (stepId === 'wolves') {
        const fog = this.nightActions.alchemistFogSeats;
        let pool = fog
          ? alive.filter(p => fog.includes(p.seat) && p.role !== 'evil_knight')
          : nonWolves;
        if (fog && !pool.length) pool = alive.filter(p => fog.includes(p.seat));
        const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)].seat : -1;
        this.onAction(bot.player, { nightAction: { stepId, target: pick } });
      } else if (stepId === 'wolf_crow' && nonWolves.length) {
        this.onAction(bot.player, { nightAction: { stepId, target: nonWolves[0].seat } });
      } else if (stepId === 'gargoyle') {
        const pool = nonSelf.filter(p => p.seat !== this.lastGargoyleTarget);
        const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)].seat : null;
        this.onAction(bot.player, { nightAction: { stepId, target: pick } });
      } else if (stepId === 'wolf_witch') {
        const pool = nonWolves.length ? nonWolves : nonSelf;
        const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)].seat : null;
        this.onAction(bot.player, { nightAction: { stepId, target: pick } });
      } else if (stepId === 'wolf_beauty' && nonWolves.length) {
        this.onAction(bot.player, { nightAction: { stepId, target: nonWolves[0].seat } });
      } else if (stepId === 'witch') {
        if (this.day === 1 && bot.hasAntidote && this.nightActions.wolfTarget > 0) {
          this.onAction(bot.player, { nightAction: { stepId, save: true } });
        } else {
          this.onAction(bot.player, { nightAction: { stepId, skip: true } });
        }
      } else if (stepId === 'alchemist') {
        if (this.day === 1 && bot.hasAlchemistSave && this.nightActions.wolfTarget > 0) {
          this.onAction(bot.player, { nightAction: { stepId, save: true } });
        } else {
          this.onAction(bot.player, { nightAction: { stepId, skip: true } });
        }
      } else if (stepId === 'seer' || stepId === 'psychic' || stepId === 'pure_white') {
        const pick = nonSelf.length ? nonSelf[Math.floor(Math.random() * nonSelf.length)].seat : null;
        this.onAction(bot.player, { nightAction: { stepId, target: pick } });
      } else {
        this.onAction(bot.player, { nightAction: { stepId, skip: true } });
      }
    }
  }

  // ==================== 消息分发（网杀动作 + 面杀玩家动作 + 面杀法官控制台） ====================
  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;

    // 1) 面杀模式：房主法官专用操作
    if (this.mode === 'face' && rawPlayer.seat === this.judgeSeat) {
      this.handleFaceJudgeAction(data);
      return;
    }

    const p = this.pBySeat(rawPlayer.seat);
    if (!p) return;

    // 2) 面杀模式：普通玩家仅可提交夜行动供法官查看提醒
    if (this.mode === 'face') {
      if (this.phase === 'night' && data.nightAction) {
        this.handleFacePlayerNightAction(p, data.nightAction);
      }
      return;
    }

    // 3) 网杀模式：聊天消息
    if (typeof data.chat === 'string') {
      const txt = data.chat.trim().slice(0, 120);
      if (!txt) return;
      if (data.wolfOnly) {
        if (!p.alive || !this.isWolfCamp(p)) return;
        this.chat.push({ at: Date.now(), no: p.no, name: p.name, text: txt, wolfOnly: true });
      } else {
        if (!p.alive) return;
        const canSpeak = this.phase === 'day_vote' ||
          ((this.phase === 'day_speech' || this.phase === 'sheriff_speech') && this.speechQueue[this.speechIdx] === p.seat);
        if (!canSpeak) return;
        this.chat.push({ at: Date.now(), no: p.no, name: p.name, text: txt, wolfOnly: false });
      }
      if (this.chat.length > 60) this.chat.shift();
      this.broadcastAll();
      return;
    }

    // 4) 网杀模式：夜技能
    if (this.phase === 'night' && data.nightAction) {
      this.handleOnlineNightAction(p, data.nightAction);
      return;
    }

    // 5) 网杀模式：警长流程
    if (this.phase === 'sheriff_signup' && typeof data.signupSheriff === 'boolean') {
      if (this.sheriffSigned.has(p.seat)) return;
      this.sheriffSigned.add(p.seat);
      if (data.signupSheriff && !this.sheriffCandidates.includes(p.seat)) {
        this.sheriffCandidates.push(p.seat);
      }
      if (this.sheriffSigned.size >= this.players.length) {
        this.finishSheriffSignup();
      } else {
        this.broadcastAll();
      }
      return;
    }
    if (this.phase === 'sheriff_speech' && data.dropSheriff) {
      if (this.sheriffCandidates.includes(p.seat) && !this.sheriffExited.has(p.seat)) {
        this.sheriffExited.add(p.seat);
        this.addLog('🏳️ ' + this.pLabel(p) + ' 退水放弃竞选警长');
        if (this.speechQueue[this.speechIdx] === p.seat) {
          this.speechIdx++;
          this.advanceSpeechTurn();
        } else {
          this.broadcastAll();
        }
      }
      return;
    }
    if ((this.phase === 'sheriff_speech' || this.phase === 'day_speech') && data.endSpeech) {
      if (this.speechQueue[this.speechIdx] === p.seat) {
        this.speechIdx++;
        this.advanceSpeechTurn();
      }
      return;
    }

    // 6) 网杀模式：白天狼人自爆 / 白狼王带人自爆 / 骑士决斗
    if ((this.phase === 'sheriff_speech' || this.phase === 'day_speech') && p.alive) {
      if (data.boom && this.canWolfBoom(p)) {
        const extra = [];
        if (p.role === 'white_wolf' && data.targetSeat !== undefined) {
          const tgt = this.pBySeat(data.targetSeat);
          if (tgt && tgt.alive && tgt.seat !== p.seat) {
            extra.push(tgt);
            this.killPlayerWithCascades(tgt.seat, 'white_wolf');
            this.addLog('💥 白狼王 ' + this.pLabel(p) + ' 自爆并带走了 ' + this.pLabel(tgt) + '！直接进入黑夜');
          }
        }
        if (!extra.length) {
          this.addLog('💣 ' + this.pLabel(p) + ' 自爆亮出狼人身份！跳过本日直接进入黑夜');
        }
        const deadSelf = this.killPlayerWithCascades(p.seat, 'boom');
        if (this.sheriffSeat === p.seat) this.sheriffSeat = null;
        if (this.phase === 'sheriff_speech') this.sheriffSeat = null;
        if (this.checkVictory()) return;
        this.enterNextNight();
        return;
      }

      if (data.duel && p.role === 'knight' && !p.knightUsed) {
        const tgt = this.pBySeat(data.targetSeat);
        if (!tgt || !tgt.alive || tgt.seat === p.seat) return;
        p.knightUsed = true;
        if (this.isWolfCamp(tgt)) {
          const dead = this.killPlayerWithCascades(tgt.seat, 'duel');
          this.addLog('⚔️ 骑士 ' + this.pLabel(p) + ' 决斗 ' + this.pLabel(tgt) + '，查杀成功！狼人倒牌直接入夜');
          if (this.checkVictory()) return;
          if (tgt.seat === this.sheriffSeat) {
            this.queueDeathTriggers(dead, 'night');
          } else {
            this.enterNextNight();
          }
        } else {
          this.killPlayerWithCascades(p.seat, 'duel_fail');
          this.addLog('⚔️ 骑士 ' + this.pLabel(p) + ' 决斗 ' + this.pLabel(tgt) + '，对方是好人！骑士以死谢罪');
          if (this.checkVictory()) return;
          if (this.speechQueue[this.speechIdx] === p.seat) {
            this.speechIdx++;
            this.advanceSpeechTurn();
          } else {
            this.broadcastAll();
          }
        }
        return;
      }
    }

    // 7) 投票（警长投票 / 白天放逐）
    if ((this.phase === 'sheriff_vote' || this.phase === 'day_vote') && data.vote !== undefined) {
      if (this.phase === 'sheriff_vote') {
        if (this.sheriffCandidates.includes(p.seat)) return;
        this.votes.set(p.seat, data.vote);
        const totalVoters = this.players.filter(x => !this.sheriffCandidates.includes(x.seat)).length;
        if (this.votes.size >= totalVoters) this.resolveSheriffVote();
        else this.broadcastAll();
      } else {
        if (!p.alive || !p.canVote) return;
        if (this.revoteCandidates.length < this.alivePlayers().length && this.revoteCandidates.includes(p.seat)) return;
        this.votes.set(p.seat, data.vote);
        const expected = this.alivePlayers().filter(x => x.canVote &&
          !(this.revoteCandidates.length < this.alivePlayers().length && this.revoteCandidates.includes(x.seat))).length;
        if (this.votes.size >= expected) this.resolveDayVote();
        else this.broadcastAll();
      }
      return;
    }

    // 8) 猎人/狼王开枪 与 警徽移交
    if (this.phase === 'shoot' && this.pendingShots.length && this.pendingShots[0].seat === p.seat) {
      this.handleShoot(p, data.shootTarget);
      return;
    }
    if (this.phase === 'badge' && this.pendingBadgeFrom === p.seat) {
      this.handleBadgeTransfer(p, data.badgeTarget);
    }
  }

  handleOnlineNightAction(p, act) {
    const step = this.nightSteps[this.nightIdx];
    if (!step || step.id !== act.stepId) return;
    if (!this.stepActors(step.id).some(a => a.seat === p.seat)) return;

    const na = this.nightActions;
    if (step.id === 'magician') {
      if (Array.isArray(act.targets) && act.targets.length === 2 && act.targets[0] !== act.targets[1]) {
        const pair = [act.targets[0], act.targets[1]].sort((a, b) => a - b);
        if (this.lastMagicPair && pair[0] === this.lastMagicPair[0] && pair[1] === this.lastMagicPair[1]) {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '魔术师不能连续两晚交换完全相同的两人' });
          return;
        }
        na.magicianPair = pair;
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'cupid') {
      if (Array.isArray(act.targets) && act.targets.length === 2 && act.targets[0] !== act.targets[1]) {
        na.cupidPair = [act.targets[0], act.targets[1]];
        this.lovers = na.cupidPair.slice();
        this.lovers.forEach(s => {
          const lp = this.pBySeat(s);
          const other = this.pBySeat(this.lovers.find(o => o !== s));
          if (lp && other && !lp.isBot) {
            this.ctx.sendTo(lp.player, { t: 'notice', msg: '💘 你与 ' + this.pLabel(other) + ' 被丘比特连为情侣！' });
          }
        });
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'guard') {
      if (this.hasSeat(act.target) && act.target === this.lastGuardTarget) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '守卫不能连续两晚守护同一名玩家' });
        return;
      }
      na.guardTarget = this.hasSeat(act.target) ? act.target : null;
      this.advanceOnlineNightStep();
    } else if (step.id === 'dreamer') {
      if (!this.hasSeat(act.target) || act.target === p.seat) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '摄梦人每晚必须选择 1 名其他玩家催眠' });
        return;
      }
      na.dreamTarget = act.target;
      this.advanceOnlineNightStep();
    } else if (step.id === 'alchemist_fog') {
      if (Array.isArray(act.targets) && act.targets.length === 3 && p.hasAlchemistFog) {
        const uniq = Array.from(new Set(act.targets));
        const valid = uniq.length === 3 && uniq.every(s => {
          const tp = this.pBySeat(s);
          return tp && tp.alive;
        });
        if (!valid) {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '未明之雾必须选择 3 名不同的存活玩家' });
          return;
        }
        p.hasAlchemistFog = false;
        na.alchemistFogSeats = uniq;
        this.addLog('⚗️ 炼金魔女发动【未明之雾】笼罩了 3 名玩家', false);
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'mech_wolf') {
      na.mechTarget = this.hasSeat(act.target) ? act.target : null;
      this.advanceOnlineNightStep();
    } else if (step.id === 'miracle') {
      na.miracleTarget = this.hasSeat(act.target) ? act.target : null;
      na.miracleSkill = ['seer', 'witch_poison', 'guard'].includes(act.skill) ? act.skill : 'seer';
      this.advanceOnlineNightStep();
    } else if (step.id === 'gargoyle') {
      if (this.hasSeat(act.target)) {
        if (act.target === this.lastGargoyleTarget) {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '石像鬼不能连续两晚查验同一名玩家' });
          return;
        }
        const tgt = this.pBySeat(this.mapNightTarget(act.target));
        if (tgt) {
          na.gargoyleTarget = act.target;
          na.gargoyleResult = this.pLabel(this.pBySeat(act.target)) + ' 身份是【' + ROLES[tgt.role].name + '】';
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'notice', msg: '🗿 石像鬼查验：' + na.gargoyleResult });
        }
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'wolves') {
      const targetSeat = act.target !== undefined ? act.target : -1;
      if (na.alchemistFogSeats && na.alchemistFogSeats.some(s => this.pBySeat(s) && this.pBySeat(s).alive)) {
        if (!na.alchemistFogSeats.includes(targetSeat)) {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '今晚受【未明之雾】影响，狼队只能从迷雾中的 3 名玩家选择袭击目标' });
          return;
        }
      }
      if (p.role === 'evil_knight' && targetSeat === p.seat) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '恶灵骑士不可自刀' });
        return;
      }
      if (this.hasSeat(targetSeat)) {
        const tp = this.pBySeat(targetSeat);
        if (tp && tp.role === 'evil_knight') {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '狼队不可袭击恶灵骑士' });
          return;
        }
      }
      this.wolfVotes.set(p.seat, targetSeat);
      const pack = this.stepActors('wolves');
      if (this.wolfVotes.size >= pack.length) {
        // 多数投票决定刀口
        const tally = new Map();
        this.wolfVotes.forEach(t => tally.set(t, (tally.get(t) || 0) + 1));
        let chosen = -1, maxV = -1;
        tally.forEach((v, k) => { if (v > maxV) { maxV = v; chosen = k; } });
        na.wolfTarget = chosen;
        this.advanceOnlineNightStep();
      } else {
        this.broadcastAll();
      }
    } else if (step.id === 'wolf_crow') {
      if (this.hasSeat(act.target) && !p.crowSlashUsed) {
        p.crowSlashUsed = true;
        na.crowTarget = act.target;
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'wolf_beauty') {
      na.beautyTarget = this.hasSeat(act.target) ? act.target : null;
      this.advanceOnlineNightStep();
    } else if (step.id === 'wolf_witch') {
      if (this.hasSeat(act.target)) {
        const tgt = this.pBySeat(this.mapNightTarget(act.target));
        if (tgt) {
          na.wolfWitchTarget = act.target;
          na.wolfWitchResult = this.pLabel(this.pBySeat(act.target)) + ' 身份是【' + ROLES[tgt.role].name + '】';
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'notice', msg: '🦇 狼巫查验：' + na.wolfWitchResult + (this.day >= 2 && tgt.role === 'pure_white' ? '（纯白之女天亮将出局）' : '') });
        }
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'pure_white') {
      if (this.hasSeat(act.target)) {
        const tgt = this.pBySeat(this.mapNightTarget(act.target));
        if (tgt) {
          na.pureWhiteTarget = act.target;
          na.pureWhiteResult = this.pLabel(this.pBySeat(act.target)) + ' 身份是【' + ROLES[tgt.role].name + '】';
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'notice', msg: '🕊️ 纯白查验：' + na.pureWhiteResult + (this.day >= 2 && this.isWolfCamp(tgt) ? '（狼人将在天亮时受裁决出局）' : '') });
        }
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'witch') {
      if (act.save && p.hasAntidote && this.hasSeat(na.wolfTarget)) {
        if (this.day > 1 && na.wolfTarget === p.seat) {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '女巫只有首夜可以自救' });
          return;
        }
        p.hasAntidote = false;
        na.witchSave = true;
      } else if (this.hasSeat(act.poison) && p.hasPoison) {
        p.hasPoison = false;
        na.witchPoison = act.poison;
        na.witchActorSeat = p.seat;
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'alchemist') {
      if (act.save && p.hasAlchemistSave && this.hasSeat(na.wolfTarget)) {
        if (this.day > 1 && na.wolfTarget === p.seat) {
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '炼金魔女只有首夜可以自救' });
          return;
        }
        p.hasAlchemistSave = false;
        na.witchSave = true;
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'seer') {
      if (this.hasSeat(act.target)) {
        const mapped = this.mapNightTarget(act.target);
        const tgt = this.pBySeat(mapped);
        if (tgt) {
          const looksWolf = this.isWolfCamp(tgt) && tgt.role !== 'mech_wolf';
          na.seerTarget = act.target;
          na.seerActorSeat = p.seat;
          na.seerResult = this.pLabel(this.pBySeat(act.target)) + ' 是【' + (looksWolf ? '🐺 狼人' : '😇 好人') + '】';
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'notice', msg: '🔮 查验结果：' + na.seerResult });
        }
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'psychic') {
      if (this.hasSeat(act.target)) {
        const mapped = this.mapNightTarget(act.target);
        const tgt = this.pBySeat(mapped);
        if (tgt) {
          na.psychicTarget = act.target;
          na.psychicResult = this.pLabel(this.pBySeat(act.target)) + ' 身份是【' + ROLES[tgt.role].name + '】';
          if (!p.isBot) this.ctx.sendTo(p.player, { t: 'notice', msg: '👁️ 通灵结果：' + na.psychicResult });
        }
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'gravedigger') {
      if (this.lastDayExiledInfo && !p.isBot) {
        this.ctx.sendTo(p.player, {
          t: 'notice',
          msg: '⚰️ 守墓验尸：昨天放逐的 ' + this.lastDayExiledInfo.no + '号 是【' + this.lastDayExiledInfo.campLabel + '】',
        });
      }
      this.advanceOnlineNightStep();
    } else if (step.id === 'miracle_gift') {
      if (p.miracleGift === 'seer' && act.target) {
        const tgt = this.pBySeat(this.mapNightTarget(act.target));
        if (tgt && !p.isBot) {
          const looksWolf = this.isWolfCamp(tgt) && tgt.role !== 'mech_wolf';
          this.ctx.sendTo(p.player, { t: 'notice', msg: '✨ 幸运查验：' + this.pLabel(tgt) + ' 是【' + (looksWolf ? '🐺 狼人' : '😇 好人') + '】' });
        }
      } else if (p.miracleGift === 'witch_poison' && act.target) {
        na.witchPoison = act.target;
      } else if (p.miracleGift === 'guard' && act.target) {
        na.guardTarget = act.target;
      }
      p.miracleGift = null;
      this.advanceOnlineNightStep();
    }
  }

  // ==================== 面杀玩家夜操作（仅上报给法官，由法官确认执行） ====================
  handleFacePlayerNightAction(p, act) {
    const labelOf = s => {
      const tp = this.pBySeat(s);
      return tp ? this.pLabel(tp) : '空';
    };
    if (act.stepId === 'wolves' && this.isPackWolf(p)) {
      const msg = act.target > 0 ? '决定袭击 ' + labelOf(act.target) : '决定空刀';
      this.recordFaceSubmission(p, 'wolves', msg, { wolfTarget: act.target });
    } else if (act.stepId === 'witch' && p.role === 'witch') {
      const msg = act.save ? '使用【解药】救人' : act.poison ? '使用【毒药】毒 ' + labelOf(act.poison) : '本晚不使用药水';
      this.recordFaceSubmission(p, 'witch', msg, { witchSave: Boolean(act.save), witchPoison: act.poison || null });
    } else if (act.stepId === 'seer' && p.role === 'seer' && act.target) {
      const tgt = this.pBySeat(act.target);
      const resText = tgt ? ((this.isWolfCamp(tgt) && tgt.role !== 'mech_wolf') ? '狼人🐺' : '好人😇') : '';
      this.recordFaceSubmission(p, 'seer', '查验 ' + labelOf(act.target) + '（系统判：' + resText + '）', { seerTarget: act.target });
    } else if (act.stepId === 'psychic' && p.role === 'psychic' && act.target) {
      const tgt = this.pBySeat(act.target);
      this.recordFaceSubmission(p, 'psychic', '通灵验 ' + labelOf(act.target) + '（身份：' + (tgt ? ROLES[tgt.role].name : '') + '）', { psychicTarget: act.target });
    } else if (act.stepId === 'guard' && p.role === 'guard') {
      this.recordFaceSubmission(p, 'guard', act.target ? '守护 ' + labelOf(act.target) : '空守', { guardTarget: act.target || null });
    } else if (act.stepId === 'dreamer' && p.role === 'dreamer' && act.target) {
      this.recordFaceSubmission(p, 'dreamer', '催眠 ' + labelOf(act.target), { dreamTarget: act.target });
    } else if (act.stepId === 'wolf_beauty' && p.role === 'wolf_beauty' && act.target) {
      this.recordFaceSubmission(p, 'wolf_beauty', '魅惑 ' + labelOf(act.target), { beautyTarget: act.target });
    } else if (act.stepId === 'magician' && p.role === 'magician' && Array.isArray(act.targets) && act.targets.length === 2) {
      this.recordFaceSubmission(p, 'magician', '互换 ' + labelOf(act.targets[0]) + ' ⇄ ' + labelOf(act.targets[1]), { magicianPair: act.targets });
    } else if (act.stepId === 'cupid' && p.role === 'cupid' && Array.isArray(act.targets) && act.targets.length === 2) {
      this.recordFaceSubmission(p, 'cupid', '连结情侣 ' + labelOf(act.targets[0]) + ' ♥ ' + labelOf(act.targets[1]), { cupidPair: act.targets });
    } else if (act.stepId === 'mech_wolf' && p.role === 'mech_wolf' && act.target) {
      this.recordFaceSubmission(p, 'mech_wolf', '学习 ' + labelOf(act.target), { mechTarget: act.target });
    } else if (act.stepId === 'miracle' && p.role === 'miracle' && act.target) {
      this.recordFaceSubmission(p, 'miracle', '交易技能给 ' + labelOf(act.target), { miracleTarget: act.target, miracleSkill: act.skill || 'seer' });
    } else if (act.stepId === 'alchemist_fog' && p.role === 'alchemist' && Array.isArray(act.targets) && act.targets.length === 3) {
      this.recordFaceSubmission(p, 'alchemist_fog', '释放未明之雾：' + act.targets.map(labelOf).join('、'), { alchemistFogSeats: act.targets });
    } else if (act.stepId === 'alchemist' && p.role === 'alchemist') {
      this.recordFaceSubmission(p, 'alchemist', act.save ? '使用【法老之蛇】解药救人' : '本晚不使用法老之蛇', { alchemistSave: Boolean(act.save) });
    } else if (act.stepId === 'wolf_crow' && p.role === 'wolf_crow') {
      this.recordFaceSubmission(p, 'wolf_crow', act.target > 0 ? '发动【鸦爪绝杀】袭击 ' + labelOf(act.target) : '保留绝杀未使用', { crowTarget: act.target || -1 });
    } else if (act.stepId === 'gargoyle' && p.role === 'gargoyle' && act.target) {
      const tgt = this.pBySeat(act.target);
      this.recordFaceSubmission(p, 'gargoyle', '查验 ' + labelOf(act.target) + '（身份：' + (tgt ? ROLES[tgt.role].name : '') + '）', { gargoyleTarget: act.target });
    } else if (act.stepId === 'wolf_witch' && p.role === 'wolf_witch' && act.target) {
      const tgt = this.pBySeat(act.target);
      this.recordFaceSubmission(p, 'wolf_witch', '狼巫查验 ' + labelOf(act.target) + '（身份：' + (tgt ? ROLES[tgt.role].name : '') + '）', { wolfWitchTarget: act.target });
    } else if (act.stepId === 'pure_white' && p.role === 'pure_white' && act.target) {
      const tgt = this.pBySeat(act.target);
      this.recordFaceSubmission(p, 'pure_white', '纯白查验 ' + labelOf(act.target) + '（身份：' + (tgt ? ROLES[tgt.role].name : '') + '）', { pureWhiteTarget: act.target });
    }
  }

  // ==================== 面杀法官上帝操作 ====================
  handleFaceJudgeAction(data) {
    if (data.faceApply && typeof data.faceApply === 'object') {
      // 法官手动代点/采纳某个夜晚步骤操作
      const pl = data.faceApply;
      const na = this.nightActions;
      if (pl.wolfTarget !== undefined) na.wolfTarget = pl.wolfTarget;
      if (pl.guardTarget !== undefined) na.guardTarget = pl.guardTarget;
      if (pl.dreamTarget !== undefined) na.dreamTarget = pl.dreamTarget;
      if (pl.beautyTarget !== undefined) na.beautyTarget = pl.beautyTarget;
      if (pl.magicianPair !== undefined) na.magicianPair = pl.magicianPair;
      if (pl.cupidPair !== undefined) {
        na.cupidPair = pl.cupidPair;
        this.lovers = pl.cupidPair;
      }
      if (pl.mechTarget !== undefined) na.mechTarget = pl.mechTarget;
      if (pl.miracleTarget !== undefined) {
        na.miracleTarget = pl.miracleTarget;
        na.miracleSkill = pl.miracleSkill || 'seer';
      }
      if (pl.witchSave !== undefined) {
        const w = this.players.find(p => p.role === 'witch');
        if (pl.witchSave && w && w.hasAntidote) {
          w.hasAntidote = false;
          na.witchSave = true;
        } else if (!pl.witchSave && na.witchSave && w) {
          w.hasAntidote = true;
          na.witchSave = false;
        }
      }
      if (pl.witchPoison !== undefined) {
        const w = this.players.find(p => p.role === 'witch');
        if (pl.witchPoison && w && w.hasPoison) {
          w.hasPoison = false;
          na.witchPoison = pl.witchPoison;
        } else if (!pl.witchPoison) {
          if (na.witchPoison && w) w.hasPoison = true;
          na.witchPoison = null;
        }
      }
      if (pl.seerTarget !== undefined) {
        na.seerTarget = pl.seerTarget;
        const tgt = this.pBySeat(this.mapNightTarget(pl.seerTarget));
        if (tgt) {
          const looksWolf = this.isWolfCamp(tgt) && tgt.role !== 'mech_wolf';
          na.seerResult = this.pLabel(this.pBySeat(pl.seerTarget)) + ' 是【' + (looksWolf ? '🐺 狼人' : '😇 好人') + '】';
        }
      }
      if (pl.psychicTarget !== undefined) {
        na.psychicTarget = pl.psychicTarget;
        const tgt = this.pBySeat(this.mapNightTarget(pl.psychicTarget));
        if (tgt) na.psychicResult = this.pLabel(this.pBySeat(pl.psychicTarget)) + ' 身份是【' + ROLES[tgt.role].name + '】';
      }
      if (pl.alchemistFogSeats !== undefined) {
        const alc = this.players.find(p => p.role === 'alchemist');
        if (alc && Array.isArray(pl.alchemistFogSeats) && pl.alchemistFogSeats.length === 3) {
          alc.hasAlchemistFog = false;
          na.alchemistFogSeats = pl.alchemistFogSeats;
        } else if (!pl.alchemistFogSeats) {
          na.alchemistFogSeats = null;
        }
      }
      if (pl.alchemistSave !== undefined) {
        const alc = this.players.find(p => p.role === 'alchemist');
        if (pl.alchemistSave && alc && alc.hasAlchemistSave) {
          alc.hasAlchemistSave = false;
          na.witchSave = true;
        } else if (!pl.alchemistSave && na.witchSave && alc) {
          alc.hasAlchemistSave = true;
          na.witchSave = false;
        }
      }
      if (pl.crowTarget !== undefined) {
        const crow = this.players.find(p => p.role === 'wolf_crow');
        if (pl.crowTarget && pl.crowTarget > 0 && crow) {
          crow.crowSlashUsed = true;
          na.crowTarget = pl.crowTarget;
        } else {
          na.crowTarget = null;
        }
      }
      if (pl.gargoyleTarget !== undefined) {
        na.gargoyleTarget = pl.gargoyleTarget;
        const tgt = this.pBySeat(this.mapNightTarget(pl.gargoyleTarget));
        if (tgt) na.gargoyleResult = this.pLabel(this.pBySeat(pl.gargoyleTarget)) + ' 身份是【' + ROLES[tgt.role].name + '】';
      }
      if (pl.wolfWitchTarget !== undefined) {
        na.wolfWitchTarget = pl.wolfWitchTarget;
        const tgt = this.pBySeat(this.mapNightTarget(pl.wolfWitchTarget));
        if (tgt) na.wolfWitchResult = this.pLabel(this.pBySeat(pl.wolfWitchTarget)) + ' 身份是【' + ROLES[tgt.role].name + '】';
      }
      if (pl.pureWhiteTarget !== undefined) {
        na.pureWhiteTarget = pl.pureWhiteTarget;
        const tgt = this.pBySeat(this.mapNightTarget(pl.pureWhiteTarget));
        if (tgt) na.pureWhiteResult = this.pLabel(this.pBySeat(pl.pureWhiteTarget)) + ' 身份是【' + ROLES[tgt.role].name + '】';
      }
      this.broadcastAll();
      return;
    }

    if (data.faceStepNav === 'next' && this.phase === 'night') {
      if (this.faceStepIdx + 1 < this.nightSteps.length) {
        this.faceStepIdx++;
        this.broadcastAll();
      } else {
        this.faceResolveDawn();
      }
      return;
    }
    if (data.faceStepNav === 'prev' && this.phase === 'night') {
      this.faceStepIdx = Math.max(0, this.faceStepIdx - 1);
      this.broadcastAll();
      return;
    }
    if (data.faceResolveDawn && this.phase === 'night') {
      this.faceResolveDawn();
      return;
    }
    if (data.faceNextNight && this.phase === 'day_speech') {
      this.day++;
      this.startFaceNight();
      return;
    }
    if (data.faceExile !== undefined) {
      const tgt = this.pBySeat(data.faceExile);
      if (!tgt || !tgt.alive) return;
      if (tgt.role === 'idiot' && !tgt.idiotRevealed) {
        tgt.idiotRevealed = true;
        tgt.canVote = false;
        this.addLog('🤡 法官记录：' + this.pLabel(tgt) + ' 被放逐翻牌【白痴】免死（失去投票权）');
      } else {
        const dead = this.killPlayerWithCascades(tgt.seat, data.cause || 'vote');
        if (!data.cause || data.cause === 'vote') {
          this.lastDayExiledInfo = {
            seat: tgt.seat,
            no: tgt.no,
            name: tgt.name,
            campLabel: this.isWolfCamp(tgt) ? '🐺 狼人阵营' : '😇 好人阵营',
          };
        }
        this.addLog('⚖️ 法官宣布：' + dead.map(d => this.pLabel(d.player)).join('、') + ' 出局');
      }
      this.checkVictory();
      this.broadcastAll();
      return;
    }
    if (data.faceDuel && data.knightSeat !== undefined && data.targetSeat !== undefined) {
      const k = this.pBySeat(data.knightSeat);
      const t = this.pBySeat(data.targetSeat);
      if (!k || !t || !k.alive || !t.alive) return;
      k.knightUsed = true;
      if (this.isWolfCamp(t)) {
        const dead = this.killPlayerWithCascades(t.seat, 'duel');
        this.addLog('⚔️ 法官判：骑士 ' + this.pLabel(k) + ' 决斗 ' + this.pLabel(t) + ' 成功！狼人出局');
        this.checkVictory();
      } else {
        this.killPlayerWithCascades(k.seat, 'duel_fail');
        this.addLog('⚔️ 法官判：骑士 ' + this.pLabel(k) + ' 决斗 ' + this.pLabel(t) + '（好人），骑士出局');
        this.checkVictory();
      }
      this.broadcastAll();
      return;
    }
    if (data.faceToggleAlive !== undefined) {
      const tgt = this.pBySeat(data.faceToggleAlive);
      if (tgt) {
        tgt.alive = !tgt.alive;
        this.addLog('⚖️ 法官手动将 ' + this.pLabel(tgt) + ' 调整为【' + (tgt.alive ? '存活' : '出局') + '】', false);
        this.broadcastAll();
      }
      return;
    }
    if (data.faceSetSheriff !== undefined) {
      this.sheriffSeat = data.faceSetSheriff;
      const sp = this.pBySeat(data.faceSetSheriff);
      this.addLog('🎖️ 法官记录：' + (sp ? this.pLabel(sp) + ' 持有警徽' : '警徽已撕毁'));
      this.broadcastAll();
      return;
    }
    if (data.faceFinishWinner) {
      const camp = data.faceFinishWinner; // 'good' | 'wolf' | 'lovers'
      const winners = camp === 'good'
        ? this.players.filter(p => !this.isWolfCamp(p)).map(p => p.seat)
        : camp === 'wolf'
        ? this.players.filter(p => this.isWolfCamp(p)).map(p => p.seat)
        : (this.lovers || []);
      const label = camp === 'good' ? '好人阵营获胜！' : camp === 'wolf' ? '狼人阵营获胜！' : '情侣第三方获胜！';
      this.finishGame(camp, winners, '⚖️ 法官宣布：' + label);
    }
  }

  faceResolveDawn() {
    const { actualDead } = this.resolveNightDeaths();
    this.phase = 'day_speech';
    if (!actualDead.length) {
      this.faceLastDawnText = '昨晚是【平安夜】，无人倒牌！';
    } else {
      const detail = actualDead.map(p => {
        const extra = (p.role === 'hunter' && p.revealedDeadCause !== 'poison' && p.revealedDeadCause !== 'dream')
          ? '（猎人可开枪）'
          : (p.role === 'wolf_king' && p.revealedDeadCause !== 'poison' && p.revealedDeadCause !== 'dream')
          ? '（狼王可开枪）' : '';
        return this.pLabel(p) + extra;
      }).join('、');
      this.faceLastDawnText = '昨晚倒牌：' + detail;
    }
    this.addLog('☀️ 第 ' + this.day + ' 天天亮了：' + (actualDead.length ? actualDead.map(p => this.pLabel(p)).join('、') + ' 倒牌' : '平安夜'));
    if (this.checkVictory()) return;
    this.broadcastAll();
  }

  // ==================== 状态同步（严格隐藏私密身份，法官看上帝视角） ====================
  broadcastAll() {
    // 1) 若是面杀，向法官发送完整上帝视图
    if (this.mode === 'face' && this.judgePlayer && this.judgePlayer.conn) {
      this.ctx.sendTo(this.judgePlayer, this.buildStateForJudge());
    }
    // 2) 向每位玩家发送其个人视角状态
    for (const p of this.players) {
      if (p.isBot || !p.player.conn) continue;
      this.ctx.sendTo(p.player, this.buildStateForPlayer(p));
    }
  }

  buildCommonHeader() {
    return {
      t: 'Gstate',
      game: 'werewolf',
      mode: this.mode,
      boardName: this.isCustomBoard ? '自定义板子' : this.board.name,
      winRule: this.winRule,
      day: this.day,
      phase: this.phase,
      sheriffEnabled: this.sheriffEnabled,
      sheriffSeat: this.sheriffSeat,
      sheriffCandidates: this.sheriffCandidates.filter(s => !this.sheriffExited.has(s)),
      speakingSeat: (this.phase === 'day_speech' || this.phase === 'sheriff_speech')
        ? (this.speechQueue[this.speechIdx] !== undefined ? this.speechQueue[this.speechIdx] : null)
        : null,
      logs: this.logs.filter(l => l.publicVisible || this.mode === 'face').slice(-18).map(l => l.text),
      chat: this.chat.filter(c => !c.wolfOnly).slice(-30),
    };
  }

  buildStateForJudge() {
    return {
      ...this.buildCommonHeader(),
      isJudge: true,
      yourSeat: this.judgeSeat,
      nightSteps: this.nightSteps,
      faceStepIdx: this.faceStepIdx,
      nightActions: this.nightActions,
      faceSubmissions: this.faceSubmissions,
      facePrompts: this.faceJudgePrompts(),
      faceLastDawnText: this.faceLastDawnText,
      lovers: this.lovers,
      charmedSeat: this.charmedSeat,
      players: this.players.map(p => ({
        seat: p.seat,
        no: p.no,
        name: p.name,
        isBot: p.isBot,
        alive: p.alive,
        canVote: p.canVote,
        idiotRevealed: p.idiotRevealed,
        knightUsed: p.knightUsed,
        hasAntidote: p.hasAntidote,
        hasPoison: p.hasPoison,
        role: p.role,
        roleName: ROLES[p.role].name,
        roleEmoji: ROLES[p.role].emoji,
        camp: ROLES[p.role].camp,
      })),
    };
  }

  buildStateForPlayer(viewer) {
    const curStep = this.phase === 'night' ? this.nightSteps[this.nightIdx] : null;
    const isMyNightTurn = this.mode === 'online' && curStep && this.stepActors(curStep.id).some(a => a.seat === viewer.seat);
    const wolfViewer = this.isPackWolf(viewer);

    let witchVictimSeat = null;
    if ((viewer.role === 'witch' || viewer.role === 'alchemist') && viewer.alive && this.hasSeat(this.nightActions.wolfTarget)) {
      if (this.mode === 'face' || (curStep && (curStep.id === 'witch' || curStep.id === 'alchemist'))) {
        witchVictimSeat = this.mapNightTarget(this.nightActions.wolfTarget);
      }
    }

    return {
      ...this.buildCommonHeader(),
      isJudge: false,
      openReveal: this.openReveal,
      yourSeat: viewer.seat,
      yourNo: viewer.no,
      yourRole: ROLES[viewer.role],
      yourAlive: viewer.alive,
      yourCanVote: viewer.canVote,
      yourHasAntidote: viewer.hasAntidote,
      yourHasPoison: viewer.hasPoison,
      yourHasAlchemistFog: viewer.hasAlchemistFog,
      yourHasAlchemistSave: viewer.hasAlchemistSave,
      yourCrowAwakened: viewer.crowAwakened,
      yourCrowSlashUsed: viewer.crowSlashUsed,
      yourGargoyleAwakened: viewer.gargoyleAwakened,
      yourEvilReflectUsed: viewer.evilReflectUsed,
      yourKnightUsed: viewer.knightUsed,
      yourMiracleGift: viewer.miracleGift,
      yourMechLearned: viewer.mechLearnedRole ? {
        seat: viewer.mechLearnedSeat,
        roleName: ROLES[viewer.mechLearnedRole].name,
      } : null,
      yourGraveInfo: (viewer.role === 'gravedigger' && this.day >= 2) ? this.lastDayExiledInfo : null,
      yourLoverSeat: this.lovers && this.lovers.includes(viewer.seat) ? this.lovers.find(s => s !== viewer.seat) : null,
      nightStep: curStep ? { id: curStep.id, title: curStep.title, hint: curStep.hint } : null,
      isMyNightTurn,
      witchVictimSeat,
      alchemistFogSeats: (isMyNightTurn && curStep && curStep.id === 'wolves') ? this.nightActions.alchemistFogSeats : null,
      wolfChat: wolfViewer ? this.chat.filter(c => c.wolfOnly).slice(-20) : [],
      wolfVotes: wolfViewer && curStep && curStep.id === 'wolves'
        ? Array.from(this.wolfVotes.entries()).map(([seat, target]) => ({ seat, target })) : [],
      revoteCandidates: this.revoteCandidates,
      hasVoted: this.votes.has(viewer.seat),
      hasSignedSheriff: this.sheriffSigned.has(viewer.seat),
      pendingShotSeat: (this.phase === 'shoot' && this.pendingShots.length) ? this.pendingShots[0].seat : null,
      pendingBadgeSeat: this.phase === 'badge' ? this.pendingBadgeFrom : null,
      players: this.players.map(p => ({
        seat: p.seat,
        no: p.no,
        name: p.name,
        isBot: p.isBot,
        alive: p.alive,
        idiotRevealed: p.idiotRevealed,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
        // 同伙狼人彼此可见身份（并能看见狼鸦之爪），白痴翻牌/诸神黄昏明牌/结束全场可见
        knownRole: (p.seat === viewer.seat || (wolfViewer && (this.isPackWolf(p) || p.role === 'wolf_crow')) || p.idiotRevealed || (this.openReveal && !p.alive) || this.over)
          ? ROLES[p.role] : null,
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    if (this.mode === 'face' && rawPlayer.seat === this.judgeSeat) {
      this.over = true;
      this.clearTimers();
      this.ctx.broadcast({ t: 'Gover', msg: '法官离开房间，本局面杀结束' });
      this.ctx.endGame();
      return;
    }
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    if (p.alive) {
      p.alive = false;
      this.addLog(this.pLabel(p) + ' 离开房间，视作自爆出局');
      if (this.checkVictory()) return;
    }
    this.broadcastAll();
  }

  onPlayerOffline(rawPlayer) {
    this.addLog(rawPlayer.name + ' 暂时掉线，等待重连…', false);
    this.broadcastAll();
  }

  onPlayerRejoin() {
    if (!this.over) this.broadcastAll();
  }

  onPlayerJoin() {}
}

exports.meta = {
  id: 'werewolf',
  name: '狼人杀',
  category: 'party',
  seats: 13, // 最多 12 位玩家 + 1 位面杀法官
  minHumans: 1,
  allowBots: true,
  modes: [
    { id: 'online', name: '网杀（自动法官·网易流程）', desc: '系统自动主持夜行动、警长竞选、发言自爆与投票' },
    { id: 'face', name: '面杀（房主当法官助手）', desc: '房主为法官看全员身份与实时行动提醒，玩家收私密身份牌' },
  ],
  boards: BOARDS.map(b => ({ id: b.id, name: b.name, count: b.count })),
  customRolesSupported: true,
  desc: '6/9/10/12 人全板子 · 网杀+面杀法官双模式 · AI补位',
};
exports.Room = WerewolfRoom;
exports.ROLES = ROLES;
exports.BOARDS = BOARDS;
