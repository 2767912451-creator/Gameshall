// 炸弹猫（Exploding Kittens）：经典模式 & 僵尸猫模式（Zombie Kittens），支持 2–5 人与机器人陪玩
'use strict';
const { shuffle } = require('./duel');

const CARDS = {
  exploding:   { id: 'exploding',   name: '炸弹猫',   emoji: '💣', kind: 'hazard', desc: '抽到即爆炸，需用拆除/僵尸猫保命' },
  defuse:      { id: 'defuse',      name: '拆除',     emoji: '🛠️', kind: 'save',   desc: '解除炸弹并将它秘密插回牌库指定位置' },
  zombie:      { id: 'zombie',      name: '僵尸猫',   emoji: '🧟', kind: 'save',   desc: '防炸并塞回炸弹；或主动打出复活 1 名阵亡玩家' },
  skip:        { id: 'skip',        name: '跳过',     emoji: '⏭️', kind: 'action', desc: '免抽牌直接结束本回合（仅抵消 1 次回合）' },
  super_skip:  { id: 'super_skip',  name: '超级跳过', emoji: '⚡', kind: 'action', desc: '立刻清零当前所有叠加回合，一张也不用抽' },
  attack:      { id: 'attack',      name: '攻击',     emoji: '⚔️', kind: 'action', desc: '结束本回合免抽牌，令下家连续行动 +2 回合' },
  attack_dead: { id: 'attack_dead', name: '亡者攻击', emoji: '💀', kind: 'action', desc: '场上有阵亡者可用：令下家承受 阵亡人数×3 个回合' },
  shuffle:     { id: 'shuffle',     name: '洗牌',     emoji: '🔀', kind: 'action', desc: '彻底洗乱当前牌库顺序' },
  future:      { id: 'future',      name: '预见未来', emoji: '🔮', kind: 'action', desc: '私密偷看牌库顶部 3 张牌的顺序' },
  dig_deeper:  { id: 'dig_deeper',  name: '深入挖掘', emoji: '⛏️', kind: 'action', desc: '看牌库顶牌：收下它，或退回并强制改抽第 2 张' },
  favor:       { id: 'favor',       name: '帮个忙',   emoji: '🤝', kind: 'action', desc: '指定一名对手，由对方自选 1 张牌交给你' },
  feed_dead:   { id: 'feed_dead',   name: '喂食亡灵', emoji: '🍖', kind: 'now',    desc: '随时可用：指定 1 名阵亡玩家，其余存活玩家各送他 1 张牌' },
  grave_robber:{ id: 'grave_robber',name: '盗墓贼',   emoji: '🪦', kind: 'action', desc: '场上有阵亡者可用：所有有牌的阵亡者各自洗 1 张牌回牌库' },
  clone:       { id: 'clone',       name: '克隆',     emoji: '🧪', kind: 'action', desc: '复制弃牌堆最顶上那张（非克隆）行动牌的效果' },
  clairvoyance:{ id: 'clairvoyance',name: '通灵透视', emoji: '👁️', kind: 'now',    desc: '别人用僵尸猫塞回炸弹时打出，偷看具体插入位置' },
  nope:        { id: 'nope',        name: '不行',     emoji: '🚫', kind: 'nope',   desc: '随时打断作废刚出的行动牌（可对不行再出不行）' },
  cat_taco:    { id: 'cat_taco',    name: '卷饼猫',   emoji: '🌮', kind: 'cat',    desc: '凑齐 2 张随机偷牌，3 张点名偷牌' },
  cat_beard:   { id: 'cat_beard',   name: '胡子猫',   emoji: '🧔', kind: 'cat',    desc: '凑齐 2 张随机偷牌，3 张点名偷牌' },
  cat_melon:   { id: 'cat_melon',   name: '西瓜猫',   emoji: '🍉', kind: 'cat',    desc: '凑齐 2 张随机偷牌，3 张点名偷牌' },
  cat_potato:  { id: 'cat_potato',  name: '土豆猫',   emoji: '🥔', kind: 'cat',    desc: '凑齐 2 张随机偷牌，3 张点名偷牌' },
  cat_rainbow: { id: 'cat_rainbow', name: '彩虹猫',   emoji: '🌈', kind: 'cat',    desc: '凑齐 2 张随机偷牌，3 张点名偷牌' },
};

const NOPE_HUMAN_MS = 3200;
const NOPE_BOT_ONLY_MS = 450;
const CHOICE_TIMEOUT_MS = 18000;

function makeCard(uid, id) {
  const meta = CARDS[id];
  return { uid, id, name: meta.name, emoji: meta.emoji, kind: meta.kind, desc: meta.desc };
}

class KittensRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.mode = (ctx.gameMode && ctx.gameMode() === 'zombie') ? 'zombie' : 'classic';
    this.score = ctx.room.score || (ctx.room.score = Object.create(null));
    this.players = ctx.players().slice(0, 5).map((p, index) => ({
      seat: p.seat,
      index,
      name: p.name,
      player: p,
      isBot: Boolean(p.isBot),
      alive: true,
      hand: [],
      heldBomb: null, // 僵尸猫模式阵亡玩家面前的炸弹猫
    }));
    this.deck = [];
    this.discard = [];
    this.lastActionCard = null;
    this.turnIdx = 0;
    this.turnsLeft = 1;
    this.phase = 'play'; // play | nope | chooseGive | digChoice | insertBomb | done
    this.pending = null;
    this.gives = []; // [{ seat, toSeat, intoDeck, reason }]
    this.digState = null; // { seat, card }
    this.insertState = null; // { seat, bombCard, clairvoyantSeats: Set<number> }
    this.notice = '';
    this.logs = [];
    this.over = false;
    this.timers = new Set();
    this.uidSeq = 1;
    this.botOnlySpeed = false;
  }

  newCard(id) {
    return makeCard(this.uidSeq++, id);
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

  addLog(text) {
    this.logs.push(text);
    if (this.logs.length > 30) this.logs.shift();
  }

  start() {
    this.setupDeck();
    this.turnIdx = 0;
    this.turnsLeft = 1;
    this.phase = 'play';
    this.addLog(
      (this.mode === 'zombie' ? '🧟 僵尸猫模式' : '💣 经典模式') +
      '开局！牌库共 ' + this.deck.length + ' 张，内含 ' + (this.players.length - 1) + ' 张炸弹猫'
    );
    this.broadcastAll();
    this.driveBot();
  }

  setupDeck() {
    const n = this.players.length;
    const poolIds = [];
    const pushN = (id, count) => { for (let i = 0; i < count; i++) poolIds.push(id); };

    if (this.mode === 'zombie') {
      pushN('skip', 3);
      pushN('super_skip', 2);
      pushN('attack', 3);
      pushN('attack_dead', 3);
      pushN('shuffle', 4);
      pushN('future', 4);
      pushN('dig_deeper', 4);
      pushN('feed_dead', 3);
      pushN('grave_robber', 3);
      pushN('clone', 3);
      pushN('clairvoyance', 3);
      pushN('nope', 5);
    } else {
      pushN('skip', 4);
      pushN('attack', 4);
      pushN('shuffle', 4);
      pushN('future', 5);
      pushN('favor', 4);
      pushN('nope', 5);
    }
    ['cat_taco', 'cat_beard', 'cat_melon', 'cat_potato', 'cat_rainbow'].forEach(c => pushN(c, 4));

    const mainCards = shuffle(poolIds.map(id => this.newCard(id)));
    const saveId = this.mode === 'zombie' ? 'zombie' : 'defuse';

    // 每人发 1 张保命牌 + 7 张常规牌
    for (const p of this.players) {
      p.hand.push(this.newCard(saveId));
      for (let i = 0; i < 7; i++) {
        if (mainCards.length) p.hand.push(mainCards.pop());
      }
      this.sortHand(p.hand);
    }

    // 剩余 2 张保命牌 + (人数 - 1) 张炸弹猫洗入牌库
    const deckCards = mainCards;
    for (let i = 0; i < 2; i++) deckCards.push(this.newCard(saveId));
    for (let i = 0; i < n - 1; i++) deckCards.push(this.newCard('exploding'));
    this.deck = shuffle(deckCards);
  }

  sortHand(hand) {
    const order = [
      'defuse', 'zombie', 'nope', 'clairvoyance', 'super_skip', 'skip',
      'attack', 'attack_dead', 'dig_deeper', 'future', 'shuffle',
      'favor', 'feed_dead', 'grave_robber', 'clone',
      'cat_taco', 'cat_beard', 'cat_melon', 'cat_potato', 'cat_rainbow',
    ];
    hand.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id) || a.uid - b.uid);
  }

  playerBySeat(seat) {
    return this.players.find(p => p.seat === seat) || null;
  }

  livingPlayers() {
    return this.players.filter(p => p.alive);
  }

  deadPlayers() {
    return this.players.filter(p => !p.alive);
  }

  nextLivingIndex(fromIdx) {
    const n = this.players.length;
    for (let step = 1; step <= n; step++) {
      const idx = (fromIdx + step) % n;
      if (this.players[idx].alive) return idx;
    }
    return fromIdx;
  }

  currentPlayer() {
    return this.players[this.turnIdx];
  }

  broadcastAll(customNotice) {
    if (customNotice !== undefined) this.notice = customNotice;
    const topDiscard = this.discard.length ? this.discard[this.discard.length - 1] : null;
    for (const viewer of this.players) {
      if (!viewer.player.conn && !viewer.isBot) continue;
      if (viewer.isBot) continue;
      const myGive = this.phase === 'chooseGive' ? this.gives.find(g => g.seat === viewer.seat) : null;
      const pending = this.pending ? {
        actorSeat: this.pending.actorSeat,
        label: this.pending.label,
        canceled: this.pending.canceled,
        nopeCount: this.pending.nopeCount,
        passed: Array.from(this.pending.passed),
        canNope: this.canPlayNope(viewer),
        hasPassed: this.pending.passed.has(viewer.seat),
        remainingMs: Math.max(0, this.pending.resolveAt - Date.now()),
      } : null;

      this.ctx.sendTo(viewer.player, {
        t: 'Gstate',
        game: 'kittens',
        mode: this.mode,
        yourSeat: viewer.seat,
        phase: this.phase,
        turnSeat: this.currentPlayer().seat,
        turnsLeft: this.turnsLeft,
        deckCount: this.deck.length,
        discardCount: this.discard.length,
        topDiscard,
        cloneTarget: this.lastActionCard,
        hand: viewer.hand,
        notice: this.notice,
        logs: this.logs.slice(-12),
        pending,
        chooseGive: myGive ? {
          reason: myGive.reason,
          toName: myGive.intoDeck ? '牌库' : (this.playerBySeat(myGive.toSeat) || {}).name,
        } : null,
        digCard: (this.phase === 'digChoice' && this.digState && this.digState.seat === viewer.seat)
          ? this.digState.card : null,
        insertBomb: this.phase === 'insertBomb' ? {
          seat: this.insertState.seat,
          deckCount: this.deck.length,
          isMine: this.insertState.seat === viewer.seat,
          canClairvoyance: this.mode === 'zombie' &&
            viewer.seat !== this.insertState.seat &&
            viewer.hand.some(c => c.id === 'clairvoyance') &&
            !this.insertState.clairvoyantSeats.has(viewer.seat),
        } : null,
        players: this.players.map(p => ({
          seat: p.seat,
          name: p.name,
          isBot: p.isBot,
          alive: p.alive,
          online: p.isBot ? true : Boolean(p.player.conn && !p.player.conn.closed),
          handCount: p.hand.length,
          hasHeldBomb: Boolean(p.heldBomb),
        })),
      });
    }
  }

  canPlayNope(player) {
    if (!this.pending || this.phase !== 'nope') return false;
    if (player.seat === this.pending.lastNopeSeat) return false;
    return player.hand.some(c => c.id === 'nope');
  }

  discardCard(player, uid) {
    const idx = player.hand.findIndex(c => c.uid === uid);
    if (idx < 0) return null;
    const [card] = player.hand.splice(idx, 1);
    this.discard.push(card);
    if (!['clone', 'nope', 'defuse', 'zombie', 'clairvoyance'].includes(card.id) && card.kind !== 'cat') {
      this.lastActionCard = card;
    }
    return card;
  }

  onAction(rawPlayer, data) {
    if (this.over || !data || typeof data !== 'object') return;
    const p = this.playerBySeat(rawPlayer.seat);
    if (!p) return;

    // 1) 通灵透视（僵尸猫插回炸弹期间随时打出）
    if (data.clairvoyance && this.phase === 'insertBomb' && this.mode === 'zombie') {
      if (p.seat === this.insertState.seat) return;
      const card = p.hand.find(c => c.id === 'clairvoyance');
      if (!card || this.insertState.clairvoyantSeats.has(p.seat)) return;
      this.discardCard(p, card.uid);
      this.insertState.clairvoyantSeats.add(p.seat);
      this.addLog('👁️ ' + p.name + ' 打出了「通灵透视」，准备偷看炸弹位置');
      this.broadcastAll();
      return;
    }

    // 2) 不行 (Nope) 窗口响应
    if (this.phase === 'nope' && this.pending) {
      if (data.nope) {
        if (!this.canPlayNope(p)) return;
        const card = p.hand.find(c => c.id === 'nope');
        if (!card) return;
        this.discardCard(p, card.uid);
        this.pending.canceled = !this.pending.canceled;
        this.pending.nopeCount++;
        this.pending.lastNopeSeat = p.seat;
        this.pending.passed.clear();
        this.pending.passed.add(p.seat);
        const stateMsg = this.pending.canceled ? '被作废' : '反制恢复生效';
        this.addLog('🚫 ' + p.name + ' 打出「不行」，【' + this.pending.label + '】' + stateMsg + '！');
        this.restartNopeTimer();
        this.broadcastAll();
        return;
      }
      if (data.passNope) {
        if (p.seat === this.pending.lastNopeSeat) return;
        this.pending.passed.add(p.seat);
        if (this.allHumansPassedNope()) {
          this.clearTimers();
          this.resolvePending();
        } else {
          this.broadcastAll();
        }
        return;
      }
    }

    // 3) 随时卡牌：喂食亡灵 (feed_dead [NOW])
    if (data.play && this.mode === 'zombie' && this.phase === 'play') {
      const uids = Array.isArray(data.uids) ? data.uids : [];
      if (uids.length === 1) {
        const card = p.hand.find(c => c.uid === uids[0]);
        if (card && card.id === 'feed_dead') {
          this.tryPlayFeedDead(p, card, data.targetSeat);
          return;
        }
      }
    }

    // 4) 选牌上交（帮个忙 / 喂食亡灵 / 盗墓贼）
    if (this.phase === 'chooseGive' && data.giveUid) {
      const gIdx = this.gives.findIndex(g => g.seat === p.seat);
      if (gIdx < 0) return;
      const g = this.gives[gIdx];
      const cIdx = p.hand.findIndex(c => c.uid === data.giveUid);
      if (cIdx < 0) return;
      const [card] = p.hand.splice(cIdx, 1);
      this.gives.splice(gIdx, 1);
      if (g.intoDeck) {
        const pos = Math.floor(Math.random() * (this.deck.length + 1));
        this.deck.splice(pos, 0, card);
        this.addLog('🪦 ' + p.name + ' 将 1 张手牌洗入牌库');
      } else {
        const rec = this.playerBySeat(g.toSeat);
        if (rec) {
          rec.hand.push(card);
          this.sortHand(rec.hand);
          this.ctx.sendTo(rec.player, { t: 'Gpeek', title: p.name + ' 交给你的牌', cards: [card] });
          this.addLog('🤝 ' + p.name + ' 交给了 ' + rec.name + ' 一张牌');
        }
      }
      if (!this.gives.length) {
        this.clearTimers();
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
      } else {
        this.broadcastAll();
        this.driveGiveBots();
      }
      return;
    }

    // 5) 深入挖掘选择
    if (this.phase === 'digChoice' && this.digState && p.seat === this.digState.seat) {
      if (typeof data.keep !== 'boolean') return;
      this.clearTimers();
      const card = this.digState.card;
      this.digState = null;
      if (data.keep) {
        p.hand.push(card);
        this.sortHand(p.hand);
        this.addLog('⛏️ ' + p.name + ' 收下了挖掘到的牌，结束本回合');
        this.phase = 'play';
        this.finishSingleTurn();
      } else {
        // 把第1张放回牌库顶，强制抽第2张
        this.deck.push(card);
        const second = this.deck.length >= 2 ? this.deck.splice(this.deck.length - 2, 1)[0] : this.deck.pop();
        this.addLog('⛏️ ' + p.name + ' 放弃顶牌并强制抽取了第 2 张牌');
        this.phase = 'play';
        this.resolveDrawnCard(p, second);
      }
      return;
    }

    // 6) 插回炸弹猫位置
    if (this.phase === 'insertBomb' && this.insertState && p.seat === this.insertState.seat) {
      if (typeof data.pos !== 'number') return;
      this.clearTimers();
      this.finishInsertBomb(data.pos);
      return;
    }

    // 7) 常规自己回合出牌 / 摸牌
    if (this.phase !== 'play' || p.seat !== this.currentPlayer().seat || !p.alive) return;
    if (data.draw) {
      this.drawEndTurn(p);
      return;
    }
    if (data.play) {
      this.handlePlayCards(p, data);
    }
  }

  tryPlayFeedDead(p, card, targetSeat) {
    const dead = this.deadPlayers();
    if (!dead.length) {
      if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '场上没有阵亡玩家，无法使用「喂食亡灵」' });
      return;
    }
    const target = this.playerBySeat(targetSeat);
    if (!target || target.alive) {
      if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '请选择一名阵亡玩家作为喂食对象' });
      return;
    }
    this.discardCard(p, card.uid);
    this.openNopeWindow(p, { type: 'feed_dead', targetSeat: target.seat }, '喂食亡灵 → ' + target.name);
  }

  handlePlayCards(p, data) {
    const uids = Array.isArray(data.uids) ? Array.from(new Set(data.uids)) : [];
    const cards = uids.map(uid => p.hand.find(c => c.uid === uid)).filter(Boolean);
    if (!cards.length || cards.length !== uids.length) return;

    // 组合猫卡（2张相同盲偷 / 3张相同点名偷）
    if (cards.length >= 2) {
      const sameCat = cards.every(c => c.kind === 'cat' && c.id === cards[0].id);
      if (!sameCat || (cards.length !== 2 && cards.length !== 3)) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '多张出牌仅支持 2 张或 3 张同款猫咪卡' });
        return;
      }
      const target = this.playerBySeat(data.targetSeat);
      if (!target || target.seat === p.seat || !target.hand.length) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '请选择一名有手牌的其他玩家' });
        return;
      }
      if (cards.length === 3 && (!data.wishId || !CARDS[data.wishId] || data.wishId === 'exploding')) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '三张同猫需要点名一种要抢的牌' });
        return;
      }
      cards.forEach(c => this.discardCard(p, c.uid));
      const label = cards.length === 2
        ? cards[0].name + '×2 盲偷 ' + target.name
        : cards[0].name + '×3 点名向 ' + target.name + ' 索取「' + CARDS[data.wishId].name + '」';
      this.openNopeWindow(p, {
        type: cards.length === 2 ? 'cat2' : 'cat3',
        targetSeat: target.seat,
        wishId: data.wishId || null,
      }, label);
      return;
    }

    const card = cards[0];
    if (card.kind === 'cat' || card.id === 'nope' || card.id === 'defuse' || card.id === 'clairvoyance') {
      if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '这张牌不能单张直接打出' });
      return;
    }

    // 克隆：复制弃牌堆最近一张有效行动牌
    if (card.id === 'clone') {
      const prev = this.lastActionCard;
      if (!prev) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '弃牌堆还没有可克隆的行动牌' });
        return;
      }
      return this.validateAndDispatchSingle(p, card, prev.id, data, true);
    }

    this.validateAndDispatchSingle(p, card, card.id, data, false);
  }

  validateAndDispatchSingle(p, actualCard, effectId, data, isClone) {
    const prefix = isClone ? '🧪 克隆→' : '';
    if (effectId === 'zombie') {
      const dead = this.deadPlayers();
      if (!dead.length) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '场上没有阵亡玩家，僵尸猫请留着保命' });
        return;
      }
      const target = this.playerBySeat(data.targetSeat);
      if (!target || target.alive) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '请选择一名阵亡玩家复活' });
        return;
      }
      this.discardCard(p, actualCard.uid);
      this.openNopeWindow(p, { type: 'resurrect', targetSeat: target.seat }, prefix + '僵尸猫复活 ' + target.name);
      return;
    }
    if (effectId === 'favor') {
      const target = this.playerBySeat(data.targetSeat);
      if (!target || target.seat === p.seat || !target.hand.length) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '请选择一名有手牌的对手' });
        return;
      }
      this.discardCard(p, actualCard.uid);
      this.openNopeWindow(p, { type: 'favor', targetSeat: target.seat }, prefix + '帮个忙 → ' + target.name);
      return;
    }
    if (effectId === 'attack_dead') {
      const dead = this.deadPlayers();
      if (!dead.length) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '场上有阵亡玩家时才能打出「亡者攻击」' });
        return;
      }
      this.discardCard(p, actualCard.uid);
      this.openNopeWindow(p, { type: 'attack_dead', count: dead.length }, prefix + '亡者攻击（×' + (dead.length * 3) + '回合）');
      return;
    }
    if (effectId === 'grave_robber') {
      const deadWithCards = this.deadPlayers().filter(d => d.hand.length > 0);
      if (!deadWithCards.length) {
        if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '目前没有持有手牌的阵亡玩家' });
        return;
      }
      this.discardCard(p, actualCard.uid);
      this.openNopeWindow(p, { type: 'grave_robber' }, prefix + '盗墓贼');
      return;
    }
    if (effectId === 'feed_dead') {
      this.tryPlayFeedDead(p, actualCard, data.targetSeat);
      return;
    }
    if (effectId === 'dig_deeper' && this.deck.length < 2) {
      if (!p.isBot) this.ctx.sendTo(p.player, { t: 'Gerr', msg: '牌库不足 2 张，无法深入挖掘' });
      return;
    }
    this.discardCard(p, actualCard.uid);
    this.openNopeWindow(p, { type: effectId }, prefix + CARDS[effectId].name);
  }

  openNopeWindow(actor, action, label) {
    this.clearTimers();
    this.phase = 'nope';
    this.pending = {
      actorSeat: actor.seat,
      lastNopeSeat: actor.seat,
      action,
      label,
      canceled: false,
      nopeCount: 0,
      passed: new Set([actor.seat]),
      resolveAt: Date.now() + NOPE_HUMAN_MS,
    };
    this.addLog(actor.name + ' 打出了【' + label + '】');
    this.restartNopeTimer();
    this.broadcastAll();
  }

  restartNopeTimer() {
    this.clearTimers();
    if (!this.pending) return;
    const otherHumans = this.players.filter(p => !p.isBot && p.seat !== this.pending.lastNopeSeat && (p.player.conn && !p.player.conn.closed));
    const windowMs = otherHumans.length ? NOPE_HUMAN_MS : NOPE_BOT_ONLY_MS;
    this.pending.resolveAt = Date.now() + windowMs;

    // 机器人考虑是否出「不行」
    this.schedule(() => {
      if (!this.pending || this.phase !== 'nope') return;
      for (const bot of this.players) {
        if (!bot.isBot || bot.seat === this.pending.lastNopeSeat || this.pending.passed.has(bot.seat)) continue;
        const nopeCard = bot.hand.find(c => c.id === 'nope');
        const act = this.pending.action;
        const dangerous = (act.type === 'attack' || act.type === 'attack_dead' ||
          ((act.type === 'favor' || act.type === 'cat2' || act.type === 'cat3') && act.targetSeat === bot.seat));
        if (nopeCard && !this.pending.canceled && dangerous && Math.random() < 0.55) {
          this.onAction(bot.player, { nope: true });
          return;
        }
        this.pending.passed.add(bot.seat);
      }
      if (this.allHumansPassedNope()) {
        this.clearTimers();
        this.resolvePending();
      }
    }, 320);

    this.schedule(() => {
      if (this.phase === 'nope' && this.pending) this.resolvePending();
    }, windowMs);
  }

  allHumansPassedNope() {
    if (!this.pending) return true;
    const eligible = this.players.filter(p =>
      p.seat !== this.pending.lastNopeSeat &&
      (p.isBot || (p.player.conn && !p.player.conn.closed))
    );
    return eligible.every(p => this.pending.passed.has(p.seat));
  }

  resolvePending() {
    const pen = this.pending;
    this.pending = null;
    if (!pen) return;
    if (pen.canceled) {
      this.addLog('💨 【' + pen.label + '】已被「不行」拦截作废');
      this.phase = 'play';
      this.broadcastAll();
      this.driveBot();
      return;
    }

    const actor = this.playerBySeat(pen.actorSeat);
    const act = pen.action;

    switch (act.type) {
      case 'skip': {
        this.addLog('⏭️ ' + actor.name + ' 跳过本回合');
        this.phase = 'play';
        this.finishSingleTurn();
        return;
      }
      case 'super_skip': {
        this.addLog('⚡ ' + actor.name + ' 超级跳过全部剩余回合！');
        this.turnsLeft = 1;
        this.phase = 'play';
        this.finishSingleTurn();
        return;
      }
      case 'attack':
      case 'attack_dead': {
        const add = act.type === 'attack_dead' ? (act.count * 3) : 2;
        const carry = Math.max(0, this.turnsLeft - 1);
        this.turnIdx = this.nextLivingIndex(this.turnIdx);
        this.turnsLeft = carry + add;
        this.addLog('⚔️ ' + this.currentPlayer().name + ' 需连续进行 ' + this.turnsLeft + ' 个回合！');
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
        return;
      }
      case 'shuffle': {
        this.deck = shuffle(this.deck);
        this.addLog('🔀 牌库已被彻底洗乱');
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
        return;
      }
      case 'future': {
        const top3 = this.deck.slice(-3).reverse();
        if (!actor.isBot) {
          this.ctx.sendTo(actor.player, { t: 'Gpeek', title: '牌库顶 3 张牌（从上到下）', cards: top3 });
        }
        this.addLog('🔮 ' + actor.name + ' 偷看了牌库顶 ' + top3.length + ' 张牌');
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
        return;
      }
      case 'dig_deeper': {
        const top = this.deck.pop();
        if (!top) {
          this.phase = 'play';
          this.broadcastAll();
          this.driveBot();
          return;
        }
        this.phase = 'digChoice';
        this.digState = { seat: actor.seat, card: top };
        this.addLog('⛏️ ' + actor.name + ' 正在查看牌库顶牌…');
        this.broadcastAll();
        if (actor.isBot) {
          this.schedule(() => {
            const keep = top.id !== 'exploding';
            this.onAction(actor.player, { keep });
          }, 600);
        } else {
          this.schedule(() => {
            if (this.phase === 'digChoice') this.onAction(actor.player, { keep: true });
          }, CHOICE_TIMEOUT_MS);
        }
        return;
      }
      case 'favor': {
        const target = this.playerBySeat(act.targetSeat);
        if (target && target.hand.length) {
          this.gives = [{ seat: target.seat, toSeat: actor.seat, intoDeck: false, reason: actor.name + ' 向你索取 1 张手牌' }];
          this.phase = 'chooseGive';
          this.broadcastAll();
          this.driveGiveBots();
          this.scheduleGiveTimeout();
        } else {
          this.phase = 'play';
          this.broadcastAll();
          this.driveBot();
        }
        return;
      }
      case 'feed_dead': {
        const givers = this.livingPlayers().filter(p => p.seat !== actor.seat && p.hand.length > 0);
        if (givers.length) {
          const target = this.playerBySeat(act.targetSeat);
          this.gives = givers.map(g => ({
            seat: g.seat, toSeat: act.targetSeat, intoDeck: false,
            reason: '喂食亡灵：选择 1 张牌交给 ' + (target ? target.name : ''),
          }));
          this.phase = 'chooseGive';
          this.broadcastAll();
          this.driveGiveBots();
          this.scheduleGiveTimeout();
        } else {
          this.phase = 'play';
          this.broadcastAll();
          this.driveBot();
        }
        return;
      }
      case 'grave_robber': {
        const deadGivers = this.deadPlayers().filter(p => p.hand.length > 0);
        if (deadGivers.length) {
          this.gives = deadGivers.map(g => ({
            seat: g.seat, toSeat: null, intoDeck: true,
            reason: '盗墓贼：选择 1 张手牌洗回牌库',
          }));
          this.phase = 'chooseGive';
          this.broadcastAll();
          this.driveGiveBots();
          this.scheduleGiveTimeout();
        } else {
          this.phase = 'play';
          this.broadcastAll();
          this.driveBot();
        }
        return;
      }
      case 'cat2': {
        const target = this.playerBySeat(act.targetSeat);
        if (target && target.hand.length) {
          const idx = Math.floor(Math.random() * target.hand.length);
          const [stolen] = target.hand.splice(idx, 1);
          actor.hand.push(stolen);
          this.sortHand(actor.hand);
          if (!actor.isBot) this.ctx.sendTo(actor.player, { t: 'Gpeek', title: '从 ' + target.name + ' 偷到', cards: [stolen] });
          this.addLog('😼 ' + actor.name + ' 随机从 ' + target.name + ' 手中偷走了 1 张牌');
        }
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
        return;
      }
      case 'cat3': {
        const target = this.playerBySeat(act.targetSeat);
        if (target) {
          const idx = target.hand.findIndex(c => c.id === act.wishId);
          if (idx >= 0) {
            const [stolen] = target.hand.splice(idx, 1);
            actor.hand.push(stolen);
            this.sortHand(actor.hand);
            if (!actor.isBot) this.ctx.sendTo(actor.player, { t: 'Gpeek', title: '成功抢走 ' + target.name + ' 的牌', cards: [stolen] });
            this.addLog('😼 ' + actor.name + ' 点名从 ' + target.name + ' 抢走了一张「' + stolen.name + '」！');
          } else {
            this.addLog('😿 ' + actor.name + ' 点名索要「' + CARDS[act.wishId].name + '」，但 ' + target.name + ' 手里没有');
          }
        }
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
        return;
      }
      case 'resurrect': {
        const target = this.playerBySeat(act.targetSeat);
        if (target && !target.alive) {
          target.alive = true;
          if (target.heldBomb) {
            const pos = Math.floor(Math.random() * (this.deck.length + 1));
            this.deck.splice(pos, 0, target.heldBomb);
            target.heldBomb = null;
          }
          this.addLog('🧟 ' + actor.name + ' 打出僵尸猫，成功复活了 ' + target.name + '！');
        }
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
        return;
      }
      default: {
        this.phase = 'play';
        this.broadcastAll();
        this.driveBot();
      }
    }
  }

  scheduleGiveTimeout() {
    this.schedule(() => {
      if (this.phase !== 'chooseGive' || !this.gives.length) return;
      for (const g of this.gives.slice()) {
        const gp = this.playerBySeat(g.seat);
        if (gp && gp.hand.length) {
          this.onAction(gp.player, { giveUid: this.pickLowestValueCard(gp.hand).uid });
        }
      }
    }, CHOICE_TIMEOUT_MS);
  }

  driveGiveBots() {
    for (const g of this.gives.slice()) {
      const gp = this.playerBySeat(g.seat);
      if (gp && gp.isBot && gp.hand.length) {
        this.schedule(() => {
          if (this.phase !== 'chooseGive') return;
          const still = this.gives.find(x => x.seat === gp.seat);
          if (still && gp.hand.length) {
            this.onAction(gp.player, { giveUid: this.pickLowestValueCard(gp.hand).uid });
          }
        }, 500);
      }
    }
  }

  pickLowestValueCard(hand) {
    const keepOrder = ['cat_taco', 'cat_beard', 'cat_melon', 'cat_potato', 'cat_rainbow', 'shuffle', 'clairvoyance', 'future', 'favor', 'feed_dead', 'grave_robber', 'skip', 'nope', 'attack', 'defuse', 'zombie'];
    return hand.slice().sort((a, b) => keepOrder.indexOf(a.id) - keepOrder.indexOf(b.id))[0];
  }

  drawEndTurn(p) {
    if (!this.deck.length) {
      // 理论上牌库有炸弹不会抽干，防御
      this.finishSingleTurn();
      return;
    }
    const card = this.deck.pop();
    this.resolveDrawnCard(p, card);
  }

  resolveDrawnCard(p, card) {
    if (!card) {
      this.finishSingleTurn();
      return;
    }
    if (card.id !== 'exploding') {
      p.hand.push(card);
      this.sortHand(p.hand);
      this.addLog(p.name + ' 摸了 1 张安全牌');
      this.finishSingleTurn();
      return;
    }

    // 抽到炸弹猫！
    const saveId = this.mode === 'zombie' ? 'zombie' : 'defuse';
    const saveIdx = p.hand.findIndex(c => c.id === saveId);
    if (saveIdx >= 0) {
      const [saveCard] = p.hand.splice(saveIdx, 1);
      this.discard.push(saveCard);
      this.phase = 'insertBomb';
      this.insertState = { seat: p.seat, bombCard: card, clairvoyantSeats: new Set() };
      this.addLog('💥 ' + p.name + ' 抽到了💣炸弹猫，紧急打出【' + saveCard.name + '】保命！');
      this.broadcastAll();
      if (p.isBot) {
        this.schedule(() => {
          if (this.phase === 'insertBomb') {
            const pos = Math.floor(Math.random() * (this.deck.length + 1));
            this.finishInsertBomb(pos);
          }
        }, 700);
      } else {
        this.schedule(() => {
          if (this.phase === 'insertBomb') {
            this.finishInsertBomb(Math.floor(Math.random() * (this.deck.length + 1)));
          }
        }, CHOICE_TIMEOUT_MS);
      }
      return;
    }

    // 没有保命卡 -> 爆炸！
    p.alive = false;
    this.ctx.broadcast({ t: 'Gboom', seat: p.seat, x: 0, y: 0 });
    if (this.mode === 'zombie') {
      // 僵尸猫模式：保留手牌成为阵亡者，炸弹猫留在自己面前待复活时洗回
      p.heldBomb = card;
      this.addLog('💀 ' + p.name + ' 抽到炸弹猫未能拆除，进入【阵亡状态】（手牌保留，仍可打出不行/喂食亡灵并等待复活）！');
    } else {
      // 经典模式：彻底出局，手牌弃置
      this.discard.push(...p.hand);
      p.hand = [];
      this.discard.push(card);
      this.addLog('💥 ' + p.name + ' 抽到炸弹猫被淘汰出局！');
    }

    const alive = this.livingPlayers();
    if (alive.length <= 1) {
      this.winGame(alive[0] || null);
      return;
    }
    this.turnsLeft = 1;
    this.turnIdx = this.nextLivingIndex(this.turnIdx);
    this.phase = 'play';
    this.broadcastAll();
    this.driveBot();
  }

  finishInsertBomb(rawPos) {
    if (!this.insertState) return;
    const { seat, bombCard, clairvoyantSeats } = this.insertState;
    const actor = this.playerBySeat(seat);
    this.insertState = null;

    const maxPos = this.deck.length;
    const fromTop = rawPos < 0 ? Math.floor(Math.random() * (maxPos + 1)) : Math.max(0, Math.min(maxPos, Math.floor(rawPos)));
    // this.deck 末尾为牌库顶
    const arrayIdx = this.deck.length - fromTop;
    this.deck.splice(arrayIdx, 0, bombCard);

    const topLabel = fromTop === 0 ? '牌库最顶（第 1 张）'
      : fromTop === this.deck.length - 1 ? '牌库最底'
      : '从上数第 ' + (fromTop + 1) + ' 张';

    if (actor && !actor.isBot) {
      this.ctx.sendTo(actor.player, { t: 'notice', msg: '💣 已将炸弹猫秘密放入' + topLabel });
    }
    clairvoyantSeats.forEach(cs => {
      const spy = this.playerBySeat(cs);
      if (spy && !spy.isBot) {
        this.ctx.sendTo(spy.player, {
          t: 'Gpeek',
          title: '👁️ 通灵透视结果',
          cards: [{ id: 'exploding', name: '炸弹猫', emoji: '💣', desc: (actor ? actor.name : '') + ' 把它放在了' + topLabel + '（当前共 ' + this.deck.length + ' 张）' }],
        });
      }
    });

    this.addLog((actor ? actor.name : '玩家') + ' 已将炸弹猫秘密塞回牌库');
    this.phase = 'play';
    this.finishSingleTurn();
  }

  finishSingleTurn() {
    const alive = this.livingPlayers();
    if (alive.length <= 1) {
      this.winGame(alive[0] || null);
      return;
    }
    if (this.turnsLeft > 1) {
      this.turnsLeft--;
    } else {
      this.turnsLeft = 1;
      this.turnIdx = this.nextLivingIndex(this.turnIdx);
    }
    this.broadcastAll();
    this.driveBot();
  }

  driveBot() {
    if (this.over || this.phase !== 'play') return;
    const p = this.currentPlayer();
    if (!p || !p.isBot || !p.alive) return;
    const delay = this.botOnlySpeed ? 20 : 650;
    this.schedule(() => {
      if (this.over || this.phase !== 'play' || this.currentPlayer() !== p || !p.alive) return;
      const act = this.botChooseAction(p);
      this.onAction(p.player, act);
    }, delay);
  }

  botChooseAction(p) {
    const hand = p.hand;
    const hasSave = hand.some(c => c.id === (this.mode === 'zombie' ? 'zombie' : 'defuse'));
    const targets = this.players.filter(o => o.seat !== p.seat && o.hand.length > 0);
    const dead = this.deadPlayers();

    // 僵尸猫模式：没有炸弹危险且有余力时可考虑复活或放招，主要保命为主
    if (this.turnsLeft >= 2) {
      const sSkip = hand.find(c => c.id === 'super_skip');
      if (sSkip) return { play: true, uids: [sSkip.uid] };
      const atkD = dead.length ? hand.find(c => c.id === 'attack_dead') : null;
      if (atkD) return { play: true, uids: [atkD.uid] };
      const atk = hand.find(c => c.id === 'attack');
      if (atk) return { play: true, uids: [atk.uid] };
      const sk = hand.find(c => c.id === 'skip');
      if (sk) return { play: true, uids: [sk.uid] };
    }

    // 如果牌库剩得少且没保命牌，积极出功能牌
    if (this.deck.length <= 6 || !hasSave) {
      const fut = hand.find(c => c.id === 'future');
      if (fut && Math.random() < 0.7) return { play: true, uids: [fut.uid] };
      const dig = this.deck.length >= 2 ? hand.find(c => c.id === 'dig_deeper') : null;
      if (dig && Math.random() < 0.75) return { play: true, uids: [dig.uid] };
      const shuf = hand.find(c => c.id === 'shuffle');
      if (shuf && Math.random() < 0.45) return { play: true, uids: [shuf.uid] };
    }

    // 凑对猫咪卡偷牌
    if (targets.length && Math.random() < 0.55) {
      const byCat = {};
      hand.filter(c => c.kind === 'cat').forEach(c => {
        (byCat[c.id] = byCat[c.id] || []).push(c);
      });
      const pair = Object.values(byCat).find(arr => arr.length >= 2);
      if (pair) {
        const tgt = targets[Math.floor(Math.random() * targets.length)];
        return { play: true, uids: [pair[0].uid, pair[1].uid], targetSeat: tgt.seat };
      }
      const fav = hand.find(c => c.id === 'favor');
      if (fav) {
        const tgt = targets[Math.floor(Math.random() * targets.length)];
        return { play: true, uids: [fav.uid], targetSeat: tgt.seat };
      }
    }

    return { draw: true };
  }

  winGame(winner) {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.clearTimers();
    if (winner) {
      this.score[winner.name] = (this.score[winner.name] || 0) + 1;
    }
    this.broadcastAll();
    const winnerSeats = winner ? [winner.seat] : [];
    const msg = winner
      ? winner.name + ' 成为最后一只幸存猫咪！' +
        ' · 本房累计胜场: ' + Object.keys(this.score).map(n => n + ' ' + this.score[n]).join(' ')
      : '平局结束';
    this.ctx.finishRound({ t: 'Gover', game: 'kittens', winner: winner ? winner.seat : null, msg }, winnerSeats);
    this.ctx.endGame();
  }

  onPlayerLeave(rawPlayer) {
    const p = this.playerBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    p.alive = false;
    this.discard.push(...p.hand);
    p.hand = [];
    this.gives = this.gives.filter(g => g.seat !== p.seat);
    if (this.insertState && this.insertState.seat === p.seat) {
      const pos = Math.floor(Math.random() * (this.deck.length + 1));
      this.deck.splice(pos, 0, this.insertState.bombCard);
      this.insertState = null;
      this.phase = 'play';
    }
    if (this.digState && this.digState.seat === p.seat) {
      this.deck.push(this.digState.card);
      this.digState = null;
      this.phase = 'play';
    }
    this.addLog(p.name + ' 离开房间，视作爆炸出局');
    const alive = this.livingPlayers();
    if (alive.length <= 1) {
      this.winGame(alive[0] || null);
      return;
    }
    if (this.phase === 'chooseGive' && !this.gives.length) {
      this.clearTimers();
      this.phase = 'play';
    }
    if (this.currentPlayer() === p && this.phase === 'play') {
      this.turnsLeft = 1;
      this.turnIdx = this.nextLivingIndex(this.turnIdx);
      this.broadcastAll();
      this.driveBot();
    } else {
      this.broadcastAll();
    }
  }

  onPlayerOffline(rawPlayer) {
    const p = this.playerBySeat(rawPlayer.seat);
    if (!p || this.over) return;
    this.addLog(p.name + ' 暂时掉线，等待重连…');
    this.broadcastAll();
  }

  onPlayerRejoin() {
    if (!this.over) this.broadcastAll();
  }

  onPlayerJoin() {}
}

exports.meta = {
  id: 'kittens',
  name: '炸弹猫',
  category: 'party',
  seats: 5,
  minHumans: 1,
  fillTo: 3,
  allowBots: true,
  modes: [
    { id: 'classic', name: '经典模式', desc: '拆除卡保命 · 炸弹淘汰制' },
    { id: 'zombie', name: '僵尸猫模式', desc: '阵亡变僵尸 · 复活与死灵卡牌' },
  ],
  desc: '2–5 人 · 经典/僵尸猫双模式 · 机器人陪玩',
};
exports.Room = KittensRoom;
exports.CARDS = CARDS;
