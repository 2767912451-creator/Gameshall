// 引擎冒烟测试总入口：node test/run_all.js
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const WsClient = require('./ws_client');

const BASE = 'ws://127.0.0.1:' + (process.env.PORT || 8890) + '/ws';
let passed = 0, failed = 0;

function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed++; console.log('  ✓', name); })
    .catch(e => { failed++; console.error('  ✗', name, '—', e.message); });
}

// ---------- 中国象棋 ----------
function testXiangqi() {
  const E = require('../server/games/xiangqi').engine;
  const b = E.initialBoard();
  assert.strictEqual(E.legalMoves(b, 'r').length, 44, '初始红方 44 步');
  assert.strictEqual(E.legalMoves(b, 'b').length, 44, '初始黑方 44 步');
  const t0 = Date.now();
  const m = E.bestMove(b, 'r', 2);
  assert(m, 'AI 能走出棋');
  assert(Date.now() - t0 < 3000, 'AI 深度2 应在 3s 内');
  // 车直吃测试：清空第 0 列后车可从 (5,0) 直上
  b[5][4] = null;
  b[5][0] = 'R';
  b[3][0] = null; // 清掉挡路的黑卒
  const moves = E.legalMoves(b, 'r').filter(m2 => m2.fr === 5 && m2.fc === 0);
  assert(moves.some(m2 => m2.tr === 0 && m2.tc === 0), '车可直达 (0,0)');
  assert(moves.some(m2 => m2.tr === 4 && m2.tc === 0), '车可经过 (4,0)');
  return Promise.resolve();
}

// ---------- 国际象棋 ----------
function testChess() {
  const E = require('../server/games/chess').engine;
  const s = E.newState();
  assert.strictEqual(E.legalMoves(s, 'w').length, 20, '白方初始 20 步');
  const m = E.bestMove(s, 2);
  assert(m, 'AI 能走棋');
  // Fool's mate 将死
  let cur = s;
  [{ fr: 6, fc: 5, tr: 5, tc: 5 }, { fr: 1, fc: 4, tr: 3, tc: 4 },
   { fr: 6, fc: 6, tr: 4, tc: 6 }, { fr: 0, fc: 3, tr: 4, tc: 7 }].forEach(mv => {
    const legal = E.legalMoves(cur, cur.turn).find(x =>
      x.fr === mv.fr && x.fc === mv.fc && x.tr === mv.tr && x.tc === mv.tc);
    assert(legal, '杀棋步合法');
    cur = E.applyMove(cur, legal);
  });
  assert(E.inCheck(cur, 'w') && E.legalMoves(cur, 'w').length === 0, '四步杀将死成立');
  return Promise.resolve();
}

// ---------- 斗地主 ----------
function testDoudizhu() {
  const L = require('../server/games/doudizhu').logic;
  const C = (r, s) => ({ r: r, s: s === undefined ? 0 : s });
  assert.strictEqual(L.parseCombo([C(11)]).type, 'single');
  assert.strictEqual(L.parseCombo([C(10), C(10, 1)]).type, 'pair');
  assert.strictEqual(L.parseCombo([C(2), C(2, 1), C(2, 2)]).type, 'trio');
  assert.strictEqual(L.parseCombo([C(2), C(2, 1), C(2, 2), C(2, 3)]).type, 'bomb');
  assert.strictEqual(L.parseCombo([C(13), C(14)]).type, 'rocket');
  assert.strictEqual(L.parseCombo([C(0), C(1), C(2), C(3), C(4)]).type, 'straight');
  assert.strictEqual(L.parseCombo([C(12), C(0), C(1), C(2), C(3)]), null, '2 不能进顺子');
  assert.strictEqual(L.canBeat(L.parseCombo([C(10), C(10), C(10), C(10)]), L.parseCombo([C(13), C(14)])), false, '炸弹不压王炸');
  // AI 快速对局
  const M = require('../server/games/doudizhu');
  return new Promise((resolve, reject) => {
    const players = [0, 1, 2].map(i => ({ seat: i, name: 'B' + i, isBot: true, conn: null }));
    const ctx = {
      room: { score: {} }, players: () => players.slice(),
      sendTo: () => {}, broadcast: () => {}, broadcastOthers: () => {}, finishRound: () => {},
      hostSeat: () => 0, endGame: () => { done = true; }, destroyRoom: () => {},
    };
    let done = false;
    const inst = new M.Room(ctx);
    inst.schedule = (fn) => setTimeout(fn, 1);
    inst.start();
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (inst.over) { clearInterval(iv); resolve(); }
      else if (Date.now() - t0 > 5000) { clearInterval(iv); reject(new Error('AI 斗地主 5s 未结束')); }
    }, 20);
  });
}

// ---------- 7王523 ----------
function testQ7w523() {
  const L = require('../server/games/q7w523').logic;
  const C = (r, s) => ({ r: r, s: s === undefined ? 0 : s });
  // 权力序：7 > 王 > 5 > 2 > 3 > A > K > Q > J > 10 > 9 > 8 > 6 > 4
  assert.strictEqual(L.POW[4], 13, '7 最大');
  assert.strictEqual(L.POW[13], 12, '王第二');
  assert.strictEqual(L.POW[2], 11, '5 第三');
  assert.strictEqual(L.POW[12], 10, '2 第四');
  assert.strictEqual(L.POW[0], 9, '3 第五');
  assert.strictEqual(L.POW[11], 8, 'A 第六');
  assert(L.POW[11] > L.POW[10], 'A > K');
  assert(L.POW[1] === 0, '4 最小');
  // AI 快速对局（4人）
  const M = require('../server/games/q7w523');
  return new Promise((resolve, reject) => {
    const players = [0, 1, 2, 3].map(i => ({ seat: i, name: 'B' + i, isBot: true, conn: null }));
    const ctx = {
      room: { score: {} }, players: () => players.slice(),
      sendTo: () => {}, broadcast: () => {}, broadcastOthers: () => {}, finishRound: () => {},
      hostSeat: () => 0, endGame: () => { done = true; }, destroyRoom: () => {},
    };
    let done = false;
    const inst = new M.Room(ctx);
    inst.schedule = (fn) => setTimeout(fn, 1);
    inst.start();
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (inst.over) { clearInterval(iv); resolve(); }
      else if (Date.now() - t0 > 5000) { clearInterval(iv); reject(new Error('AI 7王523 5s 未结束')); }
    }, 20);
  });
}

// ---------- 联机流程 ----------
async function testLobby() {
  const a = new WsClient(BASE);
  await a.connect();
  a.send({ t: 'hello', name: '测试甲' });
  const h = await a.wait('hello', 4000);
  assert.strictEqual(h.games.length, 23, '23 个游戏注册');
  assert(h.rooms !== undefined, '房间列表');
  assert.strictEqual(h.account, null, '游客没有账号');
  a.send({ t: 'create', game: 'xiangqi' });
  assert.strictEqual((await a.wait('error')).code, 'LOGIN_REQUIRED');
  a.close();
}

let lastAuthCookie = null;
async function register(client, prefix) {
  const name = prefix + crypto.randomBytes(4).toString('hex');
  const password = crypto.randomBytes(12).toString('hex');
  const result = await client.request('POST', '/api/register', { name, password });
  assert.strictEqual(result.status, 200);
  lastAuthCookie = client.cookie;
  return { name, password };
}

async function testRoomFlow() {
  const a = new WsClient(BASE);
  const b = new WsClient(BASE);
  await register(a, '甲'); await register(b, '乙');
  await a.connect(); await b.connect();
  a.send({ t: 'hello', name: '甲' }); await a.wait('hello');
  b.send({ t: 'hello', name: '乙' }); await b.wait('hello');
  // 象棋房：满 2 人自动开局
  a.send({ t: 'create', game: 'xiangqi' });
  const j = await a.wait('joined');
  b.send({ t: 'join', roomId: j.id });
  await b.wait('room');
  a.drain();
  a.send({ t: 'start' });
  const ru = await a.wait('room');
  assert(ru.started === true, '象棋开局');
  assert(ru.players.length === 2, '2 名玩家');
  // 游戏消息
  a.send({ t: 'action', d: { getMoves: { r: 9, c: 1 } } });
  const gm = await a.wait('Gmoves');
  assert(gm.moves.length >= 2, '马能拿到合法走法');
  // 斗地主：1 人自动补 2 机器人
  a.send({ t: 'leave' }); await a.wait('left');
  b.send({ t: 'leave' }); await b.wait('left');
  a.send({ t: 'create', game: 'doudizhu' });
  await a.wait('joined');
  a.drain();
  a.send({ t: 'start' });
  const ru2 = await a.wait('room');
  assert(ru2.started && ru2.players.length === 3, '斗地主自动补满 3 人');
  // 坦克：1 人补 3 机器人
  a.send({ t: 'leave' }); await a.wait('left');
  a.send({ t: 'create', game: 'tank' });
  await a.wait('joined');
  a.drain();
  a.send({ t: 'start' });
  const ru3 = await a.wait('room');
  assert(ru3.started && ru3.players.length === 4, '坦克自动补满 4 人');
  a.send({ t: 'action', d: { move: 0, fire: true } });
  a.close(); b.close();
}

async function testAccountPoints() {
  const a = new WsClient(BASE);
  const b = new WsClient(BASE);
  const restored = new WsClient(BASE);
  try {
    await register(a, '白');
    const black = await register(b, '黑');
    await a.connect(); await b.connect();
    a.send({ t: 'hello' }); await a.wait('hello');
    b.send({ t: 'hello', name: '不能冒充' });
    assert.strictEqual((await b.wait('hello')).account.name, black.name);
    a.send({ t: 'create', game: 'chess' });
    const room = await a.wait('joined');
    b.send({ t: 'join', roomId: room.id, game: 'chess' });
    assert.strictEqual((await b.wait('room')).yourSeat, 1);
    a.drain();
    a.send({ t: 'start' });
    assert.strictEqual((await a.wait('room')).started, true);
    await a.wait('Gstate'); await b.wait('Gstate');
    const moves = [
      [a, { fr: 6, fc: 5, tr: 5, tc: 5 }],
      [b, { fr: 1, fc: 4, tr: 3, tc: 4 }],
      [a, { fr: 6, fc: 6, tr: 4, tc: 6 }],
      [b, { fr: 0, fc: 3, tr: 4, tc: 7 }],
    ];
    for (const [player, move] of moves) {
      player.send({ t: 'action', d: { move } });
      await a.wait('Gstate'); await b.wait('Gstate');
    }
    assert.strictEqual((await a.wait('Gover')).winner, 'b');
    assert.deepStrictEqual(await b.wait('points'), { t: 'points', points: 1, gained: 1 });
    assert.strictEqual((await a.request('GET', '/api/session')).body.account.points, 0);
    assert((await b.request('GET', '/api/leaderboard')).body.leaders.some(player => player.name === black.name && player.points === 1));
    const login = await restored.request('POST', '/api/login', black);
    assert.deepStrictEqual(login.body.account, { name: black.name, points: 1 });
    await restored.connect();
    restored.send({ t: 'hello', rejoinRoom: room.id });
    await restored.wait('hello');
    assert.strictEqual((await restored.wait('room')).yourSeat, 1);
    assert.strictEqual((await restored.request('POST', '/api/logout')).status, 200);
    assert.strictEqual((await restored.request('GET', '/api/session')).body.account, null);
  } finally {
    a.close(); b.close(); restored.close();
  }
}

