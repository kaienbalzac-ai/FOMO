'use strict';
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const root = path.resolve(__dirname, '../admin');
const api = new URL(process.env.ADMIN_API_URL || 'http://127.0.0.1:3000');
if (!['http:', 'https:'].includes(api.protocol)) throw new Error('ADMIN_API_URL must use http or https');
const port = Number(process.env.ADMIN_PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch { return json(res, 400, { error: 'BAD_REQUEST' }); }

  if (url.pathname.startsWith('/api/')) {
    const apiPath = url.pathname.slice(4);
    if (!(apiPath === '/auth/login' || apiPath === '/auth/logout' || apiPath.startsWith('/admin/'))) {
      return json(res, 404, { error: 'NOT_FOUND' });
    }
    const forwardPath = `${api.pathname.replace(/\/$/, '')}${apiPath}${url.search}`;
    const forward = (api.protocol === 'https:' ? https : http).request({
      protocol: api.protocol, hostname: api.hostname, port: api.port || undefined,
      method: req.method, path: forwardPath,
      headers: {
        ...(req.headers.authorization && { authorization: req.headers.authorization }),
        ...(req.headers['content-type'] && { 'content-type': req.headers['content-type'] }),
        ...(req.headers['x-idempotency-key'] && { 'x-idempotency-key': req.headers['x-idempotency-key'] }),
      },
    }, (upstream) => {
      res.writeHead(upstream.statusCode || 502, {
        'content-type': upstream.headers['content-type'] || 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      upstream.pipe(res);
    });
    forward.on('error', () => {
      if (!res.headersSent) json(res, 502, { error: 'ADMIN_API_UNAVAILABLE' });
      else res.destroy();
    });
    req.pipe(forward);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return json(res, 400, { error: 'BAD_REQUEST' }); }
  const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!file.startsWith(`${root}${path.sep}`)) return json(res, 404, { error: 'NOT_FOUND' });
  const info = fs.statSync(file, { throwIfNoEntry: false });
  if (!info?.isFile()) return json(res, 404, { error: 'NOT_FOUND' });
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
});

server.listen(port, '0.0.0.0', () => {
  console.log(`FOMO Admin dashboard listening on ${port}; API proxy: ${api.origin}`);
});
