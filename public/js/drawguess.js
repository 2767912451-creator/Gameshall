'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const room = byId('roombar');
  const area = byId('game-area');
  const canvas = byId('draw-canvas');
  const result = byId('over-modal');
  const tools = byId('draw-tools');
  const clock = byId('draw-clock');
  const form = byId('draw-guess-form');
  const field = byId('draw-guess');
  let state = null;
  let localDeadline = 0;
  const board = DrawBoard.mount({
    canvas, palette: byId('draw-colors'), eraser: byId('draw-eraser'), size: byId('draw-size'),
    clearButton: byId('draw-clear'),
    canDraw: () => state && state.phase === 'draw' && state.drawer === Net.seat() && performance.now() < localDeadline,
    sendInk: ink => Net.send('action', { round: state.round, ink }),
    clearInk: () => Net.send('action', { round: state.round, clear: true }),
  });

  function row(text, className) {
    const item = document.createElement('li');
    item.textContent = text;
    if (className) item.className = className;
    return item;
  }

  function renderPlayers() {
    const sorted = state.players.slice().sort((a, b) => b.score - a.score || a.seat - b.seat);
    byId('draw-players').replaceChildren(...sorted.map(player => {
      const role = !player.present ? ' · 已离开' : !player.online ? ' · 离线'
        : player.seat === state.drawer ? ' · 画手' : player.guessed ? ' · 已猜中' : '';
      const entry = row(player.name + role, 'draw-player');
      const score = document.createElement('strong');
      score.textContent = player.score + ' 分';
      entry.append(score);
      return entry;
    }));
  }

  function renderFeed() {
    const feed = byId('draw-feed');
    feed.replaceChildren(...state.feed.map(entry => entry.points
      ? row(entry.name + ' 猜中，+' + entry.points + ' 分', 'draw-hit')
      : row(entry.name + '：' + entry.text)));
    feed.scrollTop = feed.scrollHeight;
  }

  function renderClock() {
    if (!state) return;
    const seconds = Math.max(0, Math.ceil((localDeadline - performance.now()) / 1000));
    const value = seconds + ' 秒';
    if (clock.textContent !== value) clock.textContent = value;
    clock.classList.toggle('ending', state.phase === 'draw' && seconds <= 10);
  }

  RoomUI.mount(room);
  byId('draw-leave').addEventListener('click', () => {
    if (confirm('确定退出本局？')) Net.leave();
  });
  byId('draw-replay').addEventListener('click', () => location.reload());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const guess = field.value.trim();
    if (guess && state && state.phase === 'draw' && performance.now() < localDeadline
        && Net.send('action', { round: state.round, guess })) field.value = '';
  });

  Net.on('Gstate', message => {
    if (message.game !== 'drawguess') return;
    if (!state || state.round !== message.round) {
      board.cancel();
      DrawBoard.clear(canvas);
      field.value = '';
    } else if (message.phase !== 'draw') board.cancel();
    state = message;
    localDeadline = performance.now() + state.remainingMs;
    const playing = state.phase === 'draw';
    const drawing = playing && state.drawer === Net.seat();
    const mine = state.players.find(player => player.seat === Net.seat());
    const drawer = state.players.find(player => player.seat === state.drawer);
    const turnText = drawing ? '轮到你画' : (mine && mine.guessed ? '你已猜中' : drawer.name + ' 正在画');
    byId('draw-status').textContent = '第 ' + state.round + '/' + state.totalRounds + ' 题 · ' +
      (playing ? turnText : state.notice);
    byId('draw-hint').textContent = playing ? state.category + ' · ' + state.length + ' 个字' : '正确答案';
    byId('draw-word').hidden = !state.word;
    byId('draw-word').textContent = state.word || '';
    tools.hidden = !drawing;
    form.hidden = !playing || drawing || !mine || mine.guessed;
    canvas.classList.toggle('drawing', drawing);
    room.style.display = 'none';
    area.style.display = 'block';
    renderPlayers();
    renderFeed();
    renderClock();
  });
  Net.on('Gink', message => {
    if (state && message.round === state.round) DrawBoard.paint(canvas, message.ink);
  });
  Net.on('Gclear', message => {
    if (state && message.round === state.round) DrawBoard.clear(canvas);
  });
  Net.on('Gcanvas', message => {
    if (!state || message.round !== state.round) return;
    board.cancel();
    DrawBoard.clear(canvas);
    DrawBoard.paint(canvas, message.ink);
  });
  Net.on('Gover', message => {
    board.cancel();
    state = null;
    byId('over-msg').textContent = message.msg;
    result.style.display = 'flex';
    byId('draw-replay').focus();
    room.style.display = 'none';
  });
  Net.on('room', message => {
    if (message.started) result.style.display = 'none';
    else if (result.style.display === 'flex') room.style.display = 'none';
  });
  Net.on('left', () => {
    board.cancel();
    state = null;
  });
  Net.on('error', message => toast(message.msg, true));
  Net.on('Gerr', message => toast(message.msg, true));
  setInterval(renderClock, 200);
})();
