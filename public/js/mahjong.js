// 北方麻将前端
'use strict';
(() => {
  RoomUI.mount(document.getElementById('roombar'));
  const NUM_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONORS = ['东', '南', '西', '北', '中', '发', '白'];
  let st = null;
  let selIdx = -1;

  function tileParts(c) {
    if (c >= 0 && c <= 8) return { top: NUM_CN[c], bot: '万', cls: 'wan' };
    if (c >= 9 && c <= 17) return { top: NUM_CN[c - 9], bot: '条', cls: 'tiao' };
    if (c >= 18 && c <= 26) return { top: NUM_CN[c - 18], bot: '筒', cls: 'tong' };
    if (c === 31) return { top: '中', bot: '', cls: 'red-dragon' };
    if (c === 32) return { top: '发', bot: '', cls: 'green-dragon' };
    return { top: HONORS[c - 27] || '?', bot: '', cls: 'honor' };
  }

  function tileHtml(c, small, isHun, extraCls) {
    const p = tileParts(c);
    return '<span class="mj-tile' + (small ? ' sm ' : ' ') + p.cls + (isHun ? ' hun' : '') + (extraCls ? ' ' + extraCls : '') + '">' +
      '<span>' + p.top + '</span>' + (p.bot ? '<small>' + p.bot + '</small>' : '') + '</span>';
  }

  function tileText(c) {
    const p = tileParts(c);
    return p.top + p.bot;
  }

  function render() {
    if (!st) return;
    document.getElementById('game-area').style.display = 'block';
    const modeLabel = { tui: '极简推倒胡', hun: '北方带混儿', pinghu: '东北/华北平胡' }[st.mode] || st.mode;
    const turnP = st.players.find(p => p.seat === st.turnSeat);
    const isMyTurn = st.phase === 'play' && st.turnSeat === st.yourSeat;

    document.getElementById('statusbar').innerHTML =
      '<span>玩法：<b>' + modeLabel + '</b> · 余牌 <b>' + st.wallCount + '</b> 张</span>' +
      '<span class="turn">' + (isMyTurn ? '🔥 轮到你出牌（双击手牌或点出牌）' : ('等待 ' + (turnP ? escapeHtml(turnP.name) : '响应') + '…')) + '</span>';

    const hunTxt = (st.mode === 'hun' && st.hunCode >= 0)
      ? ('🌟 本局混儿（万能牌）：' + tileHtml(st.hunCode, true, true))
      : '136 张带风箭牌';
    const lastTxt = st.lastDiscard ? ('最近打出：' + tileHtml(st.lastDiscard.tile, true, st.mode === 'hun' && st.lastDiscard.tile === st.hunCode)) : '等待首张出牌';
    document.getElementById('mj-center').innerHTML = '<span>' + hunTxt + '</span><span>' + lastTxt + '</span>';

    const opps = st.players.filter(p => p.seat !== st.yourSeat);
    document.getElementById('mj-opps').innerHTML = opps.map(p => {
      const melds = p.melds.map(m => '<div class="mj-meld">' + m.tiles.map(t => tileHtml(t, true, false)).join('') + '</div>').join('');
      const river = p.discards.slice(-14).map(t => tileHtml(t, true, st.mode === 'hun' && t === st.hunCode)).join('');
      return '<div class="mj-player-box' + (p.seat === st.turnSeat ? ' turn' : '') + '">' +
        '<div><b>' + escapeHtml(p.name) + '</b> · 手牌 ' + p.handCount + ' 张</div>' +
        (melds ? '<div class="mj-melds" style="margin-top:4px">' + melds + '</div>' : '') +
        '<div class="mj-river">' + river + '</div></div>';
    }).join('');

    const me = st.players.find(p => p.seat === st.yourSeat);
    document.getElementById('mj-my-melds').innerHTML = me
      ? me.melds.map(m => '<div class="mj-meld">' + m.tiles.map(t => tileHtml(t, true, false)).join('') + '</div>').join('')
      : '';
    document.getElementById('mj-my-river').innerHTML = me
      ? ('<span style="font-size:12px;opacity:.8;margin-right:4px">我方弃牌：</span>' + me.discards.map(t => tileHtml(t, true, st.mode === 'hun' && t === st.hunCode)).join(''))
      : '';

    const acts = document.getElementById('mj-actions');
    acts.innerHTML = '';
    if (st.canZimo) {
      const b = document.createElement('button');
      b.className = 'primary';
      b.textContent = '🎉 自摸胡牌！（' + st.canZimo.fan + '番）';
      b.onclick = () => Net.send('action', { zimo: true });
      acts.appendChild(b);
    }
    if (Array.isArray(st.selfKongs) && st.selfKongs.length) {
      st.selfKongs.forEach(k => {
        const b = document.createElement('button');
        b.className = 'primary';
        b.textContent = (k.type === 'angang' ? '暗杠 ' : '补杠 ') + tileText(k.tile);
        b.onclick = () => Net.send('action', { kongTile: k.tile });
        acts.appendChild(b);
      });
    }
    if (st.claimChoice) {
      const ch = st.claimChoice;
      const tName = tileText(ch.tile);
      if (ch.hu) {
        const b = document.createElement('button');
        b.className = 'primary';
        b.textContent = '🎉 胡 ' + tName + '！（' + ch.hu.fan + '番）';
        b.onclick = () => Net.send('action', { claim: 'hu' });
        acts.appendChild(b);
      }
      if (ch.kong) {
        const b = document.createElement('button');
        b.className = 'primary';
        b.textContent = '杠 ' + tName;
        b.onclick = () => Net.send('action', { claim: 'kong' });
        acts.appendChild(b);
      }
      if (ch.pong) {
        const b = document.createElement('button');
        b.className = 'primary';
        b.textContent = '碰 ' + tName;
        b.onclick = () => Net.send('action', { claim: 'pong' });
        acts.appendChild(b);
      }
      if (Array.isArray(ch.chi) && ch.chi.length) {
        ch.chi.forEach((pair, idx) => {
          const b = document.createElement('button');
          b.textContent = '吃 (' + tileText(pair[0]) + tileText(pair[1]) + ')';
          b.onclick = () => Net.send('action', { claim: 'chi', chiIdx: idx });
          acts.appendChild(b);
        });
      }
      const passB = document.createElement('button');
      passB.textContent = '过';
      passB.onclick = () => Net.send('action', { claim: 'pass' });
      acts.appendChild(passB);
    } else if (isMyTurn && selIdx >= 0 && selIdx < st.yourHand.length) {
      const playB = document.createElement('button');
      playB.className = 'primary';
      playB.textContent = '打出 ' + tileText(st.yourHand[selIdx]);
      playB.onclick = () => {
        const code = st.yourHand[selIdx];
        selIdx = -1;
        Net.send('action', { discard: code });
      };
      acts.appendChild(playB);
    }

    const handEl = document.getElementById('mj-hand');
    handEl.innerHTML = '';
    if (selIdx >= st.yourHand.length) selIdx = -1;
    let markedFresh = false;
    st.yourHand.forEach((code, idx) => {
      const isHun = st.mode === 'hun' && code === st.hunCode;
      let isFresh = false;
      if (!markedFresh && st.justDrawn !== null && code === st.justDrawn) {
        isFresh = true;
        markedFresh = true;
      }
      const tmp = document.createElement('div');
      tmp.innerHTML = tileHtml(code, false, isHun, (idx === selIdx ? 'sel' : '') + (isFresh ? ' fresh' : ''));
      const btn = tmp.firstChild;
      btn.onclick = () => {
        if (!isMyTurn) return;
        if (selIdx === idx) {
          selIdx = -1;
          Net.send('action', { discard: code });
        } else {
          selIdx = idx;
          render();
        }
      };
      handEl.appendChild(btn);
    });

    document.getElementById('mj-logs').innerHTML = st.logs.map(l => '<div>' + escapeHtml(l) + '</div>').join('');
  }

  Net.on('Gstate', m => { if (m.game === 'mahjong') { st = m; render(); } });
  Net.on('Gover', m => {
    const won = Array.isArray(m.winners) && m.winners.includes(Net.seat());
    document.getElementById('over-title').textContent = won ? '🀄 恭喜胡牌！' : (m.winners && m.winners.length ? '😢 他人胡牌' : '🀄 本局流局');
    document.getElementById('over-msg').textContent = m.msg || '';
    document.getElementById('over-modal').style.display = 'flex';
  });
})();
