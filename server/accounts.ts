/*
 * Admin accounts on disk (data/admin.json), shared by the server and `npm run setup`.
 *
 * File format: { "version": 2, "users": [Account, ...] }. The first version held one account ({ user, salt, hash }); it is read
 * as a single Owner and rewritten in the new format the first time accounts are saved.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONTENT_PERMISSIONS, ROLES, effectivePermissions, type Member, type Permission, type Role } from '../shared/accounts';

export type Account = {
  id: string; user: string; name: string; role: Role;
  /** an Editor's picked content permissions (empty for the other roles, whose permissions are fixed) */
  perms: Permission[];
  disabled: boolean; created: string; lastLogin: string;
  salt: string; hash: string;
};

export const hashPw = (pw: string, salt: string): Buffer => crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
export const newId = (): string => 'u' + crypto.randomBytes(8).toString('hex');
export function withPassword<T extends object>(acc: T, pw: string): T & { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  return { ...acc, salt, hash: hashPw(pw, salt).toString('hex') };
}

/** Reads the accounts, upgrading the one-account format. Anything malformed is skipped rather than trusted. */
export function readAccounts(file: string): Account[] {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
  if (!raw || typeof raw !== 'object') return [];
  const r = raw as Record<string, unknown>;
  const list: unknown[] = Array.isArray(r.users) ? r.users : (typeof r.user === 'string' ? [{ ...r, role: 'owner', id: 'u-owner' }] : []);
  const seen = new Set<string>();
  const out: Account[] = [];
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const a = x as Record<string, unknown>;
    if (typeof a.user !== 'string' || typeof a.salt !== 'string' || typeof a.hash !== 'string' || !/^[0-9a-f]{128}$/.test(a.hash)) continue;
    const id = typeof a.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(a.id) && !seen.has(a.id) ? a.id : newId();
    seen.add(id);
    const role: Role = (ROLES as readonly string[]).includes(a.role as string) ? a.role as Role : 'viewer';
    out.push({
      id, user: a.user, name: typeof a.name === 'string' ? a.name.slice(0, 60) : '', role,
      perms: role === 'editor' && Array.isArray(a.perms) ? CONTENT_PERMISSIONS.filter((p) => (a.perms as unknown[]).includes(p)) : [],
      disabled: a.disabled === true,
      created: typeof a.created === 'string' ? a.created : '', lastLogin: typeof a.lastLogin === 'string' ? a.lastLogin : '',
      salt: a.salt, hash: a.hash
    });
  }
  return out;
}

/** Writes the accounts (owner-readable only), through a temporary file so a crash cannot leave half a file. */
export function writeAccounts(file: string, list: Account[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ version: 2, users: list }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** The account as the admin page may see it. */
export const toMember = (a: Account): Member => ({
  id: a.id, user: a.user, name: a.name, role: a.role, perms: effectivePermissions(a.role, a.perms),
  disabled: a.disabled, created: a.created, lastLogin: a.lastLogin
});

/** Active owners: the site must always keep at least one. */
export const activeOwners = (list: Account[]): Account[] => list.filter((a) => a.role === 'owner' && !a.disabled);
