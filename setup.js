'use strict';
/* Creates (or replaces) the admin account.
 *   node setup.js                       asks for a username and password
 *   ADMIN_USER=me ADMIN_PASSWORD=... node setup.js   non-interactive
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');

const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });

function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(question); };
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

(async () => {
  const user = (process.env.ADMIN_USER || (await ask('Admin username [admin]: ')) || 'admin').trim();
  const password = process.env.ADMIN_PASSWORD || (await ask('Admin password (10+ characters): ', true));
  if (!/^[A-Za-z0-9._@-]{1,60}$/.test(user)) { console.error('Username may use letters, numbers and . _ @ - only.'); process.exit(1); }
  if (password.length < 10) { console.error('Use at least 10 characters for the password.'); process.exit(1); }
  if (!process.env.ADMIN_PASSWORD) {
    const again = await ask('Repeat the password: ', true);
    if (again !== password) { console.error('The two passwords do not match.'); process.exit(1); }
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  const file = path.join(DATA, 'admin.json');
  fs.writeFileSync(file, JSON.stringify({ user, salt, hash }, null, 2), { mode: 0o600 });
  console.log(`Admin account "${user}" saved. Start the site with: node server.js`);
})();
