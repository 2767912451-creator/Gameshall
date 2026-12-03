// 7王523 客户端
'use strict';

let mySeat = -1;
let st = null;
let selected = new Set();

RoomUI.mount(document.getElementById('roombar'));
Net.on('error', (m) => toast(m.msg || '出错', true));

Net.on('Gstate', (msg) => {
  st = msg;
  document.getElementById('game-area').style.display = 'block';
  document.getElementById('roombar').style.display = 'none';
  mySeat = msg.yourIndex;
  if (mySeat >= 0 && st.hands[mySeat]) {
    const keys = {};
    st.hands[mySeat].forEach(c => keys[c.r + '-' + c.s] = true);
    selected.forEach(k => { if (!keys[k]) selected.delete(k); });
  }
  render();
});

Net.on('Gerr', (m) => renderStatus(m.msg, true));
Net.on('Gover', (m) => {
  document.getElementById('over-title').textContent = '游戏结束';
  document.getElementById('over-msg').textContent = m.msg || '';
  document.getElementById('over-modal').style.display = 'flex';
});

function cardKey(c) { return c.r + '-' + c.s; }

// 同点数的牌是否都能选（简单客户端校验：与已选牌同点数）
function render() {
  if (!st) return;
  const opps = document.getElementById('opps');
  opps.innerHTML = '';
  for (let k = 1; k < st.names.length; k++) {
    const idx = ((mySeat + k) % st.names.length + st.names.length) % st.names.length;
    const div = document.createElement('div');
    div.className = 'opp-card' + (st.turn === idx ? ' playing' : '');
    div.innerHTML = '<div>' + escapeHtml(st.names[idx]) +
      (st.isBot[idx] ? '<span class="tag bot">机器人</span>' : '') +
      (st.leader === idx ? '<span class="tag host">先出</span>' : '') + '</div>' +
      '<div class="count">' + st.handCounts[idx] + ' 张</div>';
    opps.appendChild(div);
  }
  const table = document.getElementById('table');
  table.innerHTML = '';
  if (st.table && st.table.cards && st.table.cards.length) {
    st.table.cards.forEach(c => table.appendChild(cardDom(c)));
    const who = document.createElement('div');
    who.style.cssText = 'font-size:12px;color:#95a5a6;margin-left:8px';
    who.textContent = st.names[st.table.player] + (st.table.follow ? '（跟）' : '');
    table.appendChild(who);
  } else {
    table.innerHTML = '<div class="pass-label">— 等待 ' + escapeHtml(st.names[st.turn]) + ' 领出 —</div>';
  }
  const mi = document.getElementById('my-info');
  mi.innerHTML = '<b>' + escapeHtml(st.names[mySeat]) + '</b>' +
    (st.leader === mySeat ? '<span class="tag host">先出</span>' : '') +
    ' · 牌库剩 <b>' + st.deckLeft + '</b> 张';
  const hand = st.hands[mySeat];
  const he = document.getElementById('my-hand');
  he.innerHTML = '';
  hand.forEach(c => {
    const d = cardDom(c);
    if (selected.has(cardKey(c))) d.classList.add('sel');
    d.onclick = () => {
      const k = cardKey(c);
      // 只允许选同点数的 1-3 张（大小王合并算同点数）
      if (!selected.has(k)) {
        const first = hand.find(x => selected.has(cardKey(x)));
        if (first) {
          const er = (c.r >= 13) ? 13 : c.r;
          const er2 = (first.r >= 13) ? 13 : first.r;
          if (er !== er2 || selected.size >= 3) {
            selected = new Set(); // 换选
          }
        }
        if (selected.size >= 3) return;
      }
      if (selected.has(k)) selected.delete(k); else selected.add(k);
      render();
    };
    he.appendChild(d);
  });
  const pb = document.getElementById('play-buttons');
  const myTurn = st.turn === mySeat;
  pb.style.display = myTurn ? 'flex' : 'none';
  document.getElementById('btn-pass').disabled = !st.table;
  renderStatus();
}

function renderStatus(err, isErr) {
  const el = document.getElementById('statusbar');
  const myTurn = st.turn === mySeat;
  el.innerHTML =
    '<span>' + (myTurn ? '<span class="turn">轮到你' + (st.table ? '跟牌' : '领出') + '</span>' : '等待 ' + escapeHtml(st.names[st.turn])) + '</span>' +
    (st.table ? '<span>桌面: ' + st.table.size + ' 张</span>' : '') +
    (err ? '<span style="color:' + (isErr ? '#e74c3c' : '#f1c40f') + '">' + escapeHtml(err) + '</span>' : '') +
    (st.notice ? '<span style="color:#f1c40f">' + escapeHtml(st.notice) + '</span>' : '');
}

document.getElementById('btn-play').onclick = () => {
  const hand = st.hands[mySeat];
  const cards = hand.filter(c => selected.has(cardKey(c)));
  if (!cards.length) { renderStatus('请先选择要出的牌', true); return; }
  Net.send('action', { play: cards });
  selected = new Set();
};
document.getElementById('btn-pass').onclick = () => {
  Net.send('action', { pass: true });
  selected = new Set();
};
