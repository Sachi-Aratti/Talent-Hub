'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./db');
const { seed } = require('./seed');
const { createApp } = require('./app');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = openDb(path.join(dataDir, 'talenthub.db'));
if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) seed(db);

const port = Number(process.env.PORT) || 3000;
createApp({ db, offerDir: path.join(dataDir, 'offers') })
  .listen(port, '127.0.0.1', () => console.log(`TalentHub listening on http://127.0.0.1:${port}`));
