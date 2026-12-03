'use strict';

(() => {
  let st = null;
  let selected = new Set();
  let nopeCountdown = null;

  const WISH_CARDS = [
    { id: 'defuse', name: '🛠️ 拆除' },
    { id: 'zombie', name: '🧟 僵尸猫' },
    { id: 'nope', name: '🚫 不行' },
    { id: 'attack', name: '⚔️ 攻击' },
    { id: 'attack_dead', name: '💀 亡者攻击' },
    { id: 'skip', name: '⏭️ 跳过' },
    { id: 'super_skip', name: '⚡ 超级跳过' },
    { id: 'future', name: '🔮 预见未来' },
    { id: 'shuffle', name: '🔀 洗牌' },
    { id: 'dig_deeper', name: '⛏️ 深入挖掘' },
    { id: 'favor', name: '🤝 帮个忙' },
    { id: 'feed_dead', name: '🍖 喂食亡灵' },
    { id: 'grave_robber', name: '🪦 盗墓贼' },
    { id: 'clone', name: '🧪 克隆' },
    { id: 'clairvoyance', name: '👁️ 通灵透视' },
    { id: 'cat_taco', name: '🌮 卷饼猫' },
    { id: 'cat_beard', name: '🧔 胡子猫' },
    { id: 'cat_melon', name: '🍉 西瓜猫' },
    { id: 'cat_potato', name: '🥔 土豆猫' },
    { id: 'cat_rainbow', name: '🌈 彩虹猫' },
  ];

  const byId = id => document.getElementById(id);

  RoomUI.mount(byId('roombar'));
  Net.on('error', m => toast(m.msg || '出错', true));
  Net.on('Gerr', m => toast(m.msg || '操作无效', true));

  Net.on('Gpeek', msg => {
    byId('kt-peek-title').textContent = msg.title || '私密查看';
    const box = byId('kt-peek-body');
    box.innerHTML = (msg.cards || []).map((c, idx) =>
      '<div class="kt-card" data-kind="' + escapeHtml(c.kind || 'action') + '">' +
        '<div class="kt-card-top"><span>' + escapeHtml(c.emoji || '🃏') + '</span>' +
        '<span class="kt-card-tag">' + (msg.cards.length > 1 ? '第 ' + (idx + 1) + ' 张' : '查看') + '</span></div>' +
        '<strong>' + escapeHtml(c.name) + '</strong>' +
        '<small>' + escapeHtml(c.desc || '') + '</small>' +
      '</div>'
    ).join('');
    const dlg = byId('kt-peek-dialog');
    if (dlg.open) dlg.close();
    dlg.showModal();
  });

  Net.on('Gstate', msg => {
    st = msg;
    byId('game-area').style.display = 'block';
    byId('roombar').style.display = 'none';
    const uids = new Set((st.hand || []).map(c => c.uid));
    Array.from(selected).forEach(u => { if (!uids.has(u)) selected.delete(u); });
    render();
  });

  Net.on('Gover', m => {
    clearInterval(nopeCountdown);
    byId('over-title').textContent = m.winner === (st && st.yourSeat) ? '🏆 恭喜存活到最后！' : '💣 本局结束';
    byId('over-msg').textContent = m.msg || '';
    byId('over-modal').style.display = 'flex';
  });

  function playerName(seat) {
    const p = st && st.players.find(x => x.seat === seat);
    return p ? p.name : '玩家';
  }

  function renderStatus() {
    const modeTag = st.mode === 'zombie' ? '🧟 僵尸猫模式' : '💣 经典模式';
    const cur = playerName(st.turnSeat);
    const mine = st.turnSeat === st.yourSeat;
    const turnHtml = st.phase === 'done'
      ? '本局已结束'
      : (mine ? '<span class="turn">轮到你行动（还需 ' + st.turnsLeft + ' 回合）</span>'
              : '等待 <b>' + escapeHtml(cur) + '</b>（剩余 ' + st.turnsLeft + ' 回合）');
    byId('statusbar').innerHTML =
      '<span><b>' + modeTag + '</b></span>' +
      '<span>' + turnHtml + '</span>' +
      '<span>牌库: <b>' + st.deckCount + '</b> 张</span>';
  }

  function renderPlayers() {
    byId('kt-players').innerHTML = st.players.map(p => {
      const isTurn = p.seat === st.turnSeat && st.phase !== 'done';
      const isMe = p.seat === st.yourSeat;
      const tags = [
        p.isBot ? '<span class="tag bot">机器人</span>' : '',
        !p.alive ? (st.mode === 'zombie' ? '<span class="tag" style="background:#6b21a8;color:#fff">💀阵亡</span>' : '<span class="tag" style="background:#991b1b;color:#fff">💥淘汰</span>') : '',
      ].filter(Boolean).join('');
      return '<li class="kt-player' + (isTurn ? ' active' : '') + (!p.alive ? ' dead' : '') + '">' +
        '<div class="kt-player-top"><strong>' + escapeHtml(p.name) + (isMe ? '（你）' : '') + '</strong><span>' + tags + '</span></div>' +
        '<div class="kt-player-meta"><span>手牌 ' + p.handCount + ' 张</span>' +
        '<span>' + (!p.alive ? (p.hasHeldBomb ? '💣待洗回' : '已出局') : (isTurn ? '🔥当前回合' : (p.online ? '在线' : '离线'))) + '</span></div>' +
      '</li>';
    }).join('');
  }

  function renderBanner() {
    clearInterval(nopeCountdown);
    const banner = byId('kt-banner');
    banner.innerHTML = '';
    banner.hidden = true;

    if (st.phase === 'nope' && st.pending) {
      const pen = st.pending;
      banner.hidden = false;
      const statusText = pen.canceled ? '【已被「不行」作废】' : '【即将生效】';
      const msgDiv = document.createElement('div');
      msgDiv.innerHTML = '<b>' + escapeHtml(playerName(pen.actorSeat)) + '</b> 打出 <b>' + escapeHtml(pen.label) + '</b> · ' +
        statusText + ' <small id="kt-nope-sec"></small>';
      const acts = document.createElement('div');
      acts.className = 'kt-banner-actions';
      if (pen.canNope) {
        const b = document.createElement('button');
        b.className = 'danger';
        b.textContent = pen.canceled ? '🚫 再出「不行」让它生效' : '🚫 打出「不行 (Nope)」拦截';
        b.onclick = () => Net.send('action', { nope: true });
        acts.appendChild(b);
      }
      if (!pen.hasPassed && pen.actorSeat !== st.yourSeat) {
        const pBtn = document.createElement('button');
        pBtn.className = 'mini';
        pBtn.textContent = '✔ 不拦截（放行）';
        pBtn.onclick = () => Net.send('action', { passNope: true });
        acts.appendChild(pBtn);
      }
      banner.append(msgDiv, acts);

      const endAt = Date.now() + (pen.remainingMs || 0);
      const tick = () => {
        const el = byId('kt-nope-sec');
        if (!el) return clearInterval(nopeCountdown);
        const rem = Math.max(0, (endAt - Date.now()) / 1000);
        el.textContent = '(' + rem.toFixed(1) + 's)';
      };
      tick();
      nopeCountdown = setInterval(tick, 150);
      return;
    }

    if (st.phase === 'chooseGive' && st.chooseGive) {
      banner.hidden = false;
      banner.innerHTML = '<div><b>⚠️ 需要上交手牌：</b>' + escapeHtml(st.chooseGive.reason) + '（请点击下方任意 1 张手牌）</div>';
      return;
    }

    if (st.phase === 'digChoice' && st.digCard) {
      banner.hidden = false;
      const c = st.digCard;
      const info = document.createElement('div');
      info.innerHTML = '⛏️ <b>深入挖掘：</b>牌库顶牌是 <b>' + escapeHtml(c.emoji + ' ' + c.name) + '</b>（' + escapeHtml(c.desc) + '）';
      const acts = document.createElement('div');
      acts.className = 'kt-banner-actions';
      const keepBtn = document.createElement('button');
      keepBtn.className = 'primary';
      keepBtn.textContent = c.id === 'exploding' ? '⚠️ 硬吃炸弹' : '✅ 收下它（结束回合）';
      keepBtn.onclick = () => Net.send('action', { keep: true });
      const skipBtn = document.createElement('button');
      skipBtn.textContent = '⛏️ 不要，强抽第 2 张';
      skipBtn.onclick = () => Net.send('action', { keep: false });
      acts.append(keepBtn, skipBtn);
      banner.append(info, acts);
      return;
    }

    if (st.phase === 'insertBomb' && st.insertBomb) {
      banner.hidden = false;
      const ib = st.insertBomb;
      if (ib.isMine) {
        const info = document.createElement('div');
        info.innerHTML = '💣 <b>拆弹成功！</b>请选择把💣炸弹猫秘密放回牌库的哪个位置（当前 ' + ib.deckCount + ' 张）：';
        const acts = document.createElement('div');
        acts.className = 'kt-banner-actions';
        const presets = [
          { label: '最顶 (第1张)', pos: 0 },
          { label: '第2张', pos: 1 },
          { label: '第3张', pos: 2 },
          { label: '牌库底', pos: ib.deckCount },
          { label: '🎲 随机插入', pos: -1 },
        ];
        presets.forEach(pr => {
          if (pr.pos > ib.deckCount) return;
          const b = document.createElement('button');
          b.className = pr.pos === 0 ? 'danger' : 'mini';
          b.textContent = pr.label;
          b.onclick = () => Net.send('action', { pos: pr.pos });
          acts.appendChild(b);
        });
        banner.append(info, acts);
      } else {
        const info = document.createElement('div');
        info.innerHTML = '💥 <b>' + escapeHtml(playerName(ib.seat)) + '</b> 正在秘密将💣炸弹猫塞回牌库…';
        banner.appendChild(info);
        if (ib.canClairvoyance) {
          const acts = document.createElement('div');
          acts.className = 'kt-banner-actions';
          const btn = document.createElement('button');
          btn.className = 'primary';
          btn.textContent = '👁️ 打出「通灵透视」偷看位置';
          btn.onclick = () => Net.send('action', { clairvoyance: true });
          acts.appendChild(btn);
          banner.appendChild(acts);
        }
      }
    }
  }

  function renderTable() {
    const canDraw = st.phase === 'play' && st.turnSeat === st.yourSeat && myPlayerAlive();
    const deckBtn = byId('kt-deck-btn');
    deckBtn.disabled = !canDraw;
    byId('kt-deck-count').textContent = st.deckCount + ' 张';
    const aliveCnt = st.players.filter(p => p.alive).length;
    const bombsEst = Math.max(0, aliveCnt - 1);
    const pct = st.deckCount ? Math.min(100, Math.round((bombsEst / st.deckCount) * 100)) : 0;
    byId('kt-deck-hint').textContent = (canDraw ? '点击摸牌结束回合 · ' : '牌库 · ') + '中弹率约 ' + pct + '%';

    const dis = byId('kt-discard');
    if (st.topDiscard) {
      dis.innerHTML = '<span class="kt-pile-emoji">' + escapeHtml(st.topDiscard.emoji) + '</span>' +
        '<strong>' + escapeHtml(st.topDiscard.name) + '</strong>' +
        '<small>弃牌堆共 ' + st.discardCount + ' 张</small>';
    } else {
      dis.innerHTML = '<span class="kt-pile-emoji">🃏</span><strong>弃牌堆</strong><small>暂无弃牌</small>';
    }

    const logBox = byId('kt-logs');
    logBox.innerHTML = (st.logs || []).slice().reverse().map(l => '<div>' + escapeHtml(l) + '</div>').join('') || '<div>等待首回合行动…</div>';
  }

  function myPlayerAlive() {
    const me = st.players.find(p => p.seat === st.yourSeat);
    return Boolean(me && me.alive);
  }

  function renderHand() {
    const me = st.players.find(p => p.seat === st.yourSeat);
    const isGiveMode = st.phase === 'chooseGive' && Boolean(st.chooseGive);
    const isMyTurn = st.phase === 'play' && st.turnSeat === st.yourSeat && me && me.alive;

    byId('kt-my-title').textContent = '我的手牌（' + st.hand.length + ' 张）' +
      (me && !me.alive ? (st.mode === 'zombie' ? ' · 💀阵亡僵尸态（可用不行/喂食）' : ' · 💥已淘汰') : '');

    const kindLabel = {
      save: '保命', action: '行动', now: '随时', nope: '拦截', cat: '猫卡', hazard: '炸弹',
    };

    const handBox = byId('kt-hand');
    handBox.innerHTML = '';
    st.hand.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kt-card' + (selected.has(c.uid) ? ' sel' : '') + (isGiveMode ? ' give-pick' : '');
      btn.dataset.kind = c.kind;
      btn.innerHTML =
        '<div class="kt-card-top"><span>' + escapeHtml(c.emoji) + '</span>' +
        '<span class="kt-card-tag">' + (kindLabel[c.kind] || '') + '</span></div>' +
        '<strong>' + escapeHtml(c.name) + '</strong>' +
        '<small>' + escapeHtml(c.desc) + '</small>';
      btn.onclick = () => {
        if (isGiveMode) {
          Net.send('action', { giveUid: c.uid });
          selected.clear();
          return;
        }
        if (selected.has(c.uid)) selected.delete(c.uid);
        else selected.add(c.uid);
        renderControls();
        renderHand();
      };
      handBox.appendChild(btn);
    });

    byId('kt-btn-draw').disabled = !isMyTurn;
    renderControls();
  }

  function renderControls() {
    const me = st.players.find(p => p.seat === st.yourSeat);
    const isMyTurn = st.phase === 'play' && st.turnSeat === st.yourSeat && me && me.alive;
    const chosen = st.hand.filter(c => selected.has(c.uid));
    const canFeedAnytime = st.mode === 'zombie' && st.phase === 'play' && chosen.length === 1 && chosen[0].id === 'feed_dead';
    const playBtn = byId('kt-btn-play');
    const clearBtn = byId('kt-btn-clear');

    clearBtn.hidden = chosen.length === 0;
    playBtn.disabled = !(chosen.length > 0 && (isMyTurn || canFeedAnytime));
    if (chosen.length === 2) playBtn.textContent = '打出 2 张偷牌';
    else if (chosen.length === 3) playBtn.textContent = '打出 3 张点名抢';
    else if (chosen.length === 1) playBtn.textContent = '打出「' + chosen[0].name + '」';
    else playBtn.textContent = '打出选中';
  }

  function render() {
    if (!st) return;
    renderStatus();
    renderPlayers();
    renderBanner();
    renderTable();
    renderHand();
  }

  function openTargetPicker(title, candidates, onPick, withWish) {
    const dlg = byId('kt-target-dialog');
    const body = byId('kt-target-body');
    byId('kt-target-title').textContent = title;
    body.innerHTML = '';

    let pickedWish = withWish ? WISH_CARDS[0].id : null;
    if (withWish) {
      const wLabel = document.createElement('label');
      wLabel.textContent = '点名索要的牌型：';
      const wSel = document.createElement('select');
      wSel.className = 'lobby-input';
      WISH_CARDS.filter(w => st.mode === 'zombie' ? w.id !== 'defuse' && w.id !== 'favor'
        : !['zombie', 'super_skip', 'attack_dead', 'dig_deeper', 'feed_dead', 'grave_robber', 'clone', 'clairvoyance'].includes(w.id))
        .forEach(w => wSel.add(new Option(w.name, w.id)));
      pickedWish = wSel.value;
      wSel.onchange = () => { pickedWish = wSel.value; };
      body.append(wLabel, wSel);
    }

    const pLabel = document.createElement('div');
    pLabel.textContent = '选择目标玩家：';
    const grid = document.createElement('div');
    grid.className = 'kt-target-grid';
    candidates.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'primary';
      b.textContent = c.name + '（' + c.handCount + ' 张）';
      b.onclick = () => {
        dlg.close();
        onPick(c.seat, pickedWish);
      };
      grid.appendChild(b);
    });
    body.append(pLabel, grid);
    dlg.showModal();
  }

  byId('kt-btn-draw').onclick = () => Net.send('action', { draw: true });
  byId('kt-deck-btn').onclick = () => Net.send('action', { draw: true });
  byId('kt-btn-clear').onclick = () => { selected.clear(); renderHand(); };

  byId('kt-btn-play').onclick = () => {
    if (!st) return;
    const chosen = st.hand.filter(c => selected.has(c.uid));
    if (!chosen.length) return;
    const uids = chosen.map(c => c.uid);

    // 2张 / 3张同猫卡
    if (chosen.length >= 2) {
      const targets = st.players.filter(p => p.seat !== st.yourSeat && p.handCount > 0);
      if (!targets.length) return toast('其他玩家手里都没有牌了', true);
      openTargetPicker(
        chosen.length === 2 ? '选择要随机偷牌的玩家' : '选择要定牌抢夺的玩家',
        targets,
        (targetSeat, wishId) => {
          Net.send('action', { play: true, uids, targetSeat, wishId });
          selected.clear();
        },
        chosen.length === 3
      );
      return;
    }

    const card = chosen[0];
    // 克隆目标判断沿用可克隆行动牌
    const effId = card.id === 'clone' && st.cloneTarget ? st.cloneTarget.id : card.id;

    if (effId === 'favor') {
      const targets = st.players.filter(p => p.seat !== st.yourSeat && p.handCount > 0);
      if (!targets.length) return toast('没有有手牌的对手可选', true);
      openTargetPicker('向哪位玩家索取 1 张牌？', targets, targetSeat => {
        Net.send('action', { play: true, uids, targetSeat });
        selected.clear();
      });
      return;
    }
    if (effId === 'zombie' || effId === 'feed_dead') {
      const dead = st.players.filter(p => !p.alive);
      if (!dead.length) return toast('场上目前没有阵亡玩家', true);
      openTargetPicker(
        effId === 'zombie' ? '选择要复活的阵亡玩家' : '喂食哪位阵亡玩家？',
        dead,
        targetSeat => {
          Net.send('action', { play: true, uids, targetSeat });
          selected.clear();
        }
      );
      return;
    }

    Net.send('action', { play: true, uids });
    selected.clear();
  };
})();
