'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const game = document.querySelector('[data-match]').dataset.match;
  const area = byId('game-area');
  const status = byId('match-status');
  const players = byId('match-players');
  const room = byId('roombar');
  const board = byId('match-board');
  const controls = byId('match-controls');
  const colors = { red: '红色', yellow: '黄色', green: '绿色', blue: '蓝色' };
  const faces = { skip: '跳过', reverse: '反转', draw2: '+2', wild: '变色', draw4: '+4' };
  const tiles = { water: '河', 'den-0': '穴', 'den-1': '穴', 'trap-0': '陷', 'trap-1': '陷', camp: '营', hq: '营部' };
  const ranks = { 旗: '军旗', 雷: '地雷', 炸: '炸弹', 工: '工兵', 排: '排长', 连: '连长', 营: '营长',
    团: '团长', 旅: '旅长', 师: '师长', 军: '军长', 司: '司令', '?': '暗子' };
  const sides = game === 'gomoku' ? ['黑棋', '白棋'] : ['橙方', '蓝方'];
  let state;
  let selected = null;
  let wild = null;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function actionButton(text, action, className) {
    const button = element('button', className, text);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  }

  function send(detail) { Net.send('action', detail); }

  function name(seat) {
    const player = state.players.find(p => p.seat === seat);
    return player ? player.name : '—';
  }

  function renderPlayers() {
    const active = game === 'undercover' ? state.speaker : state.setup ? null : state.turn;
    players.replaceChildren(...state.players.map(player => {
      const row = element('li', 'match-player');
      row.classList.toggle('active', player.seat === active);
      row.classList.toggle('eliminated', player.active === false);
      const marker = element('i', 'match-marker');
      if (board) marker.dataset.side = player.seat;
      marker.setAttribute('aria-hidden', 'true');
      const mine = player.seat === Net.seat() ? '（你）' : '';
      const label = element('strong', '', player.name + mine);
      const notes = [];
      if (board) notes.push(sides[player.seat]);
      if (player.isBot) notes.push('机器人');
      if (state.setup) notes.push(state.ready[player.seat] ? '已就绪' : '布阵中');
      if (player.count !== undefined) notes.push(player.count === 1 ? 'UNO · 1 张' : player.count + ' 张');
      if (player.active === false) notes.push('已出局');
      row.append(marker, label);
      if (notes.length) row.append(element('small', '', notes.join(' · ')));
      return row;
    }));
  }

  function renderBoard() {
    const seat = Net.seat();
    const isMine = state.turn === seat;
    const isSetup = state.setup && !state.ready[seat];
    const flipped = game !== 'gomoku' && seat === 0;
    const change = state.notice ? ' · ' + state.notice : '';
    status.textContent = state.setup
      ? (isSetup ? '布阵中 · 选择两枚己方棋子交换位置' : '已就绪 · 等待对手布阵')
      : (isMine ? '轮到你' : '等待 ' + name(state.turn) + ' 走棋') + change;
    const destinations = new Set(state.moves.filter(move => move.from === (selected === null ? undefined : selected)).map(move => move.to));
    const movable = new Set(state.moves.map(move => move.from));
    const focusIndex = board.contains(document.activeElement) ? document.activeElement.dataset.index : null;
    board.style.setProperty('--cols', state.cols);
    const cells = state.board.map((_, viewIndex) => {
      const index = flipped ? state.board.length - 1 - viewIndex : viewIndex;
      const piece = state.board[index];
      const tile = state.tiles && state.tiles[index];
      const cell = actionButton('', () => selectSquare(index, destinations, movable, isSetup), 'match-cell');
      cell.dataset.index = index;
      cell.dataset.tile = tile || '';
      cell.classList.toggle('reachable', destinations.has(index) && game !== 'gomoku');
      cell.classList.toggle('selected', selected === index);
      cell.classList.toggle('last-move', state.last.includes(index));
      if (game === 'junqi' && Math.floor(viewIndex / state.cols) === 6) cell.classList.add('frontline');
      if (game === 'gomoku') {
        if (viewIndex < state.cols) cell.classList.add('north-edge');
        if (viewIndex >= state.board.length - state.cols) cell.classList.add('south-edge');
        if (viewIndex % state.cols === 0) cell.classList.add('west-edge');
        if (viewIndex % state.cols === state.cols - 1) cell.classList.add('east-edge');
        if ([3, 7, 11].includes(Math.floor(index / state.cols)) && [3, 7, 11].includes(index % state.cols)) cell.classList.add('star-point');
      }
      if (tile && tiles[tile]) cell.append(element('span', 'tile-mark', tiles[tile]));
      const label = piece && (game === 'junqi' ? ranks[piece.label] : piece.label);
      if (piece) {
        const token = element('span', 'match-piece', piece.label || '');
        token.dataset.side = piece.side;
        if (piece.label === '?') token.classList.add('covered');
        cell.append(token);
      }
      const field = '第 ' + (Math.floor(index / state.cols) + 1) + ' 行，第 ' + (index % state.cols + 1) + ' 列';
      cell.setAttribute('aria-label', field + (piece ? '，' + sides[piece.side] + (label || '') : tile && tiles[tile] ? '，' + tiles[tile] : '，空位'));
      cell.setAttribute('aria-pressed', String(selected === index));
      return cell;
    });
    board.replaceChildren(...cells);
    if (focusIndex !== null) {
      const cell = cells.find(item => item.dataset.index === focusIndex);
      if (cell) cell.focus({ preventScroll: true });
    }
    controls.replaceChildren();
    if (isSetup) {
      controls.append(actionButton('随机布阵', () => send({ shuffle: true })),
        actionButton('确认布阵', () => send({ ready: true }), 'primary'));
    }
  }

  function selectSquare(index, destinations, movable, setup) {
    if (setup) {
      if (!state.board[index] || state.board[index].side !== Net.seat()) return;
      if (selected !== null && selected !== index) {
        if (Net.send('action', { from: selected, to: index })) selected = null;
      }
      else selected = selected === index ? null : index;
      renderBoard();
    } else if (destinations.has(index)) {
      send(selected === null ? { to: index } : { from: selected, to: index });
    } else if (movable.has(index) || selected !== null) {
      selected = movable.has(index) && selected !== index ? index : null;
      renderBoard();
    }
  }

  function unoCard(card, interactive) {
    const caption = faces[card.face] || card.face;
    const cardName = (card.color ? colors[card.color] + ' ' : '') + caption;
    const node = interactive
      ? actionButton('', () => pickUno(card), 'uno-card')
      : element('div', 'uno-card');
    node.dataset.color = card.color || 'wild';
    if (interactive) node.disabled = !state.playable.includes(card.id);
    node.setAttribute('aria-label', cardName);
    node.append(element('small', '', card.color ? colors[card.color] : '万能'), element('b', '', caption));
    return node;
  }

  function pickUno(card) {
    if (card.color) send({ cardId: card.id });
    else {
      wild = card.id;
      byId('uno-palette').showModal();
    }
  }

  function renderUno() {
    const isMine = state.turn === Net.seat();
    status.textContent = (isMine ? '轮到你' : '轮到 ' + name(state.turn)) + ' · ' +
      (state.direction === 1 ? '顺时针' : '逆时针') + (state.notice ? ' · ' + state.notice : '');
    const current = element('span', 'uno-current', '当前颜色 ' + colors[state.color]);
    current.dataset.color = state.color;
    byId('uno-discard').replaceChildren(unoCard(state.top, false), current);
    byId('uno-hand').replaceChildren(...state.hand.map(card => unoCard(card, true)));
    byId('uno-draw').disabled = !state.canDraw;
    byId('uno-pass').hidden = !state.canPass;
    if (wild !== null && !state.playable.includes(wild)) byId('uno-palette').close();
  }

  function renderUndercover() {
    const remaining = state.players.filter(player => player.active).length;
    const phase = state.phase === 'describe' ? (state.canDescribe ? '轮到你描述' : '等待 ' + name(state.speaker) + ' 描述')
      : state.phase === 'vote' ? (state.ballot > 1 ? '平票复投' : '找出卧底') : '本局结束';
    status.textContent = '第 ' + state.round + ' 轮 · ' + phase + (state.notice ? ' · ' + state.notice : '');
    byId('clue-word').textContent = state.word;
    byId('clue-list').replaceChildren(...state.clues.map(clue => {
      const row = element('li');
      row.append(element('strong', '', name(clue.seat)), element('span', '', clue.text));
      return row;
    }));
    byId('clue-form').hidden = !state.canDescribe;
    byId('vote-progress').textContent = state.phase === 'vote'
      ? '已投 ' + state.voteCount + '/' + remaining + ' 人' + (state.voted ? ' · 你已投票' : '')
      : '描述结束后开始投票。';
    byId('vote-choices').replaceChildren(...state.choices.map(seat => actionButton(name(seat), () => {
      send({ vote: seat, round: state.round, ballot: state.ballot });
    })));
    byId('vote-history').replaceChildren(...state.history.slice().reverse().map(entry => {
      const row = element('li');
      row.append(element('strong', '', '第 ' + entry.round + ' 轮' + (entry.ballot > 1 ? '复投' : '投票')),
        element('span', '', entry.counts.map(item => name(item.seat) + ' ' + item.count + ' 票').join(' · ')));
      return row;
    }));
  }

  RoomUI.mount(room);
  byId('match-leave').addEventListener('click', () => {
    if (confirm('退出会结束你当前的对局，确定退出？')) Net.leave();
  });
  byId('match-replay').addEventListener('click', () => location.reload());
  Net.on('error', message => toast(message.msg, true));
  Net.on('Gerr', message => toast(message.msg, true));
  Net.on('Gstate', message => {
    if (message.game !== game) return;
    if (!state || message.turn !== state.turn || message.setup !== state.setup) selected = null;
    state = message;
    area.style.display = 'block';
    room.style.display = 'none';
    renderPlayers();
    if (board) renderBoard();
    else if (game === 'uno') renderUno();
    else renderUndercover();
  });
  Net.on('Gover', message => {
    let text = message.msg;
    if (state && state.revealed) {
      const { civilian, spy, spies } = state.revealed;
      text += '\n平民词「' + civilian + '」 · 卧底词「' + spy + '」\n卧底 ' + spies.map(name).join('、');
    }
    byId('over-msg').textContent = text;
    byId('over-modal').style.display = 'flex';
    byId('match-replay').focus();
    room.style.display = 'none';
  });
  Net.on('room', message => {
    const result = byId('over-modal');
    if (result.style.display !== 'flex') return;
    if (message.started) {
      result.style.display = 'none';
      selected = null;
    } else {
      room.style.display = 'none';
    }
  });

  if (game === 'uno') {
    byId('uno-draw').addEventListener('click', () => send({ draw: true }));
    byId('uno-pass').addEventListener('click', () => send({ pass: true }));
    byId('uno-palette').addEventListener('close', () => { wild = null; });
    for (const [color, label] of Object.entries(colors)) {
      const button = actionButton(label, () => {
        send({ cardId: wild, color });
        byId('uno-palette').close();
      }, 'uno-color');
      button.dataset.color = color;
      byId('uno-colors').append(button);
    }
  }
  if (game === 'undercover') {
    byId('clue-form').addEventListener('submit', event => {
      event.preventDefault();
      const field = byId('clue-text');
      const clue = field.value.trim();
      if (clue.includes(state.word)) {
        toast('描述不能直接说出自己的词。', true);
        return;
      }
      if (clue && state.canDescribe && Net.send('action', { clue, round: state.round })) field.value = '';
    });
  }
})();
