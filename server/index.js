'use strict';
const path = require('node:path');
const { Pool } = require('pg');
const { createApp } = require('./api/app');
const { createLive } = require('./realtime/live');
const { serveWeb } = require('./static');

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  pool.on('error', (e) => console.error('idle database connection lost:', e.message)); // without this the process exits
  const server = createApp({ pool });
  serveWeb(server, path.join(__dirname, '../app/dist')); // the web preview, if it has been built
  const live = createLive({ pool });
  live.attach(server);
  await live.start();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`listening on ${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { live.stop(); server.close(); process.exit(0); });
}
main().catch((e) => { console.error(e); process.exit(1); });
