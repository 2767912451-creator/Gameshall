'use strict';

const GAME_ICONS = {
  xiangqi: '帥', chess: '♞', doudizhu: '♠', q7w523: '7', tank: '▣', bomb: '✹',
  undercover: '？', drawguess: '✎', drawrelay: '⇄', uno: '↻', gomoku: '●', junqi: '旗', jungle: '虎', kittens: '🐱', shengji: '升', werewolf: '🐺',
  liarsbar: '🔫', avalon: '🏰', mahjong: '🀄', ludo: '✈', snake: '🐍', monopoly: '🎩', sanguosha: '⚔️',
};
const COVER_EXT = {
  xiangqi: 'webp', chess: 'webp', doudizhu: 'webp', q7w523: 'webp', tank: 'webp', bomb: 'webp',
  drawguess: 'webp', kittens: 'webp', shengji: 'webp', werewolf: 'webp', liarsbar: 'webp',
  avalon: 'webp', mahjong: 'webp', ludo: 'webp', snake: 'webp',
  undercover: 'svg', drawrelay: 'svg', uno: 'svg', gomoku: 'svg', junqi: 'svg', jungle: 'svg', monopoly: 'svg', sanguosha: 'svg',
};
const roomPanel = document.getElementById('room-panel');
const accountPanel = document.getElementById('account-panel');
const gameCards = document.getElementById('game-cards');
const accountForm = document.getElementById('account-form');
const accountError = document.getElementById('account-error');
const accountSubmit = document.getElementById('account-submit');
const accountSwitch = document.getElementById('account-switch');
const loginButton = document.getElementById('open-login');
const logoutButton = document.getElementById('logout');
const profile = document.getElementById('profile');
const password = document.getElementById('password');
const params = new URLSearchParams(location.search);
const requestedGame = params.get('next') || '';
const invitation = /^\/games\/([a-z0-9]+)\.html(?:\?room=[A-Z2-9]{4})?$/.exec(requestedGame);
const next = (requestedGame === '/admin.html' || (invitation && Object.prototype.hasOwnProperty.call(GAME_ICONS, invitation[1]))) ? requestedGame : '';
let games = [];
let rooms = [];
let filter = 'all';
let keyword = '';
let currentGame = null;
let pendingAction = null;
let resumeAction = null;
let registering = false;

function updateLiveBadge() {
  const badge = document.getElementById('lobby-live');
  if (!badge) return;
  const waiting = rooms.filter(r => !r.started).length;
  const playing = rooms.filter(r => r.started).length;
  if (!rooms.length) {
    badge.hidden = true;
    return;
  }
  badge.hidden = false;
  const parts = [];
  if (waiting) parts.push(waiting + ' 个房间等待中');
  if (playing) parts.push(playing + ' 桌游戏中');
  badge.textContent = parts.join(' · ');
}

function renderCards() {
  updateLiveBadge();
  gameCards.replaceChildren();
  const kw = keyword.trim().toLowerCase();
  const list = games.filter(game => {
    if (filter !== 'all' && game.category !== filter) return false;
    if (kw && !((game.name + ' ' + (game.desc || '')).toLowerCase().includes(kw))) return false;
    return true;
  });
  if (!list.length) {
    gameCards.innerHTML = '<p class="empty">没有找到匹配的游戏。</p>';
    return;
  }
  list.forEach(game => {
    const waitingRooms = rooms.filter(r => r.game === game.id && !r.started).length;
    const playingRooms = rooms.filter(r => r.game === game.id && r.started).length;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'game-card';
    card.dataset.game = game.id;
    const cover = document.createElement('span');
    cover.className = 'game-cover';
    cover.setAttribute('aria-hidden', 'true');
    const ext = COVER_EXT[game.id];
    if (ext) {
      const img = document.createElement('img');
      img.className = 'game-cover-art';
      img.src = '/img/covers/' + game.id + '.' + ext;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.onerror = () => img.remove();
      cover.append(img);
    }
    const mark = document.createElement('span');
    mark.textContent = GAME_ICONS[game.id] || '✦';
    cover.append(mark);
    if (waitingRooms > 0) {
      const pill = document.createElement('em');
      pill.className = 'room-pill';
      pill.textContent = waitingRooms + ' 桌等人';
      cover.append(pill);
    } else if (playingRooms > 0) {
      const pill = document.createElement('em');
      pill.className = 'room-pill playing';
      pill.textContent = playingRooms + ' 桌对战中';
      cover.append(pill);
    }

    const contents = document.createElement('span');
    contents.className = 'game-card-details';
    const title = document.createElement('strong');
    title.textContent = game.name;
    const desc = document.createElement('span');
    desc.className = 'g-desc';
    desc.textContent = game.desc || '';
    const footer = document.createElement('span');
    footer.className = 'game-card-footer';
    footer.textContent = '最多 ' + game.seats + ' 人';
    const arrow = document.createElement('span');
    arrow.textContent = '↗';
    arrow.setAttribute('aria-hidden', 'true');
    footer.append(arrow);
    contents.append(title, desc, footer);
    card.append(cover, contents);
    card.addEventListener('click', () => openRooms(game));
    gameCards.append(card);
  });
}

