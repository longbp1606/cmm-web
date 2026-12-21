/* Adds an Owner account, or makes an existing account an active Owner with a new password (the way back in if you are locked out).
 * Other accounts are kept; manage them in the admin under Account → Members.
 *   npm run setup                                        asks for a username and password
 *   ADMIN_USER=me ADMIN_PASSWORD=... npm run setup       non-interactive
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { findRoot } from './root';
import { MIN_PASSWORD, USERNAME_RE } from '../shared/accounts';
import { newId, readAccounts, withPassword, writeAccounts, type Account } from './accounts';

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
  if (!USERNAME_RE.test(user)) fail('Username may use letters, numbers and . _ @ - only.');
  if (password.length < MIN_PASSWORD) fail('Use at least ' + MIN_PASSWORD + ' characters for the password.');
  if (!process.env.ADMIN_PASSWORD) {
    const again = await ask('Repeat the password: ', true);
    if (again !== password) fail('The two passwords do not match.');
  }
  const file = path.join(DATA, 'admin.json');
  const list = readAccounts(file);
  const old = list.find((a) => a.user === user);
  const acc: Account = withPassword(old
    ? { ...old, role: 'owner', perms: [], disabled: false }
    : { id: newId(), user, name: '', role: 'owner', perms: [], disabled: false, created: new Date().toISOString(), lastLogin: '' }, password);
  writeAccounts(file, old ? list.map((a) => (a.id === old.id ? acc : a)) : [...list, acc]);
  console.log(`Owner account "${user}" ${old ? 'updated' : 'added'}. Start the site with: npm start`);
}

void main();
