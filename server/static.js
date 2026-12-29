'use strict';
// Serves the built web preview from the same address as the API, so no CORS setup is needed.
const fs = require('node:fs');
const path = require('node:path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf' };

function serveWeb(server, dir) {
  if (!fs.existsSync(path.join(dir, 'index.html'))) return false;
  const root = path.resolve(dir) + path.sep;
  const [api] = server.listeners('request');
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      let name = req.url.split('?')[0];
      try { name = decodeURIComponent(name); } catch { name = ''; }
      const file = path.resolve(root, `.${name === '/' ? '/index.html' : name}`);
      if (file.startsWith(root) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
        res.writeHead(200, {
          'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
          // Expo puts a fingerprint in these file names, so a new version always has a new name
          'cache-control': name.startsWith('/_expo/static/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(file).pipe(res);
      }
    }
    return api(req, res);
  });
  return true;
}

module.exports = { serveWeb };
