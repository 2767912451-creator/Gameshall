'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE = 'gh_session';
const USERNAME = /^[\p{Script=Han}a-zA-Z0-9_-]{2,12}$/u;
const DUMMY_HASH = Buffer.alloc(64);

function sessionKey(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function publicAccount(account) {
  return { name: account.name, points: account.points };
}

class Accounts {
  constructor(filename) {
    this.filename = filename;
    try {
      this.data = JSON.parse(fs.readFileSync(filename, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.data = { users: {}, sessions: {} };
    }
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.filename), { recursive: true, mode: 0o700 });
    const temporary = this.filename + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(temporary, this.filename);
    this.data = data;
  }

  user(id) {
    return Object.prototype.hasOwnProperty.call(this.data.users, id) ? this.data.users[id] : null;
  }

  async authenticate(input, registering, oldToken) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const password = input.password;
    if (!USERNAME.test(name) || typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return { status: 400, message: '账号需为 2–12 位中文、字母、数字、下划线或连字符，密码需为 8–128 位。' };
    }
    const id = name.toLowerCase();
    let account = this.user(id);
    if (registering && account) return { status: 409, message: '这个账号已被注册。' };
    const salt = registering ? crypto.randomBytes(16).toString('hex') : account ? account.salt : 'games-hall';
    const hash = await scrypt(password, salt, 64);
    if (!registering) {
      const expected = account ? Buffer.from(account.hash, 'hex') : DUMMY_HASH;
      if (!crypto.timingSafeEqual(hash, expected) || !account) {
        return { status: 401, message: '账号或密码错误。' };
      }
    } else {
      // scrypt 结束前可能有另一个请求注册同一账号。
      if (this.user(id)) return { status: 409, message: '这个账号已被注册。' };
      account = { id, name, salt, hash: hash.toString('hex'), points: 0 };
    }
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const sessions = Object.fromEntries(Object.entries(this.data.sessions).filter(([, session]) => session.until > now));
    if (oldToken) delete sessions[sessionKey(oldToken)];
    sessions[sessionKey(token)] = { id, until: now + SESSION_MS };
    const users = registering ? { ...this.data.users, [id]: account } : this.data.users;
    this.save({ users, sessions });
    return { token, account: publicAccount(this.user(id)) };
  }

  session(token) {
    const session = token && this.data.sessions[sessionKey(token)];
    return session && session.until > Date.now() ? this.user(session.id) : null;
  }

  logout(token) {
    if (!token) return;
    const key = sessionKey(token);
    if (!this.data.sessions[key]) return;
    const sessions = { ...this.data.sessions };
    delete sessions[key];
    this.save({ ...this.data, sessions });
  }

  award(ids) {
    const users = { ...this.data.users };
    const winners = [];
    for (const id of new Set(ids)) {
      const account = this.user(id);
      if (account) {
        users[id] = { ...account, points: account.points + 1 };
        winners.push(users[id]);
      }
    }
    if (winners.length) this.save({ ...this.data, users });
    return winners;
  }

  leaderboard() {
    return Object.values(this.data.users)
      .filter(account => account.points > 0)
      .sort((a, b) => b.points - a.points || a.id.localeCompare(b.id))
      .slice(0, 20)
      .map(publicAccount);
  }
}

function readToken(req) {
  const match = /(?:^|;\s*)gh_session=([a-f0-9]{64})(?=;|$)/.exec(req.headers.cookie || '');
  return match ? match[1] : null;
}

function sessionCookie(req, token) {
  const secure = req.socket.encrypted || process.env.SECURE_COOKIE === '1';
  const maxAge = token ? SESSION_MS / 1000 : 0;
  return COOKIE + '=' + (token || '') + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}

function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    const origin = new URL(req.headers.origin);
    return /^https?:$/.test(origin.protocol) && origin.host === req.headers.host;
  } catch (error) {
    return false;
  }
}

module.exports = { Accounts, publicAccount, readToken, sessionCookie, sameOrigin };
