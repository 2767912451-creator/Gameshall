'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TYPES = {
  bug: 'Bug 反馈',
  suggest: '功能建议',
  word: '词条补充',
  other: '其他问题',
};

const MAX_ITEMS = 500;

class FeedbackStore {
  constructor(filename) {
    this.filename = filename;
    try {
      const parsed = JSON.parse(fs.readFileSync(filename, 'utf8'));
      this.items = Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.items = [];
    }
  }

  save(items) {
    fs.mkdirSync(path.dirname(this.filename), { recursive: true, mode: 0o700 });
    const tmp = this.filename + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(items), { mode: 0o600 });
    fs.renameSync(tmp, this.filename);
    this.items = items;
  }

  create(input, account) {
    const type = Object.prototype.hasOwnProperty.call(TYPES, input.type) ? input.type : 'bug';
    const game = typeof input.game === 'string' ? input.game.trim().slice(0, 24) : '大厅首页';
    const content = typeof input.content === 'string' ? input.content.trim() : '';
    const contact = typeof input.contact === 'string' ? input.contact.trim().slice(0, 40) : '';
    if (content.length < 3 || content.length > 500) {
      return { status: 400, message: '反馈内容需在 3–500 字之间。' };
    }
    const item = {
      id: crypto.randomBytes(6).toString('hex'),
      type,
      typeLabel: TYPES[type],
      game: game || '大厅首页',
      content,
      contact,
      authorId: account ? account.id : null,
      authorName: account ? account.name : '游客',
      status: 'open',
      createdAt: Date.now(),
      resolvedAt: null,
      resolvedBy: null,
    };
    const next = [item, ...this.items].slice(0, MAX_ITEMS);
    this.save(next);
    return { item };
  }

  list() {
    return this.items.slice();
  }

  setStatus(id, status, actor) {
    if (status !== 'open' && status !== 'resolved') return null;
    const idx = this.items.findIndex(x => x.id === id);
    if (idx < 0) return null;
    const prev = this.items[idx];
    const updated = {
      ...prev,
      status,
      resolvedAt: status === 'resolved' ? Date.now() : null,
      resolvedBy: status === 'resolved' && actor ? actor.name : null,
    };
    const next = this.items.slice();
    next[idx] = updated;
    this.save(next);
    return updated;
  }

  remove(id) {
    const idx = this.items.findIndex(x => x.id === id);
    if (idx < 0) return null;
    const removed = this.items[idx];
    const next = this.items.slice(0, idx).concat(this.items.slice(idx + 1));
    this.save(next);
    return removed;
  }
}

module.exports = { FeedbackStore, TYPES };
