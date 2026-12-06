// 骗子酒馆前端
'use strict';
(() => {
  RoomUI.mount(document.getElementById('roombar'));
  let st = null;
  let picked = [];
  let bidCount = 2;
  let bidFace = 2;

  function render() {
    if (!st) return;
    document.getElementById('game-area').style.display = 'block';
    const cur = st.players.find(p => p.seat === st.turnSeat);
    const isMyTurn = st.yourAlive && st.turnSeat === st.yourSeat;
    document.getElementById('statusbar').innerHTML =
      '<span>模式：<b>' + (st.mode === 'dice' ? '🎲 大话骰局' : '🃏 扑克牌局') + '</b> · 第 <b>' + st.round + '</b> 轮</span>' +
      '<span class="turn">' + (isMyTurn ? '🔥 轮到你行动' : ('等待 ' + (cur ? escapeHtml(cur.name) : '...') + ' 行动')) + '</span>';

    document.getElementById('lb-seats').innerHTML = st.players.map(p => {
      const gun = '🔫 ' + p.shotsFired + '/6 枪';
      const meta = st.mode === 'cards' ? ('余 ' + p.cardCount + ' 张') : '';
      return '<li class="lb-seat' + (p.seat === st.turnSeat ? ' turn' : '') + (p.alive ? '' : ' dead') + '">' +
        '<div><b>' + escapeHtml(p.name) + (p.seat === st.yourSeat ? '（你）' : '') + '</b></div>' +
        '<div style="font-size:12px;color:var(--muted);margin-top:4px">' + (p.alive ? gun + (meta ? ' · ' + meta : '') : '💀 已中弹淘汰') + '</div>' +
      '</li>';
    }).join('');

    const tbl = document.getElementById('lb-table');
    if (st.mode === 'cards') {
      tbl.innerHTML =
        '<div style="font-size:13px;color:var(--muted)">本轮酒馆规定主牌</div>' +
        '<div class="lb-main-card">' + escapeHtml(st.targetRank) + '</div>' +
        '<div>' + (st.lastPlay ? ('<b>' + escapeHtml(st.lastPlay.name) + '</b> 刚刚扣出了 <b>' + st.lastPlay.count + '</b> 张牌') : '本轮首位出牌，尚未有人扣牌') + '</div>';
    } else {
      tbl.innerHTML =
        '<div style="font-size:13px;color:var(--muted)">大话骰桌面叫牌（' + (st.onesWild ? '1点作万能骰' : '⚡已叫斋，1点仅作1点') + '）</div>' +
        '<div style="font-size:24px;font-weight:900;margin:10px 0">' +
        (st.curBid ? (escapeHtml(st.curBid.name) + '：' + st.curBid.count + ' 个 ' + st.curBid.face + ' 点') : '等待首位玩家叫牌') + '</div>';
    }
    if (st.lastReveal) {
      let extra = '';
      if (Array.isArray(st.lastReveal.allDice)) {
        extra = '<div style="margin-top:4px">' + st.lastReveal.allDice.map(d => escapeHtml(d.name) + ':[' + d.dice.join(',') + ']').join(' · ') + '</div>';
      }
      tbl.innerHTML += '<div class="lb-reveal">' + escapeHtml(st.lastReveal.text) + extra + '</div>';
    }

    const my = document.getElementById('lb-my-zone');
    my.innerHTML = '';
    if (!st.yourAlive) {
      my.innerHTML = '<div class="panel-card" style="text-align:center">💀 你已在左轮赌命中淘汰，请观战。</div>';
    } else if (st.mode === 'cards') {
      const handDiv = document.createElement('div');
      handDiv.className = 'lb-hand';
      picked = picked.filter(idx => idx < st.yourHand.length);
      st.yourHand.forEach((c, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lb-card' + (c === 'JOKER' ? ' joker' : '') + (picked.includes(idx) ? ' sel' : '');
        b.innerHTML = '<span>' + (c === 'JOKER' ? '🃏' : escapeHtml(c)) + '</span>' +
          '<small style="font-size:10px;opacity:.7">' + (c === 'JOKER' ? '万能' : (c === st.targetRank ? '真牌' : '假牌')) + '</small>';
        b.onclick = () => {
          if (picked.includes(idx)) picked = picked.filter(x => x !== idx);
          else if (picked.length < 3) picked.push(idx);
          render();
        };
        handDiv.appendChild(b);
      });
      const ctrls = document.createElement('div');
      ctrls.className = 'lb-controls';
      const playB = document.createElement('button');
      playB.className = 'primary';
      playB.disabled = !isMyTurn || picked.length < 1;
      playB.textContent = '扣出已选 ' + picked.length + ' 张声称「' + st.targetRank + '」';
      playB.onclick = () => {
        const list = picked.slice();
        picked = [];
        Net.send('action', { play: list });
      };
      ctrls.appendChild(playB);
      if (st.lastPlay) {
        const chalB = document.createElement('button');
        chalB.className = 'danger';
        chalB.disabled = !isMyTurn;
        chalB.textContent = '🔍 质疑！开 ' + st.lastPlay.name + ' 的牌';
        chalB.onclick = () => Net.send('action', { challenge: true });
        ctrls.appendChild(chalB);
      }
      my.append(handDiv, ctrls);
    } else {
      const diceDiv = document.createElement('div');
      diceDiv.className = 'lb-dice-row';
      st.yourDice.forEach(d => {
        const span = document.createElement('span');
        span.className = 'lb-die' + (d === 1 && st.onesWild ? ' wild' : '');
        span.textContent = d;
        diceDiv.appendChild(span);
      });
      if (st.curBid && bidCount < st.curBid.count) bidCount = st.curBid.count;
      const ctrls = document.createElement('div');
      ctrls.className = 'lb-controls';
      ctrls.innerHTML =
        '<label>数量 <input id="lb-cnt" type="number" min="1" max="30" value="' + bidCount + '" style="width:62px"></label>' +
        '<label>点数 <select id="lb-face">' + [2, 3, 4, 5, 6, 1].map(f =>
          '<option value="' + f + '"' + (f === bidFace ? ' selected' : '') + '>' + f + '点' + (f === 1 ? '(斋)' : '') + '</option>'
        ).join('') + '</select></label>';
      const bidB = document.createElement('button');
      bidB.className = 'primary';
      bidB.disabled = !isMyTurn;
      bidB.textContent = '喊牌';
      bidB.onclick = () => {
        bidCount = parseInt(document.getElementById('lb-cnt').value, 10) || 1;
        bidFace = parseInt(document.getElementById('lb-face').value, 10) || 2;
        Net.send('action', { bid: { count: bidCount, face: bidFace } });
      };
      ctrls.appendChild(bidB);
      if (st.curBid) {
        const chalB = document.createElement('button');
        chalB.className = 'danger';
        chalB.disabled = !isMyTurn;
        chalB.textContent = '🔍 开骰质疑！';
        chalB.onclick = () => Net.send('action', { challenge: true });
        ctrls.appendChild(chalB);
      }
      my.append(diceDiv, ctrls);
    }

    document.getElementById('lb-logs').innerHTML = st.logs.map(l => '<div>' + escapeHtml(l) + '</div>').join('');
  }

  Net.on('Gstate', m => { if (m.game === 'liarsbar') { st = m; render(); } });
  Net.on('Gerr', m => toast(m.msg, true));
  Net.on('Gover', m => {
    const won = Array.isArray(m.winners) && m.winners.includes(Net.seat());
    document.getElementById('over-title').textContent = won ? '🏆 赢家通吃！' : '💥 对局结束';
    document.getElementById('over-msg').textContent = m.msg || '';
    document.getElementById('over-modal').style.display = 'flex';
  });
})();
