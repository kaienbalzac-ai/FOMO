'use strict';
// Uses the real `pg` driver when installed. Otherwise a tiny TEST-ONLY client for a local,
// password-less Postgres socket (PGHOST, PGDATABASE, PGUSER).
const net = require('node:net');

const cstr = (s) => Buffer.from(`${s}\0`);
const i16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const msg = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from(type), i32(body.length + 4), body]); };
const decode = (oid, v) => {
  if (oid === 16) return v === 't';
  if (oid === 21 || oid === 23) return Number(v);
  if (oid === 114 || oid === 3802) return JSON.parse(v);
  if (oid === 1184) return new Date(v.replace(' ', 'T').replace(/\+00$/, 'Z'));
  return v;
};

function connect({ host, port = 5432, user, database }) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(`${host}/.s.PGSQL.${port}`);
    let buf = Buffer.alloc(0), pending = null, ready = false, chain = Promise.resolve();
    const client = {
      query(text, params = []) {
        const run = () => new Promise((res, rej) => {
          pending = { res, rej, rows: [], fields: [], error: null };
          const values = params.map((p) => {
            if (p === null || p === undefined) return i32(-1);
            const b = Buffer.from(String(p));
            return Buffer.concat([i32(b.length), b]);
          });
          sock.write(Buffer.concat([
            msg('P', cstr(''), cstr(text), i16(0)),
            msg('B', cstr(''), cstr(''), i16(0), i16(params.length), ...values, i16(0)),
            msg('D', Buffer.from('P'), cstr('')),
            msg('E', cstr(''), i32(0)),
            msg('S'),
          ]));
        });
        const result = chain.then(run);
        chain = result.catch(() => {});
        return result;
      },
      end() { sock.end(msg('X')); },
    };
    const handle = (type, body) => {
      if (type === 'R' && body.readInt32BE(0) !== 0) reject(new Error('test client needs trust auth'));
      else if (type === 'E') {
        const f = {};
        for (const part of body.toString().split('\0')) if (part) f[part[0]] = part.slice(1);
        const err = Object.assign(new Error(f.M), { code: f.C, constraint: f.n });
        if (pending) pending.error = err; else reject(err);
      } else if (type === 'T') {
        let o = 2;
        pending.fields = Array.from({ length: body.readInt16BE(0) }, () => {
          const end = body.indexOf(0, o);
          const field = { name: body.toString('utf8', o, end), oid: body.readInt32BE(end + 7) };
          o = end + 19;
          return field;
        });
      } else if (type === 'D') {
        let o = 2;
        const row = {};
        for (const f of pending.fields) {
          const len = body.readInt32BE(o); o += 4;
          row[f.name] = len < 0 ? null : decode(f.oid, body.toString('utf8', o, o + len));
          o += Math.max(len, 0);
        }
        pending.rows.push(row);
      } else if (type === 'Z') {
        if (!ready) { ready = true; resolve(client); return; }
        const p = pending; pending = null;
        if (p.error) p.rej(p.error); else p.res({ rows: p.rows });
      }
    };
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 5 && buf.length >= buf.readInt32BE(1) + 1) {
        const len = buf.readInt32BE(1) + 1;
        const type = String.fromCharCode(buf[0]), body = buf.subarray(5, len);
        buf = buf.subarray(len);
        handle(type, body);
      }
    });
    sock.on('error', reject);
    const params = Buffer.concat([cstr('user'), cstr(user), cstr('database'), cstr(database), cstr('options'), cstr('-c TimeZone=UTC'), Buffer.from([0])]);
    sock.write(Buffer.concat([i32(params.length + 8), i32(196608), params]));
  });
}

function createTestPool() {
  const opts = { host: process.env.PGHOST, user: process.env.PGUSER, database: process.env.PGDATABASE };
  try {
    const { Pool } = require('pg');
    return new Pool(opts);
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') throw e;
  }
  const idle = [], waiting = [];
  const all = [];
  let opening = 0;
  const MAX = 10; // the pg default, so tests catch code that holds one connection while waiting for another
  const pool = {
    async connect() {
      if (idle.length) return idle.pop();
      if (all.length + opening >= MAX) return new Promise((resolve) => waiting.push(resolve));
      opening += 1;
      try {
        const c = await connect(opts);
        all.push(c);
        c.release = () => { const next = waiting.shift(); if (next) next(c); else idle.push(c); };
        return c;
      } finally { opening -= 1; }
    },
    async query(t, p) { const c = await pool.connect(); try { return await c.query(t, p); } finally { c.release(); } },
    async end() { all.forEach((c) => c.end()); },
  };
  return pool;
}

module.exports = { createTestPool };
