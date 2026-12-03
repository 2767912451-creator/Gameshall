'use strict';
const { publicAccount, readToken, sessionCookie, sameOrigin } = require('./accounts');

const WINDOW_MS = 60 * 1000;
const MAX_BODY_BYTES = 4096;

function json(res, status, body, cookie) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (cookie) headers['Set-Cookie'] = cookie;
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (bytes > MAX_BODY_BYTES) return null;
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  } catch (error) {
    return null;
  }
}

function accountRoutes(accounts, onSessionClosed) {
  const attempts = new Map();
  let resetAt = Date.now() + WINDOW_MS;
  let active = 0;

  return async (req, res, pathname) => {
    const token = readToken(req);
    if (req.method === 'GET' && pathname === '/api/session') {
      const account = accounts.session(token);
      return json(res, 200, { account: account ? publicAccount(account) : null });
    }
    if (req.method === 'GET' && pathname === '/api/leaderboard') {
      return json(res, 200, { leaders: accounts.leaderboard() });
    }
    if (req.method !== 'POST') return json(res, 404, { message: '接口不存在。' });
    if (!sameOrigin(req)) return json(res, 403, { message: '请求来源不匹配。' });
    if (pathname === '/api/logout') {
      accounts.logout(token);
      if (token) onSessionClosed(token);
      return json(res, 200, { account: null }, sessionCookie(req, null));
    }
    if (pathname !== '/api/login' && pathname !== '/api/register') {
      return json(res, 404, { message: '接口不存在。' });
    }
    if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') {
      return json(res, 415, { message: '请发送 JSON 数据。' });
    }
    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      return json(res, 413, { message: '账号请求过大。' });
    }

    const input = await readBody(req);
    if (!input) return json(res, 400, { message: '账号请求无效。' });
    const now = Date.now();
    if (now >= resetAt) {
      attempts.clear();
      resetAt = now + WINDOW_MS;
    }
    const remote = req.socket.remoteAddress;
    const localProxy = process.env.TRUST_LOOPBACK_PROXY === '1' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote);
    const client = localProxy ? req.headers['x-real-ip'] || remote : remote;
    const count = attempts.get(client) || 0;
    if (count >= 30 || active >= 4) return json(res, 429, { message: '操作太频繁，请稍后再试。' });
    attempts.set(client, count + 1);
    active++;
    try {
      const result = await accounts.authenticate(input, pathname === '/api/register', token);
      if (result.message) return json(res, result.status, { message: result.message });
      if (token) onSessionClosed(token);
      return json(res, 200, { account: result.account }, sessionCookie(req, result.token));
    } finally {
      active--;
    }
  };
}

module.exports = { accountRoutes, json };