async function testNewGames() {
  const clients = Array.from({ length: 4 }, () => new WsClient(BASE));
  const [host, guest] = clients;
  try {
    await Promise.all(clients.map(async client => {
      await register(client, '新');
      await client.connect();
      client.send({ t: 'hello' });
      await client.wait('hello');
    }));

    let currentGame;
    async function waitRoom(client, id) {
      while ((await client.wait('room')).id !== id) {}
    }
    async function create(game, count) {
      currentGame = game;
      host.send({ t: 'create', game });
      const room = await host.wait('joined');
      for (const client of clients.slice(1, count)) {
        client.drain();
        client.send({ t: 'join', roomId: room.id, game });
        await waitRoom(client, room.id);
      }
      return room;
    }
    const states = count => Promise.all(clients.slice(0, count).map(async client => {
      let state = await client.wait('Gstate');
      while (state.game !== currentGame) state = await client.wait('Gstate');
      return state;
    }));

    await create('gomoku', 2);
    host.send({ t: 'start' });
    await states(2);
    for (let turn = 0; turn < 9; turn++) {
      const to = Math.floor(turn / 2) + (turn % 2 ? 15 : 0);
      clients[turn % 2].send({ t: 'action', d: { to } });
      await states(2);
    }
    assert.strictEqual((await host.wait('Gover')).winner, 0);
    assert.strictEqual((await host.wait('points')).gained, 1);

    await create('junqi', 2);
    host.send({ t: 'start' });
    const [junqi, opponent] = await states(2);
    assert(junqi.setup);
    assert.strictEqual(junqi.board.filter(piece => piece && piece.side === 1 && piece.label === '?').length, 25);
    assert.strictEqual(opponent.board.filter(piece => piece && piece.side === 0 && piece.label === '?').length, 25);
    host.send({ t: 'action', d: { ready: true } });
    await states(2);
    guest.send({ t: 'action', d: { ready: true } });
    const [ready] = await states(2);
    assert(!ready.setup && ready.moves.length);

    host.drain();
    await create('uno', 2);
    host.send({ t: 'start' });
    const [uno, privateHand] = await states(2);
    assert.strictEqual(uno.game, 'uno');
    assert.strictEqual(uno.players.length, 2);
    assert.strictEqual(uno.hand.length, 7);
    assert(!uno.hand.some(card => privateHand.hand.some(other => other.id === card.id)));
    assert(!uno.players.some(player => 'hand' in player));

    host.drain();
    await create('jungle', 2);
    host.send({ t: 'start' });
    const [jungle] = await states(2);
    assert.strictEqual(jungle.board.length, 63);
    host.send({ t: 'action', d: jungle.moves[0] });
    assert.strictEqual((await states(2))[0].turn, 1);

    host.drain();
    const undercover = await create('undercover', 1);
    host.send({ t: 'addBot' });
    assert.match((await host.wait('error')).msg, /真人/);
    host.send({ t: 'start' });
    assert.match((await host.wait('error')).msg, /4/);
    for (const client of clients.slice(1)) {
      client.drain();
      client.send({ t: 'join', roomId: undercover.id, game: 'undercover' });
      await waitRoom(client, undercover.id);
    }
    const before = await Promise.all(clients.map(client => client.request('GET', '/api/session')));
    host.send({ t: 'start' });
    let round = await states(4);
    assert(round.every(state => state.revealed === null));
    const spy = round.findIndex(state => round.filter(other => other.word === state.word).length === 1);
    assert(spy >= 0);
    for (let turn = 0; turn < 4; turn++) {
      clients[round[0].speaker].send({ t: 'action', d: { clue: '经常见到', round: 1 } });
      round = await states(4);
    }
    assert(round.every(state => state.phase === 'vote'));
    for (let voter = 0; voter < 4; voter++) {
      clients[voter].send({ t: 'action', d: { vote: voter === spy ? (spy + 1) % 4 : spy, round: 1, ballot: 1 } });
      round = await states(4);
    }
    assert.deepStrictEqual(round[0].revealed.spies, [spy]);
    assert.strictEqual((await host.wait('Gover')).winner, 'civilian');
    const after = await Promise.all(clients.map(client => client.request('GET', '/api/session')));
    after.forEach((result, index) => {
      assert.strictEqual(result.body.account.points, before[index].body.account.points + Number(index !== spy));
    });
  } finally {
    for (const client of clients) client.close();
  }
}

async function testDrawGuess() {
  const clients = Array.from({ length: 3 }, () => new WsClient(BASE));
  const connections = clients.slice();
  const [host] = clients;
  const allStates = () => Promise.all(clients.map(client => client.wait('Gstate')));
  try {
    await Promise.all(clients.map(async client => {
      await register(client, '画');
      await client.connect();
      client.send({ t: 'hello' });
      await client.wait('hello');
    }));
    host.send({ t: 'create', game: 'drawguess' });
    const roomId = (await host.wait('joined')).id;
    host.send({ t: 'start' });
    assert((await host.wait('error')).msg.includes('3'));
    for (const client of clients.slice(1)) {
      client.send({ t: 'join', roomId, game: 'drawguess' });
      await client.wait('room');
    }
    host.send({ t: 'start' });
    let states = await allStates();
    const order = new Set();
    for (let round = 1; round <= 3; round++) {
      const drawer = states[0].drawer;
      const word = states[drawer].word;
      assert(word && states.every((state, seat) => state.round === round && (seat === drawer || state.word === null)));
      order.add(drawer);
      const guessers = clients.map((_, seat) => seat).filter(seat => seat !== drawer);

      if (round === 1) {
        const ink = [[1, 1, 50, 100, 550, 600]];
        const [first, second] = guessers;
        clients[first].send({ t: 'action', d: { round, ink: [[2, 0, 5, 100, 5, 100]] } });
        clients[first].send({ t: 'hello' });
        await clients[first].wait('hello');
        clients[drawer].send({ t: 'action', d: { round, ink } });
        const live = await clients[second].wait('Gink');
        assert.deepStrictEqual(live.ink, ink);

        const rejoined = new WsClient(BASE);
        rejoined.cookie = clients[first].cookie;
        connections.push(rejoined);
        await rejoined.connect();
        clients[first] = rejoined;
        rejoined.send({ t: 'hello', rejoinRoom: roomId });
        await rejoined.wait('hello');
        states = await allStates();
        assert.strictEqual(states[first].word, null);
        assert.deepStrictEqual((await rejoined.wait('Gcanvas')).ink, ink);

        clients[drawer].send({ t: 'action', d: { round, clear: true } });
        assert.strictEqual((await rejoined.wait('Gclear')).round, round);
        const wrong = '这是一幅画';
        clients[first].send({ t: 'action', d: { round, guess: wrong } });
        states = await allStates();
        assert.strictEqual(states[second].feed[0].text, wrong);
        await new Promise(resolve => setTimeout(resolve, 675));
      }

      const drawerScore = states[0].players.find(player => player.seat === drawer).score;
      clients[guessers[0]].send({ t: 'action', d: { round, guess: word } });
      states = await allStates();
      assert.strictEqual(states[guessers[1]].word, null);
      assert.strictEqual(states[0].feed[states[0].feed.length - 1].text, undefined);
      clients[guessers[1]].send({ t: 'action', d: { round, guess: word } });
      states = await allStates();
      assert(states.every(state => state.phase === 'reveal' && state.word === word));
      assert.strictEqual(states[0].players.find(player => player.seat === drawer).score, drawerScore + 60);
      if (round < 3) states = await allStates();
    }
    assert.strictEqual(order.size, 3);
    const best = Math.max(...states[0].players.map(player => player.score));
    const winners = states[0].players.filter(player => player.score === best).map(player => player.seat).sort();
    assert.deepStrictEqual((await clients[0].wait('Gover')).winners.sort(), winners);
    for (const [seat, client] of clients.entries()) {
      assert.strictEqual((await client.request('GET', '/api/session')).body.account.points, Number(winners.includes(seat)));
    }
  } finally {
    connections.forEach(client => client.close());
  }
}

