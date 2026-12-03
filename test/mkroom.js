// 测试辅助：创建一个房间并保持连接（供浏览器测试加入）
// 用法: node test/mkroom.js <gameId> [玩家名]   输出房间号后保持运行
'use strict';
const WsClient = require('./ws_client');
const crypto = require('crypto');

const gameId = process.argv[2] || 'xiangqi';
const name = process.argv[3] || '房主' + crypto.randomBytes(4).toString('hex');

(async () => {
  const a = new WsClient('ws://127.0.0.1:' + (process.env.PORT || 8890) + '/ws');
  const password = process.env.ROOM_TEST_PASSWORD || crypto.randomBytes(16).toString('hex');
  let auth = await a.request('POST', '/api/register', { name, password });
  if (auth.status === 409 && process.env.ROOM_TEST_PASSWORD) {
    auth = await a.request('POST', '/api/login', { name, password });
  }
  if (auth.status !== 200) throw new Error(auth.body.message);
  await a.connect();
  a.send({ t: 'hello' });
  await a.wait('hello');
  a.send({ t: 'create', game: gameId });
  const j = await a.wait('joined');
  console.log('ROOM:' + j.id);
  // 保持连接 10 分钟
  setTimeout(() => process.exit(0), 600000);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
