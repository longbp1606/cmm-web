# Community MikoMask (CMM)

A fan gallery website for the Community MikoMask fan community. Visitors browse meet-up photos, a calendar of events, upcoming events, a Talent page with YouTube players and a separate event page called "Starlit Eve". The site owner edits everything in a built-in admin area at `/admin`, with no code changes needed.

- **Language:** everything is **TypeScript** (strict mode). One set of types in `shared/content.ts` describes the site's content, and the server, the pages and the admin all use it.
- **Front end:** a React 19 single-page app and a plain-DOM admin editor, both built with [Vite](https://vite.dev) into `dist/`. Styling is the hand-written CSS in `public/`, plus [Tailwind CSS](https://tailwindcss.com) utility classes for new work.
- **Back end:** a small Node.js server (`server/server.ts`) with **no runtime dependencies**. `tsc` compiles it to plain JavaScript in `build/`, so production runs on Node alone. It serves the pages, the JSON API, the admin and uploaded images.
- **Storage:** plain JSON files and image files in `data/`. There is no database.

Needs **Node.js 20.19 or newer** (or 22.12+) to build. The compiled server on its own runs on Node 18 or newer.

---

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [npm scripts](#npm-scripts)
- [Configuration](#configuration)
- [Using the admin](#using-the-admin)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [API reference](#api-reference)
- [Security](#security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Known limits](#known-limits)

---

## Features

### Public pages

| Address | Page | What it shows |
| --- | --- | --- |
| `/` | Home | A hero slideshow that shows a random gallery photo every 10 seconds, an **About** section with the intro text, and the **gallery**. Photos can be filtered by event and sorted by newest, A–Z or random, 15 to a page, and open in a lightbox (arrow keys and Esc work). Below it is a **month calendar** that marks event days (hover for details), shows Talent birthdays in pink and opens an event's photos when you click a day that has them. Then the community links, the rules and the FAQ. |
| `/upcoming` | Upcoming | Events that have not started yet, or started less than 3 hours ago. Times show in the visitor's own time zone, with labels such as "Tomorrow" or "In 2 weeks". |
| `/talent` | Talent | Round picture icons with filter buttons by generation. Clicking an icon opens a portfolio window with name, generation, birthday, bio and an embedded YouTube video or playlist. A playlist starts on a random video and has a **Shuffle** button. A link such as `/talent#tl2` opens that person directly. |
| `/alternative` | Starlit Eve | A page you swipe through sideways, made of tabs that you build from blocks in the admin. It is not linked from the menu, so share the address directly. It scrolls freely sideways (mouse wheel, swipe or the progress bar at the bottom, which you can click or drag). Each tab has an icon checkpoint on the bar that jumps to it; the icon is picked in the admin, or automatically from the tab name. Arrow keys move one tab, and `#tab-id` links go to a tab. |
| `/admin` | Admin | Sign in and edit all of the above. |

Other details:

- A light and dark theme switch, with an animated reveal. The choice is saved in the browser.
- Until real pictures are uploaded, the site shows generated sample artwork so it never looks empty.
- Moving between pages does not reload the page, except into or out of Talent and Starlit Eve. Those two need their own security headers or stylesheet, so they load as normal pages.
- The old addresses `/index.html`, `/upcoming.html`, `/talent.html` and `/alternative.html` redirect to the new ones with a 301.

---

## Quick start

```bash
npm install        # installs React, Vite, TypeScript and the other build tools
npm run build      # type-checks everything, compiles the server into build/ and the front end into dist/
npm run setup      # creates the first Owner account: a username, and a password of 10+ characters
npm start          # starts the site
```

Then open:

- Site: http://127.0.0.1:3000
- Admin: http://127.0.0.1:3000/admin

Run `npm run build` again after you change any code, `public/` or the HTML pages. Content edited in the admin needs no build. The `build/` and `dist/` folders are not kept in git, so a fresh copy of the project always needs a build first. The build stops with an error if the code has a type error.

### Development with hot reload

```bash
npm run dev        # http://localhost:5173
```

This starts the Vite dev server, and it also starts `server/server.ts` on port 3000 in the background through [tsx](https://tsx.is), so no compile step is needed. Vite serves the pages and `public/`, and passes `/api` and `/uploads` on to the server, so signing in and the admin work as they do on the real site (open http://localhost:5173/admin). Set `API_PORT` to run the server on a different port.

Open the site and the admin on Vite: **http://localhost:5173** and **http://localhost:5173/admin**. The terminal prints these links. During `npm run dev` the server on port 3000 only answers `/api` and `/uploads`: a page or the admin opened there is redirected to the same address on Vite, so you never edit through a stale build. Saved changes then show up without a manual refresh:

| You change | What happens |
| --- | --- |
| `src/` (pages, components, admin) | Vite updates the page; React components update in place and keep their state |
| `public/*.css` | The stylesheet is swapped in place, with no reload (the admin too, so unsaved edits are kept) |
| other `public/` files (images) | The public pages reload |
| `data/content.json` (by hand or by a script) | The server loads it and the public pages reload. The admin does not reload; it gets a "changed somewhere else" message if you try to save over the change |
| `server/` or `shared/` | The API server restarts by itself (about a second) |
| `vite.config.mts`, `package.json` | Vite restarts the dev server by itself; reload the page |

The live reload is part of `npm run dev` only and is left out of the built site.

Vite does not type-check while it serves. Run `npm run typecheck`, or rely on your editor, to see type errors.

The dev server is for working on the code only. It does not send the site's security headers. Use `npm run preview` to check the site as visitors will see it.

**Note:** in development, the server uses the real `data/` folder. When it starts, it may re-save `data/content.json` in the current format, as `npm start` does.

### Windows, step by step

1. Install Node.js 22 (the LTS version) from nodejs.org.
2. Open the project folder in File Explorer, click the address bar, type `cmd` and press Enter.
3. Run `npm install` and `npm run build`, then `npm run setup` once, then `npm start`.
4. Open http://127.0.0.1:3000 for the site and http://127.0.0.1:3000/admin for the admin.

### Creating the admin account without prompts

The setup script can read the account from environment variables, for scripts and hosting platforms:

```bash
ADMIN_USER=admin ADMIN_PASSWORD='a long unique passphrase' npm run setup
```

The username may use letters, numbers and `. _ @ -`. Running setup again replaces the existing account. It runs the compiled script, so run `npm run build` first.

---

## npm scripts

| Command | Runs | Purpose |
| --- | --- | --- |
| `npm run dev` | `vite` | Dev server with hot reload on port 5173 (also starts the server through tsx) |
| `npm run typecheck` | `tsc -b` | Type-check all code (and compile the server into `build/`) |
| `npm run build` | `tsc -b && vite build` | Type-check, compile the server into `build/`, and build both pages into `dist/` |
| `npm run preview` | build, then `npm start` | Build and run the site as it runs in production |
| `npm run setup` | `node build/server/setup.js` | Add an Owner account, or make an existing account an active Owner with a new password (the way back in if you are locked out). Other accounts are kept. |
| `npm start` | `node build/server/server.js` | Start the server |
| `npm test` | build, then `node build/test/smoke.js` | Run the end-to-end smoke test |

---

## Configuration

Everything is set with environment variables. All are optional.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to bind. Use `0.0.0.0` to accept outside connections directly. |
| `DATA_DIR` | `./data` | Where content, the admin account and uploads are stored. Used by both the server and the setup script. |
| `COOKIE_SECURE` | off | Set to `1` when the site is served over HTTPS, so the session cookie is only sent over HTTPS |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy, so rate limits use the visitor's address from `X-Forwarded-For` |
| `ALLOW_SUBMISSIONS` | off | Set to `1` to turn on the public submission endpoint (see [API reference](#api-reference)) |
| `API_PORT` | `3000` | Used only by `npm run dev`: the port the server runs on behind the Vite dev server |
| `ADMIN_USER`, `ADMIN_PASSWORD` | — | Used only by `npm run setup`, to create the account without prompts |

---

## Using the admin

Sign in at `/admin`. Edits are kept in the page until you press **Save changes**, which saves everything at once. If someone else saved in the meantime, the button turns into **Reload** so you don't overwrite their work.

| Tab | What you edit |
| --- | --- |
| **Main** | Site name, the line above the headline, the headline, the About section text (a blank line starts a new paragraph) and the footer notice. Also a fallback hero picture, background pictures for the main, calendar and community sections, and how strongly a veil covers them (None, Light, Medium or Strong). |
| **Gallery** | Add, replace, reorder and delete photos. Each photo has a picture and an event, and its caption and date come from the event. You can also rename events and change their dates here. |
| **Upcoming** | Events: name, date and time (entered in your local time), place, description and an optional link that makes the name clickable. Past events and meet-ups are in a section below. Any event that has photos becomes a gallery filter button. |
| **Alternative** | The Starlit Eve page. **Page settings:** page name, doors / start / end times, the venue's UTC offset (for example `+08:00`) and time zone label, one or more locations with optional map links, and the footer notice. **Tabs:** add, rename, reorder and delete them, and give each one a background picture with a veil and an up/down position slider. **Blocks:** build each tab from heading, text, picture, picture gallery, table, list, cards, timeline, button, links, title banner, sideways picture strip, ticket card, numbered steps, date/time/venue box and countdown. Blocks set to *Left column* and *Right column* that follow each other sit side by side. A button or ticket can link to a web address or to another tab. |
| **Talent** | Page title and intro, then the people: name, generation (people with the same text share a filter button), birthday, short bio, picture and a YouTube video or playlist link. When you upload a picture you can choose its file name. A birthday appears in pink on the home calendar every year and counts up, so a birthday of 22 March 2017 shows as the "10th birthday" on 22 March 2027. |
| **FAQ** | Questions and answers shown at the bottom of the home page. |
| **Account** | **My account:** your role, what you may edit, and changing your password (your other devices are signed out). **Members** (Owners and Admins): add, edit, turn off/on and delete admin accounts, with search and a role filter. The add/edit dialog sets the username, display name, role, an Editor's sections, and a password (with a Generate button). **Roles & permissions:** what each role may do. |

### Accounts, roles and permissions

Several people can use the admin, each with their own sign-in. Each account has a role:

| Role | May do |
| --- | --- |
| **Owner** | Everything, including managing every account. There is always at least one active Owner. |
| **Admin** | All page content, and managing Editor and Viewer accounts (not Owners or other Admins). |
| **Editor** | Only the page sections ticked for them: Main, Gallery, Upcoming events, Alternative, Talent and FAQ. |
| **Viewer** | Sign in and look, but not save. |

Sections someone may not edit appear as **View only** in the sidebar, with every control turned off. The server enforces the same rules: on every save, a section the account may not edit keeps its current value whatever the browser sends, and the account API checks each role rule again. A changed role or permission applies at once. Turning an account off, deleting it or resetting its password signs it out everywhere. Nobody can delete, turn off or change the role of their own account, so you cannot lock yourself out. If you ever do, `npm run setup` makes an account an Owner again.

An older `data/admin.json` with a single account is read as one Owner and saved in the new format the first time it changes (for example at the next sign-in).

YouTube links can be `watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`, `/live/` or playlist links. Any link that contains `list=` becomes a playlist.

Uploaded images must be PNG, JPG, GIF or WebP and no larger than 6 MB. When a save leaves an uploaded image unused, it is deleted once it is more than 10 minutes old.

---

## Project structure

```
index.html           Page shell shared by all public pages; Vite entry (loads src/main.tsx)
admin.html           Admin page; second Vite entry (loads src/admin/admin.ts)
vite.config.mts      Vite settings: both pages, React plugin, dev server that also runs the API
package.json         Scripts and dev dependencies (React, Vite, Tailwind CSS, TypeScript, tsx, type packages)
tsconfig.json        Ties the three TypeScript projects below together (tsc -b)
  tsconfig.app.json    Browser code: src/ and shared/. Checked only; Vite bundles it.
  tsconfig.node.json   Server code: server/, shared/ and test/. Compiled to CommonJS in build/.
  tsconfig.vite.json   vite.config.mts only

shared/              Code used by both the server and the browser
  content.ts           Types for all site content and API replies (Content, SiteEvent, Block, ...)
  accounts.ts          Roles and permissions: what each role may do, used by the server (to enforce) and the admin (to show)
  youtube.ts           parseYouTube(): reads a YouTube link; the server stores it, the admin explains it

server/              The back end
  server.ts            Routes, login, validation (cleanContent), uploads, static files
  accounts.ts          Reads and writes data/admin.json (and upgrades the old one-account file)
  setup.ts             Adds an Owner account, or resets one
  export-static.ts     npm run build:static: the read-only copy for Vercel
  root.ts              Finds the project folder, whether run from server/ or build/server/

src/                 Browser code
  main.tsx             React entry point: picks the page from the address and loads its stylesheet
  lib.tsx              Shared helpers: content loading, tiny router and <Link>, theme switching,
                       date helpers
  art.ts               Generated sample artwork, used by the pages and the admin
  styles/
    tailwind.css         Tailwind setup: utilities, the site's colours and fonts as theme names, dark variant
  shared/              Parts every main page shares (import from '../shared')
    Header.tsx           Top bar. NAV_TABS is the one list of tabs: Home, Gallery, Calendar,
                         Upcoming, Talent. Highlights the current page or home-page section.
    Footer.tsx           X link, footer notice and copyright line
    ThemeButton.tsx      Light/dark switch
  pages/
    Home.tsx           Hero slideshow, About section, gallery with filters, lightbox, calendar, FAQ
    Upcoming.tsx       Upcoming events list
    Talent.tsx         Talent icons, generation filter, portfolio window, YouTube players
    Alternative.tsx    Starlit Eve page: sideways tabs and the block renderers
  admin/
    admin.ts           Admin editor (plain DOM, no React): forms, lists, block editor, sign in

public/              Static files that Vite copies into dist/ unchanged
  style.css            Styles for Home, Upcoming, Talent and the admin
  alt.css              Styles for Starlit Eve
  admin.css            Admin styles
  readable.css         Readability tweaks
  theme-fx.css         Animated light/dark switch
  theme-mask.svg/.gif  Mask image used by that animation

build/               Compiled server, setup script and test (generated, ignored by git)
dist/                Built front end (generated, ignored by git). The server serves this.
  index.html, admin.html   The built pages
  assets/              The JavaScript bundles, with a content hash in their file names

data/                Created on first run (ignored by git). BACK THIS UP.
  content.json         All site content
  admin.json           Admin accounts: usernames, roles, permissions and salted password hashes (file mode 600)
  uploads/             Images used by the site
  pending/             Public submissions waiting for review (only with ALLOW_SUBMISSIONS=1)
  submissions.json     List of those pending submissions

test/smoke.ts        End-to-end test
```

---

## How it works

### Request flow

1. All public addresses (`/`, `/upcoming`, `/talent`, `/alternative`) return the same `dist/index.html` shell.
2. The shell loads the Vite bundle from `/assets/main-<hash>.js`. That file is cached for a year, because a new build gives it a new name. `main.tsx` reads the address, applies the saved theme, loads the right stylesheet (`style.css`, or `alt.css` for Starlit Eve) and renders the page.
3. The page fetches all content once from `GET /api/content`.
4. The admin (`/admin`, which serves `dist/admin.html` with the `admin-<hash>.js` bundle) loads the same content, lets you edit it, and sends it all back with `PUT /api/admin/content`.

### Styling and Tailwind CSS

The existing look comes from the hand-written stylesheets in `public/` (`style.css` for the main pages, `alt.css` for Starlit Eve, `admin.css`). Tailwind CSS 4 is added on top for new work, through the `@tailwindcss/vite` plugin and `src/styles/tailwind.css`, which both the React app and the admin import. Write utility classes straight into `className` (or `class` in the admin), and Tailwind generates only the classes the code uses.

- **The site's own colours and fonts** are available as Tailwind names: `bg-bg`, `bg-surface`, `bg-surface-2`, `text-fg`, `text-muted`, `border-line`, `bg-accent`, `text-accent-fg`, `bg-accent-soft`, the pastel stripe colours `bg-sky`, `bg-blush`, `bg-butter`, `bg-lilac` and `bg-mint`, `font-heading`, `font-sans` and `rounded-site`. They follow the light/dark theme by themselves. They are made for the main pages and the admin, because `alt.css` uses other variable names.
- **`dark:`** follows the site's ◐ theme button, not only the system setting.
- **No base reset:** Tailwind's Preflight is left out, so bare elements keep their current look.
- **The site's stylesheets win over utilities:** they are not in a cascade layer, so when one of their rules and a utility set the same property on the same element, the site's rule applies. Add `!` to force the utility, for example `p-6!`.
- **Only code is scanned:** Tailwind reads `src/`, `index.html` and `admin.html` for class names.

### Types

`shared/content.ts` is the single description of the content. The server's `cleanContent()` returns a `Content`, the pages receive one as their `C` prop, and the admin edits one. If you add a field, add it there first: the compiler then shows every place that has to handle it. Starlit Eve blocks are a union type (`Block`) with one member per block type, so the page's renderer table and the admin's editor table must each cover every block type, or the build fails.

### Content model (`data/content.json`)

```jsonc
{
  "rev": 12,                 // revision number, raised on every save (used to detect conflicts)
  "site":   { "name", "eyebrow", "headline", "lead", "footer",
              "heroImage", "bgMain", "bgCalendar", "bgCommunity", "bgVeil" },
  "events": [ { "id", "title", "desc", "start" /* ISO time */, "place", "link" } ],
  "pieces": [ { "id", "title", "artist", "event" /* event id or "" */, "date",
                "likes", "image" /* /uploads/... */, "highlight" } ],
  "links":  [ { "id", "title", "desc", "value" } ],
  "rules":  [ { "id", "title", "text" } ],
  "faq":    [ { "id", "q", "a" } ],
  "alt":    { "brand", "doors", "start", "end", "tzOffset", "tzLabel",
              "venues": [ { "id", "name", "mapUrl" } ], "footer",
              "tabs": [ { "id", "label", "bg", "bgY", "veil", "blocks": [ { "id", "type", "width", ... } ] } ] },
  "talent": { "title", "intro",
              "items": [ { "id", "name", "generation", "birthday", "bio", "image",
                           "youtube", "kind" /* video | playlist */, "vid" } ] }
}
```

Every save goes through `cleanContent()` in `server/server.ts`. It drops unknown keys, limits lengths and list sizes, gives each item a unique id, keeps only safe `http(s)` links and `/uploads/...` image paths, and checks YouTube links. If `content.json` is missing, the server creates it with sample content. When the server starts, it also converts content from older versions to the current shape, for example the old category tags and the first version of the Starlit Eve page with fixed fields.

You can also edit `content.json` by hand while the server runs. On the next API request the server notices that the file changed, reloads it through `cleanContent()` and saves the cleaned result. It also raises `rev`, so an admin page opened before the edit gets a conflict instead of saving over it. A file that does not parse, for example one half-saved in an editor, is ignored until it does.

Files are written to a temporary file first and then renamed into place, so a crash cannot leave a half-written file.

---

## API reference

All responses are JSON. Admin endpoints need the session cookie, plus an `X-CSRF-Token` header for anything other than `GET`.

| Method and path | Auth | Description |
| --- | --- | --- |
| `GET /api/content` | — | All public content |
| `GET /api/me` | — | `{ authed: true, id, user, name, role, perms, csrf }` when signed in, otherwise `{ authed: false, setup }`, where `setup` says whether any admin account exists |
| `POST /api/login` | — | Body `{ user, password }`. Sets the session cookie and returns `{ id, user, name, role, perms, csrf }`. A turned-off account gets `403`. 5 failed attempts block that address for 15 minutes. |
| `POST /api/logout` | — | Ends the session |
| `PUT /api/admin/content` | a content permission | Body `{ rev, content }`. Returns `409` if `rev` is not the current revision. Sections the account may not edit keep their current value. Returns the cleaned, saved content. Viewers get `403`. |
| `POST /api/admin/upload` | admin | Body `{ data: "data:image/...;base64,...", name? }`. Returns `{ path: "/uploads/<name>.<ext>" }`. An existing file is never overwritten. |
| `POST /api/admin/password` | signed in | Changes your own password. Body `{ current, next }`. `next` must be at least 10 characters. |
| `GET /api/admin/users` | `accounts` | `{ users: [...] }`: every account, without password hashes |
| `POST /api/admin/users` | `accounts` | Body `{ user, name?, role, perms?, password, disabled? }`. `perms` is used for Editors only. Admins may create Editors and Viewers only. |
| `PATCH /api/admin/users/:id` | `accounts` | Any of `{ user, name, role, perms, disabled, password }`; a non-empty `password` resets it. Your own role and on/off state cannot be changed. |
| `DELETE /api/admin/users/:id` | `accounts` | Deletes an account (not your own, and never the last active Owner) |
| `POST /api/submissions` | — | **Off unless `ALLOW_SUBMISSIONS=1`.** Body `{ title, artist, event?, consent: true, image }`. Limited to 5 an hour per address and 200 waiting in the queue. |
| `GET /api/admin/pending` | admin | List of waiting submissions |
| `GET /api/admin/pending/:id/image` | admin | View a submission's image |
| `POST /api/admin/pending/:id/approve` | admin | Publish a submission to the gallery |
| `DELETE /api/admin/pending/:id` | admin | Reject a submission |

> The public upload form and the admin's Review tab have been removed from the interface. The submission and pending endpoints are still in the server, mainly for the tests, and only work when `ALLOW_SUBMISSIONS=1`.

---

## Security

- **Passwords** are stored as salted scrypt hashes, never as plain text. The login check takes the same time whether or not the username exists.
- **Sessions** use a random cookie (`HttpOnly`, `SameSite=Strict`, and `Secure` with `COOKIE_SECURE=1`) that lasts 8 hours. Sessions are kept in memory.
- **CSRF:** every admin change needs the session's token and, if the browser sends an `Origin` header, a same-site origin.
- **Uploads:** only PNG, JPG, GIF and WebP up to 6 MB. The server checks the file's actual contents against the type it claims, and refuses SVG. File names are reduced to `a-z 0-9 - _`.
- **Input:** everything is trimmed, length-limited and checked before saving, and the pages show it as plain text, never as HTML.
- **Headers:** a strict Content Security Policy (scripts only from this site), `X-Frame-Options: DENY`, `nosniff` and a same-origin referrer policy. Only `/talent` is allowed to embed YouTube players.
- **Static files:** paths that try to leave `dist/` are refused (403). Uploaded images are served only if their names match a strict pattern.
- **Conflicts:** two people editing at once cannot silently overwrite each other. The second save gets a conflict message.

---

## Testing

```bash
npm test
```

`npm test` runs the full build first, so a type error fails the test run too. Then `test/smoke.ts` (compiled to `build/test/smoke.js`) starts the server on a random port with a temporary data folder, so your real `data/` is not touched. It checks:

- the public pages and the admin page, their security headers, and the redirects from old addresses
- that path traversal is blocked
- login, logout, the rate limit and password changes
- CSRF tokens and origin checks
- image uploads, and that a fake image is refused
- saving content, cleaning it and the conflict on a stale save
- converting old content formats
- cleaning of links, YouTube links, dates and the Starlit Eve blocks
- the submission flow, from sending to approval

Run it after any change to the code.

---

## Deployment

Use any host that runs Node: Render, Railway, Fly.io or a VPS.

- **Build command:** `npm install && npm run build`
- **Start command:** `npm start` (or `node build/server/server.js`)
- **Persistent storage:** the host must keep `data/` (or the folder set in `DATA_DIR`) between restarts and deploys, using a persistent disk or volume. It holds all content, the admin login and the uploaded images.
- Create the admin account once on the server with `npm run setup`, or with `ADMIN_USER` and `ADMIN_PASSWORD`.

The build needs the dev dependencies (TypeScript, Vite), so let the host install them. Most do by default. Once built, the site needs only `build/`, `dist/`, `package.json` and Node.

A static-only host such as Netlify or GitHub Pages **cannot** run the admin.

### Vercel (read-only public site)

Vercel serves static files and does not run `server/server.ts`, so there is no `/api/content` there and the pages would show "The site could not load". `vercel.json` handles this with a static export:

- **Build:** Vercel runs `npm run build:static`: the normal build, then `server/export-static.ts`. It writes the content from `data/content.json` to `dist/api/content.json`, cleaned as the server would serve it, and copies only the pictures that content uses into `dist/uploads/`.
- **Addresses:** `vercel.json` maps `/api/content` to that file and `/upcoming`, `/talent` and `/alternative` to the app page. It sends the same security headers as the Node server, and the smoke test checks that they stay the same.
- **No admin:** there is no login, saving or uploading on Vercel, and `/admin` is a 404. To change the site, edit locally (`npm run dev`, then the admin or `data/content.json`), commit `data/content.json` and the new files in `data/uploads/`, and push. Vercel redeploys with the new content.
- **Private files:** `data/admin.json`, `data/pending/` and `data/submissions.json` are in `.gitignore` and are never copied into the export.

For the full site with the admin, use a Node host as described above. `npm run build:static` removes `dist/admin.html`, so run `npm run build` again before using `npm start` locally.

### Going live safely

- Serve the site over **HTTPS** (for example behind Caddy or nginx) and set `COOKIE_SECURE=1`. Without HTTPS, the login and session cookie travel unencrypted.
- Behind a reverse proxy, set `TRUST_PROXY=1` and keep `HOST=127.0.0.1`.
- Use a long, unique admin password.
- **Back up `data/` regularly.**

Example nginx proxy:

```nginx
server {
  server_name example.com;
  client_max_body_size 10m;          # uploads are sent as base64 JSON, up to about 9 MB
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
  }
}
```

---

## Known limits

- There is one admin account.
- Sessions are kept in memory, so restarting the server signs everyone out.
- The server is a single process that stores files on disk. That suits a community site, not heavy traffic or several servers.
- The gallery has a limit of 500 photos and the events list a limit of 60, set in `cleanContent()`.

---

*Community MikoMask is an unofficial fan project. It is not affiliated with or endorsed by COVER Corp. or hololive production. All names and trademarks belong to their owners.*