async function testDrawRelay() {
  const clients = Array.from({ length: 3 }, () => new WsClient(BASE));
  const connections = clients.slice();
  const states = () => Promise.all(clients.map(client => client.wait('Gstate')));
  try {
    await Promise.all(clients.map(async client => {
      await register(client, '接');
      await client.connect();
      client.send({ t: 'hello' });
      await client.wait('hello');
    }));
    clients[0].send({ t: 'create', game: 'drawrelay' });
    const roomId = (await clients[0].wait('joined')).id;
    for (const guest of clients.slice(1)) {
      guest.send({ t: 'join', roomId, game: 'drawrelay' });
      await guest.wait('room');
    }
    clients[0].send({ t: 'start' });
    let current = await states();
    assert(current.every(state => state.phase === 'choose' && state.choices.length === 3));
    assert.strictEqual(new Set(current.flatMap(state => state.choices)).size, 9);
    const words = current.map(state => state.choices[1]);
    async function action(seat, data) {
      clients[seat].send({ t: 'action', d: { revision: current[seat].revision, ...data } });
      current = await states();
    }
    for (const seat of clients.keys()) await action(seat, { choice: words[seat] });
    assert.deepStrictEqual(current.map(state => state.prompt), words);
    const drawings = clients.map((_, seat) => [[seat, 1, 100, 100, 200 + seat, 200]]);
    clients[1].send({ t: 'action', d: { revision: current[1].revision, ink: drawings[1] } });
    clients[1].send({ t: 'hello' });
    await clients[1].wait('hello');
    const returning = new WsClient(BASE);
    returning.cookie = clients[1].cookie;
    connections.push(returning);
    await returning.connect();
    clients[1] = returning;
    returning.send({ t: 'hello', rejoinRoom: roomId });
    await returning.wait('hello');
    current = await states();
    assert.deepStrictEqual((await returning.wait('Gcanvas')).ink, drawings[1]);
    for (const seat of clients.keys()) {
      if (seat !== 1) clients[seat].send({ t: 'action', d: { revision: current[seat].revision, ink: drawings[seat] } });
      await action(seat, { submit: true });
    }
    assert(current.every(state => state.phase === 'describe' && !state.prompt && !state.choices));
    const sources = await Promise.all(clients.map(client => client.wait('Gsource')));
    const origins = sources.map(source => drawings.findIndex(ink => ink[0][4] === source.ink[0][4]));
    assert.strictEqual(new Set(origins).size, 3);
    assert(origins.every((origin, seat) => origin !== seat));
    for (const seat of clients.keys()) await action(seat, { text: '描述第 ' + origins[seat] + ' 张画' });
    assert(current.every(state => state.phase === 'draw' && state.step === 3));
    assert.strictEqual(new Set(current.map(state => state.prompt)).size, 3);
    for (const seat of clients.keys()) {
      assert.notStrictEqual(current[seat].prompt, '描述第 ' + seat + ' 张画');
      clients[seat].send({ t: 'action', d: { revision: current[seat].revision, ink: drawings[seat] } });
      await action(seat, { submit: true });
    }
    const viewed = [];
    for (let index = 0; index < 3; index++) {
      assert(current.every(state => state.phase === 'review' && state.chainIndex === index));
      const chain = (await Promise.all(clients.map(client => client.wait('Gchain'))))[0];
      assert.strictEqual(chain.index, index);
      assert.deepStrictEqual(chain.entries.map(entry => entry.type), ['drawing', 'description', 'drawing']);
      assert.strictEqual(new Set(chain.entries.map(entry => entry.seat)).size, 3);
      assert.strictEqual(chain.word, words[chain.entries[0].seat]);
      assert.strictEqual(chain.entries[1].text, '描述第 ' + chain.entries[0].seat + ' 张画');
      viewed.push(chain);
      await action(0, { next: true });
    }
    assert(current.every(state => state.phase === 'vote'));
    clients[0].send({ t: 'action', d: { revision: current[0].revision, view: 0 } });
    assert.strictEqual((await clients[0].wait('Gchain')).word, viewed[0].word);
    const winner = viewed[0].entries[0];
    const voters = [0, 1, 2].filter(seat => seat !== winner.seat);
    clients[winner.seat].send({ t: 'action', d: { revision: current[winner.seat].revision, like: winner.id, liked: true } });
    await action(voters[0], { like: winner.id, liked: true });
    assert.strictEqual(current[0].artworks.find(art => art.id === winner.id).likes, 1);
    await action(voters[0], { like: winner.id, liked: false });
    assert.strictEqual(current[0].artworks.find(art => art.id === winner.id).likes, 0);
    await action(voters[0], { like: winner.id, liked: true });
    clients[voters[0]].send({ t: 'action', d: { revision: current[voters[0]].revision, like: winner.id, liked: true } });
    await action(voters[1], { like: winner.id, liked: true });
    assert.strictEqual(current[0].artworks.find(art => art.id === winner.id).likes, 2);
    assert.deepStrictEqual((await clients[0].wait('Gover', 33000)).winners, [winner.seat]);
    for (const seat of clients.keys()) {
      const { body } = await clients[seat].request('GET', '/api/session');
      assert.strictEqual(body.account.points, Number(seat === winner.seat));
    }
  } finally {
    connections.forEach(client => client.close());
  }
}

async function testAdminConsole() {
  const admin = new WsClient(BASE);
  const player = new WsClient(BASE);
  try {
    const adminCred = await register(admin, '管');
    const playerCred = await register(player, '玩');
    assert.strictEqual((await player.request('GET', '/api/admin/overview')).status, 403);
    assert.strictEqual((await admin.request('POST', '/api/admin/claim', { key: 'wrong-key' })).status, 403);

    const keyFile = path.join(path.dirname(process.env.ACCOUNTS_FILE || path.join(__dirname, '..', 'data', 'accounts.json')), 'admin-setup.key');
    const setupKey = (process.env.ADMIN_SETUP_KEY || fs.readFileSync(keyFile, 'utf8')).trim();
    const claimRes = await admin.request('POST', '/api/admin/claim', { key: setupKey });
    assert.strictEqual(claimRes.status, 200);
    assert.strictEqual(claimRes.body.account.isAdmin, true);

    await admin.connect(); await player.connect();
    admin.send({ t: 'hello' }); await admin.wait('hello');
    player.send({ t: 'hello' }); await player.wait('hello');

    player.send({ t: 'create', game: 'gomoku' });
    const room = await player.wait('joined');

    const overviewRes = await admin.request('GET', '/api/admin/overview');
    assert.strictEqual(overviewRes.status, 200);
    const ov = overviewRes.body;
    assert(ov.stats.onlineUsers >= 2, '应统计到至少 2 个在线账号');
    assert(ov.rooms.some(r => r.id === room.id && r.game === 'gomoku'), '应看到活跃五子棋房间');

    const targetId = playerCred.name.toLowerCase();
    const ptRes = await admin.request('POST', '/api/admin/points', { userId: targetId, mode: 'delta', value: 5 });
    assert.strictEqual(ptRes.status, 200);
    const ptMsg = await player.wait('points');
    assert.strictEqual(ptMsg.points, 5);
    assert((await player.request('GET', '/api/leaderboard')).body.leaders.some(l => l.name === playerCred.name && l.points === 5));

    const bcRes = await admin.request('POST', '/api/admin/broadcast', { message: '测试全服公告' });
    assert.strictEqual(bcRes.status, 200);
    assert.match((await player.wait('notice')).msg, /测试全服公告/);

    const closeRes = await admin.request('POST', '/api/admin/room/close', { roomId: room.id });
    assert.strictEqual(closeRes.status, 200);
    await player.wait('left');
    assert(!closeRes.body.overview.rooms.some(r => r.id === room.id));

    assert.strictEqual((await player.request('POST', '/api/feedback', { content: 'hi' })).status, 400);
    admin.drain();
    const fbRes = await player.request('POST', '/api/feedback', {
      type: 'bug', game: '坦克大战', content: '测试提交一条问题反馈', contact: 'QQ123456',
    });
    assert.strictEqual(fbRes.status, 200);
    assert.match((await admin.wait('notice')).msg, /新反馈/);
    const ovWithFb = (await admin.request('GET', '/api/admin/overview')).body;
    assert.strictEqual(ovWithFb.stats.openFeedback, 1);
    assert.strictEqual(ovWithFb.feedback[0].authorName, playerCred.name);
    const fbId = fbRes.body.item.id;
    const resolveRes = await admin.request('POST', '/api/admin/feedback/status', { id: fbId, status: 'resolved' });
    assert.strictEqual(resolveRes.status, 200);
    assert.strictEqual(resolveRes.body.overview.stats.openFeedback, 0);
    const delRes = await admin.request('POST', '/api/admin/feedback/delete', { id: fbId });
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.body.overview.feedback.length, 0);

    const banRes = await admin.request('POST', '/api/admin/user/ban', { userId: targetId, banned: true });
    assert.strictEqual(banRes.status, 200);
    assert.strictEqual((await player.request('POST', '/api/login', playerCred)).status, 403);
    assert(adminCred.name);
  } finally {
    admin.close(); player.close();
  }
}

async function testBugRegressions() {
  // 1) 斗地主：每次出牌与不要后的广播 turn 必须等于下一位轮到的人，且两家不要后由最后出牌者接管
  const Ddz = require('../server/games/doudizhu').Room;
  const players = [0, 1, 2].map(i => ({ seat: i, name: 'P' + i, isBot: false, conn: true }));
  const sent = [[], [], []];
  const inst = new Ddz({
    room: { score: {} }, players: () => players.slice(),
    sendTo: (p, m) => sent[p.seat].push(m), broadcast: () => {}, broadcastOthers: () => {},
    finishRound: () => {}, hostSeat: () => 0, endGame: () => {}, destroyRoom: () => {},
  });
  inst.start();
  inst.phase = 'play'; inst.landlord = 0; inst.highestBid = 1; inst.mult = 1;
  inst.turn = 0; inst.lastPlay = null; inst.passCount = 0;
  inst.hands = [
    [{ r: 0, s: 0 }, { r: 2, s: 0 }],
    [{ r: 1, s: 0 }, { r: 3, s: 0 }],
    [{ r: 5, s: 0 }, { r: 6, s: 0 }],
  ];
  sent.forEach(a => a.length = 0);
  inst.onPlay(0, [{ r: 0, s: 0 }], players[0]);
  assert.strictEqual(sent[1][sent[1].length - 1].turn, 1, '出牌后广播 turn 应推进为 1');
  inst.onPass(1, players[1]);
  assert.strictEqual(sent[2][sent[2].length - 1].turn, 2, '1号不要后广播 turn 应推进为 2');
  inst.onPass(2, players[2]);
  const lastBroadcast = sent[0][sent[0].length - 1];
  assert.strictEqual(lastBroadcast.turn, 0, '两家不要后轮次应回到最后出牌者 0');
  assert.strictEqual(lastBroadcast.lastPlay, null, '两家不要后桌面应清空');

  // 2) 坦克大战：按方向移动不能被网格中心吸附锁在出生点
  const c = new WsClient(BASE);
  try {
    await register(c, '坦');
    await c.connect();
    c.send({ t: 'hello' }); await c.wait('hello');
    c.send({ t: 'create', game: 'tank' }); await c.wait('joined');
    c.send({ t: 'start' });
    await c.wait('Ginit');
    const firstSnap = await c.wait('Gsnap');
    const startX = firstSnap.tanks[0].x;
    c.send({ t: 'action', d: { move: 1 } });
    let moved = false;
    for (let i = 0; i < 12; i++) {
      const snap = await c.wait('Gsnap', 2000);
      if (snap.tanks[0].x > startX + 8) { moved = true; break; }
    }
    assert(moved, '坦克向右移动后 X 坐标应明显增加');
  } finally {
    c.close();
  }

  // 3) 坦克打碎砖墙必须广播 Gtile 同步更新前端地图
  const { Room: TankRoom, consts: TC } = require('../server/games/tank');
  const tMsgs = [];
  const tPlayers = [0, 1].map(i => ({ seat: i, name: 'T' + i, isBot: false, conn: true }));
  const tk = new TankRoom({
    room: { score: {} }, players: () => tPlayers,
    sendTo: () => {}, broadcast: (m) => tMsgs.push(m), broadcastOthers: () => {},
    finishRound: () => {}, hostSeat: () => 0, endGame: () => {}, destroyRoom: () => {},
  });
  tk.map[1][3] = 1; // 放一块砖在 (1,3)
  tk.bullets = [{ x: 2.9 * TC.TILE, y: 1.5 * TC.TILE, dir: 1, owner: tk.tanks[0], bornAt: 0 }];
  tk.tick();
  assert.strictEqual(tk.map[1][3], 0, '子弹命中砖墙应销毁砖块');
  assert(tMsgs.some(m => m.t === 'Gtile' && m.r === 1 && m.c === 3 && m.v === 0), '应广播 Gtile 通知前端移除砖块');
  tk.destroy();
}

