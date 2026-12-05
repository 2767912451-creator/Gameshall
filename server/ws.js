// 极简 WebSocket 服务器实现（RFC6455），零依赖，兼容 Node 12
// 用法: attach(httpServer) -> connection 事件回调 (sock)
// sock 上封装: .on('message', fn) .send(obj/string) .close() .isAlive
'use strict';
const crypto = require('crypto');
const EventEmitter = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0x0, TEXT: 0x1, BIN: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };
const MAX_MESSAGE = 64 * 1024;

function attach(httpServer, allowUpgrade) {
  const em = new EventEmitter();
  httpServer.on('upgrade', (req, socket, head) => {
    const key = req.headers['sec-websocket-key'];
    if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket' || (allowUpgrade && !allowUpgrade(req))) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Accept: ' + accept,
      '', ''
    ].join('\r\n');
    socket.write(headers);
    socket.setNoDelay(true);

    const sock = new WsSocket(socket);
    em.emit('connection', sock, req);
    if (head.length) sock._onData(head);
  });
  return em;
}

class WsSocket extends EventEmitter {
  constructor(socket) {
    super();
    this.raw = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.fragments = null; // {opcode, chunks: []}
    this.isAlive = true;

    socket.on('data', (d) => this._onData(d));
    socket.on('error', () => this.close());
    socket.on('close', () => this._onClose());
    socket.on('end', () => this._onClose());
  }

  _onData(d) {
    this.buffer = Buffer.concat([this.buffer, d]);
    while (true) {
      const frame = this._parseFrame();
      if (!frame) break;
      this._handleFrame(frame);
      if (this.closed) break;
    }
  }

  _parseFrame() {
    const b = this.buffer;
    if (b.length < 2) return null;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (b.length < offset + 2) return null;
      len = b.readUInt16BE(offset);
      offset += 2;
    } else if (len === 127) {
      if (b.length < offset + 8) return null;
      const big = b.readUInt32BE(offset);
      len = b.readUInt32BE(offset + 4); // 只支持 <4GB
      offset += 8;
      if (big !== 0) { this.close(); return null; }
    }
    let maskKey = null;
    if (!masked || len > MAX_MESSAGE) { this.close(); return null; }
    if (masked) {
      if (b.length < offset + 4) return null;
      maskKey = b.slice(offset, offset + 4);
      offset += 4;
    }
    if (b.length < offset + len) return null;
    const payload = Buffer.from(b.slice(offset, offset + len));
    if (masked) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
    }
    this.buffer = b.slice(offset + len);
    return { fin, opcode, payload };
  }

  _handleFrame(f) {
    if (f.opcode === OP.PING) {
      this._sendRaw(OP.PONG, f.payload);
      return;
    }
    if (f.opcode === OP.PONG) { this.isAlive = true; return; }
    if (f.opcode === OP.CLOSE) { this.close(); return; }

    if (f.opcode === OP.TEXT || f.opcode === OP.BIN) {
      if (f.fin) {
        this._emitMessage(f.opcode, f.payload);
      } else {
        this.fragments = { opcode: f.opcode, chunks: [f.payload], length: f.payload.length };
      }
      return;
    }
    if (f.opcode === OP.CONT) {
      if (!this.fragments) { this.close(); return; }
      this.fragments.length += f.payload.length;
      if (this.fragments.length > MAX_MESSAGE) { this.close(); return; }
      this.fragments.chunks.push(f.payload);
      if (f.fin) {
        const fr = this.fragments;
        this.fragments = null;
        this._emitMessage(fr.opcode, Buffer.concat(fr.chunks));
      }
    }
  }

  _emitMessage(opcode, payload) {
    if (opcode === OP.TEXT) {
      this.emit('message', payload.toString('utf8'));
    } else {
      this.emit('message', payload); // 二进制按 utf8 丢弃场景不存在，游戏只用 JSON
      this.emit('binary', payload);
    }
  }

  _onClose() {
    if (this.closed) return;
    this.closed = true;
    try { this.raw.destroy(); } catch (e) { /* ignore */ }
    this.emit('close');
  }

  _sendRaw(opcode, payload) {
    if (this.closed) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(len, 6);
    }
    try {
      this.raw.write(Buffer.concat([header, payload]));
    } catch (e) {
      this.close();
    }
  }

  send(msg) {
    if (this.closed) return;
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
    this._sendRaw(OP.TEXT, Buffer.from(msg, 'utf8'));
  }

  close() {
    if (this.closed) return;
    try { this._sendRaw(OP.CLOSE, Buffer.alloc(0)); } catch (e) { /* ignore */ }
    this._onClose();
  }
}

module.exports = { attach };
