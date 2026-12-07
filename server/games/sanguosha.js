// 三国杀完整规则引擎（身份局5/8人、2v2、1v1 · 显式异步中断栈 · 嵌套无懈 · 判定改判 · 濒死求桃 · 24经典武将 · AI陪玩）
'use strict';
const { shuffle } = require('./duel');
const {
  SUIT_SYM, RANK_LABEL, CARD_DEFS, HEROES, HERO_MAP, ROLES_CFG, ROLE_NAMES, buildDeck,
} = require('./sanguosha-data');

const PICK_MS = 18000;
const PLAY_MS = 30000;
const RESP_MS = 14000;
const WUXIE_MS = 7000;

function cardLabel(c) {
  if (!c) return '';
  return (SUIT_SYM[c.suit] || '') + (RANK_LABEL[c.rank] || c.rank) + '【' + c.name + '】';
}

class SanguoshaRoom {
  constructor(ctx) {
    this.ctx = ctx;
    const gm = ctx.gameMode ? ctx.gameMode() : 'identity5';
    this.mode = ROLES_CFG[gm] ? gm : 'identity5';
    const raw = ctx.players().slice().sort((a, b) => a.seat - b.seat);

    let roleList = ROLES_CFG[this.mode].slice(0, raw.length);
    if (this.mode === 'identity5' || this.mode === 'identity8') {
      roleList = shuffle(roleList);
    }

    const heroPool = shuffle(HEROES);
    this.players = raw.map((p, idx) => {
      const role = roleList[idx] || 'rebel';
      const choices = heroPool.slice(idx * 3, idx * 3 + 3);
      return {
        seat: p.seat,
        no: idx + 1,
        name: p.name,
        player: p,
        isBot: Boolean(p.isBot),
        role,
        roleRevealed: role === 'lord' || this.mode === 'team2v2' || this.mode === 'duel1v1',
        heroChoices: choices.length ? choices : [HEROES[idx % HEROES.length]],
        hero: null,
        maxHp: 4,
        hp: 4,
        alive: true,
        hand: [],
        equips: { weapon: null, armor: null, horsePlus: null, horseMinus: null },
        judges: [], // 判定区延时锦囊
        chained: false, // 铁索连环横置状态
        // 回合临时标记
        slashUsed: 0,
        jiuUsedTurn: false,
        jiuBuff: false,
        usedSlashInPlay: false,
        skipDraw: false,
        skipPlay: false,
        skillUsed: {}, // 出牌阶段限1次技能记录
        rendeGiven: 0,
        rendeHealed: false,
      };
    });

    this.deck = shuffle(buildDeck());
    this.discardPile = [];
    this.turnIdx = 0;
    this.round = 1;
    this.phase = 'hero_pick'; // hero_pick | playing | done
    this.tasks = [];   // LIFO 中断执行栈
    this.pending = null; // 当前等待玩家回应的请求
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
    if (this.logs.length > 45) this.logs.shift();
  }

  pBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  alivePlayers() {
    return this.players.filter(p => p.alive);
  }

  pLabel(p) {
    if (!p) return '未知';
    const h = p.hero ? HERO_MAP[p.hero].name : '未选将';
    return p.no + '号[' + h + ']';
  }

