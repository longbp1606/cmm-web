/* Creates (or replaces) the admin account.
 *   npm run setup                                        asks for a username and password
 *   ADMIN_USER=me ADMIN_PASSWORD=... npm run setup       non-interactive
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { findRoot } from './root';

const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(findRoot(__dirname), 'data');
fs.mkdirSync(DATA, { recursive: true });

/** readline has no switch for hidden input, so its private writer is replaced to echo only the question. */
type HiddenReadline = readline.Interface & { _writeToOutput: (s: string) => void };

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) (rl as HiddenReadline)._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(question); };
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const user = (process.env.ADMIN_USER || (await ask('Admin username [admin]: ')) || 'admin').trim();
  const password = process.env.ADMIN_PASSWORD || (await ask('Admin password (10+ characters): ', true));
  if (!/^[A-Za-z0-9._@-]{1,60}$/.test(user)) fail('Username may use letters, numbers and . _ @ - only.');
  if (password.length < 10) fail('Use at least 10 characters for the password.');
  if (!process.env.ADMIN_PASSWORD) {
    const again = await ask('Repeat the password: ', true);
    if (again !== password) fail('The two passwords do not match.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  fs.writeFileSync(path.join(DATA, 'admin.json'), JSON.stringify({ user, salt, hash }, null, 2), { mode: 0o600 });
  console.log(`Admin account "${user}" saved. Start the site with: npm start`);
}

void main();
