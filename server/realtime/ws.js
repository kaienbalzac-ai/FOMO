'use strict';
// Minimal RFC 6455 server: small unfragmented text messages, ping/pong, close.
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const MAX_IN = 4096, MAX_BACKLOG = 1 << 20;

function frame(opcode, data) {
  const n = data.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) { head = Buffer.from([0x80 | opcode, 126, 0, 0]); head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, data]);
}

function accept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || !key) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const digest = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${digest}\r\n\r\n`);

  const conn = new EventEmitter();
  let buf = Buffer.alloc(0), alive = true;
  const write = (opcode, data) => {
    if (socket.destroyed) return;
    if (socket.writableLength > MAX_BACKLOG) socket.destroy(); // client too slow
    else socket.write(frame(opcode, data));
  };
  conn.send = (obj) => write(1, Buffer.from(JSON.stringify(obj)));
  conn.close = (code = 1000) => { const b = Buffer.alloc(2); b.writeUInt16BE(code); write(8, b); socket.end(); };
  conn.ping = () => { if (!alive) return socket.destroy(); alive = false; return write(9, Buffer.alloc(0)); };

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, opcode = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      if (len === 127 || len > MAX_IN) return conn.close(1009);
      if (!masked || !fin || (buf[0] & 0x70)) return conn.close(1002);
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((v, i) => v ^ mask[i % 4]);
      buf = buf.subarray(at + 4 + len);
      if (opcode === 1) conn.emit('message', Buffer.from(data).toString('utf8'));
      else if (opcode === 8) return conn.close();
      else if (opcode === 9) write(10, Buffer.from(data));
      else if (opcode === 10) alive = true;
      else return conn.close(1003);
    }
  });
  socket.on('error', () => socket.destroy());
  socket.on('close', () => conn.emit('close'));
  return conn;
}

module.exports = { accept };
