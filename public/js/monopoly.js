// 大富翁前端：9x9 都市棋盘、地契详情、竞拍、盖房、抵押清债与锦囊卡
'use strict';
(() => {
  RoomUI.mount(document.getElementById('roombar'));

  const TILES = [
    { id: 0,  type: 'start',   name: '起点',       emoji: '🏁', desc: '经过或停留领取工资 ¥2000' },
    { id: 1,  type: 'prop',    name: '锦里小巷',   group: 'brown',  price: 600,  buildCost: 400,  rents: [60, 200, 500, 1100, 1800, 2600] },
    { id: 2,  type: 'fate',    name: '命运',       emoji: '🔮', desc: '抽取一张命运事件卡' },
    { id: 3,  type: 'prop',    name: '宽窄老街',   group: 'brown',  price: 700,  buildCost: 400,  rents: [70, 240, 600, 1250, 2000, 2900] },
    { id: 4,  type: 'tax',     name: '所得税',     emoji: '💸', amount: 800, desc: '缴纳税款 ¥800 注入奖池' },
    { id: 5,  type: 'station', name: '城南车站',   emoji: '🚂', price: 1500, rents: [300, 600, 1200, 2200] },
    { id: 6,  type: 'prop',    name: '书院街',     group: 'sky',    price: 1000, buildCost: 500,  rents: [90, 320, 800, 1600, 2400, 3400] },
    { id: 7,  type: 'prop',    name: '兰花湖畔',   group: 'sky',    price: 1100, buildCost: 500,  rents: [100, 360, 880, 1750, 2600, 3600] },

    { id: 8,  type: 'jail',    name: '拘留所',     emoji: '🚔', desc: '路过无事；入狱需掷双骰或交保释金 ¥500' },
    { id: 9,  type: 'prop',    name: '星光大道',   group: 'pink',   price: 1400, buildCost: 700,  rents: [130, 460, 1100, 2200, 3200, 4400] },
    { id: 10, type: 'util',    name: '电力局',     emoji: '⚡', price: 1400, desc: '过路费 = 骰子点数×120（水电全有×280）' },
    { id: 11, type: 'prop',    name: '次元夜市',   group: 'pink',   price: 1500, buildCost: 700,  rents: [140, 500, 1200, 2350, 3400, 4600] },
    { id: 12, type: 'chance',  name: '机会',       emoji: '🎁', desc: '抽取一张机会卡或获锦囊卡' },
    { id: 13, type: 'station', name: '轮渡港',     emoji: '⛴️', price: 1500, rents: [300, 600, 1200, 2200] },
    { id: 14, type: 'prop',    name: '烤串夜城',   group: 'orange', price: 1800, buildCost: 900,  rents: [180, 620, 1500, 2800, 4000, 5400] },
    { id: 15, type: 'prop',    name: '火锅码头',   group: 'orange', price: 1900, buildCost: 900,  rents: [190, 660, 1600, 3000, 4200, 5600] },

    { id: 16, type: 'park',    name: '大红包',     emoji: '🅿️', desc: '领取公共奖池内全部累计奖金！' },
    { id: 17, type: 'prop',    name: '滨江长廊',   group: 'red',    price: 2200, buildCost: 1100, rents: [220, 760, 1850, 3400, 4800, 6400] },
    { id: 18, type: 'chance',  name: '机会',       emoji: '🎁', desc: '抽取一张机会卡或获锦囊卡' },
    { id: 19, type: 'prop',    name: '摩天轮园',   group: 'red',    price: 2300, buildCost: 1100, rents: [230, 800, 1950, 3600, 5000, 6600] },
    { id: 20, type: 'station', name: '地铁站',     emoji: '🚇', price: 1500, rents: [300, 600, 1200, 2200] },
    { id: 21, type: 'prop',    name: '金融大厦',   group: 'yellow', price: 2600, buildCost: 1300, rents: [260, 900, 2200, 4000, 5600, 7400] },
    { id: 22, type: 'util',    name: '水务局',     emoji: '💧', price: 1400, desc: '过路费 = 骰子点数×120（水电全有×280）' },
    { id: 23, type: 'prop',    name: '黄金所',     group: 'yellow', price: 2800, buildCost: 1300, rents: [280, 980, 2400, 4300, 6000, 7800] },

    { id: 24, type: 'gotojail', name: '查封送狱',  emoji: '🚨', desc: '直接送入拘留所' },
    { id: 25, type: 'prop',    name: '翠湖别墅',   group: 'green',  price: 3000, buildCost: 1500, rents: [320, 1100, 2650, 4800, 6600, 8600] },
    { id: 26, type: 'fate',    name: '命运',       emoji: '🔮', desc: '抽取一张命运事件卡' },
    { id: 27, type: 'prop',    name: '兰苑山庄',   group: 'green',  price: 3200, buildCost: 1500, rents: [350, 1200, 2900, 5200, 7200, 9200] },
    { id: 28, type: 'station', name: '航空港',     emoji: '✈️', price: 1500, rents: [300, 600, 1200, 2200] },
    { id: 29, type: 'prop',    name: '星辰塔',     group: 'indigo', price: 3600, buildCost: 1800, rents: [420, 1400, 3400, 6000, 8200, 10600] },
    { id: 30, type: 'tax',     name: '消费税',     emoji: '💎', amount: 1000, desc: '缴纳税款 ¥1000 注入奖池' },
    { id: 31, type: 'prop',    name: '皇家中心',   group: 'indigo', price: 4200, buildCost: 1800, rents: [520, 1750, 4200, 7200, 9600, 12500] },
  ];

  const GROUP_COLORS = {
    brown: '#8d5524', sky: '#0284c7', pink: '#db2777', orange: '#ea580c',
    red: '#dc2626', yellow: '#ca8a04', green: '#16a34a', indigo: '#4338ca',
  };
  const CARDS = {
    remote:   { name: '遥控骰子', emoji: '🎛️', desc: '掷骰前选定 2–12 总步数' },
    shield:   { name: '免租护盾', emoji: '🛡️', desc: '踩敌方地产时抵消过路费' },
    demolish: { name: '拆迁卡',   emoji: '🚧', desc: '选对手 1 座有房地产降 1 级' },
    bail:     { name: '出狱金牌', emoji: '🔑', desc: '在拘留所时免费出狱' },
  };

  let st = null;
  let inspectedId = null;

  function gridCoord(id) {
    if (id <= 8) return { row: 9, col: 9 - id };
    if (id <= 16) return { row: 9 - (id - 8), col: 1 };
    if (id <= 24) return { row: 1, col: 1 + (id - 16) };
    return { row: 1 + (id - 24), col: 9 };
  }

  function ownsFullGroup(seat, group) {
    return TILES.filter(t => t.type === 'prop' && t.group === group)
      .every(t => st.props[t.id] && st.props[t.id].owner === seat && !st.props[t.id].mortgaged);
  }

  function renderBoard() {
    const board = document.getElementById('mp-board');
    const center = document.getElementById('mp-center');
    board.querySelectorAll('.mp-tile').forEach(n => n.remove());

    TILES.forEach(t => {
      const { row, col } = gridCoord(t.id);
      const pr = st.props[t.id];
      const owner = (pr && pr.owner !== null) ? st.players.find(p => p.seat === pr.owner) : null;
      const isCorner = ['start', 'jail', 'park', 'gotojail'].includes(t.type);
      const div = document.createElement('div');
      div.className = 'mp-tile' + (isCorner ? ' corner' : '') + (pr && pr.mortgaged ? ' mortgaged' : '') + (inspectedId === t.id ? ' selected' : '');
      div.style.gridRow = row;
      div.style.gridColumn = col;

      let html = '';
      if (t.type === 'prop') {
        const houses = pr.level === 5 ? '🏰' : (pr.level > 0 ? '🏠'.repeat(pr.level) : '');
        html += '<div class="mp-tile-bar" style="background:' + GROUP_COLORS[t.group] + '">' + houses + '</div>';
      } else if (t.type === 'station' || t.type === 'util') {
        html += '<div class="mp-tile-bar" style="background:#334155">' + t.emoji + '</div>';
      }
      if (owner) {
        html += '<span class="mp-owner-dot" style="background:' + owner.color + '" title="地主:' + escapeHtml(owner.name) + '"></span>';
      }
      html += '<div class="mp-tile-name">' + (isCorner ? (t.emoji + '<br>') : (t.emoji && t.type !== 'station' && t.type !== 'util' ? t.emoji + ' ' : '')) + escapeHtml(t.name) + '</div>';

      const here = st.players.filter(p => !p.bankrupt && p.pos === t.id);
      html += '<div class="mp-pawns">' + here.map(p => '<span class="mp-pawn" title="' + escapeHtml(p.name) + '">' + p.token + '</span>').join('') + '</div>';
      if (t.price) {
        html += '<div class="mp-tile-price">¥' + t.price + '</div>';
      }
      div.innerHTML = html;
      div.onclick = () => { inspectedId = (inspectedId === t.id) ? null : t.id; render(); };
      board.insertBefore(div, center);
    });
  }

  function renderCenter() {
    const center = document.getElementById('mp-center');
    const cur = st.players.find(p => p.seat === st.turnSeat);
    const me = st.players.find(p => p.seat === st.yourSeat);
    const isMyTurn = cur && cur.seat === st.yourSeat;

    let html = '<div class="mp-center-head">' +
      '<span><b>第 ' + st.round + (st.maxRounds ? '/' + st.maxRounds : '') + ' 轮</b></span>' +
      '<span class="mp-pool">🅿️ 奖池 ¥' + st.freeParkingPool + '</span></div>';

    const d1 = st.lastDice ? st.lastDice[0] : '-';
    const d2 = st.lastDice ? st.lastDice[1] : '-';
    html += '<div class="mp-dice-box"><span class="mp-die">' + d1 + '</span><span class="mp-die">' + d2 + '</span></div>';

    if (st.bannerEvent) {
      html += '<div class="mp-banner-ev"><b>' + escapeHtml(st.bannerEvent.title) + '：</b>' + escapeHtml(st.bannerEvent.text) + '</div>';
    }

    center.innerHTML = html;

    const actBox = document.createElement('div');
    actBox.className = 'mp-action-box';
    if (st.phase === 'auction' && st.auction) {
      const t = TILES[st.auction.tileId];
      const highP = st.auction.highSeat !== null ? st.players.find(p => p.seat === st.auction.highSeat) : null;
      const minNext = st.auction.highSeat === null ? st.auction.highBid : st.auction.highBid + 100;
      const passed = st.auction.passedSeats.includes(st.yourSeat);
      actBox.innerHTML = '<b>🔨 竞拍【' + escapeHtml(t.name) + '】（原价 ¥' + t.price + '）</b>' +
        '<div>当前最高价：<b>¥' + st.auction.highBid + '</b>' + (highP ? '（' + escapeHtml(highP.name) + '）' : '（起拍）') + '</div>';
      if (me && !me.bankrupt && !passed && st.auction.highSeat !== st.yourSeat) {
        const row = document.createElement('div');
        row.className = 'mp-btn-row';
        [minNext, minNext + 200].forEach(amt => {
          if (me.cash >= amt) {
            const b = document.createElement('button');
            b.className = 'primary mini';
            b.textContent = '出价 ¥' + amt;
            b.onclick = () => Net.send('action', { bid: amt });
            row.appendChild(b);
          }
        });
        const passB = document.createElement('button');
        passB.className = 'mini';
        passB.textContent = '放弃竞拍';
        passB.onclick = () => Net.send('action', { passAuction: true });
        row.appendChild(passB);
        actBox.appendChild(row);
      } else {
        actBox.append('等待其他财团竞价…');
      }
    } else if (!isMyTurn) {
      actBox.innerHTML = '<div>当前轮到 <b>' + (cur ? cur.token + ' ' + escapeHtml(cur.name) : '') + '</b> 操作…</div>';
    } else if (st.phase === 'roll') {
      if (me.jailTurns > 0) {
        actBox.innerHTML = '<b>🚔 你在拘留所（剩 ' + me.jailTurns + ' 轮）</b>';
        const row = document.createElement('div');
        row.className = 'mp-btn-row';
        const rB = document.createElement('button'); rB.className = 'primary'; rB.textContent = '🎲 试掷双骰出狱';
        rB.onclick = () => Net.send('action', { roll: true });
        row.appendChild(rB);
        if (me.cash >= 500) {
          const bB = document.createElement('button'); bB.textContent = '💸 交 ¥500 保释金';
          bB.onclick = () => Net.send('action', { payBail: true });
          row.appendChild(bB);
        }
        actBox.appendChild(row);
      } else {
        actBox.innerHTML = '<b>轮到你掷骰子啦！</b>';
        const rB = document.createElement('button'); rB.className = 'primary'; rB.textContent = '🎲 掷双骰出发';
        rB.onclick = () => Net.send('action', { roll: true });
        actBox.appendChild(rB);
      }
    } else if (st.phase === 'buy') {
      const t = TILES[st.pendingBuyTile];
      actBox.innerHTML = '<b>🏷️ 抵达无主地块【' + escapeHtml(t.name) + '】（¥' + t.price + '）</b>';
      const row = document.createElement('div');
      row.className = 'mp-btn-row';
      if (me.cash >= t.price) {
        const b = document.createElement('button'); b.className = 'primary'; b.textContent = '💰 买下（¥' + t.price + '）';
        b.onclick = () => Net.send('action', { buy: true });
        row.appendChild(b);
      }
      const a = document.createElement('button'); a.textContent = '🔨 放弃并全场竞拍';
      a.onclick = () => Net.send('action', { passBuy: true });
      row.appendChild(a);
      actBox.appendChild(row);
    } else if (st.phase === 'rent_shield' && st.pendingRent) {
      const amt = st.pendingRent.amount;
      actBox.innerHTML = '<b>🛡️ 需付过路费 ¥' + amt + '，是否使用【免租护盾】？</b>';
      const row = document.createElement('div');
      row.className = 'mp-btn-row';
      const sB = document.createElement('button'); sB.className = 'primary'; sB.textContent = '🛡️ 发动护盾免单';
      sB.onclick = () => Net.send('action', { useShield: true });
      const pB = document.createElement('button'); pB.textContent = '💸 照常付款 ¥' + amt;
      pB.onclick = () => Net.send('action', { useShield: false });
      row.append(sB, pB);
      actBox.appendChild(row);
    } else if (st.phase === 'debt' && st.pendingDebt) {
      const need = st.pendingDebt.amount;
      actBox.innerHTML = '<b>⚠️ 欠款 ¥' + need + '（当前现金 ¥' + me.cash + '）</b>' +
        '<div style="font-size:11.5px;color:#475569">请在右侧【我的地契管理】拆屋或抵押凑齐现金后点还清！</div>';
      const row = document.createElement('div');
      row.className = 'mp-btn-row';
      const sB = document.createElement('button'); sB.className = 'primary'; sB.disabled = me.cash < need;
      sB.textContent = '✅ 偿还债务 ¥' + need;
      sB.onclick = () => Net.send('action', { settleDebt: true });
      const bB = document.createElement('button'); bB.className = 'danger'; bB.textContent = '💀 宣告破产';
      bB.onclick = () => { if (confirm('确认放弃资产宣告破产吗？')) Net.send('action', { bankrupt: true }); };
      row.append(sB, bB);
      actBox.appendChild(row);
    } else if (st.phase === 'end_turn') {
      actBox.innerHTML = '<div>可管理名下房产或直接结束回合</div>';
      const eB = document.createElement('button'); eB.className = 'primary'; eB.textContent = '➡️ 结束回合';
      eB.onclick = () => Net.send('action', { endTurn: true });
      actBox.appendChild(eB);
    }
    center.appendChild(actBox);

    if (inspectedId !== null && TILES[inspectedId]) {
      const t = TILES[inspectedId];
      const pr = st.props[t.id];
      const deed = document.createElement('div');
      deed.className = 'mp-deed';
      const color = GROUP_COLORS[t.group] || '#334155';
      const owner = pr && pr.owner !== null ? st.players.find(p => p.seat === pr.owner) : null;
      let body = '';
      if (t.type === 'prop') {
        body = '空地 ¥' + t.rents[0] + '（集齐双倍 ¥' + (t.rents[0] * 2) + '）｜1房 ¥' + t.rents[1] +
          '｜2房 ¥' + t.rents[2] + '｜3房 ¥' + t.rents[3] + '｜4房 ¥' + t.rents[4] + '｜🏰酒店 ¥' + t.rents[5] +
          '（造价 ¥' + t.buildCost + '）';
      } else if (t.type === 'station') {
        body = '1站 ¥300 · 2站 ¥600 · 3站 ¥1200 · 4站 ¥2200';
      } else {
        body = t.desc || '';
      }
      deed.innerHTML = '<div class="mp-deed-head" style="background:' + color + '"><span>' + escapeHtml(t.name) + '</span><span>' + (owner ? ('地主:' + escapeHtml(owner.name)) : '无主') + '</span></div>' +
        '<div>' + escapeHtml(body) + '</div>';
      center.appendChild(deed);
    }
  }

  function renderSide() {
    const cur = st.players.find(p => p.seat === st.turnSeat);
    const isMyTurn = cur && cur.seat === st.yourSeat;
    const me = st.players.find(p => p.seat === st.yourSeat);

    document.getElementById('statusbar').innerHTML =
      '<span>模式：<b>' + (st.mode === 'fast' ? '极速财富赛 (¥28000 / 24轮)' : '经典破产淘汰') + '</b></span>' +
      '<span class="turn">' + (isMyTurn ? '🔥 你的回合' : ('等待 ' + (cur ? escapeHtml(cur.name) : '') + '…')) + '</span>';

    document.getElementById('mp-players').innerHTML = st.players.map(p =>
      '<div class="mp-p-row' + (p.seat === st.turnSeat ? ' turn' : '') + (p.bankrupt ? ' dead' : '') + '" style="border-left-color:' + p.color + '">' +
        '<span>' + p.token + ' <b>' + escapeHtml(p.name) + (p.seat === st.yourSeat ? '（你）' : '') + '</b>' + (p.jailTurns > 0 ? ' 🚔' : '') + '</span>' +
        '<span>现金 <b>¥' + p.cash + '</b> · 总资产 ¥' + p.worth + '</span>' +
      '</div>'
    ).join('');

    const cardsBox = document.getElementById('mp-cards');
    cardsBox.innerHTML = '';
    if (!st.yourCards || !st.yourCards.length) {
      cardsBox.innerHTML = '<span style="font-size:12px;color:var(--muted)">暂无锦囊卡</span>';
    } else {
      st.yourCards.forEach(cid => {
        const meta = CARDS[cid];
        const b = document.createElement('button');
        b.className = 'mini';
        b.title = meta.desc;
        b.textContent = meta.emoji + ' ' + meta.name;
        b.onclick = () => {
          if (!isMyTurn) return toast('请等到你的回合再使用锦囊卡', true);
          if (cid === 'shield') return toast('免租护盾会在踩中敌方地盘时自动弹出询问！');
          if (cid === 'bail') {
            if (me.jailTurns <= 0) return toast('当前未在拘留所', true);
            Net.send('action', { useCard: { card: 'bail' } });
          } else if (cid === 'remote') {
            if (st.phase !== 'roll') return toast('只能在掷骰前使用遥控骰子', true);
            const v = parseInt(prompt('输入遥控骰子步数（2 到 12）：', '7'), 10);
            if (v >= 2 && v <= 12) Net.send('action', { useCard: { card: 'remote', value: v } });
          } else if (cid === 'demolish') {
            const built = TILES.filter(t => t.type === 'prop' && st.props[t.id].owner !== null && st.props[t.id].owner !== st.yourSeat && st.props[t.id].level > 0);
            if (!built.length) return toast('场上对手名下尚无已建房屋', true);
            const msg = built.map(t => t.id + ': ' + t.name + '(' + st.props[t.id].level + '级)').join('\n');
            const tid = parseInt(prompt('输入要拆迁降级的地块编号：\n' + msg, String(built[0].id)), 10);
            if (built.some(t => t.id === tid)) Net.send('action', { useCard: { card: 'demolish', tileId: tid } });
          }
        };
        cardsBox.appendChild(b);
      });
    }

    const propsBox = document.getElementById('mp-props');
    propsBox.innerHTML = '';
    const myTiles = TILES.filter(t => st.props[t.id] && st.props[t.id].owner === st.yourSeat);
    if (!myTiles.length) {
      propsBox.innerHTML = '<span style="color:var(--muted)">暂未购入任何地产</span>';
    } else {
      myTiles.forEach(t => {
        const pr = st.props[t.id];
        const row = document.createElement('div');
        row.className = 'mp-prop-row';
        const info = document.createElement('span');
        info.innerHTML = '<b>' + escapeHtml(t.name) + '</b> ' +
          (pr.mortgaged ? '<small>(已抵押)</small>' : (t.type === 'prop' ? ('<small>(' + (pr.level === 5 ? '🏰酒店' : pr.level + '房') + ')</small>') : ''));
        const ops = document.createElement('span');
        ops.style.display = 'flex';
        ops.style.gap = '4px';
        if (isMyTurn && (st.phase === 'roll' || st.phase === 'end_turn')) {
          if (t.type === 'prop' && !pr.mortgaged && pr.level < 5 && me.cash >= t.buildCost && (me.pos === t.id || ownsFullGroup(me.seat, t.group))) {
            const b = document.createElement('button'); b.className = 'mini primary'; b.textContent = '+房 ¥' + t.buildCost;
            b.onclick = () => Net.send('action', { build: t.id });
            ops.appendChild(b);
          }
          if (pr.mortgaged && me.cash >= Math.ceil(t.price * 0.55)) {
            const b = document.createElement('button'); b.className = 'mini primary'; b.textContent = '赎 ¥' + Math.ceil(t.price * 0.55);
            b.onclick = () => Net.send('action', { redeem: t.id });
            ops.appendChild(b);
          }
        }
        if (isMyTurn && (st.phase === 'roll' || st.phase === 'end_turn' || st.phase === 'debt')) {
          if (t.type === 'prop' && pr.level > 0) {
            const b = document.createElement('button'); b.className = 'mini'; b.textContent = '拆房+¥' + Math.floor(t.buildCost * 0.5);
            b.onclick = () => Net.send('action', { sellHouse: t.id });
            ops.appendChild(b);
          } else if (!pr.mortgaged && pr.level === 0) {
            const b = document.createElement('button'); b.className = 'mini danger'; b.textContent = '押+¥' + Math.floor(t.price * 0.5);
            b.onclick = () => Net.send('action', { mortgage: t.id });
            ops.appendChild(b);
          }
        }
        row.append(info, ops);
        propsBox.appendChild(row);
      });
    }

    document.getElementById('mp-logs').innerHTML = st.logs.map(l => '<div>' + escapeHtml(l) + '</div>').join('');
  }

  function render() {
    if (!st) return;
    document.getElementById('game-area').style.display = 'block';
    renderBoard();
    renderCenter();
    renderSide();
  }

  Net.on('Gstate', m => { if (m.game === 'monopoly') { st = m; render(); } });
  Net.on('Gerr', m => toast(m.msg, true));
  Net.on('Gover', m => {
    const won = Array.isArray(m.winners) && m.winners.includes(Net.seat());
    document.getElementById('over-title').textContent = won ? '🎩 恭喜成为城中首富！' : '🏙️ 大富翁结束';
    document.getElementById('over-msg').textContent = m.msg || '';
    document.getElementById('over-modal').style.display = 'flex';
  });
})();