async function testWordBanks() {
  const { WORD_BANK_LIST, wordsForBank } = require('../server/games/drawing');
  assert.deepStrictEqual(WORD_BANK_LIST.map(b => b.id), ['daily', 'anime', 'pvz', 'all']);
  for (const b of WORD_BANK_LIST) {
    const words = wordsForBank(b.id);
    const keys = words.map(w => w.answers[0].toLowerCase());
    assert.strictEqual(new Set(keys).size, keys.length, b.id + ' 不应有重复词');
    assert(words.every(w => w.answers[0].length <= 32), b.id + ' 词长应 <= 32');
  }

  const clients = Array.from({ length: 3 }, () => new WsClient(BASE));
  const [host, guest] = clients;
  try {
    await Promise.all(clients.map(async client => {
      await register(client, '词');
      await client.connect();
      client.send({ t: 'hello' });
      await client.wait('hello');
    }));
    host.send({ t: 'create', game: 'drawrelay' });
    const joined = await host.wait('joined');
    assert.strictEqual(joined.wordBank, 'daily');
    for (const c of clients.slice(1)) {
      c.send({ t: 'join', roomId: joined.id, game: 'drawrelay' });
      await c.wait('room');
    }
    guest.send({ t: 'setWordBank', wordBank: 'anime' });
    assert.match((await guest.wait('error')).msg, /房主/);

    guest.drain();
    host.send({ t: 'setWordBank', wordBank: 'pvz' });
    assert.strictEqual((await guest.wait('room')).wordBank, 'pvz');

    host.send({ t: 'start' });
    const states = await Promise.all(clients.map(c => c.wait('Gstate')));
    const pvzSet = new Set(wordsForBank('pvz').map(w => w.answers[0]));
    for (const s of states) {
      assert.strictEqual(s.phase, 'choose');
      assert.strictEqual(s.choices.length, 3, '画画接龙开局应每人三选一');
      assert(s.choices.every(w => pvzSet.has(w)), '选题应全部来自植物大战僵尸词库');
    }
  } finally {
    clients.forEach(c => c.close());
  }
}

async function testKittens() {
  // 1) 引擎单元测试：经典拆除放回 + 僵尸猫阵亡保留手牌与复活洗回炸弹
  const { Room: KittensRoom } = require('../server/games/kittens');
  const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ seat: i, name: '猫' + i, isBot: false, conn: true }));
  let finished = null;
  const zCtx = {
    room: { score: {} },
    players: () => mkPlayers(3),
    gameMode: () => 'zombie',
    sendTo: () => {}, broadcast: () => {}, broadcastOthers: () => {},
    finishRound: (r, w) => { finished = { r, w }; },
    hostSeat: () => 0, endGame: () => {}, destroyRoom: () => {},
  };
  const zr = new KittensRoom(zCtx);
  zr.start();
  assert.strictEqual(zr.mode, 'zombie');
  assert(zr.players.every(p => p.hand.length === 8 && p.hand.some(c => c.id === 'zombie')), '僵尸猫模式每人起手8张且含僵尸猫');
  // 模拟 1 号玩家没有僵尸猫时抽到炸弹 -> 进入阵亡保留手牌状态
  zr.players[1].hand = zr.players[1].hand.filter(c => c.id !== 'zombie');
  const keepCount = zr.players[1].hand.length;
  zr.turnIdx = 1;
  zr.resolveDrawnCard(zr.players[1], zr.newCard('exploding'));
  assert.strictEqual(zr.players[1].alive, false, '无僵尸猫抽到炸弹应变为阵亡');
  assert.strictEqual(zr.players[1].hand.length, keepCount, '阵亡玩家应保留手牌');
  assert(zr.players[1].heldBomb && zr.players[1].heldBomb.id === 'exploding');
  // 0 号玩家打出僵尸猫复活 1 号 -> 1号复活且面前炸弹洗回牌库
  const zCard = zr.players[0].hand.find(c => c.id === 'zombie');
  const deckBefore = zr.deck.length;
  zr.turnIdx = 0; zr.phase = 'play';
  zr.onAction(zr.players[0].player, { play: true, uids: [zCard.uid], targetSeat: 1 });
  zr.clearTimers();
  zr.resolvePending();
  assert.strictEqual(zr.players[1].alive, true, '被僵尸猫复活后应重新存活');
  assert.strictEqual(zr.deck.length, deckBefore + 1, '复活后面前炸弹应洗回牌库');
  zr.destroy();

  // 2) 联机房间 + 切换模式 + 机器人补位 + 开局摸牌
  const host = new WsClient(BASE);
  const guest = new WsClient(BASE);
  try {
    await register(host, '炸'); await register(guest, '猫');
    await host.connect(); await guest.connect();
    host.send({ t: 'hello' }); await host.wait('hello');
    guest.send({ t: 'hello' }); await guest.wait('hello');

    host.send({ t: 'create', game: 'kittens' });
    const joined = await host.wait('joined');
    assert.strictEqual(joined.gameMode, 'classic');
    guest.send({ t: 'join', roomId: joined.id, game: 'kittens' });
    await guest.wait('room');

    guest.drain();
    host.send({ t: 'setMode', mode: 'zombie' });
    assert.strictEqual((await guest.wait('room')).gameMode, 'zombie');

    host.drain();
    host.send({ t: 'start' });
    const roomStarted = await host.wait('room');
    assert.strictEqual(roomStarted.started, true);
    assert.strictEqual(roomStarted.players.length, 3, '不足3人自动补1个机器人到3人开局');
    const s0 = await host.wait('Gstate');
    assert.strictEqual(s0.game, 'kittens');
    assert.strictEqual(s0.mode, 'zombie');
    assert.strictEqual(s0.hand.length, 8);
  } finally {
    host.close(); guest.close();
  }
}

async function testShengji() {
  const { Room: SjRoom, logic: SjLogic } = require('../server/games/shengji');
  // 1) 引擎核心：单张/对子校验（拒绝三张连对）、首出主牌触发「调地主」、缺门主杀触发「杀」、40/60/80 升级分档
  const bots = [0, 1, 2, 3].map(i => ({ seat: i, name: '升' + i, isBot: true, conn: null }));
  let lastRoundResult = null, awardedWinners = null;
  const sjCtx = {
    room: { score: {} },
    players: () => bots.slice(),
    gameMode: () => 'single',
    sendTo: () => {}, broadcast: () => {}, broadcastOthers: () => {},
    finishRound: (res, winners) => { lastRoundResult = res; awardedWinners = winners; },
    hostSeat: () => 0, endGame: () => {}, destroyRoom: () => {},
  };
  const sj = new SjRoom(sjCtx);
  sj.botFast = true;
  sj.start();
  // 验证调地主与杀牌特效判定
  sj.clearTimers();
  sj.phase = 'play'; sj.trump = 's'; sj.sj.bankerTeam = 0; sj.sj.bankerSeat = 0; sj.turnIdx = 0;
  sj.trickLead = null; sj.trickPlays = []; sj.trickBest = null;
  sj.players[0].hand = [{ uid: 9001, s: 's', r: 12 }, { uid: 9002, s: 'd', r: 12 }]; // ♠A, ♦A
  sj.players[1].hand = [{ uid: 9003, s: 's', r: 1 }, { uid: 9004, s: 'c', r: 5 }];  // ♠3, ♣7 (缺♦)
  sj.players[2].hand = [{ uid: 9005, s: 'd', r: 2 }, { uid: 9006, s: 'h', r: 2 }];
  sj.players[3].hand = [{ uid: 9007, s: 'd', r: 4 }, { uid: 9008, s: 'h', r: 4 }];
  // 拒绝3张连对/拖拉机
  sj.applyPlay(sj.players[0], [9001, 9002, 9001]);
  assert.strictEqual(sj.trickPlays.length, 0);
  // 首出主牌 ♠A -> 触发「调地主」
  sj.applyPlay(sj.players[0], [9001]);
  assert.strictEqual(sj.lastFx.kind, 'lead_trump', '首出主牌应触发调地主特效');
  // 清理当前墩，测 ♦A 首出 -> 1号无♦出 ♠3 杀 -> 触发「杀」
  sj.trickLead = null; sj.trickPlays = []; sj.trickBest = null; sj.turnIdx = 0;
  sj.applyPlay(sj.players[0], [9002]);
  sj.applyPlay(sj.players[1], [9003]);
  assert.strictEqual(sj.lastFx.kind, 'kill', '缺门用主压制应触发杀特效');

  // 单副牌 40/60/80 升级检验
  sj.sj.teamLevels = [0, 0]; sj.sj.bankerTeam = 0;
  sj.caughtPoints = 65; sj.bottom = [];
  sj.finishRound(sj.players[0]);
  assert.strictEqual(sjCtx.room.sjState.teamLevels[1], 2, '单副抓65分（>=60）闲家应升2级并上台');
  assert.deepStrictEqual(awardedWinners.sort(), [1, 3], '每小局胜方每人得大厅胜场积分');
  assert(lastRoundResult.msg.includes('升 2 级'));
  sj.destroy();

  // 2) 联机房间：单/双副模式切换 + 补满 4 人开局 + 角落提示字段校验
  const c = new WsClient(BASE);
  try {
    await register(c, '升');
    await c.connect();
    c.send({ t: 'hello' }); await c.wait('hello');
    c.send({ t: 'create', game: 'shengji' });
    const j = await c.wait('joined');
    assert.strictEqual(j.gameMode, 'double');
    c.send({ t: 'setMode', mode: 'single' });
    assert.strictEqual((await c.wait('room')).gameMode, 'single');
    c.send({ t: 'start' });
    const rStart = await c.wait('room');
    assert.strictEqual(rStart.players.length, 4, '升级不足4人应自动补满4人');
    const st = await c.wait('Gstate');
    assert.strictEqual(st.game, 'shengji');
    assert.strictEqual(st.deckCount, 1);
    assert.strictEqual(st.hand.length, 12);
    assert(st.progress && st.progress.msg.includes('40分'), '应包含单副40分升级提示');
  } finally {
    c.close();
  }
  assert(SjLogic);
}

