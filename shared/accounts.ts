/*
 * Admin accounts: roles and permissions. Shared by the server (which enforces them) and the admin page (which shows them).
 *
 * A permission is the right to edit one part of the site, or to manage accounts. A role is a fixed bundle of permissions,
 * except Editor, whose permissions are picked per person from the content permissions.
 */

/** Rights an account can have. The content ones match the admin's page sections. */
export const PERMISSIONS = ['site', 'gallery', 'events', 'alt', 'talent', 'faq', 'accounts'] as const;
export type Permission = typeof PERMISSIONS[number];
/** The permissions that edit page content (all but 'accounts'). An Editor picks from these. */
export const CONTENT_PERMISSIONS = PERMISSIONS.filter((p): p is Exclude<Permission, 'accounts'> => p !== 'accounts');

export const PERMISSION_INFO: Record<Permission, { label: string; desc: string }> = {
  site: { label: 'Main', desc: 'Home page text, the fallback picture and the section backgrounds' },
  gallery: { label: 'Gallery', desc: 'Add, replace and remove gallery pictures' },
  events: { label: 'Upcoming events', desc: 'Events and meet-ups, including the event list in the gallery' },
  alt: { label: 'Alternative', desc: 'The Starlit Eve page: settings, locations, tabs and blocks' },
  talent: { label: 'Talent', desc: 'The Talent page and its people' },
  faq: { label: 'FAQ', desc: 'Questions and answers on the home page' },
  accounts: { label: 'Accounts', desc: 'Add, change and remove admin members' }
};

export const ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export type Role = typeof ROLES[number];

export const ROLE_INFO: Record<Role, { label: string; desc: string }> = {
  owner: { label: 'Owner', desc: 'Everything, including managing every account. There is always at least one owner.' },
  admin: { label: 'Admin', desc: 'All page content, and managing Editor and Viewer accounts.' },
  editor: { label: 'Editor', desc: 'Only the page sections ticked for them.' },
  viewer: { label: 'Viewer', desc: 'Can sign in and look, but not save anything.' }
};

/** What a role grants. For an Editor, `picked` (their own content permissions) decides. */
export function effectivePermissions(role: Role, picked: readonly string[]): Permission[] {
  if (role === 'owner') return [...PERMISSIONS];
  if (role === 'admin') return [...PERMISSIONS];
  if (role === 'editor') return CONTENT_PERMISSIONS.filter((p) => picked.includes(p));
  return [];
}

/** Whether an account with role `by` may create, change or remove an account that has (or would get) role `target`. */
export function canManageRole(by: Role, target: Role): boolean {
  if (by === 'owner') return true;
  if (by === 'admin') return target === 'editor' || target === 'viewer';
  return false;
}

export const USERNAME_RE = /^[A-Za-z0-9._@-]{1,60}$/;
export const MIN_PASSWORD = 10;

/** An account as the admin page sees it: never the password hash. */
export type Member = {
  id: string;
  user: string;
  /** optional display name */
  name: string;
  role: Role;
  /** effective permissions (for an Editor, the ones picked) */
  perms: Permission[];
  disabled: boolean;
  /** ISO dates; lastLogin is '' until the first sign-in */
  created: string;
  lastLogin: string;
};

export type MembersResponse = { users: Member[] };
/** Body of POST /api/admin/users. Also PATCH /api/admin/users/:id, where every field is optional and password resets it. */
export type MemberInput = { user?: string; name?: string; role?: Role; perms?: Permission[]; disabled?: boolean; password?: string };