function renderRooms() {
  if (!currentGame) return;
  const list = document.getElementById('room-list');
  list.replaceChildren();
  const matching = rooms.filter(room => room.game === currentGame.id);
  if (!matching.length) {
    list.innerHTML = '<p class="empty">还没有房间，来创建一局吧。</p>';
    return;
  }
  matching.forEach(room => {
    const row = document.createElement('div');
    row.className = 'room-row';
    const id = document.createElement('b');
    id.className = 'rid';
    id.textContent = room.id;
    const status = document.createElement('span');
    status.textContent = room.players + '/' + room.maxSeats + ' 人 · ' + (room.started ? '游戏中' : '等待中');
    const join = document.createElement('button');
    join.type = 'button';
    join.className = 'mini';
    const ownRoom = sessionStorage.getItem('gh_room') === room.id && Net.account();
    join.disabled = !ownRoom && (room.started || room.players >= room.maxSeats);
    join.textContent = ownRoom ? '返回房间' : room.started ? '已开始' : join.disabled ? '已满' : '加入';
    join.addEventListener('click', () => play(() => enterRoom(room)));
    row.append(id, status, join);
    list.append(row);
  });
}

function openRooms(game) {
  currentGame = game;
  document.getElementById('panel-game-name').textContent = game.name;
  renderRooms();
  roomPanel.showModal();
}

function enterRoom(room) {
  sessionStorage.setItem('gh_room', room.id);
  location.href = '/games/' + encodeURIComponent(room.game) + '.html?room=' + encodeURIComponent(room.id);
}

function renderLeaders(leaders) {
  const list = document.getElementById('leaderboard-list');
  const empty = document.getElementById('leaderboard-empty');
  empty.textContent = '还没有胜场，来赢下第一分。';
  empty.hidden = leaders.length > 0;
  list.replaceChildren();
  let previousPoints = null;
  let place = 0;
  leaders.forEach((player, index) => {
    if (player.points !== previousPoints) place = index + 1;
    previousPoints = player.points;
    const row = document.createElement('li');
    const rank = document.createElement('span');
    rank.className = 'leader-rank';
    rank.textContent = place;
    const name = document.createElement('span');
    name.className = 'leader-name';
    name.textContent = player.name;
    const points = document.createElement('strong');
    points.textContent = player.points + ' 分';
    row.append(rank, name, points);
    list.append(row);
  });
}

function renderAccount() {
  const account = Net.account();
  profile.hidden = !account;
  loginButton.hidden = Boolean(account);
  const adminLink = document.getElementById('admin-link');
  if (adminLink) adminLink.hidden = !(account && account.isAdmin);
  if (!account) return;
  document.getElementById('profile-name').textContent = account.name;
  document.getElementById('profile-points').textContent = account.points + ' 胜场积分';
}

function setAccountMode(isRegistering) {
  registering = isRegistering;
  document.getElementById('account-title').textContent = registering ? '注册账号' : '登录账号';
  document.getElementById('account-help').hidden = !registering;
  accountSubmit.textContent = registering ? '注册并登录' : '登录';
  accountSwitch.textContent = registering ? '已有账号？返回登录' : '没有账号？注册一个';
  password.autocomplete = registering ? 'new-password' : 'current-password';
  password.value = '';
  accountError.textContent = '';
}

function showLogin(action) {
  pendingAction = action || null;
  setAccountMode(false);
  if (!accountPanel.open) accountPanel.showModal();
}

function play(action) {
  if (Net.account()) return action();
  showLogin(action);
}

async function accountRequest(route, input) {
  const response = await fetch('/api/' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: input ? JSON.stringify(input) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message);
  return result;
}