async function testWerewolf() {
  const { BOARDS, ROLES, sanitizeCustomRoles } = require('../server/games/werewolf-roles');
  const WerewolfMod = require('../server/games/werewolf');
  const WerewolfRoom = WerewolfMod.Room;

  // 1) 15 套网易预设板子人数校验与自定义板子校验（含狼鸦之爪/纯白之女/石像鬼/诸神黄昏）
  assert.strictEqual(BOARDS.length, 15, '应包含全部 15 套网易预设板子');
  for (const id of ['p12_crow', 'p12_pure', 'p12_gargoyle', 'p8_ragnarok']) {
    assert(BOARDS.some(b => b.id === id), '缺少新板子: ' + id);
  }
  for (const b of BOARDS) {
    const sum = Object.values(b.roles).reduce((s, v) => s + v, 0);
    assert.strictEqual(sum, b.count, '板子人数需匹配: ' + b.id);
    for (const rId of Object.keys(b.roles)) {
      assert(ROLES[rId], '存在未知角色: ' + rId);
    }
  }
  const custom = sanitizeCustomRoles({ wolf: 2, wolf_king: 1, seer: 1, witch: 1, knight: 1, villager: 3 });
  assert.strictEqual(custom.total, 9);

  // 2) 网杀引擎：12人白狼王骑士局（白狼王自爆带人 / 骑士决斗 / 白痴翻牌 / 屠边判胜）
  const boardWhite = BOARDS.find(b => b.id === 'p12_white');
  const p12 = Array.from({ length: 12 }, (_, i) => ({ seat: i, name: 'P' + (i + 1), isBot: false, conn: {} }));
  let finishedOnline = null;
  const ctxOnline = {
    room: { score: {} },
    players: () => p12,
    gameMode: () => 'online',
    boardId: () => 'p12_white',
    customRoles: () => null,
    sheriffEnabled: () => false,
    sendTo: () => {},
    broadcast: () => {},
    broadcastOthers: () => {},
    finishRound: (payload) => { finishedOnline = payload; },
    hostSeat: () => 0,
    endGame: () => {},
    destroyRoom: () => {},
  };
  const wwOnline = new WerewolfRoom(ctxOnline);
  wwOnline.fastMode = true;
  wwOnline.start();
  assert.strictEqual(wwOnline.players.length, boardWhite.count);
  assert.strictEqual(wwOnline.phase, 'night');

  // 白狼王查杀或骑士决斗验证
  const knightP = wwOnline.players.find(p => p.role === 'knight');
  const wolfP = wwOnline.players.find(p => p.role === 'wolf');
  const whiteWolfP = wwOnline.players.find(p => p.role === 'white_wolf');
  assert(knightP && wolfP && whiteWolfP, '12人白狼王骑士局应发齐对应身份');

  // 直接结束第一夜进入白天发言
  wwOnline.resolveNightAndDawn();
  assert.strictEqual(wwOnline.phase, 'day_speech');
  // 骑士决斗狼人 -> 狼人倒牌直接入夜
  wwOnline.onAction({ seat: knightP.seat }, { duel: true, targetSeat: wolfP.seat });
  assert(!wolfP.alive, '骑士决斗狼人应使其出局');
  assert.strictEqual(wwOnline.phase, 'night');

  // 进入第2天，测试白狼王自爆带人
  wwOnline.resolveNightAndDawn();
  assert.strictEqual(wwOnline.phase, 'day_speech');
  const aliveVillager = wwOnline.players.find(p => p.alive && p.role === 'villager');
  wwOnline.onAction({ seat: whiteWolfP.seat }, { boom: true, targetSeat: aliveVillager.seat });
  assert(!whiteWolfP.alive && !aliveVillager.alive, '白狼王自爆应双双出局');

  // 杀光剩余狼人触发好人屠边获胜
  for (const p of wwOnline.players) {
    if (p.alive && p.role === 'wolf') p.alive = false;
  }
  wwOnline.checkVictory();
  assert(finishedOnline && finishedOnline.winners.includes(knightP.seat), '所有狼人出局后好人应获胜');
  wwOnline.destroy();

  // 2b) 新增四大板子技能引擎回归：狼鸦之爪+炼金魔女 / 纯白之女+狼巫 / 石像鬼+守墓人 / 诸神黄昏恶灵骑士
  const makeTestCtx = (bId, list) => ({
    room: { score: {} },
    players: () => list,
    gameMode: () => 'online',
    boardId: () => bId,
    customRoles: () => null,
    sheriffEnabled: () => false,
    sendTo: () => {},
    broadcast: () => {},
    broadcastOthers: () => {},
    finishRound: () => {},
    hostSeat: () => 0,
    endGame: () => {},
    destroyRoom: () => {},
  });

  // 迷雾鸦影：狼鸦开局封印（不进狼聊但队友可见）+ 炼金魔女未明之雾限刀 + 存活狼<3觉醒无视防御绝杀
  const wwCrow = new WerewolfRoom(makeTestCtx('p12_crow', p12));
  wwCrow.fastMode = true;
  wwCrow.start();
  const crowP = wwCrow.players.find(p => p.role === 'wolf_crow');
  const alcP = wwCrow.players.find(p => p.role === 'alchemist');
  const crowWolves = wwCrow.players.filter(p => p.role === 'wolf');
  const dreamerP = wwCrow.players.find(p => p.role === 'dreamer');
  assert(crowP && alcP && crowWolves.length === 3);
  assert.strictEqual(wwCrow.isPackWolf(crowP), false, '狼鸦之爪开局封印期间不可合刀/进狼聊');
  const wolfView = wwCrow.buildStateForPlayer(crowWolves[0]);
  assert(wolfView.players.some(x => x.seat === crowP.seat && x.knownRole && x.knownRole.id === 'wolf_crow'), '狼队友开局应能看见狼鸦之爪');
  // 炼金魔女在未明之雾步释放3人限制，狼人选雾外目标应被拒绝
  const fogSet = wwCrow.players.filter(p => p.role === 'villager').slice(0, 3).map(p => p.seat);
  while (wwCrow.nightSteps[wwCrow.nightIdx] && wwCrow.nightSteps[wwCrow.nightIdx].id !== 'alchemist_fog') wwCrow.advanceOnlineNightStep();
  wwCrow.onAction({ seat: alcP.seat }, { nightAction: { stepId: 'alchemist_fog', targets: fogSet } });
  wwCrow.onAction({ seat: crowWolves[0].seat }, { nightAction: { stepId: 'wolves', target: dreamerP.seat } });
  assert.strictEqual(wwCrow.wolfVotes.size, 0, '未明之雾圈外目标不能被狼队点刀');
  // 两只小狼出局后，次夜狼鸦之爪应解除封印觉醒并获得无视摄梦人守护的绝杀
  crowWolves[0].alive = false;
  crowWolves[1].alive = false;
  wwCrow.day = 2;
  wwCrow.startOnlineNight();
  assert.strictEqual(crowP.crowAwakened, true, '存活狼人少于3人时狼鸦之爪应觉醒');
  assert.strictEqual(wwCrow.isPackWolf(crowP), true);
  wwCrow.nightActions.dreamTarget = alcP.seat;
  wwCrow.nightActions.crowTarget = alcP.seat;
  wwCrow.resolveNightDeaths();
  assert(!alcP.alive, '狼鸦绝杀应无视摄梦人免伤防御');
  wwCrow.destroy();

  // 纯白夜影：第2晚纯白查狼直接出局 & 狼巫查纯白直接出局
  const wwPure = new WerewolfRoom(makeTestCtx('p12_pure', p12));
  wwPure.fastMode = true;
  wwPure.start();
  const pwP = wwPure.players.find(p => p.role === 'pure_white');
  const wwitchP = wwPure.players.find(p => p.role === 'wolf_witch');
  const pureWolf = wwPure.players.find(p => p.role === 'wolf');
  assert(pwP && wwitchP && pureWolf);
  wwPure.nightActions.pureWhiteTarget = pureWolf.seat;
  wwPure.resolveNightDeaths();
  assert(pureWolf.alive, '第1晚纯白之女查中狼人不会直接致死');
  wwPure.day = 2;
  wwPure.nightActions = wwPure.emptyNightActions();
  wwPure.nightActions.guardTarget = pureWolf.seat; // 守卫也无法防住纯白裁决
  wwPure.nightActions.pureWhiteTarget = pureWolf.seat;
  wwPure.nightActions.wolfWitchTarget = pwP.seat;
  wwPure.resolveNightDeaths();
  assert(!pureWolf.alive && !pwP.alive, '第2晚起纯白查狼与狼巫查纯白均应直接裁决出局');
  wwPure.destroy();

  // 石像鬼守墓人：石像鬼不进狼窝且小狼全灭后觉醒接刀，守墓人获知昨日放逐阵营
  const wwGarg = new WerewolfRoom(makeTestCtx('p12_gargoyle', p12));
  wwGarg.fastMode = true;
  wwGarg.start();
  const gargP = wwGarg.players.find(p => p.role === 'gargoyle');
  const gargWolves = wwGarg.players.filter(p => p.role === 'wolf');
  assert(gargP && gargWolves.length === 3);
  assert.strictEqual(wwGarg.isPackWolf(gargP), false, '石像鬼初始不进狼窝');
  gargWolves.forEach(w => { w.alive = false; });
  wwGarg.day = 2;
  wwGarg.startOnlineNight();
  assert.strictEqual(gargP.gargoyleAwakened, true, '其余狼全灭后石像鬼应觉醒带刀');
  assert.strictEqual(wwGarg.isPackWolf(gargP), true);
  wwGarg.destroy();

  // 诸神黄昏（8人全神明牌 + 恶灵骑士反伤）
  const p8 = Array.from({ length: 8 }, (_, i) => ({ seat: i, name: '神' + (i + 1), isBot: false, conn: {} }));
  const wwRag = new WerewolfRoom(makeTestCtx('p8_ragnarok', p8));
  wwRag.fastMode = true;
  wwRag.start();
  assert.strictEqual(wwRag.openReveal, true);
  const ekP = wwRag.players.find(p => p.role === 'evil_knight');
  const ragSeer = wwRag.players.find(p => p.role === 'seer');
  assert(ekP && ragSeer);
  wwRag.nightActions.seerTarget = ekP.seat;
  wwRag.nightActions.seerActorSeat = ragSeer.seat;
  wwRag.resolveNightDeaths();
  assert(!ragSeer.alive && ekP.alive && ekP.evilReflectUsed, '预言家查验恶灵骑士应触发反伤使预言家出局');
  wwRag.destroy();

  // 3) 面杀模式引擎：房主固定为法官上帝视角（无身份牌），其余玩家拿到身份且手机夜操作实时通知法官
  const judgeSent = [];
  let finishedFace = null;
  const p7 = Array.from({ length: 7 }, (_, i) => ({ seat: i, name: i === 0 ? '法官房主' : '面杀玩家' + i, isBot: false, conn: {} }));
  const ctxFace = {
    room: { score: {} },
    players: () => p7,
    gameMode: () => 'face',
    boardId: () => 'p6_std',
    customRoles: () => null,
    sheriffEnabled: () => false,
    sendTo: (pl, msg) => {
      if (pl.seat === 0 && msg.t === 'Gstate') judgeSent.push(msg);
    },
    broadcast: () => {},
    broadcastOthers: () => {},
    finishRound: (payload) => { finishedFace = payload; },
    hostSeat: () => 0,
    endGame: () => {},
    destroyRoom: () => {},
  };
  const wwFace = new WerewolfRoom(ctxFace);
  wwFace.start();
  assert.strictEqual(wwFace.players.length, 6, '面杀6人局除法官外应有6名角色玩家');
  const faceJudgeState = wwFace.buildStateForJudge();
  assert.strictEqual(faceJudgeState.isJudge, true);
  assert.strictEqual(faceJudgeState.players.length, 6);
  assert(Array.isArray(faceJudgeState.nightSteps) && faceJudgeState.nightSteps.length === 3, '6人标准局夜间应包含 狼人/女巫/预言家 3 步');
  assert(Array.isArray(faceJudgeState.facePrompts));

  // 玩家手机秘密提交预言家查验，法官收到 faceSubmissions 提醒但尚未直接结算
  const faceSeer = wwFace.players.find(p => p.role === 'seer');
  const faceWolf = wwFace.players.find(p => p.role === 'wolf');
  assert(faceSeer && faceWolf);
  wwFace.onAction({ seat: faceSeer.seat }, { nightAction: { stepId: 'seer', target: faceWolf.seat } });
  const jLatest = judgeSent[judgeSent.length - 1];
  assert(jLatest.faceSubmissions.some(s => s.stepId === 'seer' && s.actorSeat === faceSeer.seat), '法官应实时收到玩家夜操作提醒');
  assert.strictEqual(wwFace.nightActions.seerTarget, null, '面杀模式下应由法官确认/采纳后再写入');

  // 法官采纳狼刀并推进到女巫步骤，验证法官提醒显示昨晚刀口与解毒药状态
  wwFace.onAction({ seat: 0 }, { faceApply: { wolfTarget: faceSeer.seat } });
  wwFace.onAction({ seat: 0 }, { faceStepNav: 'next' });
  const jWitch = judgeSent[judgeSent.length - 1];
  assert(jWitch.facePrompts.some(t => t.includes('解药【可用】')), '切到女巫步骤时应提醒女巫解药状态与刀口');
  wwFace.onAction({ seat: 0 }, { faceResolveDawn: true });
  assert(!faceSeer.alive, '天亮结算后被狼刀玩家应倒牌');
  assert.strictEqual(wwFace.phase, 'day_speech');
  wwFace.onAction({ seat: 0 }, { faceFinishWinner: 'good' });
  assert(finishedFace && !finishedFace.winners.includes(faceWolf.seat), '法官宣布好人获胜应正常结算');
  wwFace.destroy();

  // 4) 联机 WS 流程测试：创建狼人杀、切换板子、网杀补机器人开局、面杀人数校验
  const host = new WsClient(BASE);
  try {
    await register(host, '狼');
    await host.connect();
    host.send({ t: 'hello' }); await host.wait('hello');
    host.send({ t: 'create', game: 'werewolf' });
    const joined = await host.wait('joined');
    assert.strictEqual(joined.game, 'werewolf');
    assert.strictEqual(joined.gameMode, 'online');

    host.send({ t: 'setBoard', boardId: 'p6_std' });
    const rBoard = await host.wait('room');
    assert.strictEqual(rBoard.boardId, 'p6_std');

    // 切到面杀时未满 7 人（1法官+6玩家）应阻止开局，不会自动补机器人
    host.send({ t: 'setMode', mode: 'face' });
    await host.wait('room');
    host.send({ t: 'start' });
    const faceErr = await host.wait('error');
    assert.match(faceErr.msg, /1 位房主法官.*共 7 人/);

    // 切回网杀自动补齐 6 人并下发各自独立身份牌
    host.send({ t: 'setMode', mode: 'online' });
    await host.wait('room');
    host.send({ t: 'start' });
    const rStarted = await host.wait('room');
    assert.strictEqual(rStarted.players.length, 6, '网杀6人局应自动补满6人');
    const st = await host.wait('Gstate');
    assert.strictEqual(st.game, 'werewolf');
    assert(st.yourRole && st.yourRole.name, '玩家应收到自己的私密身份牌');
  } finally {
    host.close();
  }
}

