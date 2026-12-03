// 极简 WebSocket 客户端（测试用），Node 12 兼容，零依赖
'use strict';
const http = require('http');
const crypto = require('crypto');

class WsClient {
  constructor(url) {
    this.url = new URL(url);
    this.buffer = Buffer.alloc(0);
    this.handlers = {};
    this.queue = []; // 收到的所有 JSON 消息
    this.waiters = []; // {type, resolve, reject, timer}
    this.closed = false;
  }

  request(method, pathname, input) {
    const body = input ? JSON.stringify(input) : null;
    const headers = this.cookie ? { Cookie: this.cookie } : {};
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: this.url.hostname, port: this.url.port, path: pathname, method, headers }, res => {
        const cookie = res.headers['set-cookie'];
        if (cookie) this.cookie = cookie[0].split(';')[0];
        let data = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
          catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      req.end(body);
    });
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const req = http.request({
        hostname: this.url.hostname,
        port: this.url.port,
        path: this.url.pathname + (this.url.search || ''),
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Key': key,
          'Sec-WebSocket-Version': '13',
          Cookie: this.cookie || '',
        },
      });
      req.on('upgrade', (res, socket) => {
        this.socket = socket;
        socket.on('data', (d) => {
          this.buffer = Buffer.concat([this.buffer, d]);
          while (true) {
            const f = this._parse();
            if (!f) break;
            if (f.opcode === 0x9) { this._sendFrame(0xa, f.payload); continue; }
            if (f.opcode === 0x8) { this.closed = true; socket.destroy(); if (this.handlers.close) this.handlers.close(); continue; }
            if (f.opcode === 0x1) {
              this._onText(f.payload.toString('utf8'));
            }
          }
        });
        socket.on('close', () => { if (!this.closed) { this.closed = true; if (this.handlers.close) this.handlers.close(); } });
        socket.on('error', (e) => { if (!this.closed) { this.closed = true; if (this.handlers.close) this.handlers.close(); } });
        resolve(this);
      });
      req.on('error', reject);
      req.end();
    });
  }

  _parse() {
    const b = this.buffer;
    if (b.length < 2) return null;
    const opcode = b[0] & 0x0f;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) { if (b.length < 4) return null; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return null; len = b.readUInt32BE(6); off = 10; }
    if (b.length < off + len) return null;
    const payload = Buffer.from(b.slice(off, off + len));
    this.buffer = b.slice(off + len);
    return { opcode: opcode, payload: payload };
  }

  _sendFrame(opcode, payload) {
    const mask = crypto.randomBytes(4);
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    let header;
    const len = payload.length;
    if (len < 126) header = Buffer.from([0x80 | opcode, 0x80 | len]);
    else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 0x80 | 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6); }
    try { this.socket.write(Buffer.concat([header, mask, masked])); } catch (e) { /* ignore */ }
  }

  send(msg) {
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
    this._sendFrame(0x1, Buffer.from(msg, 'utf8'));
  }

  on(type, fn) { this.handlers[type] = fn; }

  _onText(text) {
    let m = null;
    try { m = JSON.parse(text); } catch (e) { return; }
    // 先看有没有等待者能被满足
    for (let i = 0; i < this.waiters.length; i++) {
      const w = this.waiters[i];
      if (w.type === m.t) {
        clearTimeout(w.timer);
        this.waiters.splice(i, 1);
        w.resolve(m);
        return;
      }
    }
    this.queue.push(m);
    if (this.handlers.message) this.handlers.message(m);
  }

  // 清空队列（等待"新"消息前调用）
  drain() { this.queue.length = 0; }

  // 等待某类型消息（先查队列），超时报错
  wait(type, timeoutMs) {
    const self = this;
    return new Promise((resolve, reject) => {
      // 队列里已有
      for (let i = 0; i < self.queue.length; i++) {
        if (self.queue[i].t === type) {
          resolve(self.queue.splice(i, 1)[0]);
          return;
        }
      }
      const w = {
        type: type,
        resolve: resolve,
        reject: null,
        timer: setTimeout(() => {
          const idx = self.waiters.indexOf(w);
          if (idx >= 0) self.waiters.splice(idx, 1);
          reject(new Error('等待 ' + type + ' 超时'));
        }, timeoutMs || 5000),
      };
      self.waiters.push(w);
    });
  }

  close() { this.closed = true; try { this.socket.destroy(); } catch (e) {} }
}

module.exports = WsClient;
