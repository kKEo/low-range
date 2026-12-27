// A small WebSocket server side (RFC 6455), written here so the project keeps no dependencies. It does what
// driving together needs and no more: text messages both ways, binary ones to
// the client, ping and pong, a size limit, a limit on what may wait for a slow client, and a clean close.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TEXT = 1, BINARY = 2, CLOSE = 8, PING = 9, PONG = 10;

/** The answer a server gives to a client's Sec-WebSocket-Key. */
export const acceptKey = (key) => crypto.createHash('sha1').update(key + GUID).digest('base64');

/** One frame as a server sends it: whole, and not masked. */
export function encodeFrame(opcode, payload = Buffer.alloc(0)) {
  const n = payload.length, head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, payload]);
}

/**
 * Takes the bytes a client sends and gives back whole messages. Call push(chunk); it returns the frames that
 * are complete, as { opcode, payload }, with a message sent in pieces put together. It throws an Error with a
 * close `code` when the client breaks the rules or sends more than `max` bytes in one message.
 */
export class FrameReader {
  constructor(max = 16384) { this.max = max; this.buf = Buffer.alloc(0); this.parts = []; this.partsLen = 0; this.partsOp = 0; }

  push(chunk) {
    const stop = (code, text) => { throw Object.assign(new Error(text), { code }); };
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const b = this.buf;
      if (b.length < 2) break;
      const fin = (b[0] & 0x80) !== 0, opcode = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, at = 2;
      if (b[0] & 0x70) stop(1002, 'reserved bits set');
      if (!masked) stop(1002, 'a client must mask its frames');
      if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (b.length < 10) break; const big = b.readBigUInt64BE(2); if (big > BigInt(this.max)) stop(1009, 'message too large'); len = Number(big); at = 10; }
      if (len > this.max || this.partsLen + len > this.max) stop(1009, 'message too large');
      if (opcode >= 8 && (!fin || len > 125)) stop(1002, 'a control frame must be whole and short');
      if (b.length < at + 4 + len) break;
      const mask = b.subarray(at, at + 4), payload = Buffer.from(b.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(at + 4 + len);
      if (opcode >= 8) { out.push({ opcode, payload }); continue; }
      if (opcode === 0 ? !this.parts.length && !this.partsOp : this.partsOp) stop(1002, 'message pieces out of order');
      if (opcode !== 0) this.partsOp = opcode;
      this.parts.push(payload); this.partsLen += len;
      if (fin) { out.push({ opcode: this.partsOp, payload: this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts) }); this.parts = []; this.partsLen = 0; this.partsOp = 0; }
    }
    return out;
  }
}

/** One client. Emits 'message' (text), 'close', and before that 'fault' when it is hung up on for breaking the rules. */
export class Connection extends EventEmitter {
  constructor(socket, max) {
    super();
    this.socket = socket; this.open = true; this.alive = true;
    const reader = new FrameReader(max);
    socket.on('data', (chunk) => {
      let frames;
      try { frames = reader.push(chunk); } catch (e) { this._fault(e.code || 1002, e.message); return; }
      for (const f of frames) {
        if (f.opcode === TEXT) this.emit('message', f.payload.toString('utf8'));
        else if (f.opcode === PING) this._write(encodeFrame(PONG, f.payload));
        else if (f.opcode === PONG) this.alive = true;
        else if (f.opcode === CLOSE) { this.close(1000, ''); return; }
        else { this._fault(1003, 'text messages only'); return; }
      }
    });
    socket.on('close', () => this._gone());
    socket.on('error', () => this._gone());
  }

  _write(frame) { if (this.open && !this.socket.destroyed) this.socket.write(frame); }
  /** Bytes that wait for a client slower than what it is sent. */
  get waiting() { return this.socket.writableLength; }
  _gone() { if (!this.open) return; this.open = false; this.emit('close'); }

  _fault(code, reason) { if (this.open) this.emit('fault'); this.close(code, reason); }

  /** Send a text message. */
  send(text) { this._write(encodeFrame(TEXT, Buffer.from(text, 'utf8'))); }
  /** Send bytes, as one binary message. */
  sendBytes(bytes) { this._write(encodeFrame(BINARY, bytes)); }
  /** Ask whether the client is still there; see `alive` at the next round. */
  ping() { this.alive = false; this._write(encodeFrame(PING)); }
  /** Say goodbye and hang up. */
  close(code = 1000, reason = '') {
    if (!this.open) return;
    const r = Buffer.from(String(reason).slice(0, 100), 'utf8'), payload = Buffer.alloc(2 + r.length);
    payload.writeUInt16BE(code, 0); r.copy(payload, 2);
    this._write(encodeFrame(CLOSE, payload));
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 500).unref();   // a client that does not hang up in turn is hung up on
    this._gone();
  }
}

/**
 * Answer an HTTP upgrade request. Returns the Connection, or null when the request is not a proper WebSocket
 * handshake (the socket has then been told so and closed).
 */
export function upgrade(req, socket, { max = 16384 } = {}) {
  const h = req.headers, key = h['sec-websocket-key'];
  const ok = req.method === 'GET' && /^websocket$/i.test(h.upgrade || '') && /\bupgrade\b/i.test(h.connection || '') && h['sec-websocket-version'] === '13' && typeof key === 'string' && Buffer.from(key, 'base64').length === 16;
  if (!ok) { refuse(socket, 400, 'This address speaks WebSocket only. Open the simulator page instead.'); return null; }
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
  socket.setNoDelay(true);
  return new Connection(socket, max);
}

/** Turn an upgrade request down with a plain HTTP answer. */
export function refuse(socket, code, text) {
  const body = Buffer.from(text, 'utf8');
  socket.end(`HTTP/1.1 ${code} ${code === 403 ? 'Forbidden' : code === 404 ? 'Not Found' : 'Bad Request'}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${text}`);
}