async function testRoomVoice() {
  const a = new WsClient(BASE);
  const b = new WsClient(BASE);
  const outsider = new WsClient(BASE);
  try {
    await register(a, '麦甲');
    await register(b, '麦乙');
    await register(outsider, '旁人');
    await a.connect(); await b.connect(); await outsider.connect();
    a.send({ t: 'hello' }); await a.wait('hello');
    b.send({ t: 'hello' }); await b.wait('hello');
    outsider.send({ t: 'hello' }); await outsider.wait('hello');

    a.send({ t: 'create', game: 'gomoku' });
    const roomA = await a.wait('joined');
    b.send({ t: 'join', roomId: roomA.id, game: 'gomoku' });
    await b.wait('room');
    await a.wait('room');

    outsider.send({ t: 'create', game: 'gomoku' });
    await outsider.wait('joined');

    const samplePcm = Buffer.from(new Int16Array([0, 1200, -1200, 300]).buffer).toString('base64');
    a.send({ t: 'voiceStart' });
    const vs = await b.wait('voiceStart', 3000);
    assert.strictEqual(vs.fromSeat, 0);

    a.send({ t: 'voiceChunk', pcm: samplePcm, rate: 16000 });
    const vc = await b.wait('voiceChunk', 3000);
    assert.strictEqual(vc.pcm, samplePcm);
    assert.strictEqual(vc.rate, 16000);

    a.send({ t: 'voiceEnd' });
    const ve = await b.wait('voiceEnd', 3000);
    assert.strictEqual(ve.fromSeat, 0);

    // 超大音频帧应被丢弃而不扩散
    a.send({ t: 'voiceChunk', pcm: 'A'.repeat(25000), rate: 16000 });
    a.send({ t: 'voiceStart' });
    const vs2 = await b.wait('voiceStart', 3000);
    assert.strictEqual(vs2.fromSeat, 0);
    await new Promise(r => setTimeout(r, 30));

    // 同一时间发声者不应收到自己的回声，跨房间旁人也不应收到本房间语音，超大帧也不应被转发
    assert.strictEqual(b.queue.some(m => m.t === 'voiceChunk' && m.pcm && m.pcm.length > 24000), false, '超大语音帧应被服务端拦截');
    const gotEcho = a.queue.some(m => m.t === 'voiceChunk' || m.t === 'voiceStart');
    const gotLeak = outsider.queue.some(m => m.t === 'voiceChunk' || m.t === 'voiceStart');
    assert.strictEqual(gotEcho, false, '发声者不应收到自己的语音回传');
    assert.strictEqual(gotLeak, false, '其他房间玩家不应收到本房间语音');
  } finally {
    a.close(); b.close(); outsider.close();
  }
}

