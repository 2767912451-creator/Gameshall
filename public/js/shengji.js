'use strict';

(() => {
  let st = null;
  let selected = new Set();
  let lastFxSeq = 0;
  let fxTimer = null;

  const SUIT_SYM = { s: '♠', h: '♥', c: '♣', d: '♦', j: '' };
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const byId = id => document.getElementById(id);

  RoomUI.mount(byId('roombar'));
  Net.on('error', m => toast(m.msg || '出错', true));
  Net.on('Gerr', m => toast(m.msg || '出牌不合法', true));

  Net.on('Gstate', msg => {
    st = msg;
    byId('game-area').style.display = 'block';
    byId('roombar').style.display = 'none';
    const uids = new Set((st.hand || []).map(c => c.uid));
    Array.from(selected).forEach(id => { if (!uids.has(id)) selected.delete(id); });
    if (st.lastFx && st.lastFx.seq > lastFxSeq) {
      lastFxSeq = st.lastFx.seq;
      triggerSpecialFx(st.lastFx);
    }
    render();
  });

  Net.on('Gover', m => {
    byId('over-title').textContent = m.winnerTeam === (st && st.yourTeam) ? '🏆 本小局获胜（积分 +1）！' : '本小局结束';
    byId('over-msg').textContent = m.msg || '';
    byId('over-modal').style.display = 'flex';
  });

  function isTrumpCard(c) {
    if (!st) return false;
    return c.s === 'j' || c.r === st.level || (st.trump && st.trump !== 'nt' && c.s === st.trump);
  }

  function makeCardEl(c, sizeClass) {
    const div = document.createElement('div');
    const isRed = c.s === 'h' || c.s === 'd' || c.r === 14;
    div.className = 'pcard' + (sizeClass ? ' ' + sizeClass : '') + (isRed ? ' red' : '') + (c.r >= 13 ? ' joker' : '') + (isTrumpCard(c) ? ' is-trump' : '');
    if (c.r === 14) {
      div.innerHTML = '大<br>王' + (isTrumpCard(c) ? '<span class="trump-mark">主</span>' : '');
    } else if (c.r === 13) {
      div.innerHTML = '小<br>王' + (isTrumpCard(c) ? '<span class="trump-mark">主</span>' : '');
    } else {
      div.innerHTML = '<span>' + RANKS[c.r] + '</span><span class="suit">' + SUIT_SYM[c.s] + '</span>' +
        (isTrumpCard(c) ? '<span class="trump-mark">主</span>' : '');
    }
    return div;
  }

  function triggerSpecialFx(fx) {
    const overlay = byId('sj-fx-overlay');
    if (!overlay) return;
    clearTimeout(fxTimer);
    overlay.innerHTML = '';
    const badge = document.createElement('div');
    badge.className = 'sj-fx-badge ' + fx.kind;
    if (fx.kind === 'kill') {
      badge.innerHTML = '⚔️ 杀！<small>' + escapeHtml(fx.name) + ' 缺门主牌压制</small>';
      if (window.SFX) SFX.boom();
    } else {
      badge.innerHTML = '🔥 调地主！<small>' + escapeHtml(fx.name) + ' 首出主牌</small>';
      if (window.SFX) SFX.notice();
    }
    overlay.appendChild(badge);
    overlay.hidden = false;
    fxTimer = setTimeout(() => {
      overlay.hidden = true;
      overlay.innerHTML = '';
    }, 1400);
  }

  function renderStatus() {
    const phaseMap = { call: '叫主定主', bury: '庄家扣底', play: '出牌抓分', done: '小局结算' };
    const turnP = st.players.find(p => p.seat === st.turnSeat);
    const mine = st.turnSeat === st.yourSeat;
    const myTurnMsg = st.phase === 'call'
      ? (st.passedCall ? '等待其他玩家表态' : '请亮主或跳过')
      : (mine ? '<span class="turn">轮到你' + (st.phase === 'bury' ? '扣底 (' + st.bottomSize + '张)' : '出牌') + '</span>'
              : '等待 <b>' + escapeHtml(turnP ? turnP.name : '') + '</b>');
    byId('statusbar').innerHTML =
      '<span>第 <b>' + st.roundNo + '</b> 局 · ' + (st.deckCount === 1 ? '单副牌' : '两副牌') + '</span>' +
      '<span>打 <b>' + escapeHtml(st.levelLabel) + '</b> · 主花色 <b>' + escapeHtml(st.trumpName) + '</b></span>' +
      '<span>' + (phaseMap[st.phase] || '') + ' · ' + myTurnMsg + '</span>' +
      '<span>双方等级：A队打<b>' + escapeHtml(st.teamLevels[0]) + '</b> / B队打<b>' + escapeHtml(st.teamLevels[1]) + '</b></span>';
  }

  function renderSeats() {
    const seatsEl = byId('sj-seats');
    seatsEl.innerHTML = st.players.map(p => {
      const isTurn = (st.phase === 'play' || st.phase === 'bury') && p.seat === st.turnSeat;
      const isBest = st.phase === 'play' && p.seat === st.trickBestSeat;
      const isBankerTeam = p.team === st.bankerTeam;
      const isBanker = p.seat === st.bankerSeat;
      const teamLabel = (p.team === st.yourTeam ? '友方' : '对方') + (isBanker ? '·庄家' : isBankerTeam ? '·庄家队' : '·闲家');
      return '<div class="sj-seat' + (isTurn ? ' turn' : '') + (isBest ? ' best' : '') + '">' +
        '<div class="sj-seat-top"><strong>' + escapeHtml(p.name) + (p.seat === st.yourSeat ? '（你）' : '') + '</strong>' +
        '<span class="sj-team-tag' + (isBankerTeam ? ' banker' : '') + '">' + teamLabel + '</span></div>' +
        '<div class="sj-seat-sub">剩 ' + p.handCount + ' 张' + (p.isBot ? ' · 机器人' : (p.online ? '' : ' · 离线')) + (isBest ? ' · 👑当前最大' : '') + '</div>' +
      '</div>';
    }).join('');
  }

  function renderCenter() {
    const banner = byId('sj-phase-banner');
    banner.innerHTML = '';
    banner.hidden = true;

    if (st.phase === 'call') {
      banner.hidden = false;
      const title = document.createElement('span');
      title.textContent = st.trump === null ? '叫主阶段：可亮出级牌定主' : '当前主花色【' + st.trumpName + '】，可反主或跳过：';
      banner.appendChild(title);
      (st.callOptions || []).forEach(opt => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'primary mini';
        b.textContent = opt.label;
        b.onclick = () => Net.send('action', { callTrump: opt.trump, strength: opt.strength });
        banner.appendChild(b);
      });
      if (!st.passedCall) {
        const passB = document.createElement('button');
        passB.type = 'button';
        passB.className = 'mini';
        passB.textContent = '不亮 / 跳过';
        passB.onclick = () => Net.send('action', { passCall: true });
        banner.appendChild(passB);
      }
    } else if (st.phase === 'bury') {
      banner.hidden = false;
      banner.textContent = st.yourSeat === st.bankerSeat
        ? '你是庄家！请从下方手牌选出 ' + st.bottomSize + ' 张牌扣底（已选 ' + selected.size + '/' + st.bottomSize + '）'
        : '庄家正在选牌扣底…';
    }

    const trickZone = byId('sj-trick-zone');
    trickZone.innerHTML = '';
    if (!st.trickPlays || !st.trickPlays.length) {
      trickZone.innerHTML = '<div class="pass-label">' + (st.phase === 'play' ? '— 请首家出牌（支持单张或对子） —' : '— 准备就绪 —') + '</div>';
    } else {
      st.trickPlays.forEach(tp => {
        const slot = document.createElement('div');
        const p = st.players.find(x => x.seat === tp.seat);
        slot.className = 'sj-play-slot' + (tp.seat === st.trickBestSeat ? ' winner' : '');
        const cardsBox = document.createElement('div');
        cardsBox.className = 'sj-play-cards';
        tp.cards.forEach(c => cardsBox.appendChild(makeCardEl(c, 'sm')));
        const lbl = document.createElement('small');
        lbl.textContent = (p ? p.name : '') + (tp.seat === st.trickBestSeat ? ' ★' : '');
        slot.append(cardsBox, lbl);
        trickZone.appendChild(slot);
      });
    }

    const lastEl = byId('sj-last-trick');
    if (st.lastTrick) {
      const wp = st.players.find(x => x.seat === st.lastTrick.winnerSeat);
      lastEl.textContent = '上一墩胜者：' + (wp ? wp.name : '') + (st.lastTrick.points ? '（该墩含 ' + st.lastTrick.points + ' 分）' : '');
    } else {
      lastEl.textContent = '';
    }
  }

  function renderCornerTracker() {
    const modeEl = byId('sj-corner-mode');
    const ptsEl = byId('sj-corner-pts');
    const fillEl = byId('sj-corner-fill');
    const msgEl = byId('sj-corner-msg');
    if (!modeEl) return;
    const maxPts = st.deckCount === 1 ? 100 : 200;
    const pct = Math.min(100, Math.round((st.caughtPoints / maxPts) * 100));
    modeEl.textContent = (st.deckCount === 1 ? '单副牌（40/60/80升1/2/3级）' : '两副牌（80上台/120升级）') + ' · ' + st.progress.tag;
    ptsEl.textContent = st.caughtPoints + ' 分';
    fillEl.style.width = pct + '%';
    msgEl.textContent = st.progress.msg;
  }

  function renderHandAndControls() {
    const myBanker = st.yourTeam === st.bankerTeam;
    byId('sj-me-bar').innerHTML =
      '<b>' + (myBanker ? '你是庄家方（防守保庄）' : '你是闲家方（努力抓分上台）') + '</b>' +
      ' · 手牌 <b>' + st.hand.length + '</b> 张';

    const handBox = byId('sj-hand');
    handBox.innerHTML = '';
    st.hand.forEach(c => {
      const el = makeCardEl(c);
      if (selected.has(c.uid)) el.classList.add('sel');
      el.onclick = () => {
        if (selected.has(c.uid)) selected.delete(c.uid);
        else selected.add(c.uid);
        renderHandAndControls();
        if (st.phase === 'bury') renderCenter();
      };
      handBox.appendChild(el);
    });

    const smartBtn = byId('sj-btn-smart');
    const playBtn = byId('sj-btn-play');
    const clearBtn = byId('sj-btn-clear');

    clearBtn.hidden = selected.size === 0;
    if (st.phase === 'bury' && st.yourSeat === st.bankerSeat) {
      smartBtn.hidden = false;
      playBtn.textContent = '确认扣底（' + selected.size + '/' + st.bottomSize + '）';
      playBtn.disabled = selected.size !== st.bottomSize;
    } else if (st.phase === 'play' && st.turnSeat === st.yourSeat) {
      smartBtn.hidden = true;
      playBtn.textContent = '出牌（已选 ' + selected.size + ' 张）';
      playBtn.disabled = selected.size === 0;
    } else {
      smartBtn.hidden = true;
      playBtn.textContent = '出牌';
      playBtn.disabled = true;
    }
  }

  function renderLogs() {
    byId('sj-logs').innerHTML = (st.logs || []).slice().reverse().map(l => '<div>' + escapeHtml(l) + '</div>').join('');
  }

  function render() {
    if (!st) return;
    renderStatus();
    renderSeats();
    renderCenter();
    renderCornerTracker();
    renderHandAndControls();
    renderLogs();
  }

  byId('sj-btn-clear').onclick = () => {
    selected.clear();
    renderHandAndControls();
    if (st && st.phase === 'bury') renderCenter();
  };

  byId('sj-btn-smart').onclick = () => {
    if (!st || st.phase !== 'bury') return;
    const candidates = st.hand.slice().sort((a, b) => {
      const ta = isTrumpCard(a) ? 1 : 0;
      const tb = isTrumpCard(b) ? 1 : 0;
      if (ta !== tb) return ta - tb;
      const pa = (a.r === 3 || a.r === 8 || a.r === 11) ? 1 : 0;
      const pb = (b.r === 3 || b.r === 8 || b.r === 11) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return a.r - b.r;
    });
    selected = new Set(candidates.slice(0, st.bottomSize).map(c => c.uid));
    renderHandAndControls();
    renderCenter();
  };

  byId('sj-btn-play').onclick = () => {
    if (!st) return;
    const uids = Array.from(selected);
    if (!uids.length) return;
    Net.send('action', { uids });
    selected.clear();
  };
})();