  drawCards(n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (!this.deck.length) {
        if (!this.discardPile.length) break;
        this.deck = shuffle(this.discardPile.splice(0));
        this.addLog('♻️ 摸牌堆已空，重新洗入弃牌堆');
      }
      if (this.deck.length) out.push(this.deck.pop());
    }
    return out;
  }

  discardCards(cards) {
    for (const c of cards) {
      if (c) this.discardPile.push(c);
    }
  }

  // ==================== 距离与卡牌转换判断 ====================
  seatDistance(from, to) {
    if (from.seat === to.seat) return 0;
    const alive = this.alivePlayers();
    const i1 = alive.findIndex(x => x.seat === from.seat);
    const i2 = alive.findIndex(x => x.seat === to.seat);
    if (i1 < 0 || i2 < 0) return 99;
    const n = alive.length;
    const d = Math.min((i2 - i1 + n) % n, (i1 - i2 + n) % n);
    let mod = d;
    if (to.equips.horsePlus) mod += 1;
    if (from.equips.horseMinus) mod -= 1;
    if (from.hero === 'machao') mod -= 1;
    return Math.max(1, mod);
  }

  attackRange(p) {
    return p.equips.weapon ? p.equips.weapon.range : 1;
  }

  canSlashTarget(from, to) {
    if (!from.alive || !to.alive || from.seat === to.seat) return false;
    if (to.hero === 'zhugeliang' && to.hand.length === 0) return false;
    return this.seatDistance(from, to) <= this.attackRange(from);
  }

  slashLimit(p) {
    if (p.hero === 'zhangfei') return 999;
    if (p.equips.weapon && p.equips.weapon.key === 'liannu') return 999;
    return 1;
  }

  isSlashCard(c, p) {
    if (!c) return false;
    if (c.key === 'sha' || c.key === 'sha_fire' || c.key === 'sha_thunder') return true;
    if (p && p.hero === 'guanyu' && c.color === 'red') return true;
    if (p && p.hero === 'zhaoyun' && c.key === 'shan') return true;
    return false;
  }

  isShanCard(c, p) {
    if (!c) return false;
    if (c.key === 'shan') return true;
    if (p && p.hero === 'zhenji' && c.color === 'black') return true;
    if (p && p.hero === 'zhaoyun' && (c.key === 'sha' || c.key === 'sha_fire' || c.key === 'sha_thunder')) return true;
    return false;
  }

  isTaoCard(c, p, outOfTurn) {
    if (!c) return false;
    if (c.key === 'tao') return true;
    if (outOfTurn && p && p.hero === 'huatuo' && c.color === 'red') return true;
    return false;
  }

  removeHandUid(p, uid) {
    const idx = p.hand.findIndex(c => c.uid === uid);
    if (idx < 0) return null;
    return p.hand.splice(idx, 1)[0];
  }

  removeAnyCardFromZone(owner, zone, slotOrUid) {
    if (zone === 'hand') {
      const idx = owner.hand.findIndex(c => c.uid === slotOrUid);
      if (idx >= 0) return owner.hand.splice(idx, 1)[0];
      if (owner.hand.length) {
        return owner.hand.splice(Math.floor(Math.random() * owner.hand.length), 1)[0];
      }
      return null;
    }
    if (zone === 'equip') {
      const card = owner.equips[slotOrUid];
      if (!card) return null;
      owner.equips[slotOrUid] = null;
      this.onLoseEquip(owner, card);
      return card;
    }
    if (zone === 'judge') {
      const idx = owner.judges.findIndex(c => c.uid === slotOrUid);
      if (idx >= 0) return owner.judges.splice(idx, 1)[0];
    }
    return null;
  }

  onLoseEquip(p, card) {
    if (card.key === 'baiyin' && p.alive && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + 1);
      this.addLog('🦁 ' + this.pLabel(p) + ' 失去【白银狮子】回复 1 点体力（' + p.hp + '/' + p.maxHp + '）');
    }
    if (p.hero === 'sunshangxiang' && p.alive) {
      const drawn = this.drawCards(2);
      p.hand.push(...drawn);
      this.addLog('🏹 孙尚香触发【枭姬】失去装备摸 2 张牌');
    }
  }

  // 机器人阵营敌对判断
  isEnemy(bot, other) {
    if (bot.seat === other.seat) return false;
    if (this.mode === 'team2v2' || this.mode === 'duel1v1') return bot.role !== other.role;
    if (bot.role === 'lord') return other.role !== 'loyal';
    if (bot.role === 'loyal') return other.role !== 'lord' && other.role !== 'loyal';
    if (bot.role === 'rebel') return other.role === 'lord' || other.role === 'loyal';
    // spy 内奸优先打高血量非主公，最后单挑主公
    const aliveNonSpy = this.alivePlayers().filter(p => p.seat !== bot.seat);
    if (aliveNonSpy.length === 1) return true;
    return other.role !== 'lord';
  }

  // ==================== 开局与选将 ====================
  start() {
    this.phase = 'hero_pick';
    const modeLabel = { identity5: '5人身份局', identity8: '8人身份局', team2v2: '2v2 欢乐排位', duel1v1: '1v1 单挑' }[this.mode];
    this.addLog('⚔️ 三国杀开局（' + modeLabel + '），请各位主公与武将挑选出战英雄！');
    this.broadcastAll();

    this.players.filter(p => p.isBot).forEach(b => {
      this.schedule(() => this.pickHero(b, b.heroChoices[0].id), this.fastMode ? 10 : 300);
    });
    this.schedule(() => {
      if (this.phase === 'hero_pick') {
        this.players.forEach(p => { if (!p.hero) p.hero = p.heroChoices[0].id; });
        this.beginGameLoop();
      }
    }, PICK_MS);
  }

  pickHero(p, heroId) {
    if (this.phase !== 'hero_pick' || p.hero) return;
    const valid = p.heroChoices.find(h => h.id === heroId);
    p.hero = valid ? valid.id : p.heroChoices[0].id;
    if (this.players.every(x => x.hero)) {
      this.beginGameLoop();
    } else {
      this.broadcastAll();
    }
  }

  beginGameLoop() {
    this.clearTimers();
    this.phase = 'playing';
    const isId = this.mode === 'identity5' || this.mode === 'identity8';
    for (const p of this.players) {
      const h = HERO_MAP[p.hero];
      p.maxHp = h.maxHp + (isId && p.role === 'lord' ? 1 : 0);
      p.hp = p.maxHp;
      p.hand = this.drawCards(4);
    }
    const lordIdx = isId ? Math.max(0, this.players.findIndex(p => p.role === 'lord')) : 0;
    this.turnIdx = lordIdx;
    this.addLog('🔥 全员选将完毕！每人起手 4 张牌，由 ' + this.pLabel(this.players[lordIdx]) + ' 先手行动！');
    this.startPlayerTurn(this.players[lordIdx]);
  }

  // ==================== 回合与中断栈调度 ====================
  startPlayerTurn(p) {
    p.slashUsed = 0;
    p.jiuUsedTurn = false;
    p.jiuBuff = false;
    p.usedSlashInPlay = false;
    p.skipDraw = false;
    p.skipPlay = false;
    p.skillUsed = {};
    p.rendeGiven = 0;
    p.rendeHealed = false;

    this.tasks = [
      { type: 'stage_start', seat: p.seat },
      { type: 'stage_judge', seat: p.seat },
      { type: 'stage_draw', seat: p.seat },
      { type: 'stage_play', seat: p.seat },
      { type: 'stage_discard', seat: p.seat },
      { type: 'stage_end', seat: p.seat },
    ];
    this.step();
  }

  step() {
    this.clearTimers();
    if (this.over || this.pending) return;

    while (!this.over && !this.pending && this.tasks.length) {
      const task = this.tasks.shift();
      this.execTask(task);
    }
  }

  setPrompt(promptObj, ms) {
    this.pending = promptObj;
    this.broadcastAll();
    const tgt = promptObj.targetSeat !== undefined && promptObj.targetSeat !== null ? this.pBySeat(promptObj.targetSeat) : null;

    if (promptObj.kind === 'wuxie') {
      // 通知有资格出无懈的机器人快速抉择
      const bots = this.alivePlayers().filter(b => b.isBot && b.hand.some(c => c.key === 'wuxie') && !promptObj.passed.has(b.seat));
      bots.forEach((b, i) => {
        this.schedule(() => this.botRespondWuxie(b), this.fastMode ? 8 : 260 + i * 90);
      });
      this.schedule(() => {
        if (this.pending === promptObj) this.finishWuxie();
      }, this.fastMode ? 45 : WUXIE_MS);
      return;
    }

    if (tgt && tgt.isBot) {
      this.schedule(() => this.botRespondPrompt(tgt, promptObj), this.fastMode ? 10 : 380);
    } else {
      this.schedule(() => {
        if (this.pending === promptObj) this.timeoutPrompt(promptObj);
      }, ms || RESP_MS);
    }
  }

  timeoutPrompt(pr) {
    if (this.pending !== pr) return;
    if (pr.kind === 'play') {
      this.resolvePending({ endPlay: true });
    } else if (pr.kind === 'discard') {
      const p = this.pBySeat(pr.targetSeat);
      const excess = p.hand.slice(0, pr.need).map(c => c.uid);
      this.resolvePending({ uids: excess });
    } else if (pr.kind === 'wugu') {
      this.resolvePending({ pickIdx: 0 });
    } else {
      this.resolvePending({ pass: true });
    }
  }

  resolvePending(ans) {
    const pr = this.pending;
    if (!pr) return;
    this.clearTimers();
    this.pending = null;
    pr.onResolve(ans || {});
    if (!this.over && !this.pending) this.step();
  }

  // ==================== 任务执行分派 ====================
  execTask(t) {
    if (this.over) return;
    if (t.type === 'stage_start') {
      const p = this.pBySeat(t.seat);
      if (!p || !p.alive) return;
      if (p.hero === 'zhenji') {
        this.setPrompt({
          kind: 'yesno', targetSeat: p.seat, title: '甄姬【洛神】',
          msg: '是否发动【洛神】连续判定，将所有黑色牌收入手牌？',
          onResolve: (ans) => {
            if (ans.yes) this.runLuoshen(p);
          },
        });
      } else if (p.hero === 'zhugeliang') {
        const bonus = this.drawCards(1);
        p.hand.push(...bonus);
        this.addLog('🌟 诸葛亮发动【观星】调整牌堆并多窥获 1 张精选牌');
      }
      return;
    }

    if (t.type === 'stage_judge') {
      const p = this.pBySeat(t.seat);
      if (!p || !p.alive || !p.judges.length) return;
      const card = p.judges.pop();
      this.tasks.unshift({ type: 'stage_judge', seat: p.seat });
      this.tasks.unshift({ type: 'resolve_delay_judge', seat: p.seat, card });
      return;
    }

    if (t.type === 'resolve_delay_judge') {
      const p = this.pBySeat(t.seat);
      if (!p || !p.alive) { this.discardCards([t.card]); return; }
      this.askWuxie(t.card.name, p, (canceled) => {
        if (canceled) {
          this.addLog('🛡️ 【无懈可击】抵消了 ' + this.pLabel(p) + ' 的【' + t.card.name + '】！');
          if (t.card.key === 'shandian') this.passShandian(p, t.card);
          else this.discardCards([t.card]);
          return;
        }
        this.flipJudge(p, t.card.name, (jc) => {
          if (t.card.key === 'lebu') {
            if (jc.suit !== 'h') {
              p.skipPlay = true;
              this.addLog('🍷 ' + this.pLabel(p) + ' 【乐不思蜀】判定 ' + cardLabel(jc) + ' 生效！跳过出牌阶段');
            } else {
              this.addLog('❤️ ' + this.pLabel(p) + ' 【乐不思蜀】判定红桃免除！');
            }
            this.discardCards([t.card]);
          } else if (t.card.key === 'bingliang') {
            if (jc.suit !== 'c') {
              p.skipDraw = true;
              this.addLog('🌾 ' + this.pLabel(p) + ' 【兵粮寸断】判定 ' + cardLabel(jc) + ' 生效！跳过摸牌阶段');
            } else {
              this.addLog('♣️ ' + this.pLabel(p) + ' 【兵粮寸断】判定梅花免除！');
            }
            this.discardCards([t.card]);
          } else if (t.card.key === 'shandian') {
            if (jc.suit === 's' && jc.rank >= 2 && jc.rank <= 9) {
              this.addLog('⚡ 轰隆！' + this.pLabel(p) + ' 闪电劈中（' + cardLabel(jc) + '），受到 3 点雷电伤害！');
              this.discardCards([t.card]);
              this.tasks.unshift({ type: 'damage', fromSeat: null, toSeat: p.seat, amount: 3, elem: 'thunder', sourceCards: [] });
            } else {
              this.addLog('⚡ ' + this.pLabel(p) + ' 闪电判定安全（' + cardLabel(jc) + '），传向下家！');
              this.passShandian(p, t.card);
            }
          }
        });
      });
      return;
    }

    if (t.type === 'stage_draw') {
      const p = this.pBySeat(t.seat);
      if (!p || !p.alive || p.skipDraw) return;
      if (p.hero === 'zhangliao') {
        const rich = this.alivePlayers().filter(o => o.seat !== p.seat && o.hand.length > 0);
        if (rich.length) {
          this.setPrompt({
            kind: 'tuxi', targetSeat: p.seat, title: '张辽【突袭】',
            msg: '可选择至多 2 名有手牌角色各抽取 1 张手牌代替摸牌（或不选正常摸牌）',
            onResolve: (ans) => {
              const seats = Array.isArray(ans.targets) ? Array.from(new Set(ans.targets)).slice(0, 2) : [];
              const valid = seats.map(s => this.pBySeat(s)).filter(o => o && o.alive && o.seat !== p.seat && o.hand.length > 0);
              if (valid.length) {
                valid.forEach(o => {
                  const idx = Math.floor(Math.random() * o.hand.length);
                  p.hand.push(o.hand.splice(idx, 1)[0]);
                });
                this.addLog('🐎 张辽发动【突袭】从 ' + valid.map(o => this.pLabel(o)).join('、') + ' 各偷取 1 张手牌！');
              } else {
                p.hand.push(...this.drawCards(2));
              }
            },
          });
          return;
        }
      }
      const cnt = 2 + (p.hero === 'zhouyu' ? 1 : 0);
      p.hand.push(...this.drawCards(cnt));
      this.addLog('🃏 ' + this.pLabel(p) + ' 摸了 ' + cnt + ' 张牌' + (p.hero === 'zhouyu' ? '（英姿）' : ''));
      return;
    }

    if (t.type === 'stage_play') {
      const p = this.pBySeat(t.seat);
      if (!p || !p.alive || p.skipPlay) return;
      this.tasks.unshift({ type: 'stage_play', seat: p.seat });
      this.setPrompt({
        kind: 'play', targetSeat: p.seat, title: '出牌阶段',
        msg: '请选择手牌或发动武将技能，结束后点【结束出牌】',
        onResolve: (ans) => {
          if (ans.endPlay) {
            // 弹出自己重复的 stage_play
            if (this.tasks[0] && this.tasks[0].type === 'stage_play' && this.tasks[0].seat === p.seat) {
              this.tasks.shift();
            }
            return;
          }
          if (ans.action) this.handlePlayAction(p, ans.action);
        },
      }, PLAY_MS);
      return;
    }

    if (t.type === 'stage_discard') {
      const p = this.pBySeat(t.seat);
      if (!p || !p.alive) return;
      if (p.hero === 'lvmeng' && !p.usedSlashInPlay) {
        this.addLog('🛡️ 吕蒙【克己】未出杀，跳过弃牌阶段！');
        return;
      }
      const keep = Math.max(0, p.hp);
      if (p.hand.length <= keep) return;
      const need = p.hand.length - keep;
      this.setPrompt({
        kind: 'discard', targetSeat: p.seat, need, title: '弃牌阶段',
        msg: '手牌超过体力上限（需弃置 ' + need + ' 张手牌）',
        onResolve: (ans) => {
          const uids = Array.isArray(ans.uids) ? ans.uids.slice(0, need) : [];
          const removed = [];
          uids.forEach(uid => { const c = this.removeHandUid(p, uid); if (c) removed.push(c); });
          while (removed.length < need && p.hand.length) removed.push(p.hand.pop());
          this.discardCards(removed);
          this.addLog('🗑️ ' + this.pLabel(p) + ' 弃置了 ' + removed.length + ' 张手牌');
        },
      });
      return;
    }

    if (t.type === 'stage_end') {
      const p = this.pBySeat(t.seat);
      if (p && p.alive && p.hero === 'diaochan') {
        p.hand.push(...this.drawCards(1));
        this.addLog('🌙 貂蝉【闭月】结束阶段摸 1 张牌');
      }
      this.advanceTurnNext();
      return;
    }

    if (t.type === 'damage') {
      this.execDamage(t);
      return;
    }

    if (t.type === 'dying') {
      this.execDying(t);
      return;
    }

    if (t.type === 'slash_target') {
      this.execSlashTarget(t);
      return;
    }

    if (t.type === 'juedou_step') {
      this.execJuedouStep(t);
      return;
    }

    if (t.type === 'aoe_step') {
      this.execAoeStep(t);
      return;
    }

    if (t.type === 'wugu_pick') {
      this.execWuguPick(t);
      return;
    }

    if (t.type === 'fn' && typeof t.run === 'function') {
      t.run();
    }
  }

  passShandian(from, card) {
    const alive = this.alivePlayers();
    const idx = alive.findIndex(x => x.seat === from.seat);
    for (let s = 1; s <= alive.length; s++) {
      const next = alive[(idx + s) % alive.length];
      if (!next.judges.some(j => j.key === 'shandian')) {
        next.judges.push(card);
        return;
      }
    }
    this.discardCards([card]);
  }

  runLuoshen(p) {
    this.flipJudge(p, '洛神', (jc) => {
      if (jc.color === 'black') {
        // 避免郭嘉天妒重复拿：天妒在非郭嘉以外判定拿走，甄姬自己已拿入
        const idx = this.discardPile.lastIndexOf(jc);
        if (idx >= 0) this.discardPile.splice(idx, 1);
        p.hand.push(jc);
        this.addLog('🖤 甄姬【洛神】判出 ' + cardLabel(jc) + ' 收入手牌！');
        if (!p.isBot || p.hand.length < 7) {
          this.tasks.unshift({
            type: 'fn',
            run: () => {
              this.setPrompt({
                kind: 'yesno', targetSeat: p.seat, title: '甄姬【洛神】继续判定',
                msg: '上张黑色牌已入手，是否继续【洛神】判定？',
                onResolve: (ans) => { if (ans.yes) this.runLuoshen(p); },
              });
            },
          });
        }
      } else {
        this.addLog('❤️ 甄姬【洛神】判出红牌 ' + cardLabel(jc) + ' 停止');
      }
    });
  }

  flipJudge(subject, reason, onResult) {
    const jc = this.drawCards(1)[0];
    if (!jc) return;
    this.discardCards([jc]);
    this.addLog('⚖️ ' + this.pLabel(subject) + ' 【' + reason + '】翻出判定牌：' + cardLabel(jc));

    const finishJudge = (finalCard) => {
      if (subject.alive && subject.hero === 'guojia' && reason !== '洛神') {
        const i = this.discardPile.lastIndexOf(finalCard);
        if (i >= 0) {
          this.discardPile.splice(i, 1);
          subject.hand.push(finalCard);
          this.addLog('🌟 郭嘉发动【天妒】获得了判定牌 ' + cardLabel(finalCard));
        }
      }
      onResult(finalCard);
    };

    const sima = this.alivePlayers().find(x => x.hero === 'simayi' && x.hand.length > 0);
    if (sima) {
      this.tasks.unshift({
        type: 'fn',
        run: () => {
          this.setPrompt({
            kind: 'guicai', targetSeat: sima.seat, title: '司马懿【鬼才】改判',
            msg: this.pLabel(subject) + ' 的【' + reason + '】判定牌为 ' + cardLabel(jc) + '，是否打 1 张手牌替换？',
            judgeCard: jc,
            onResolve: (ans) => {
              if (ans.uid) {
                const sub = this.removeHandUid(sima, ans.uid);
                if (sub) {
                  this.discardCards([sub]);
                  this.addLog('🕶️ 司马懿发动【鬼才】用 ' + cardLabel(sub) + ' 改判生效！');
                  finishJudge(sub);
                  return;
                }
              }
              finishJudge(jc);
            },
          });
        },
      });
    } else {
      finishJudge(jc);
    }
  }

  // ==================== 嵌套无懈可击询问 ====================
  askWuxie(trickName, targetPlayer, onDone) {
    const hasWuxie = this.alivePlayers().some(p => p.hand.some(c => c.key === 'wuxie'));
    if (!hasWuxie) {
      onDone(false);
      return;
    }
    this.setPrompt({
      kind: 'wuxie',
      trickName,
      targetSeatRef: targetPlayer ? targetPlayer.seat : null,
      targetLabel: targetPlayer ? this.pLabel(targetPlayer) : '全体',
      canceled: false,
      passed: new Set(),
      onDone,
      onResolve: () => {},
    }, WUXIE_MS);
  }

  playWuxieFrom(p, uid) {
    const pr = this.pending;
    if (!pr || pr.kind !== 'wuxie') return;
    const c = this.removeHandUid(p, uid);
    if (!c || c.key !== 'wuxie') return;
    this.discardCards([c]);
    pr.canceled = !pr.canceled;
    pr.passed.clear();
    this.addLog('✨ ' + this.pLabel(p) + ' 打出【无懈可击】！（当前效果：' + (pr.canceled ? '❌ 已抵消' : '✅ 反无懈有效') + '）');
    if (p.hero === 'huangyueying') {
      p.hand.push(...this.drawCards(1));
      this.addLog('📜 黄月英【集智】摸 1 张牌');
    }
    const stillHas = this.alivePlayers().some(x => x.hand.some(card => card.key === 'wuxie'));
    if (!stillHas) {
      this.finishWuxie();
    } else {
      this.clearTimers();
      this.setPrompt(pr, WUXIE_MS);
    }
  }

  finishWuxie() {
    const pr = this.pending;
    if (!pr || pr.kind !== 'wuxie') return;
    this.clearTimers();
    this.pending = null;
    pr.onDone(pr.canceled);
    if (!this.over && !this.pending) this.step();
  }

  // ==================== 伤害、铁索传导与濒死求桃 ====================
  execDamage(t) {
    const tgt = this.pBySeat(t.toSeat);
    if (!tgt || !tgt.alive || t.amount <= 0) return;
    let dmg = t.amount;
    if (t.elem === 'fire' && tgt.equips.armor && tgt.equips.armor.key === 'tengjia') {
      dmg += 1;
      this.addLog('🔥 【藤甲】遇到火焰伤害 +1！');
    }
    if (dmg > 1 && tgt.equips.armor && tgt.equips.armor.key === 'baiyin') {
      dmg = 1;
      this.addLog('🦁 【白银狮子】抵挡至最多 1 点伤害！');
    }

    const wasChained = tgt.chained;
    tgt.hp -= dmg;
    const elemTag = t.elem === 'fire' ? '🔥火焰' : (t.elem === 'thunder' ? '⚡雷电' : '');
    this.addLog('💥 ' + this.pLabel(tgt) + ' 受到 ' + dmg + ' 点' + elemTag + '伤害（剩余体力 ' + tgt.hp + '/' + tgt.maxHp + '）');

    // 先处理伤害后若铁索连环传导（按顺位压栈，在濒死抢救或之后执行：三国杀规则为先算当前目标濒死，再传导链条）
    if (!t.fromChain && (t.elem === 'fire' || t.elem === 'thunder') && wasChained) {
      tgt.chained = false;
      const others = this.alivePlayers().filter(o => o.seat !== tgt.seat && o.chained);
      for (let i = others.length - 1; i >= 0; i--) {
        others[i].chained = false;
        this.tasks.unshift({ type: 'damage', fromSeat: t.fromSeat, toSeat: others[i].seat, amount: dmg, elem: t.elem, sourceCards: [], fromChain: true });
      }
      if (others.length) this.addLog('⛓️ 【铁索连环】属性伤害传导给 ' + others.map(o => this.pLabel(o)).join('、') + '！');
    }

    // 受伤后技能（濒死救回后才会触发）
    const srcP = t.fromSeat !== null && t.fromSeat !== undefined ? this.pBySeat(t.fromSeat) : null;
    this.tasks.unshift({
      type: 'fn',
      run: () => {
        if (!tgt.alive) return;
        if (tgt.hero === 'caocao' && Array.isArray(t.sourceCards) && t.sourceCards.length) {
          const gained = [];
          t.sourceCards.forEach(c => {
            const idx = this.discardPile.lastIndexOf(c);
            if (idx >= 0) gained.push(this.discardPile.splice(idx, 1)[0]);
          });
          if (gained.length) {
            tgt.hand.push(...gained);
            this.addLog('😈 曹操【奸雄】收下了伤害牌 ' + gained.map(cardLabel).join('、'));
          }
        }
        if (tgt.hero === 'guojia') {
          const drawn = this.drawCards(dmg * 2);
          tgt.hand.push(...drawn);
          this.addLog('🪶 郭嘉【遗计】受到 ' + dmg + ' 点伤害，摸取 ' + drawn.length + ' 张牌');
        }
        if (tgt.hero === 'simayi' && srcP && srcP.alive && srcP.seat !== tgt.seat && (srcP.hand.length || Object.values(srcP.equips).some(Boolean))) {
          const pool = srcP.hand.length ? srcP.hand : Object.values(srcP.equips).filter(Boolean);
          if (srcP.hand.length) {
            const idx = Math.floor(Math.random() * srcP.hand.length);
            tgt.hand.push(srcP.hand.splice(idx, 1)[0]);
          } else {
            for (const slot of ['weapon', 'armor', 'horsePlus', 'horseMinus']) {
              if (srcP.equips[slot]) {
                const eq = this.removeAnyCardFromZone(srcP, 'equip', slot);
                if (eq) tgt.hand.push(eq);
                break;
              }
            }
          }
          this.addLog('🕶️ 司马懿【反馈】从 ' + this.pLabel(srcP) + ' 抽取了 1 张牌');
          void pool;
        }
        if (tgt.hero === 'xiahoudun' && srcP && srcP.alive && srcP.seat !== tgt.seat) {
          this.flipJudge(tgt, '刚烈', (jc) => {
            if (jc.suit !== 'h' && srcP.alive) {
              if (srcP.hand.length >= 2) {
                this.setPrompt({
                  kind: 'ganglie', targetSeat: srcP.seat, title: '夏侯惇【刚烈】',
                  msg: '刚烈判定非红桃！请选择【弃 2 张手牌】或【受 1 点伤害】',
                  onResolve: (ans) => {
                    if (ans.discardTwo && srcP.hand.length >= 2) {
                      const d = [srcP.hand.pop(), srcP.hand.pop()];
                      this.discardCards(d);
                      this.addLog('😤 ' + this.pLabel(srcP) + ' 弃置 2 张手牌化解刚烈');
                    } else {
                      this.tasks.unshift({ type: 'damage', fromSeat: tgt.seat, toSeat: srcP.seat, amount: 1, elem: 'normal', sourceCards: [] });
                    }
                  },
                });
              } else {
                this.tasks.unshift({ type: 'damage', fromSeat: tgt.seat, toSeat: srcP.seat, amount: 1, elem: 'normal', sourceCards: [] });
              }
            }
          });
        }
      },
    });

    if (tgt.hp <= 0) {
      this.tasks.unshift({ type: 'dying', seat: tgt.seat, killerSeat: t.fromSeat, cursor: 0 });
    }
  }

  execDying(t) {
    const tgt = this.pBySeat(t.seat);
    if (!tgt || !tgt.alive || tgt.hp > 0) return;

    const alive = this.alivePlayers();
    const startIdx = Math.max(0, alive.findIndex(x => x.seat === tgt.seat));
    while (t.cursor < alive.length) {
      const helper = alive[(startIdx + t.cursor) % alive.length];
      t.cursor++;
      const isSelf = helper.seat === tgt.seat;
      const canSave = helper.hand.some(c => this.isTaoCard(c, helper, !isSelf) || (isSelf && c.key === 'jiu'));
      if (!canSave) continue;

      this.tasks.unshift(t); // 待救后再继续检查是否仍 hp <= 0
      this.setPrompt({
        kind: 'save_dying',
        targetSeat: helper.seat,
        dyingSeat: tgt.seat,
        title: '🚑 ' + this.pLabel(tgt) + ' 濒死求桃！',
        msg: this.pLabel(tgt) + ' 体力为 ' + tgt.hp + '，是否使用【桃】' + (isSelf ? '或【酒】' : '') + '救援？',
        onResolve: (ans) => {
          if (ans.uid) {
            const c = this.removeHandUid(helper, ans.uid);
            const ok = c && (this.isTaoCard(c, helper, !isSelf) || (isSelf && c.key === 'jiu'));
            if (ok) {
              this.discardCards([c]);
              tgt.hp++;
              this.addLog('🍑 ' + this.pLabel(helper) + ' 打出 ' + cardLabel(c) + ' 救回 ' + this.pLabel(tgt) + '（' + tgt.hp + '血）');
              return;
            }
          }
          // 若跳过则不再次询问该角色（t.cursor 已推进）
        },
      });
      return;
    }

    // 无人再救，宣告阵亡
    this.killPlayer(tgt, t.killerSeat !== undefined && t.killerSeat !== null ? this.pBySeat(t.killerSeat) : null);
  }

  killPlayer(tgt, killer) {
    tgt.alive = false;
    tgt.roleRevealed = true;
    const lost = [...tgt.hand, ...tgt.judges, ...Object.values(tgt.equips).filter(Boolean)];
    tgt.hand = [];
    tgt.judges = [];
    tgt.equips = { weapon: null, armor: null, horsePlus: null, horseMinus: null };
    this.discardCards(lost);

    const rMeta = ROLE_NAMES[tgt.role];
    this.addLog('💀 ' + this.pLabel(tgt) + ' 阵亡！亮明身份为【' + rMeta.emoji + rMeta.name + '】');

    if (this.checkVictory()) return;

    if (killer && killer.alive && killer.seat !== tgt.seat) {
      if ((this.mode === 'identity5' || this.mode === 'identity8')) {
        if (tgt.role === 'rebel') {
          killer.hand.push(...this.drawCards(3));
          this.addLog('🎁 ' + this.pLabel(killer) + ' 击杀反贼，奖励摸 3 张牌！');
        } else if (tgt.role === 'loyal' && killer.role === 'lord') {
          const punish = [...killer.hand, ...Object.values(killer.equips).filter(Boolean)];
          killer.hand = [];
          killer.equips = { weapon: null, armor: null, horsePlus: null, horseMinus: null };
          this.discardCards(punish);
          this.addLog('💔 主公误杀忠臣！弃置全部手牌与装备！');
        }
      } else if (this.mode === 'team2v2') {
        killer.hand.push(...this.drawCards(1));
      }
    }
  }

  // ==================== 出牌阶段操作执行 ====================
  handlePlayAction(p, act) {
    if (act.skill) {
      this.handleActiveSkill(p, act);
      return;
    }

    // 丈八蛇矛 2牌当杀
    if (Array.isArray(act.zhangbaUids) && act.zhangbaUids.length === 2 && p.equips.weapon && p.equips.weapon.key === 'zhangba') {
      if (p.slashUsed >= this.slashLimit(p)) return;
      const c1 = this.removeHandUid(p, act.zhangbaUids[0]);
      const c2 = this.removeHandUid(p, act.zhangbaUids[1]);
      if (!c1 || !c2) { if (c1) p.hand.push(c1); return; }
      this.discardCards([c1, c2]);
      const synth = { uid: c1.uid, key: 'sha', name: '丈八杀', cat: 'basic', elem: 'normal', suit: c1.suit, rank: c1.rank };
      this.launchSlash(p, synth, act.targets || [], [c1, c2]);
      return;
    }

    // 袁绍乱击：2张同花色手牌当万箭齐发
    if (Array.isArray(act.luanjiUids) && act.luanjiUids.length === 2 && p.hero === 'yuanshao') {
      const c1 = p.hand.find(x => x.uid === act.luanjiUids[0]);
      const c2 = p.hand.find(x => x.uid === act.luanjiUids[1]);
      if (!c1 || !c2 || c1.uid === c2.uid || c1.suit !== c2.suit) return;
      this.removeHandUid(p, c1.uid);
      this.removeHandUid(p, c2.uid);
      this.discardCards([c1, c2]);
      this.addLog('🏹 袁绍发动【乱击】弃同花色牌当【万箭齐发】！');
      this.launchAoe(p, 'wanjian', '万箭齐发', [c1, c2]);
      return;
    }

    const card = p.hand.find(c => c.uid === act.uid);
    if (!card) return;

    // 铁索连环重铸
    if (card.key === 'tiesuo' && act.reforge) {
      this.removeHandUid(p, card.uid);
      this.discardCards([card]);
      p.hand.push(...this.drawCards(1));
      this.addLog('⛓️ ' + this.pLabel(p) + ' 重铸【铁索连环】摸 1 张牌');
      return;
    }

    // 桃
    if (card.key === 'tao') {
      if (p.hp >= p.maxHp) return;
      this.removeHandUid(p, card.uid);
      this.discardCards([card]);
      p.hp++;
      this.addLog('🍑 ' + this.pLabel(p) + ' 使用【桃】回复 1 点体力（' + p.hp + '/' + p.maxHp + '）');
      return;
    }

    // 酒
    if (card.key === 'jiu') {
      if (p.jiuUsedTurn) return;
      this.removeHandUid(p, card.uid);
      this.discardCards([card]);
      p.jiuUsedTurn = true;
      p.jiuBuff = true;
      this.addLog('🍶 ' + this.pLabel(p) + ' 饮下【酒】，下一张杀伤害 +1！');
      return;
    }

    // 装备牌
    if (card.cat === 'equip') {
      this.removeHandUid(p, card.uid);
      const old = p.equips[card.slot];
      if (old) {
        this.discardCards([old]);
        this.onLoseEquip(p, old);
      }
      p.equips[card.slot] = card;
      this.addLog('🛡️ ' + this.pLabel(p) + ' 装备了【' + card.name + '】');
      return;
    }

    // 杀（含关羽武圣红牌、赵云龙胆闪、朱雀羽扇转火杀）
    if (this.isSlashCard(card, p) && !(act.asTrick)) {
      if (p.slashUsed >= this.slashLimit(p)) return;
      const targets = (Array.isArray(act.targets) ? act.targets : []).map(s => this.pBySeat(s)).filter(Boolean);
      const maxT = (p.equips.weapon && p.equips.weapon.key === 'fangtian' && p.hand.length === 1) ? 3 : 1;
      const validTargets = targets.slice(0, maxT).filter(t => this.canSlashTarget(p, t));
      if (!validTargets.length) return;
      this.removeHandUid(p, card.uid);
      this.discardCards([card]);
      const useCard = { ...card };
      if (act.asFire && p.equips.weapon && p.equips.weapon.key === 'zhuque' && card.elem === 'normal') {
        useCard.elem = 'fire';
        useCard.name = '火杀(朱雀)';
      }
      this.launchSlash(p, useCard, validTargets.map(x => x.seat), [card]);
      return;
    }

    // 甘宁奇袭黑牌当过河拆桥 / 大乔国色方块当乐不思蜀
    let effectiveKey = card.key;
    if (act.asTrick === 'guohe' && p.hero === 'ganning' && card.color === 'black') effectiveKey = 'guohe';
    if (act.asTrick === 'lebu' && p.hero === 'daqiao' && card.suit === 'd') effectiveKey = 'lebu';

    // 延时锦囊
    if (effectiveKey === 'lebu' || effectiveKey === 'bingliang' || effectiveKey === 'shandian') {
      let tgt = effectiveKey === 'shandian' ? p : this.pBySeat((act.targets || [])[0]);
      if (!tgt || !tgt.alive || (effectiveKey !== 'shandian' && tgt.seat === p.seat)) return;
      if (effectiveKey === 'bingliang' && p.hero !== 'huangyueying' && this.seatDistance(p, tgt) > 1) return;
      if (tgt.judges.some(j => j.key === effectiveKey)) return;
      this.removeHandUid(p, card.uid);
      const placed = effectiveKey === card.key ? card : { ...card, key: effectiveKey, name: CARD_DEFS[effectiveKey].name };
      tgt.judges.push(placed);
      this.addLog('⏳ ' + this.pLabel(p) + ' 对 ' + this.pLabel(tgt) + ' 贴上了【' + placed.name + '】');
      return;
    }

    // 非延时锦囊
    if (CARD_DEFS[effectiveKey] && CARD_DEFS[effectiveKey].cat === 'trick') {
      this.launchTrick(p, card, effectiveKey, act.targets || []);
    }
  }

  handleActiveSkill(p, act) {
    if (act.skill === 'kurou' && p.hero === 'huanggai') {
      this.addLog('🩸 黄盖发动【苦肉】自扣 1 点体力摸 2 张牌！');
      this.tasks.unshift({
        type: 'fn',
        run: () => { if (p.alive) p.hand.push(...this.drawCards(2)); },
      });
      this.tasks.unshift({ type: 'damage', fromSeat: p.seat, toSeat: p.seat, amount: 1, elem: 'normal', sourceCards: [] });
      this.step();
      return;
    }
    if (act.skill === 'zhiheng' && p.hero === 'sunquan' && !p.skillUsed.zhiheng) {
      const uids = Array.isArray(act.uids) ? Array.from(new Set(act.uids)) : [];
      const disc = uids.map(u => this.removeHandUid(p, u)).filter(Boolean);
      if (!disc.length) return;
      p.skillUsed.zhiheng = true;
      this.discardCards(disc);
      p.hand.push(...this.drawCards(disc.length));
      this.addLog('⚖️ 孙权发动【制衡】弃 ' + disc.length + ' 摸 ' + disc.length + '！');
      return;
    }
    if (act.skill === 'rende' && p.hero === 'liubei') {
      const tgt = this.pBySeat((act.targets || [])[0]);
      const uids = Array.isArray(act.uids) ? Array.from(new Set(act.uids)) : [];
      if (!tgt || !tgt.alive || tgt.seat === p.seat || !uids.length) return;
      const given = uids.map(u => this.removeHandUid(p, u)).filter(Boolean);
      if (!given.length) return;
      tgt.hand.push(...given);
      p.rendeGiven += given.length;
      this.addLog('🤝 刘备【仁德】将 ' + given.length + ' 张牌交给 ' + this.pLabel(tgt));
      if (!p.rendeHealed && p.rendeGiven >= 2 && p.hp < p.maxHp) {
        p.rendeHealed = true;
        p.hp++;
        this.addLog('💚 刘备【仁德】回 1 点体力（' + p.hp + '/' + p.maxHp + '）');
      }
      return;
    }
    if (act.skill === 'qingnang' && p.hero === 'huatuo' && !p.skillUsed.qingnang) {
      const tgt = this.pBySeat((act.targets || [])[0]);
      const c = this.removeHandUid(p, (act.uids || [])[0]);
      if (!c || !tgt || !tgt.alive || tgt.hp >= tgt.maxHp) { if (c) p.hand.push(c); return; }
      p.skillUsed.qingnang = true;
      this.discardCards([c]);
      tgt.hp++;
      this.addLog('🌿 华佗【青囊】为 ' + this.pLabel(tgt) + ' 回复 1 点体力！');
      return;
    }
    if (act.skill === 'jieyin' && p.hero === 'sunshangxiang' && !p.skillUsed.jieyin) {
      const tgt = this.pBySeat((act.targets || [])[0]);
      const uids = Array.isArray(act.uids) ? Array.from(new Set(act.uids)).slice(0, 2) : [];
      if (!tgt || !tgt.alive || tgt.seat === p.seat || tgt.hp >= tgt.maxHp || uids.length < 2) return;
      const c1 = this.removeHandUid(p, uids[0]);
      const c2 = this.removeHandUid(p, uids[1]);
      if (!c1 || !c2) { if (c1) p.hand.push(c1); return; }
      p.skillUsed.jieyin = true;
      this.discardCards([c1, c2]);
      tgt.hp++;
      if (p.hp < p.maxHp) p.hp++;
      this.addLog('💞 孙尚香【结姻】令双方各回复 1 点体力！');
      return;
    }
    if (act.skill === 'lijian' && p.hero === 'diaochan' && !p.skillUsed.lijian) {
      const t1 = this.pBySeat((act.targets || [])[0]);
      const t2 = this.pBySeat((act.targets || [])[1]);
      const c = this.removeHandUid(p, (act.uids || [])[0]);
      if (!c || !t1 || !t2 || t1.seat === t2.seat || t1.seat === p.seat || t2.seat === p.seat) {
        if (c) p.hand.push(c);
        return;
      }
      p.skillUsed.lijian = true;
      this.discardCards([c]);
      this.addLog('💃 貂蝉【离间】挑拨 ' + this.pLabel(t1) + ' 与 ' + this.pLabel(t2) + ' 决斗！');
      this.tasks.unshift({ type: 'juedou_step', atkSeat: t1.seat, defSeat: t2.seat, need: t1.hero === 'lvbu' ? 2 : 1, sourceCards: [] });
      return;
    }
    if (act.skill === 'fanjian' && p.hero === 'zhouyu' && !p.skillUsed.fanjian && p.hand.length) {
      const tgt = this.pBySeat((act.targets || [])[0]);
      if (!tgt || !tgt.alive || tgt.seat === p.seat) return;
      p.skillUsed.fanjian = true;
      const chosen = p.hand[Math.floor(Math.random() * p.hand.length)];
      this.setPrompt({
        kind: 'fanjian_suit', targetSeat: tgt.seat, title: '周瑜【反间】猜花色',
        msg: '周瑜反间展示牌面，请猜测它的花色（猜错掉 1 血并获得此牌）：',
        onResolve: (ans) => {
          const i = p.hand.indexOf(chosen);
          if (i >= 0) p.hand.splice(i, 1);
          tgt.hand.push(chosen);
          if (ans.suit !== chosen.suit) {
            this.addLog('🎭 ' + this.pLabel(tgt) + ' 反间猜错（实为 ' + cardLabel(chosen) + '），受到 1 点伤害！');
            this.tasks.unshift({ type: 'damage', fromSeat: p.seat, toSeat: tgt.seat, amount: 1, elem: 'normal', sourceCards: [] });
          } else {
            this.addLog('🎭 ' + this.pLabel(tgt) + ' 猜中了反间花色 ' + cardLabel(chosen) + '！');
          }
        },
      });
    }
  }

  // ==================== 杀的完整结算 ====================
  launchSlash(p, card, targetSeats, sourceCards) {
    p.slashUsed++;
    p.usedSlashInPlay = true;
    const dmg = 1 + (p.jiuBuff ? 1 : 0);
    p.jiuBuff = false;

    this.addLog('⚔️ ' + this.pLabel(p) + ' 对 ' + targetSeats.map(s => this.pLabel(this.pBySeat(s))).join('、') + ' 打出 ' + cardLabel(card));
    for (let i = targetSeats.length - 1; i >= 0; i--) {
      this.tasks.unshift({
        type: 'slash_target',
        fromSeat: p.seat,
        toSeat: targetSeats[i],
        card,
        dmg,
        sourceCards,
        liuliChecked: false,
      });
    }
  }

  execSlashTarget(t) {
    const atk = this.pBySeat(t.fromSeat);
    const def = this.pBySeat(t.toSeat);
    if (!atk || !atk.alive || !def || !def.alive) return;

    // 大乔【流离】转移杀
    if (def.hero === 'daqiao' && !t.liuliChecked && def.hand.length > 0) {
      const cands = this.alivePlayers().filter(o => o.seat !== def.seat && o.seat !== atk.seat && this.seatDistance(def, o) <= this.attackRange(def));
      if (cands.length) {
        t.liuliChecked = true;
        this.tasks.unshift(t);
        this.setPrompt({
          kind: 'liuli', targetSeat: def.seat, cands: cands.map(x => x.seat),
          title: '大乔【流离】', msg: '可弃 1 张牌将本次【杀】转移给攻击范围内另一名角色',
          onResolve: (ans) => {
            if (ans.uid && ans.target !== undefined) {
              const nt = this.pBySeat(ans.target);
              const c = this.removeHandUid(def, ans.uid);
              if (c && nt && cands.some(x => x.seat === nt.seat)) {
                this.discardCards([c]);
                t.toSeat = nt.seat;
                this.addLog('🌸 大乔发动【流离】将杀转移给了 ' + this.pLabel(nt));
              } else if (c) {
                def.hand.push(c);
              }
            }
          },
        });
        return;
      }
    }

    const ignoreArmor = atk.equips.weapon && atk.equips.weapon.key === 'qinggang';
    const elem = t.card.elem || 'normal';
    const color = t.card.color || 'black';

    if (!ignoreArmor && def.equips.armor) {
      if (def.equips.armor.key === 'renwang' && color === 'black') {
        this.addLog('🛡️ ' + this.pLabel(def) + ' 的【仁王盾】令黑色杀无效！');
        return;
      }
      if (def.equips.armor.key === 'tengjia' && elem === 'normal') {
        this.addLog('🌿 ' + this.pLabel(def) + ' 的【藤甲】令普通杀无效！');
        return;
      }
    }

    const finishSlashHit = () => {
      let finalDmg = t.dmg;
      if (atk.equips.weapon && atk.equips.weapon.key === 'guding' && def.hand.length === 0) {
        finalDmg += 1;
        this.addLog('🗡️ 【古锭刀】目标空城手牌，伤害 +1！');
      }
      if (atk.equips.weapon && atk.equips.weapon.key === 'hanbing' && (def.hand.length > 0 || Object.values(def.equips).some(Boolean))) {
        this.setPrompt({
          kind: 'yesno', targetSeat: atk.seat, title: '寒冰剑效果',
          msg: '是否放弃伤害，改为弃置 ' + this.pLabel(def) + ' 至多 2 张牌？',
          onResolve: (ans) => {
            if (ans.yes) {
              const disc = [];
              for (let k = 0; k < 2; k++) {
                if (def.hand.length) disc.push(def.hand.splice(Math.floor(Math.random() * def.hand.length), 1)[0]);
                else {
                  const s = ['weapon', 'armor', 'horsePlus', 'horseMinus'].find(sl => def.equips[sl]);
                  if (s) disc.push(this.removeAnyCardFromZone(def, 'equip', s));
                }
              }
              this.discardCards(disc);
              this.addLog('❄️ 【寒冰剑】阻止伤害并弃置了 ' + this.pLabel(def) + ' ' + disc.length + ' 张牌');
            } else {
              this.tasks.unshift({ type: 'damage', fromSeat: atk.seat, toSeat: def.seat, amount: finalDmg, elem, sourceCards: t.sourceCards });
            }
          },
        });
        return;
      }
      this.tasks.unshift({ type: 'damage', fromSeat: atk.seat, toSeat: def.seat, amount: finalDmg, elem, sourceCards: t.sourceCards });
    };

    const askDodgeStep = (needShans, undodgeable) => {
      if (undodgeable) { finishSlashHit(); return; }
      if (needShans <= 0) {
        this.addLog('💨 ' + this.pLabel(def) + ' 成功闪避！');
        // 贯石斧强命
        if (atk.equips.weapon && atk.equips.weapon.key === 'guanshi' && atk.hand.length >= 2) {
          this.setPrompt({
            kind: 'yesno', targetSeat: atk.seat, title: '贯石斧效果',
            msg: '杀被闪避，是否弃 2 张手牌强行命中？',
            onResolve: (ans) => {
              if (ans.yes && atk.hand.length >= 2) {
                this.discardCards([atk.hand.pop(), atk.hand.pop()]);
                this.addLog('🪓 【贯石斧】强行命中！');
                finishSlashHit();
              }
            },
          });
          return;
        }
        // 青龙偃月刀追杀
        if (atk.equips.weapon && atk.equips.weapon.key === 'qinglong' && atk.hand.some(c => this.isSlashCard(c, atk))) {
          this.setPrompt({
            kind: 'qinglong_chase', targetSeat: atk.seat, defSeat: def.seat, title: '青龙偃月刀追杀',
            msg: '杀被闪避，是否打出手牌另一张【杀】追击 ' + this.pLabel(def) + '？',
            onResolve: (ans) => {
              if (ans.uid) {
                const c = this.removeHandUid(atk, ans.uid);
                if (c && this.isSlashCard(c, atk)) {
                  this.discardCards([c]);
                  this.addLog('🐉 【青龙偃月刀】追杀！');
                  this.tasks.unshift({ type: 'slash_target', fromSeat: atk.seat, toSeat: def.seat, card: c, dmg: 1, sourceCards: [c], liuliChecked: false });
                }
              }
            },
          });
        }
        return;
      }

      // 八卦阵优先判定
      if (!ignoreArmor && def.equips.armor && def.equips.armor.key === 'bagua' && !t.baguaTried) {
        t.baguaTried = true;
        this.flipJudge(def, '八卦阵', (jc) => {
          if (jc.color === 'red') {
            this.addLog('☯️ ' + this.pLabel(def) + ' 八卦阵判红视作打出 1 张【闪】！');
            askDodgeStep(needShans - 1, false);
          } else {
            this.promptShan(def, () => askDodgeStep(needShans - 1, false), finishSlashHit);
          }
        });
        return;
      }
      this.promptShan(def, () => askDodgeStep(needShans - 1, false), finishSlashHit);
    };

    const startAfterCixiong = () => {
      const needShans = atk.hero === 'lvbu' ? 2 : 1;
      if (atk.hero === 'machao') {
        this.flipJudge(atk, '马超铁骑', (jc) => {
          const hitLocked = jc.color === 'red';
          if (hitLocked) this.addLog('🐎 马超【铁骑】判红！本次杀不可被闪避！');
          askDodgeStep(needShans, hitLocked);
        });
      } else {
        askDodgeStep(needShans, false);
      }
    };

    if (atk.equips.weapon && atk.equips.weapon.key === 'cixiong' && def.hand.length > 0) {
      this.setPrompt({
        kind: 'cixiong', targetSeat: def.seat, title: '雌雄双股剑',
        msg: '请选择【弃置 1 张手牌】或让 ' + this.pLabel(atk) + ' 摸 1 张牌',
        onResolve: (ans) => {
          if (ans.discard && def.hand.length) {
            this.discardCards([def.hand.pop()]);
            this.addLog('⚔️ ' + this.pLabel(def) + ' 受雌雄剑所迫弃置 1 张手牌');
          } else {
            atk.hand.push(...this.drawCards(1));
            this.addLog('⚔️ 雌雄双股剑令 ' + this.pLabel(atk) + ' 摸 1 张牌');
          }
          startAfterCixiong();
        },
      });
    } else {
      startAfterCixiong();
    }
  }

  promptShan(def, onDodged, onFail) {
    this.setPrompt({
      kind: 'need_shan', targetSeat: def.seat, title: '需要打出【闪】',
      msg: '受到【杀】攻击，请打出 1 张【闪】否则受到伤害',
      onResolve: (ans) => {
        if (ans.uid) {
          const c = this.removeHandUid(def, ans.uid);
          if (c && this.isShanCard(c, def)) {
            this.discardCards([c]);
            onDodged();
            return;
          }
        }
        onFail();
      },
    });
  }

  // ==================== 非延时锦囊完整结算 ====================
  launchTrick(p, card, key, targetSeats) {
    const tgt0 = this.pBySeat(targetSeats[0]);
    if (key === 'guohe' || key === 'shunshou' || key === 'juedou' || key === 'huogong') {
      if (!tgt0 || !tgt0.alive || tgt0.seat === p.seat) return;
      if (key === 'shunshou' && p.hero !== 'huangyueying' && this.seatDistance(p, tgt0) > 1) return;
      if (key === 'juedou' && tgt0.hero === 'zhugeliang' && tgt0.hand.length === 0) return;
      if (key === 'huogong' && tgt0.hand.length === 0) return;
      if ((key === 'guohe' || key === 'shunshou') && !tgt0.hand.length && !tgt0.judges.length && !Object.values(tgt0.equips).some(Boolean)) return;
    }
    if (key === 'jiedao') {
      const holder = this.pBySeat(targetSeats[0]);
      const vic = this.pBySeat(targetSeats[1]);
      if (!holder || !vic || !holder.alive || !vic.alive || !holder.equips.weapon || holder.seat === p.seat) return;
      if (this.seatDistance(holder, vic) > holder.equips.weapon.range) return;
    }

    this.removeHandUid(p, card.uid);
    this.discardCards([card]);
    this.addLog('📜 ' + this.pLabel(p) + ' 打出【' + CARD_DEFS[key].name + '】' + (tgt0 && key !== 'nanman' && key !== 'wanjian' && key !== 'taoyuan' && key !== 'wugu' && key !== 'wuzhong' ? (' → ' + this.pLabel(tgt0)) : ''));

    if (p.hero === 'huangyueying') {
      p.hand.push(...this.drawCards(1));
      this.addLog('📜 黄月英【集智】摸 1 张牌');
    }

    if (key === 'nanman' || key === 'wanjian' || key === 'taoyuan') {
      this.launchAoe(p, key, CARD_DEFS[key].name, [card]);
      return;
    }
    if (key === 'wugu') {
      const alive = this.alivePlayers();
      const pool = this.drawCards(alive.length);
      this.addLog('🌾 【五谷丰登】亮出 ' + pool.map(cardLabel).join('、'));
      const start = alive.findIndex(x => x.seat === p.seat);
      const order = alive.map((_, i) => alive[(start + i) % alive.length].seat);
      this.tasks.unshift({ type: 'wugu_pick', order, idx: 0, pool });
      return;
    }
    if (key === 'tiesuo') {
      const list = Array.from(new Set(targetSeats)).slice(0, 2).map(s => this.pBySeat(s)).filter(Boolean);
      for (let i = list.length - 1; i >= 0; i--) {
        const tp = list[i];
        this.tasks.unshift({
          type: 'fn',
          run: () => {
            this.askWuxie('铁索连环', tp, (canceled) => {
              if (!canceled) {
                tp.chained = !tp.chained;
                this.addLog('⛓️ ' + this.pLabel(tp) + (tp.chained ? ' 进入连环横置' : ' 解开连环'));
              }
            });
          },
        });
      }
      return;
    }

    this.askWuxie(CARD_DEFS[key].name, tgt0 || p, (canceled) => {
      if (canceled) {
        this.addLog('🛡️ 【' + CARD_DEFS[key].name + '】被【无懈可击】抵消！');
        return;
      }
      if (key === 'wuzhong') {
        p.hand.push(...this.drawCards(2));
        this.addLog('🎁 ' + this.pLabel(p) + ' 无中生有摸 2 张牌');
      } else if (key === 'guohe' || key === 'shunshou') {
        if (!tgt0.alive) return;
        const stolen = this.pickCardFromTargetAutoOrHand(tgt0);
        if (stolen) {
          if (key === 'shunshou') p.hand.push(stolen);
          else this.discardCards([stolen]);
          this.addLog((key === 'shunshou' ? '🐑 顺手牵羊获得 ' : '🔥 过河拆桥弃置 ') + this.pLabel(tgt0) + ' 的 ' + (stolen.slot ? ('【' + stolen.name + '】') : '1 张牌'));
        }
      } else if (key === 'juedou') {
        this.tasks.unshift({ type: 'juedou_step', atkSeat: tgt0.seat, defSeat: p.seat, need: p.hero === 'lvbu' ? 2 : 1, sourceCards: [card] });
      } else if (key === 'jiedao') {
        const holder = this.pBySeat(targetSeats[0]);
        const vic = this.pBySeat(targetSeats[1]);
        if (!holder.alive || !vic.alive || !holder.equips.weapon) return;
        this.setPrompt({
          kind: 'need_sha', targetSeat: holder.seat, title: '借刀杀人',
          msg: '请对 ' + this.pLabel(vic) + ' 打出 1 张【杀】，否则把武器交给 ' + this.pLabel(p),
          onResolve: (ans) => {
            if (ans.uid) {
              const sc = this.removeHandUid(holder, ans.uid);
              if (sc && this.isSlashCard(sc, holder)) {
                this.discardCards([sc]);
                this.tasks.unshift({ type: 'slash_target', fromSeat: holder.seat, toSeat: vic.seat, card: sc, dmg: 1, sourceCards: [sc], liuliChecked: false });
                return;
              }
            }
            const wp = this.removeAnyCardFromZone(holder, 'equip', 'weapon');
            if (wp) { p.hand.push(wp); this.addLog('🗡️ ' + this.pLabel(holder) + ' 交出武器【' + wp.name + '】给 ' + this.pLabel(p)); }
          },
        });
      } else if (key === 'huogong') {
        if (!tgt0.alive || !tgt0.hand.length) return;
        const shown = tgt0.hand[Math.floor(Math.random() * tgt0.hand.length)];
        this.addLog('🔥 火攻展示 ' + this.pLabel(tgt0) + ' 手牌：' + cardLabel(shown));
        const match = p.hand.find(c => c.suit === shown.suit);
        if (match) {
          this.setPrompt({
            kind: 'yesno', targetSeat: p.seat, title: '火攻弃牌',
            msg: this.pLabel(tgt0) + ' 展示了 ' + cardLabel(shown) + '，是否弃 1 张同花色牌造成 1 点火焰伤害？',
            onResolve: (ans) => {
              if (ans.yes) {
                const mc = p.hand.find(c => c.suit === shown.suit);
                if (mc) {
                  this.removeHandUid(p, mc.uid);
                  this.discardCards([mc]);
                  this.tasks.unshift({ type: 'damage', fromSeat: p.seat, toSeat: tgt0.seat, amount: 1, elem: 'fire', sourceCards: [] });
                }
              }
            },
          });
        } else {
          this.addLog('🔥 你手中无同花色手牌，火攻未能奏效');
        }
      }
    });
  }

  pickCardFromTargetAutoOrHand(tgt) {
    if (tgt.judges.length) return this.removeAnyCardFromZone(tgt, 'judge', tgt.judges[0].uid);
    for (const s of ['armor', 'weapon', 'horsePlus', 'horseMinus']) {
      if (tgt.equips[s]) return this.removeAnyCardFromZone(tgt, 'equip', s);
    }
    if (tgt.hand.length) return this.removeAnyCardFromZone(tgt, 'hand', tgt.hand[0].uid);
    return null;
  }

  execJuedouStep(t) {
    const cur = this.pBySeat(t.atkSeat);
    const opp = this.pBySeat(t.defSeat);
    if (!cur || !cur.alive || !opp || !opp.alive) return;
    const need = opp.hero === 'lvbu' ? 2 : 1;
    const askCount = (left) => {
      if (left <= 0) {
        this.tasks.unshift({ type: 'juedou_step', atkSeat: opp.seat, defSeat: cur.seat, sourceCards: t.sourceCards });
        return;
      }
      this.setPrompt({
        kind: 'need_sha', targetSeat: cur.seat, title: '决斗响应（需杀×' + left + '）',
        msg: '决斗中，请打出【杀】响应（否则受到 1 点伤害）',
        onResolve: (ans) => {
          if (ans.uid) {
            const c = this.removeHandUid(cur, ans.uid);
            if (c && this.isSlashCard(c, cur)) {
              this.discardCards([c]);
              askCount(left - 1);
              return;
            }
          }
          this.tasks.unshift({ type: 'damage', fromSeat: opp.seat, toSeat: cur.seat, amount: 1, elem: 'normal', sourceCards: t.sourceCards });
        },
      });
    };
    askCount(need);
  }

  launchAoe(source, key, name, sourceCards) {
    const alive = this.alivePlayers();
    const start = alive.findIndex(x => x.seat === source.seat);
    const targets = [];
    for (let i = (key === 'taoyuan' ? 0 : 1); i < alive.length; i++) {
      targets.push(alive[(start + i) % alive.length].seat);
    }
    if (!targets.length) return;
    this.tasks.unshift({ type: 'aoe_step', sourceSeat: source.seat, key, name, targets, idx: 0, sourceCards });
  }

  execAoeStep(t) {
    if (t.idx >= t.targets.length) return;
    const tgt = this.pBySeat(t.targets[t.idx]);
    t.idx++;
    if (!tgt || !tgt.alive) {
      this.tasks.unshift(t);
      return;
    }
    this.tasks.unshift(t);
    this.askWuxie(t.name, tgt, (canceled) => {
      if (canceled) {
        this.addLog('🛡️ 【无懈可击】令 ' + this.pLabel(tgt) + ' 免受【' + t.name + '】影响');
        return;
      }
      if (t.key === 'taoyuan') {
        if (tgt.hp < tgt.maxHp) {
          tgt.hp++;
          this.addLog('🍑 ' + this.pLabel(tgt) + ' 桃园结义回复 1 血');
        }
        return;
      }
      if (tgt.equips.armor && tgt.equips.armor.key === 'tengjia') {
        this.addLog('🌿 ' + this.pLabel(tgt) + ' 的【藤甲】抵消【' + t.name + '】！');
        return;
      }
      const needKind = t.key === 'nanman' ? 'need_sha' : 'need_shan';
      this.setPrompt({
        kind: needKind, targetSeat: tgt.seat, title: t.name + '响应',
        msg: '请打出一张' + (t.key === 'nanman' ? '【杀】' : '【闪】') + '应对 ' + t.name,
        onResolve: (ans) => {
          if (ans.uid) {
            const c = this.removeHandUid(tgt, ans.uid);
            const ok = c && (t.key === 'nanman' ? this.isSlashCard(c, tgt) : this.isShanCard(c, tgt));
            if (ok) { this.discardCards([c]); return; }
          }
          this.tasks.unshift({ type: 'damage', fromSeat: t.sourceSeat, toSeat: tgt.seat, amount: 1, elem: 'normal', sourceCards: t.sourceCards });
        },
      });
    });
  }

  execWuguPick(t) {
    if (t.idx >= t.order.length || !t.pool.length) {
      this.discardCards(t.pool);
      return;
    }
    const tgt = this.pBySeat(t.order[t.idx]);
    t.idx++;
    if (!tgt || !tgt.alive) { this.tasks.unshift(t); return; }
    this.tasks.unshift(t);
    this.askWuxie('五谷丰登', tgt, (canceled) => {
      if (canceled) return;
      this.setPrompt({
        kind: 'wugu', targetSeat: tgt.seat, pool: t.pool, title: '五谷丰登选牌',
        msg: '请挑选 1 张牌收入手牌',
        onResolve: (ans) => {
          const i = Math.max(0, Math.min(t.pool.length - 1, parseInt(ans.pickIdx, 10) || 0));
          const got = t.pool.splice(i, 1)[0];
          if (got) {
            tgt.hand.push(got);
            this.addLog('🌾 ' + this.pLabel(tgt) + ' 从五谷丰登拿走 ' + cardLabel(got));
          }
        },
      });
    });
  }

  advanceTurnNext() {
    if (this.checkVictory()) return;
    for (let s = 1; s <= this.players.length; s++) {
      const nextIdx = (this.turnIdx + s) % this.players.length;
      if (nextIdx <= this.turnIdx) this.round++;
      if (this.players[nextIdx].alive) {
        this.turnIdx = nextIdx;
        this.startPlayerTurn(this.players[nextIdx]);
        return;
      }
    }
  }

  // ==================== 胜负判定 ====================
  checkVictory() {
    if (this.over) return true;
    const alive = this.alivePlayers();
    if (this.mode === 'duel1v1' || this.mode === 'team2v2') {
      const camps = new Set(alive.map(p => p.role));
      if (camps.size <= 1) {
        const winRole = alive[0] ? alive[0].role : 'blue';
        const winners = this.players.filter(p => p.role === winRole).map(p => p.seat);
        const label = this.mode === 'duel1v1' ? (alive[0].name + ' 单挑获胜！') : ((winRole === 'blue' ? '🔵 蓝队' : '🔴 红队') + ' 赢得 2v2 胜利！');
        this.finishGame(winners, label);
        return true;
      }
      return false;
    }

    const lord = this.players.find(p => p.role === 'lord');
    const aliveRebels = alive.filter(p => p.role === 'rebel');
    const aliveSpies = alive.filter(p => p.role === 'spy');
    if (!lord || !lord.alive) {
      if (alive.length === 1 && alive[0].role === 'spy') {
        this.finishGame([alive[0].seat], '🎭 内奸 ' + this.pLabel(alive[0]) + ' 清光全场独吞天下获胜！');
      } else {
        const winners = this.players.filter(p => p.role === 'rebel').map(p => p.seat);
        this.finishGame(winners, '⚔️ 主公已阵亡！反贼阵营推翻暴政获胜！');
      }
      return true;
    }
    if (aliveRebels.length === 0 && aliveSpies.length === 0) {
      const winners = this.players.filter(p => p.role === 'lord' || p.role === 'loyal').map(p => p.seat);
      this.finishGame(winners, '👑 天下归心！主公与忠臣消灭全部反内获胜！');
      return true;
    }
    return false;
  }

  finishGame(winnerSeats, msg) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.pending = null;
    this.clearTimers();
    this.players.forEach(p => { p.roleRevealed = true; });
    this.addLog('🏆 ' + msg);
    this.broadcastAll();
    const reveal = this.players.map(p => this.pLabel(p) + '【' + ROLE_NAMES[p.role].name + '】').join(' · ');
    this.ctx.finishRound({
      t: 'Gover',
      game: 'sanguosha',
      winners: winnerSeats,
      msg: msg + '\n身份揭晓：' + reveal,
    }, winnerSeats);
    this.ctx.endGame();
  }

  // ==================== 机器人响应 AI ====================
  botRespondWuxie(bot) {
    const pr = this.pending;
    if (!pr || pr.kind !== 'wuxie' || pr.passed.has(bot.seat)) return;
    const tgt = pr.targetSeatRef !== null ? this.pBySeat(pr.targetSeatRef) : null;
    const isHelpfulTrick = pr.trickName === '无中生有' || pr.trickName === '桃园结义';
    const wantNegate = tgt && (isHelpfulTrick ? this.isEnemy(bot, tgt) : !this.isEnemy(bot, tgt));
    const shouldAct = (!pr.canceled && wantNegate) || (pr.canceled && !wantNegate);
    const wx = bot.hand.find(c => c.key === 'wuxie');
    if (shouldAct && wx) {
      this.playWuxieFrom(bot, wx.uid);
    } else {
      pr.passed.add(bot.seat);
      if (this.alivePlayers().every(p => !p.hand.some(c => c.key === 'wuxie') || pr.passed.has(p.seat))) {
        this.finishWuxie();
      }
    }
  }

  botRespondPrompt(bot, pr) {
    if (this.pending !== pr) return;
    if (pr.kind === 'play') {
      // 1) 回血
      if (bot.hp < bot.maxHp) {
        const tao = bot.hand.find(c => c.key === 'tao');
        if (tao) { this.resolvePending({ action: { uid: tao.uid } }); return; }
      }
      // 2) 装备
      const eq = bot.hand.find(c => c.cat === 'equip');
      if (eq) { this.resolvePending({ action: { uid: eq.uid } }); return; }
      // 3) 锦囊
      const wuzhong = bot.hand.find(c => c.key === 'wuzhong');
      if (wuzhong) { this.resolvePending({ action: { uid: wuzhong.uid } }); return; }
      const enemies = this.alivePlayers().filter(o => this.isEnemy(bot, o));
      const aoe = bot.hand.find(c => c.key === 'nanman' || c.key === 'wanjian');
      if (aoe && enemies.length >= 2) { this.resolvePending({ action: { uid: aoe.uid } }); return; }
      const guohe = bot.hand.find(c => c.key === 'guohe');
      const gTgt = enemies.find(e => e.hand.length || Object.values(e.equips).some(Boolean));
      if (guohe && gTgt) { this.resolvePending({ action: { uid: guohe.uid, targets: [gTgt.seat] } }); return; }
      const lebu = bot.hand.find(c => c.key === 'lebu');
      const lTgt = enemies.find(e => !e.judges.some(j => j.key === 'lebu'));
      if (lebu && lTgt) { this.resolvePending({ action: { uid: lebu.uid, targets: [lTgt.seat] } }); return; }
      // 4) 杀攻击范围内敌人
      if (bot.slashUsed < this.slashLimit(bot)) {
        const sha = bot.hand.find(c => this.isSlashCard(c, bot));
        const sTgt = enemies.find(e => this.canSlashTarget(bot, e));
        if (sha && sTgt) {
          this.resolvePending({ action: { uid: sha.uid, targets: [sTgt.seat] } });
          return;
        }
      }
      this.resolvePending({ endPlay: true });
      return;
    }

    if (pr.kind === 'need_shan') {
      const shan = bot.hand.find(c => this.isShanCard(c, bot));
      this.resolvePending(shan ? { uid: shan.uid } : {});
    } else if (pr.kind === 'need_sha') {
      const sha = bot.hand.find(c => this.isSlashCard(c, bot));
      this.resolvePending(sha ? { uid: sha.uid } : {});
    } else if (pr.kind === 'save_dying') {
      const dying = this.pBySeat(pr.dyingSeat);
      const helpFriend = dying && (dying.seat === bot.seat || !this.isEnemy(bot, dying));
      const card = helpFriend ? bot.hand.find(c => this.isTaoCard(c, bot, dying.seat !== bot.seat) || (dying.seat === bot.seat && c.key === 'jiu')) : null;
      this.resolvePending(card ? { uid: card.uid } : {});
    } else if (pr.kind === 'discard') {
      const excess = bot.hand.slice().sort((a, b) => (a.key === 'tao' || a.key === 'shan' ? 1 : 0) - (b.key === 'tao' || b.key === 'shan' ? 1 : 0))
        .slice(0, pr.need).map(c => c.uid);
      this.resolvePending({ uids: excess });
    } else if (pr.kind === 'yesno') {
      this.resolvePending({ yes: true });
    } else if (pr.kind === 'wugu') {
      this.resolvePending({ pickIdx: 0 });
    } else if (pr.kind === 'tuxi') {
      const tgts = this.alivePlayers().filter(o => this.isEnemy(bot, o) && o.hand.length > 0).slice(0, 2).map(x => x.seat);
      this.resolvePending({ targets: tgts });
    } else if (pr.kind === 'fanjian_suit') {
      this.resolvePending({ suit: 's' });
    } else if (pr.kind === 'ganglie') {
      this.resolvePending({ discardTwo: bot.hand.length >= 2 });
    } else {
      this.resolvePending({});
    }
  }

  // ==================== 消息入口与视野同步 ====================
  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.pBySeat(rawPlayer.seat);
    if (!p) return;

    if (this.phase === 'hero_pick' && data.pickHero) {
      this.pickHero(p, String(data.pickHero));
      return;
    }

    if (!p.alive || !this.pending) return;

    if (this.pending.kind === 'wuxie') {
      if (data.wuxieUid) this.playWuxieFrom(p, data.wuxieUid);
      else if (data.passWuxie) {
        this.pending.passed.add(p.seat);
        if (this.alivePlayers().every(x => !x.hand.some(c => c.key === 'wuxie') || this.pending.passed.has(x.seat))) {
          this.finishWuxie();
        }
      }
      return;
    }

    if (this.pending.targetSeat === p.seat) {
      this.resolvePending(data);
    }
  }

  broadcastAll() {
    for (const p of this.players) {
      if (p.isBot || !p.player.conn) continue;
      this.ctx.sendTo(p.player, this.buildStateFor(p));
    }
  }

  buildStateFor(viewer) {
    const turnP = this.players[this.turnIdx];
    const pr = this.pending;
    let promptForMe = null;
    if (pr) {
      if (pr.kind === 'wuxie' && !pr.passed.has(viewer.seat) && viewer.hand.some(c => c.key === 'wuxie')) {
        promptForMe = { kind: 'wuxie', trickName: pr.trickName, targetLabel: pr.targetLabel, canceled: pr.canceled };
      } else if (pr.targetSeat === viewer.seat) {
        promptForMe = {
          kind: pr.kind, title: pr.title, msg: pr.msg,
          need: pr.need || 0, dyingSeat: pr.dyingSeat, defSeat: pr.defSeat,
          cands: pr.cands || null,
          judgeCard: pr.judgeCard ? cardLabel(pr.judgeCard) : null,
          pool: pr.pool || null,
        };
      }
    }

    return {
      t: 'Gstate',
      game: 'sanguosha',
      mode: this.mode,
      round: this.round,
      phase: this.phase,
      deckCount: this.deck.length,
      turnSeat: turnP ? turnP.seat : -1,
      waitingLabel: pr ? (pr.kind === 'wuxie' ? '等待无懈可击…' : ('等待 ' + this.pLabel(this.pBySeat(pr.targetSeat)) + '：' + pr.title)) : '',
      promptForMe,
      heroChoices: this.phase === 'hero_pick' && !viewer.hero ? viewer.heroChoices : null,
      yourSeat: viewer.seat,
      yourRole: ROLE_NAMES[viewer.role],
      yourHand: viewer.hand,
      logs: this.logs.slice(-16),
      players: this.players.map(p => ({
        seat: p.seat,
        no: p.no,
        name: p.name,
        isBot: p.isBot,
        alive: p.alive,
        hp: p.hp,
        maxHp: p.maxHp,
        chained: p.chained,
        hero: p.hero ? HERO_MAP[p.hero] : null,
        roleInfo: (p.roleRevealed || p.seat === viewer.seat || this.over) ? ROLE_NAMES[p.role] : null,
        handCount: p.hand.length,
        equips: p.equips,
        judges: p.judges,
        online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
      })),
    };
  }

  onPlayerLeave(rawPlayer) {
    const p = this.pBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    p.isBot = true;
    this.addLog(p.name + ' 离开对局，已交由托管 AI 继续作战');
    if (this.phase === 'hero_pick' && !p.hero) {
      this.pickHero(p, p.heroChoices[0].id);
    } else if (this.pending && this.pending.targetSeat === p.seat) {
      this.botRespondPrompt(p, this.pending);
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
  id: 'sanguosha',
  name: '三国杀',
  category: 'cards',
  seats: 8,
  fillTo: 5,
  minHumans: 1,
  allowBots: true,
  modes: [
    { id: 'identity5', name: '5人标准身份局', fillTo: 5, desc: '1主公 1忠臣 2反贼 1内奸，完整军争牌堆+24经典武将' },
    { id: 'identity8', name: '8人军争身份局', fillTo: 8, desc: '1主公 2忠臣 4反贼 1内奸，大场面勾心斗角' },
    { id: 'team2v2', name: '2v2 欢乐排位', fillTo: 4, desc: '红蓝双阵营对决，击杀队友补牌配合' },
    { id: 'duel1v1', name: '1v1 单挑决斗', fillTo: 2, desc: '两人快节奏正面对决' },
  ],
  desc: '2–8人全套军争规则 · 24经典武将 · 嵌套无懈/改判/求桃 · AI陪玩',
};
exports.Room = SanguoshaRoom;
exports.HEROES = HEROES;
exports.CARD_DEFS = CARD_DEFS;