document.querySelectorAll('.game-filters button').forEach(button => {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    document.querySelectorAll('.game-filters button').forEach(item => {
      item.setAttribute('aria-pressed', String(item === button));
    });
    renderCards();
  });
});
const searchInput = document.getElementById('game-search');
if (searchInput) {
  searchInput.addEventListener('input', () => {
    keyword = searchInput.value;
    renderCards();
  });
}
const quickJoinForm = document.getElementById('quick-join-form');
if (quickJoinForm) {
  quickJoinForm.addEventListener('submit', event => {
    event.preventDefault();
    const code = document.getElementById('quick-room-id').value.trim().toUpperCase();
    if (!/^[A-Z2-9]{4}$/.test(code)) {
      toast('请输入 4 位有效房间号（字母/数字）', true);
      return;
    }
    const target = rooms.find(r => r.id === code);
    if (!target) {
      toast('没有找到房间 ' + code, true);
      return;
    }
    play(() => enterRoom(target));
  });
}
loginButton.addEventListener('click', () => showLogin());
accountSwitch.addEventListener('click', () => setAccountMode(!registering));
accountPanel.addEventListener('close', () => {
  pendingAction = null;
  accountForm.reset();
});
document.getElementById('create-room').addEventListener('click', () => {
  const game = currentGame.id;
  play(() => {
    if (!Net.send('create', { game })) toast('正在重新连接，请稍后再试。', true);
  });
});
accountForm.addEventListener('submit', async event => {
  event.preventDefault();
  accountSubmit.disabled = true;
  accountSwitch.disabled = true;
  accountError.textContent = '';
  try {
    await accountRequest(registering ? 'register' : 'login', {
      name: document.getElementById('username').value,
      password: password.value,
    });
    if (next) { location.href = next; return; }
    resumeAction = pendingAction;
    accountPanel.close();
    Net.refreshSession();
  } catch (error) {
    accountError.textContent = error.message || '连接失败，请重试。';
  } finally {
    accountSubmit.disabled = false;
    accountSwitch.disabled = false;
  }
});
logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await accountRequest('logout');
    sessionStorage.removeItem('gh_room');
    location.href = '/';
  } catch (error) {
    toast(error.message || '退出失败，请重试。', true);
    logoutButton.disabled = false;
  }
});

Net.on('hello', message => {
  games = message.games;
  rooms = message.rooms;
  populateFeedbackGames();
  renderCards();
  renderRooms();
  renderLeaders(message.leaders);
  renderAccount();
  if (Net.account() && next) {
    location.href = next;
  } else if (Net.account() && resumeAction) {
    const action = resumeAction;
    resumeAction = null;
    action();
  }
});
Net.on('rooms', message => { rooms = message.list; renderCards(); renderRooms(); });
Net.on('joined', enterRoom);
Net.on('points', renderAccount);
Net.on('leaderboard', message => renderLeaders(message.leaders));
Net.on('error', message => toast(message.msg || '出错了', true));

const feedbackPanel = document.getElementById('feedback-panel');
const feedbackForm = document.getElementById('feedback-form');
const feedbackError = document.getElementById('feedback-error');
const feedbackSubmit = document.getElementById('feedback-submit');
const openFeedbackBtn = document.getElementById('open-feedback');

function populateFeedbackGames() {
  const sel = document.getElementById('fb-game');
  if (!sel || sel.dataset.ready) return;
  games.forEach(g => sel.add(new Option(g.name, g.name)));
  sel.dataset.ready = '1';
}

if (openFeedbackBtn && feedbackPanel) {
  openFeedbackBtn.addEventListener('click', () => {
    populateFeedbackGames();
    feedbackError.textContent = '';
    if (!feedbackPanel.open) feedbackPanel.showModal();
  });
}
if (feedbackForm) {
  feedbackForm.addEventListener('submit', async event => {
    event.preventDefault();
    feedbackSubmit.disabled = true;
    feedbackError.textContent = '';
    try {
      const result = await accountRequest('feedback', {
        type: document.getElementById('fb-type').value,
        game: document.getElementById('fb-game').value,
        content: document.getElementById('fb-content').value,
        contact: document.getElementById('fb-contact').value,
      });
      feedbackForm.reset();
      feedbackPanel.close();
      toast(result.message || '感谢你的反馈！');
    } catch (error) {
      feedbackError.textContent = error.message || '提交失败，请重试。';
    } finally {
      feedbackSubmit.disabled = false;
    }
  });
}

if (params.get('login') === '1') showLogin();
if (location.hash === '#feedback' && feedbackPanel) openFeedbackBtn.click();
