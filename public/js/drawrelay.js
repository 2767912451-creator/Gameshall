'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const room = byId('roombar');
  const area = byId('game-area');
  const canvas = byId('draw-canvas');
  const result = byId('over-modal');
  const field = byId('relay-text');
  const clock = byId('relay-clock');
  const previous = byId('relay-previous');
  const next = byId('relay-next');
  const advance = byId('relay-advance');
  const gallery = byId('relay-entries');
  const chains = new Map();
  const likeButtons = new Map();
  let state = null;
  let localDeadline = 0;
  let viewIndex = 0;
  let renderedIndex = -1;
  let sourcePresent = null;

  const send = detail => state && Net.send('action', { revision: state.revision, ...detail });
  const canDraw = () => state && state.phase === 'draw' && !state.submitted && performance.now() < localDeadline;
  const board = DrawBoard.mount({
    canvas, palette: byId('draw-colors'), size: byId('relay-size'),
    eraser: byId('relay-eraser'), clearButton: byId('relay-clear'), canDraw,
    sendInk: ink => send({ ink }), clearInk: () => send({ clear: true }),
  });

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, fn) {
    const node = element('button', text);
    node.type = 'button';
    node.addEventListener('click', fn);
    return node;
  }

  function renderPlayers() {
    const active = ['choose', 'draw', 'describe'].includes(state.phase);
    byId('relay-players').replaceChildren(...state.players.map(player => {
      const item = element('li', player.name + (player.seat === Net.seat() ? '（你）' : ''), 'match-player');
      const label = !player.present ? '已离开' : !player.online ? '离线' :
        active ? (player.ready ? '已提交' : (state.phase === 'choose' ? '选词中' : '接龙中')) : '';
      if (label) item.append(element('small', label));
      return item;
    }));
  }

  function renderChoices() {
    byId('relay-choices').replaceChildren(...state.choices.map(word => {
      const choice = button(word, () => send({ choice: word }));
      choice.disabled = Boolean(state.chosen);
      choice.setAttribute('aria-pressed', String(state.chosen === word));
      return choice;
    }));
  }

  function renderWork() {
    const drawing = state.phase === 'draw';
    byId('relay-prompt').textContent = drawing ? (state.step === 1 ? '你的词 · ' : '上一棒的描述 · ') +
      (state.prompt || '上一棒没有留下描述，可以自由发挥。') : '看上一棒的画，写一句描述。';
    byId('relay-tools').hidden = !drawing || state.submitted;
    byId('relay-describe').hidden = drawing || state.submitted;
    canvas.hidden = !drawing && sourcePresent === false;
    canvas.classList.toggle('drawing', drawing && !state.submitted);
    byId('relay-empty').hidden = drawing || sourcePresent !== false;
  }

  function renderLikes() {
    likeButtons.forEach((node, id) => {
      const artwork = state.artworks.find(art => art.id === id);
      if (!artwork) return;
      node.textContent = (artwork.liked ? '♥ ' : '♡ ') + artwork.likes + ' 赞';
      node.disabled = artwork.own;
      node.setAttribute('aria-pressed', String(artwork.liked));
      node.setAttribute('aria-label', artwork.own ? '你的画作，' + artwork.likes + ' 赞' :
        (artwork.liked ? '取消赞' : '点赞') + '，当前 ' + artwork.likes + ' 赞');
    });
  }

  function renderGallery() {
    const chain = chains.get(viewIndex);
    const voting = state.phase === 'vote';
    const host = Net.room() && Net.room().host === Net.seat();
    previous.hidden = next.hidden = !voting;
    previous.disabled = viewIndex === 0;
    next.disabled = viewIndex + 1 === state.total;
    advance.hidden = voting || !host;
    advance.textContent = viewIndex + 1 === state.total ? '进入投票' : '播放下一条';
    byId('relay-title').textContent = '第 ' + (viewIndex + 1) + '/' + state.total + ' 条接龙' +
      (chain ? ' · 起始词「' + chain.word + '」' : '');

    if (renderedIndex !== viewIndex) {
      likeButtons.clear();
      if (!chain) {
        gallery.replaceChildren(element('li', '正在加载接龙…', 'relay-empty'));
      } else {
        gallery.replaceChildren(...chain.entries.map((entry, index) => {
          const item = element('li', undefined, 'relay-entry');
          const painting = entry.type === 'drawing';
          item.append(element('h4', (index + 1) + ' · ' + entry.name + (painting ? ' 画' : ' 写')));
          if (painting && entry.ink.length) {
            const preview = element('canvas');
            preview.width = 800;
            preview.height = 500;
            preview.setAttribute('aria-label', entry.name + ' 的画');
            DrawBoard.paint(preview, entry.ink);
            const like = button('♡', () => {
              const art = state.artworks.find(artwork => artwork.id === entry.id);
              if (art) send({ like: art.id, liked: !art.liked });
            });
            like.className = 'mini';
            likeButtons.set(entry.id, like);
            item.append(preview, like);
          } else {
            item.append(element('p', entry.text || '这一棒没有提交内容。'));
          }
          return item;
        }));
        renderedIndex = viewIndex;
      }
    }
    renderLikes();
  }

  function renderClock() {
    if (!state) return;
    const seconds = Math.max(0, Math.ceil((localDeadline - performance.now()) / 1000));
    const text = seconds + ' 秒';
    if (clock.textContent !== text) clock.textContent = text;
    clock.classList.toggle('ending', seconds <= 10);
  }

  function view(index) {
    if (index < 0 || index >= state.total) return;
    viewIndex = index;
    if (!chains.has(index)) send({ view: index });
    renderGallery();
  }

  RoomUI.mount(room);
  byId('relay-leave').addEventListener('click', () => {
    if (confirm('确定退出本局？')) Net.leave();
  });
  byId('relay-replay').addEventListener('click', () => location.reload());
  byId('relay-submit').addEventListener('click', () => {
    board.flush();
    send({ submit: true });
  });
  byId('relay-describe').addEventListener('submit', event => {
    event.preventDefault();
    const text = field.value.trim();
    if (text) send({ text });
  });
  previous.addEventListener('click', () => view(viewIndex - 1));
  next.addEventListener('click', () => view(viewIndex + 1));
  advance.addEventListener('click', () => send({ next: true }));

  Net.on('Gstate', message => {
    if (message.game !== 'drawrelay') return;
    if (!state || state.revision !== message.revision) {
      board.cancel();
      DrawBoard.clear(canvas);
      field.value = '';
      sourcePresent = null;
      if (!state) {
        chains.clear();
        renderedIndex = -1;
      }
      if (message.chainIndex !== undefined) viewIndex = message.chainIndex;
    }
    if (message.submitted) board.cancel();
    state = message;
    localDeadline = performance.now() + state.remainingMs;
    const choosing = state.phase === 'choose';
    const working = state.phase === 'draw' || state.phase === 'describe';
    const headings = {
      choose: state.chosen ? '已选「' + state.chosen + '」，等待其他玩家' : '三选一',
      draw: '第 ' + state.step + '/' + state.total + ' 棒 · ' + (state.submitted ? '已提交画作' : '画出你的内容'),
      describe: '第 ' + state.step + '/' + state.total + ' 棒 · ' + (state.submitted ? '已提交描述' : '描述你看到的画'),
      review: '逐条回放', vote: '最后投票 · 可以翻看全部接龙',
    };
    byId('relay-status').textContent = headings[state.phase];
    byId('relay-choose').hidden = !choosing;
    byId('relay-work').hidden = !working;
    byId('relay-gallery').hidden = choosing || working;
    room.style.display = 'none';
    area.style.display = 'block';
    renderPlayers();
    if (choosing) renderChoices();
    else if (working) renderWork();
    else renderGallery();
    renderClock();
  });
  Net.on('Gsource', message => {
    if (!state || message.revision !== state.revision || state.phase !== 'describe') return;
    sourcePresent = message.ink.length > 0;
    DrawBoard.clear(canvas);
    DrawBoard.paint(canvas, message.ink);
    renderWork();
  });
  Net.on('Gcanvas', message => {
    if (!state || message.revision !== state.revision || state.phase !== 'draw') return;
    board.cancel();
    DrawBoard.clear(canvas);
    DrawBoard.paint(canvas, message.ink);
  });
  Net.on('Gchain', message => {
    if (!state || (state.phase !== 'review' && state.phase !== 'vote')) return;
    chains.set(message.index, message);
    if (message.index === viewIndex) renderGallery();
  });
  Net.on('Gover', message => {
    board.cancel();
    state = null;
    byId('over-msg').textContent = message.msg;
    result.style.display = 'flex';
    byId('relay-replay').focus();
    room.style.display = 'none';
  });
  Net.on('room', message => {
    if (message.started) result.style.display = 'none';
    else if (result.style.display === 'flex') room.style.display = 'none';
    if (state && state.phase === 'review') renderGallery();
  });
  Net.on('left', () => {
    board.cancel();
    state = null;
  });
  Net.on('error', message => toast(message.msg, true));
  Net.on('Gerr', message => toast(message.msg, true));
  setInterval(renderClock, 200);
})();
