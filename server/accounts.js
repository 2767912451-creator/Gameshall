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
const ADMIN_USERS = new Set(
  String(process.env.ADMIN_USERS || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
);

function sessionKey(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isAdminAccount(account) {
  return Boolean(account && !account.banned && (account.role === 'admin' || ADMIN_USERS.has(account.id)));
}

function publicAccount(account) {
  const pub = { name: account.name, points: account.points };
  if (isAdminAccount(account)) pub.isAdmin = true;
  return pub;
}

function adminUserView(account) {
  return {
    id: account.id,
    name: account.name,
    points: account.points || 0,
    isAdmin: isAdminAccount(account),
    role: account.role === 'admin' ? 'admin' : 'user',
    envAdmin: ADMIN_USERS.has(account.id),
    banned: Boolean(account.banned),
    createdAt: account.createdAt || null,
    lastLoginAt: account.lastLoginAt || null,
  };
}

class Accounts {
  constructor(filename) {
    this.filename = filename;
    this.setupKeyPath = path.join(path.dirname(filename), 'admin-setup.key');
    try {
      this.data = JSON.parse(fs.readFileSync(filename, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.data = { users: {}, sessions: {} };
    }
  }

  ensureSetupKey() {
    if (process.env.ADMIN_SETUP_KEY) return String(process.env.ADMIN_SETUP_KEY).trim();
    try {
      const existing = fs.readFileSync(this.setupKeyPath, 'utf8').trim();
      if (existing) return existing;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const generated = crypto.randomBytes(12).toString('hex');
    fs.mkdirSync(path.dirname(this.setupKeyPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(this.setupKeyPath, generated + '\n', { mode: 0o600 });
    return generated;
  }

  hasAnyAdmin() {
    return Object.values(this.data.users).some(account => isAdminAccount(account));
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
    const now = Date.now();
    if (!registering) {
      const expected = account ? Buffer.from(account.hash, 'hex') : DUMMY_HASH;
      if (!crypto.timingSafeEqual(hash, expected) || !account) {
        return { status: 401, message: '账号或密码错误。' };
      }
      if (account.banned) {
        return { status: 403, message: '该账号已被管理员禁用。' };
      }
      account = { ...account, lastLoginAt: now };
    } else {
      // scrypt 结束前可能有另一个请求注册同一账号。
      if (this.user(id)) return { status: 409, message: '这个账号已被注册。' };
      account = { id, name, salt, hash: hash.toString('hex'), points: 0, createdAt: now, lastLoginAt: now };
    }
    const token = crypto.randomBytes(32).toString('hex');
    const sessions = Object.fromEntries(Object.entries(this.data.sessions).filter(([, session]) => session.until > now));
    if (oldToken) delete sessions[sessionKey(oldToken)];
    sessions[sessionKey(token)] = { id, until: now + SESSION_MS };
    const users = { ...this.data.users, [id]: account };
    this.save({ users, sessions });
    return { token, account: publicAccount(this.user(id)) };
  }

  session(token) {
    const session = token && this.data.sessions[sessionKey(token)];
    if (!session || session.until <= Date.now()) return null;
    const account = this.user(session.id);
    return account && !account.banned ? account : null;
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
      .filter(account => account.points > 0 && !account.banned)
      .sort((a, b) => b.points - a.points || a.id.localeCompare(b.id))
      .slice(0, 20)
      .map(publicAccount);
  }

  listUsers() {
    return Object.values(this.data.users)
      .map(adminUserView)
      .sort((a, b) => b.points - a.points || (b.lastLoginAt || 0) - (a.lastLoginAt || 0) || a.id.localeCompare(b.id));
  }

  setPoints(id, nextPoints) {
    const account = this.user(id);
    if (!account) return null;
    const clamped = Math.max(0, Math.min(999999, Math.floor(nextPoints)));
    const updated = { ...account, points: clamped };
    this.save({ ...this.data, users: { ...this.data.users, [id]: updated } });
    return updated;
  }

  resetAllPoints() {
    const users = {};
    let changed = 0;
    for (const [id, account] of Object.entries(this.data.users)) {
      if (account.points !== 0) {
        users[id] = { ...account, points: 0 };
        changed++;
      } else {
        users[id] = account;
      }
    }
    if (changed) this.save({ ...this.data, users });
    return changed;
  }

  setBanned(id, banned) {
    const account = this.user(id);
    if (!account) return null;
    const updated = { ...account, banned: Boolean(banned) };
    const sessions = banned
      ? Object.fromEntries(Object.entries(this.data.sessions).filter(([, s]) => s.id !== id))
      : this.data.sessions;
    this.save({ users: { ...this.data.users, [id]: updated }, sessions });
    return updated;
  }

  setRole(id, admin) {
    const account = this.user(id);
    if (!account) return null;
    const updated = { ...account };
    if (admin) updated.role = 'admin';
    else delete updated.role;
    this.save({ ...this.data, users: { ...this.data.users, [id]: updated } });
    return updated;
  }

  async resetPassword(id, newPassword) {
    const account = this.user(id);
    if (!account) return { status: 404, message: '账号不存在。' };
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return { status: 400, message: '新密码需为 8–128 位。' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await scrypt(newPassword, salt, 64);
    const updated = { ...account, salt, hash: hash.toString('hex') };
    const sessions = Object.fromEntries(Object.entries(this.data.sessions).filter(([, s]) => s.id !== id));
    this.save({ users: { ...this.data.users, [id]: updated }, sessions });
    return { account: updated };
  }

  claimAdmin(id, key) {
    const account = this.user(id);
    if (!account) return { status: 401, message: '请先登录。' };
    if (account.banned) return { status: 403, message: '账号已被禁用。' };
    const expected = this.ensureSetupKey();
    const provided = typeof key === 'string' ? key.trim() : '';
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { status: 403, message: '管理员认领密钥不正确。' };
    }
    const updated = { ...account, role: 'admin' };
    this.save({ ...this.data, users: { ...this.data.users, [id]: updated } });
    return { account: updated };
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

module.exports = { Accounts, isAdminAccount, adminUserView, publicAccount, readToken, sessionCookie, sameOrigin };