async function testFiveNewGames() {
  const LiarsBar = require('../server/games/liarsbar').Room;
  const AvalonMod = require('../server/games/avalon');
  const Avalon = AvalonMod.Room;
  const { Room: MahjongRoom, analyzeHu } = require('../server/games/mahjong');
  const Ludo = require('../server/games/ludo').Room;
  const Snake = require('../server/games/snake').Room;

  const mkCtx = (list, mode) => {
    let finished = null;
    const ctx = {
      room: { score: {} },
      players: () => list,
      gameMode: () => mode || null,
      sendTo: () => {},
      broadcast: () => {},
      broadcastOthers: () => {},
      finishRound: (p) => { finished = p; },
      hostSeat: () => 0,
      endGame: () => {},
      destroyRoom: () => {},
      getFinished: () => finished,
    };
    return ctx;
  };

  // 1) 骗子酒馆：扑克牌开牌 + 大话骰开骰 + 必中子弹淘汰
  const p4 = [0, 1, 2, 3].map(i => ({ seat: i, name: '酒客' + i, isBot: false, conn: {} }));
  const ctxLb = mkCtx(p4, 'cards');
  const lb = new LiarsBar(ctxLb);
  lb.fastMode = true;
  lb.start();
  lb.targetRank = 'A';
  lb.players[0].hand = ['Q', 'K', 'Q', 'K', 'Q'];
  lb.players[0].bulletPos = 0; // 第1枪必中
  lb.players[1].hand = ['A', 'A', 'K', 'Q', 'K'];
  lb.onAction({ seat: 0 }, { play: [0] }); // 吹牛打出 Q 声称 A
  lb.onAction({ seat: 1 }, { challenge: true });
  assert.strictEqual(lb.players[0].alive, false, '骗子酒馆被抓吹牛且首枪命中应淘汰');
  lb.destroy();

  const ctxDice = mkCtx(p4, 'dice');
  const lbD = new LiarsBar(ctxDice);
  lbD.fastMode = true;
  lbD.start();
  lbD.players.forEach(p => { p.dice = [2, 3, 4, 5, 6]; p.bulletPos = 0; });
  lbD.onAction({ seat: 0 }, { bid: { count: 10, face: 6 } });
  lbD.onAction({ seat: 1 }, { challenge: true });
  assert.strictEqual(lbD.players[0].alive, false, '大话骰虚报数量开骰后应受惩罚');
  lbD.destroy();

  // 2) 阿瓦隆：6人局任务推进 + 刺客刺杀梅林翻盘
  const p6 = [0, 1, 2, 3, 4, 5].map(i => ({ seat: i, name: '骑士' + i, isBot: false, conn: {} }));
  const ctxAv = mkCtx(p6);
  const av = new Avalon(ctxAv);
  av.fastMode = true;
  av.start();
  assert.strictEqual(av.missionSizes[0], 2);
  const assassin = av.players.find(p => p.role === 'assassin');
  const merlin = av.players.find(p => p.role === 'merlin');
  assert(assassin && merlin);
  // 模拟3轮任务均成功进入刺杀阶段
  for (let r = 0; r < 3; r++) {
    const need = av.missionSizes[r];
    const team = av.players.slice(0, need).map(p => p.seat);
    av.onAction({ seat: av.players[av.leaderIdx].seat }, { propose: team });
    p6.forEach(x => av.onAction({ seat: x.seat }, { vote: true }));
    team.forEach(s => av.onAction({ seat: s }, { quest: true }));
  }
  assert.strictEqual(av.phase, 'assassinate', '蓝方赢3轮任务后应进入刺客刺杀梅林阶段');
  av.onAction({ seat: assassin.seat }, { assassinate: merlin.seat });
  assert(ctxAv.getFinished() && ctxAv.getFinished().winnerCamp === 'evil', '刺中梅林后红方应反败为胜');
  av.destroy();

  // 3) 北方麻将：推倒胡 / 带混儿(含8+9+混) / 东北经典平胡算番 + 136张开局出牌
  const huTui = analyzeHu([0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31, 31], [], -1, 'tui', { zimo: true });
  assert(huTui && huTui.fan === 2, '推倒胡自摸应为2番');
  const huHun89 = analyzeHu([7, 8, 33, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31, 31], [], 33, 'hun', {}); // 白板(33)作混，搭配8万(7)+9万(8)成789万
  assert(huHun89, '北方带混儿 8万+9万+1张混儿 应能顺畅拆解胡牌');
  const huSeven = analyzeHu([0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 12, 12, 14, 14], [], -1, 'pinghu', {}); // 全万条清一色? 含条子故门前清+七小对
  assert(huSeven && huSeven.tags.includes('七小对'), '经典平胡应支持七小对');

  const ctxMj = mkCtx(p4, 'hun');
  const mj = new MahjongRoom(ctxMj);
  mj.fastMode = true;
  mj.start();
  assert.strictEqual(mj.players[0].hand.length, 14, '庄家开局应摸齐 14 张牌');
  assert(mj.hunCode >= 0 && mj.hunCode <= 33, '带混儿模式应翻出有效混儿牌');
  mj.destroy();

  // 4) 飞行棋：6点出库、同色跳(+4)、超级航线(+12)、撞机与反弹
  const ctxLu = mkCtx(p4);
  const lu = new Ludo(ctxLu);
  lu.fastMode = true;
  lu.start();
  const simTakeoff = lu.simulateLanding(lu.players[0], -1, 6);
  assert.strictEqual(simTakeoff.newProg, 0, '掷6应起飞至0格');
  const simJump = lu.simulateLanding(lu.players[0], 0, 4); // 落第4格(同色)跳至8
  assert.strictEqual(simJump.newProg, 8, '同色格应触发向前连跳 +4');
  const simShort = lu.simulateLanding(lu.players[0], 12, 4); // 落16格飞越超级航线至28
  assert.strictEqual(simShort.newProg, 28);
  assert.strictEqual(simShort.shortcut, true);
  const simBounce = lu.simulateLanding(lu.players[0], 54, 5); // 54+5=59 -> 反弹回53
  assert.strictEqual(simBounce.newProg, 53, '超出终点应正确反弹');
  lu.destroy();

  // 5) 贪吃蛇大乱斗：初始化、喂豆加分与击杀爆豆结算
  const ctxSn = mkCtx(p4);
  const sn = new Snake(ctxSn);
  sn.start();
  assert.strictEqual(sn.snakes.length, 4);
  assert(sn.foods.length >= 100);
  sn.snakes[0].score = 152;
  sn.killSnake(sn.snakes[1], sn.snakes[0]); // +12分突破160称霸
  assert(ctxSn.getFinished() && ctxSn.getFinished().winners.includes(0), '达到目标分数应结算贪吃蛇获胜');
  sn.destroy();

  // 6) 联机创建房间与页面可访问校验
  const c = new WsClient(BASE);
  try {
    await register(c, '五游');
    await c.connect();
    c.send({ t: 'hello' }); await c.wait('hello');
    for (const [game, expectedFill] of [['liarsbar', 4], ['avalon', 6], ['mahjong', 4], ['ludo', 4], ['snake', 6]]) {
      c.send({ t: 'create', game });
      await c.wait('joined');
      c.send({ t: 'start' });
      const rStart = await c.wait('room');
      assert.strictEqual(rStart.players.length, expectedFill, game + ' 自动补满人数不符');
      c.send({ t: 'leave' });
      await c.wait('left');
    }
  } finally {
    c.close();
  }
}

async function testMonopoly() {
  const { Room: MonopolyRoom, TILES } = require('../server/games/monopoly');
  assert.strictEqual(TILES.length, 32, '大富翁应包含 32 格棋盘');

  const p4 = [0, 1, 2, 3].map(i => ({ seat: i, name: '富商' + i, isBot: false, conn: {} }));
  let finished = null;
  const ctx = {
    room: { score: {} },
    players: () => p4,
    gameMode: () => 'classic',
    sendTo: () => {},
    broadcast: () => {},
    broadcastOthers: () => {},
    finishRound: (p) => { finished = p; },
    hostSeat: () => 0,
    endGame: () => {},
    destroyRoom: () => {},
  };

  const mp = new MonopolyRoom(ctx);
  mp.fastMode = true;
  mp.start();
  assert.strictEqual(mp.players[0].cash, 15000);

  // 1) 遥控骰子直达 锦里小巷(1) -> 购买；再到 宽窄老街(3) -> 放弃触发全场竞拍并由 1号拍下
  mp.players[0].cards = ['remote', 'demolish'];
  mp.onAction({ seat: 0 }, { useCard: { card: 'remote', value: 1 } });
  // forcedRoll=1 会被 clamp 至 2..12 -> 2(命运)，所以显式测走到 1号位购地 + 同色双倍/盖房/竞拍
  mp.phase = 'roll';
  mp.turnIdx = 0;
  mp.players[0].pos = 0;
  mp.movePlayerSteps(mp.players[0], 1, false);
  assert.strictEqual(mp.phase, 'buy');
  mp.onAction({ seat: 0 }, { buy: true });
  assert.strictEqual(mp.props[1].owner, 0, '应成功买下锦里小巷');

  // 2) 同色集齐双倍租金 + 盖房 + 拆迁卡
  mp.props[3].owner = 0;
  assert.strictEqual(mp.calcRent(TILES[1], 7), TILES[1].rents[0] * 2, '集齐棕区两地空地应双倍租金');
  mp.onAction({ seat: 0 }, { build: 1 });
  assert.strictEqual(mp.props[1].level, 1, '集齐街区后应可加盖房屋');

  mp.turnIdx = 1;
  mp.phase = 'roll';
  mp.players[1].cards = ['demolish', 'shield'];
  mp.onAction({ seat: 1 }, { useCard: { card: 'demolish', tileId: 1 } });
  assert.strictEqual(mp.props[1].level, 0, '拆迁卡应使对手建筑降级');

  // 3) 放弃买地进入竞拍 -> 2号出价拍得
  mp.turnIdx = 0;
  mp.phase = 'roll';
  mp.players[0].pos = 4;
  mp.movePlayerSteps(mp.players[0], 2, false); // 到达 书院街(6)
  assert.strictEqual(mp.phase, 'buy');
  mp.onAction({ seat: 0 }, { passBuy: true });
  assert.strictEqual(mp.phase, 'auction');
  mp.onAction({ seat: 2 }, { bid: 600 });
  mp.finishAuction();
  assert.strictEqual(mp.props[6].owner, 2, '竞拍价高者应获得地产');

  // 4) 免租护盾免单 & 现金不足进入抵押清债
  mp.turnIdx = 1;
  mp.phase = 'roll';
  mp.players[1].pos = 0;
  mp.movePlayerSteps(mp.players[1], 1, false); // 1号踩到0号集齐棕区(1)
  assert.strictEqual(mp.phase, 'rent_shield', '持有免租护盾时应弹出免租询问');
  mp.onAction({ seat: 1 }, { useShield: true });
  assert.strictEqual(mp.players[1].cards.includes('shield'), false, '使用后应消耗护盾');

  // 5) 极速破产清债与破产移交资产淘汰胜
  mp.players[2].cash = 50;
  mp.players[3].cash = 50;
  mp.players[1].cash = 10;
  mp.initiateDebt(mp.players[1], 0, 300, false);
  assert.strictEqual(mp.phase, 'debt');
  mp.onAction({ seat: 1 }, { bankrupt: true });
  assert.strictEqual(mp.players[1].bankrupt, true);
  mp.players[2].bankrupt = true;
  mp.players[3].bankrupt = true;
  assert.strictEqual(mp.checkVictory(), true, '其余对手破产后应结束对局');
  assert(finished && finished.winners.includes(0));
  mp.destroy();

  // 6) 极速财富赛 (fast) 资产破 ¥28000 胜利 + 联机 WS 校验
  const mpFast = new MonopolyRoom({ ...ctx, gameMode: () => 'fast', finishRound: (p) => { finished = p; } });
  mpFast.fastMode = true;
  mpFast.start();
  mpFast.players[0].cash = 29000;
  assert.strictEqual(mpFast.checkVictory(), true, '极速财富赛总资产突破 ¥28000 应立即获胜');
  mpFast.destroy();

  const c = new WsClient(BASE);
  try {
    c.cookie = lastAuthCookie;
    await c.connect();
    c.send({ t: 'hello' }); await c.wait('hello');
    c.send({ t: 'create', game: 'monopoly' });
    const j = await c.wait('joined');
    assert.strictEqual(j.gameMode, 'classic');
    c.send({ t: 'setMode', mode: 'fast' });
    assert.strictEqual((await c.wait('room')).gameMode, 'fast');
    c.send({ t: 'start' });
    const rStart = await c.wait('room');
    assert.strictEqual(rStart.players.length, 4, '大富翁应自动补满4位财团玩家');
    const st = await c.wait('Gstate');
    assert.strictEqual(st.game, 'monopoly');
    assert.strictEqual(st.mode, 'fast');
  } finally {
    c.close();
  }
}

