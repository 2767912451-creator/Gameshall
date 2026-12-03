// 斗地主客户端
'use strict';

let mySeat = -1;
let st = null;
let selected = new Set(); // 'r-s'

RoomUI.mount(document.getElementById('roombar'));
Net.on('error', (m) => toast(m.msg || '出错', true));

Net.on('Gstate', (msg) => {
  st = msg;
  document.getElementById('game-area').style.display = 'block';
  document.getElementById('roombar').style.display = 'none';
  mySeat = msg.yourIndex;
  // 清掉已不在手牌里的选择
  if (mySeat >= 0) {
    const keys = {};
    st.hands[mySeat].forEach(c => keys[c.r + '-' + c.s] = true);
    selected.forEach(k => { if (!keys[k]) selected.delete(k); });
  }
  render();
});

Net.on('Ghint', (msg) => {
  selected = new Set((msg.cards || []).map(c => c.r + '-' + c.s));
  render();
});
Net.on('Gerr', (m) => renderStatus(m.msg, true));

Net.on('Gover', (m) => {
  document.getElementById('over-title').textContent =
    m.winner === 'landlord' ? '地主胜利 🎉' : m.winner === 'farmer' ? '农民胜利 🎉' : '游戏结束';
  document.getElementById('over-msg').textContent = m.msg || '';
  document.getElementById('over-score').textContent = '房间牌局分：' +
    Object.keys(st.score || {}).map(n => n + ' ' + st.score[n]).join('  ');
  document.getElementById('over-modal').style.display = 'flex';
});

function cardKey(c) { return c.r + '-' + c.s; }

function render() {
  if (!st) return;
  // 底牌
  const bc = document.getElementById('bottom-cards');
  bc.innerHTML = '';
  st.bottom.forEach(c => bc.appendChild(cardDom(c, 'sm')));
  // 对手（顺时针：我下家在左，上家在右）
  const opps = document.getElementById('opps');
  opps.innerHTML = '';
  const n = 3;
  for (let k = 1; k < n; k++) {
    const idx = ((mySeat + k) % n + n) % n;
    const div = document.createElement('div');
    div.className = 'opp-card' + (st.turn === idx ? ' playing' : '');
    const isLandlord = st.landlord === idx;
    div.innerHTML = '<div>' + escapeHtml(st.names[idx]) + (isLandlord ? '<span class="dj-landlord">👨‍🌾地主</span>' : '') +
      (st.isBot[idx] ? '<span class="tag bot">机器人</span>' : '') + '</div>' +
      '<div class="count">' + st.handCounts[idx] + ' 张</div>' +
      '<div style="font-size:12px;color:#95a5a6">' + bidText(idx) + '</div>';
    opps.appendChild(div);
  }
  // 桌面牌
  const table = document.getElementById('table');
  table.innerHTML = '';
  if (st.tableCards && st.tableCards.length) {
    st.tableCards.forEach(c => table.appendChild(cardDom(c)));
    const who = document.createElement('div');
    who.style.cssText = 'position:absolute';
    table.appendChild(document.createTextNode(''));
  } else {
    table.innerHTML = '<div class="pass-label">— 新一轮 —</div>';
  }
  // 我的信息
  const mi = document.getElementById('my-info');
  const myIdx = mySeat;
  const isLandlord = st.landlord === myIdx;
  mi.innerHTML = '<b>' + escapeHtml(st.names[myIdx]) + '</b>' + (isLandlord ? '<span class="dj-landlord">👨‍🌾地主</span>' : '') +
    ' · 剩余 <b>' + st.handCounts[myIdx] + '</b> 张 · 底分×倍数: <b>' + st.mult + '</b>';
  // 手牌
  const hand = sortHandDesc(st.hands[myIdx]);
  const he = document.getElementById('my-hand');
  he.innerHTML = '';
  hand.forEach(c => {
    const d = cardDom(c);
    if (selected.has(cardKey(c))) d.classList.add('sel');
    d.onclick = () => {
      const k = cardKey(c);
      if (selected.has(k)) selected.delete(k); else selected.add(k);
      render();
    };
    he.appendChild(d);
  });
  // 叫分按钮
  const bidBox = document.getElementById('bid-buttons');
  if (st.phase === 'bid' && st.turn === myIdx) {
    bidBox.style.display = 'flex';
    bidBox.innerHTML = '';
    [0, 1, 2, 3].forEach(v => {
      if (v > 0 && v <= st.highestBid) return;
      const b = document.createElement('button');
      b.textContent = v === 0 ? '不叫' : v + ' 分';
      if (v === st.highestBid + 1 || (v > 0 && v === 3)) b.className = 'primary';
      b.onclick = () => { Net.send('action', { bid: v }); bidBox.style.display = 'none'; };
      bidBox.appendChild(b);
    });
  } else {
    bidBox.style.display = 'none';
  }
  // 出牌按钮
  const pb = document.getElementById('play-buttons');
  const myTurnPlay = st.phase === 'play' && st.turn === myIdx;
  pb.style.display = myTurnPlay ? 'flex' : 'none';
  document.getElementById('btn-pass').disabled = !st.lastPlay;
  renderStatus();
}

function bidText(idx) {
  if (st.phase !== 'bid') return '';
  const b = st.bids[idx];
  if (b === null || b === undefined) return '思考中…';
  return b === 0 ? '不叫' : b + ' 分';
}

let lastErr = null;
function renderStatus(err, isErr) {
  const el = document.getElementById('statusbar');
  let phase = st.phase === 'bid' ? '叫地主阶段' : '出牌阶段';
  let turnTxt = st.turn === mySeat ? '<span class="turn">轮到你' + (st.phase === 'bid' ? '叫分' : '出牌') + '</span>' : '等待 ' + (st.names[st.turn] || '');
  el.innerHTML =
    '<span>' + phase + '</span>' + turnTxt +
    '<span>倍数: <b>' + st.mult + '</b></span>' +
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
document.getElementById('btn-hint').onclick = () => {
  Net.send('action', { getHint: true });
};