// ---------- 三国杀全规则与24经典武将联机验证 ----------
async function testSanguosha() {
  const { Room: SgsRoom, HEROES, CARD_DEFS } = require('../server/games/sanguosha');
  const { buildDeck } = require('../server/games/sanguosha-data');
  assert.strictEqual(HEROES.length, 24, '应包含 24 位经典武将');
  assert.strictEqual(buildDeck().length, 152, '军争牌堆共 152 张牌');
  assert(CARD_DEFS.sha_fire && CARD_DEFS.sha_thunder && CARD_DEFS.tiesuo && CARD_DEFS.wuxie, '军争火/雷杀、铁索、无懈齐全');

  const logs = [];
  let finished = null;
  const mockPlayers = [0, 1, 2, 3, 4].map(i => ({
    seat: i, name: '将' + (i + 1), isBot: true, conn: null,
  }));
  const ctx = {
    players: () => mockPlayers,
    gameMode: () => 'identity5',
    sendTo: () => {},
    broadcast: (m) => logs.push(m),
    finishRound: (w, r) => { finished = { w, r }; },
    endGame: () => {},
  };

  // 1) 距离、+1/-1马、马超减距与关羽/赵云转化
  const g = new SgsRoom(ctx);
  g.fastMode = true;
  g.players[0].role = 'lord'; g.players[1].role = 'rebel'; g.players[2].role = 'rebel';
  g.players[3].role = 'loyal'; g.players[4].role = 'spy';
  g.players[0].hero = 'guanyu';
  g.players[1].hero = 'zhaoyun';
  g.players[2].hero = 'machao';
  g.players[1].equips.horsePlus = { uid: 901, key: 'horse_plus', name: '的卢', cat: 'equip', slot: 'horsePlus' };
  assert.strictEqual(g.seatDistance(g.players[0], g.players[1]), 2, '+1马令距离变为 2');
  g.players[0].equips.horseMinus = { uid: 902, key: 'horse_minus', name: '赤兔', cat: 'equip', slot: 'horseMinus' };
  assert.strictEqual(g.seatDistance(g.players[0], g.players[1]), 1, '-1马抵消+1马距离回 1');
  assert.strictEqual(g.seatDistance(g.players[2], g.players[1]), 1, '马超【马术】天然减 1 距离');
  assert(g.isSlashCard({ key: 'tao', color: 'red' }, g.players[0]), '关羽【武圣】红牌可当杀');
  assert(g.isShanCard({ key: 'sha', color: 'black' }, g.players[1]), '赵云【龙胆】杀可当闪');

  // 2) 嵌套无懈可击（先抵消再反无懈）
  let canceledRes = null;
  g.players[0].hand.push({ uid: 910, key: 'wuxie', name: '无懈可击', suit: 's', rank: 11, color: 'black' });
  g.players[1].hand.push({ uid: 911, key: 'wuxie', name: '无懈可击', suit: 'c', rank: 12, color: 'black' });
  g.askWuxie('南蛮入侵', g.players[2], (res) => { canceledRes = res; });
  assert.strictEqual(g.pending.kind, 'wuxie');
  g.playWuxieFrom(g.players[1], 911);
  assert.strictEqual(g.pending.canceled, true, '首次无懈应抵消锦囊');
  g.playWuxieFrom(g.players[0], 910);
  assert.strictEqual(canceledRes, false, '反无懈后不再有任何无懈牌，应结算为生效 (canceled=false)');

  // 3) 铁索连环传导火焰伤害 + 藤甲 +1
  g.players[1].chained = true;
  g.players[2].chained = true;
  g.players[1].hp = 4; g.players[2].hp = 4;
  g.players[2].equips.armor = { uid: 912, key: 'tengjia', name: '藤甲', cat: 'equip', slot: 'armor' };
  g.tasks.unshift({ type: 'damage', fromSeat: 0, toSeat: 1, amount: 1, elem: 'fire', sourceCards: [] });
  g.step();
  assert.strictEqual(g.players[1].hp, 3, '火杀主目标扣 1 血');
  assert.strictEqual(g.players[1].chained, false, '触发连环后解除横置');
  assert.strictEqual(g.players[2].hp, 2, '连环传导火焰至藤甲角色应额外 +1 共扣 2 血');

  // 4) 司马懿【鬼才】改判
  g.players[3].hero = 'simayi';
  g.players[3].hand.push({ uid: 920, key: 'tao', name: '桃', suit: 'h', rank: 6, color: 'red' });
  let judgeFinal = null;
  g.flipJudge(g.players[0], '乐不思蜀', (c) => { judgeFinal = c; });
  g.step();
  assert.strictEqual(g.pending.kind, 'guicai', '司马懿手牌非空应触发【鬼才】改判窗口');
  g.resolvePending({ uid: 920 });
  assert.strictEqual(judgeFinal.uid, 920, '鬼才改判替换生效');

  // 5) 濒死求桃 + 击杀反贼奖3牌 + 主公胜利
  g.players[3].hp = 0;
  g.players[0].hand.push({ uid: 930, key: 'tao', name: '桃', suit: 'h', rank: 8, color: 'red' });
  g.tasks.unshift({ type: 'dying', seat: 3, killerSeat: 1, cursor: 0 });
  g.step();
  if (g.pending && g.pending.kind === 'save_dying') {
    g.resolvePending({ uid: 930 });
  }
  assert.strictEqual(g.players[3].hp, 1, '使用【桃】后从濒死救回至 1 血');

  const beforeCards = g.players[0].hand.length;
  g.killPlayer(g.players[1], g.players[0]);
  assert.strictEqual(g.players[1].alive, false, '反贼甲阵亡');
  assert.strictEqual(g.players[0].hand.length, beforeCards + 3, '击杀反贼奖励摸 3 张牌');
  g.killPlayer(g.players[2], g.players[0]);
  g.killPlayer(g.players[4], g.players[0]);
  assert(finished && finished.w && String(finished.w.msg || '').includes('主公'), '消灭所有反贼与内奸后主公忠臣获胜');
  g.destroy();

  // 6) 联机创建三国杀房间 -> 自动补机器人 -> 选将 -> 下发 Gstate
  const c = new WsClient(BASE);
  try {
    c.cookie = lastAuthCookie;
    await c.connect();
    c.send({ t: 'hello' }); await c.wait('hello');
    c.send({ t: 'create', game: 'sanguosha' });
    const j = await c.wait('joined');
    assert.strictEqual(j.gameMode, 'identity5');
    c.send({ t: 'setMode', mode: 'duel1v1' });
    assert.strictEqual((await c.wait('room')).gameMode, 'duel1v1');
    c.send({ t: 'start' });
    const rStart = await c.wait('room');
    assert.strictEqual(rStart.players.length, 2, '1v1 模式应开局满 2 位将领');
    const st1 = await c.wait('Gstate');
    assert.strictEqual(st1.game, 'sanguosha');
    assert.strictEqual(st1.phase, 'hero_pick');
    assert(st1.heroChoices && st1.heroChoices.length >= 1, '应下发可选武将列表');
    c.send({ t: 'action', d: { pickHero: st1.heroChoices[0].id } });
    const st2 = await c.wait('Gstate');
    const me = st2.players.find(x => x.seat === st2.yourSeat);
    assert(me && me.hero, '选将后应同步己方武将');
  } finally {
    c.close();
  }
}

async function main() {
  console.log('== 引擎测试 ==');
  await test('中国象棋引擎', testXiangqi);
  await test('国际象棋引擎', testChess);
  await test('斗地主引擎+AI', testDoudizhu);
  await test('7王523引擎+AI', testQ7w523);
  console.log('== 联机测试 ==');
  await test('大厅握手', testLobby);
  await test('房间流程（创建/加入/补机器人/开局）', testRoomFlow);
  await test('账号、国际象棋胜场积分、积分榜与重连', testAccountPoints);
  await test('五个新增游戏的房间、私密状态与胜场结算', testNewGames);
  await test('你画我猜的私密题目、画板重连、轮换与积分结算', testDrawGuess);
  await test('画画接龙的图文传递、回放点赞与胜场结算', testDrawRelay);
  await test('管理员控制台权限、人数监控、积分调整、公告与封禁', testAdminConsole);
  await test('斗地主回合推进与坦克移动回归验证', testBugRegressions);
  await test('你画我猜与画画接龙三大词条库与选库流程', testWordBanks);
  await test('炸弹猫经典/僵尸猫双模式、复活与机器人补位', testKittens);
  await test('升级单/双副牌、杀牌调主特效、40/60/80升级与联机', testShengji);
  await test('狼人杀网杀全板子、面杀法官上帝控台与联机', testWerewolf);
  await test('房间实时语音按住发言转发与房间隔离', testRoomVoice);
  await test('五大新游戏（骗子酒馆/阿瓦隆/北方麻将/飞行棋/贪吃蛇大乱斗）', testFiveNewGames);
  await test('大富翁32格棋盘、地契竞拍、盖房拆迁、抵押清债与双模式联机', testMonopoly);
  await test('三国杀152张军争牌堆、24武将、嵌套无懈/改判/连环/濒死与联机', testSanguosha);
  console.log('== 结果: ' + passed + ' 通过, ' + failed + ' 失败 ==');
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error('测试异常:', e); process.exit(1); });
