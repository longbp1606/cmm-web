# Community MikoMask (CMM)

A fan gallery website for the Community MikoMask fan community. Visitors browse meet-up photos, a calendar of events, upcoming events, a Talent page with YouTube players and a separate event page called "Starlit Eve". The site owner edits everything in a built-in admin area at `/admin`, with no code changes needed.

- **Front end:** a React 19 single-page app, bundled with esbuild into `public/build/app.js`.
- **Back end:** one Node.js file (`server.js`) with **no runtime dependencies**. It serves the pages, the JSON API, the admin and uploaded images.
- **Storage:** plain JSON files and image files in `data/`. There is no database.

Needs **Node.js 18 or newer**.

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
| `/` | Home | A hero slideshow that shows a random gallery photo every 10 seconds, the intro text, and the **gallery**. Photos can be filtered by event and sorted by newest, A–Z or random, 15 to a page, and open in a lightbox (arrow keys and Esc work). Below it is a **month calendar** that marks event days (hover for details), shows Talent birthdays in pink and opens an event's photos when you click a day that has them. Then the community links, the rules and the FAQ. |
| `/upcoming` | Upcoming | Events that have not started yet, or started less than 3 hours ago. Times show in the visitor's own time zone, with labels such as "Tomorrow" or "In 2 weeks". |
| `/talent` | Talent | Round picture icons with filter buttons by generation. Clicking an icon opens a portfolio window with name, generation, birthday, bio and an embedded YouTube video or playlist. A playlist starts on a random video and has a **Shuffle** button. A link such as `/talent#tl2` opens that person directly. |
| `/alternative` | Starlit Eve | A page you swipe through sideways, made of tabs that you build from blocks in the admin. It is not linked from the menu, so share the address directly. Arrow keys and the mouse wheel move between tabs, and `#tab-id` links go to a tab. |
| `/admin` | Admin | Sign in and edit all of the above. |

Other details:

- A light and dark theme switch, with an animated reveal. The choice is saved in the browser.
- Until real pictures are uploaded, the site shows generated sample artwork so it never looks empty.
- Moving between pages does not reload the page, except into or out of Talent and Starlit Eve. Those two need their own security headers or stylesheet, so they load as normal pages.
- The old addresses `/index.html`, `/upcoming.html`, `/talent.html` and `/alternative.html` redirect to the new ones with a 301.

---

## Quick start

```bash
npm install        # installs React and esbuild (only needed to rebuild the front end)
npm run build      # bundles src/ into public/build/app.js (a built copy is already included)
node setup.js      # creates the admin account: a username, and a password of 10+ characters
node server.js     # starts the site
```

Then open:

- Site: http://127.0.0.1:3000
- Admin: http://127.0.0.1:3000/admin

You only need `npm install` and `npm run build` after you change something in `src/`. Content edited in the admin needs neither. The server runs on plain Node.

### Windows, step by step

1. Install Node.js 18 or newer (the LTS version) from nodejs.org.
2. Open the project folder in File Explorer, click the address bar, type `cmd` and press Enter.
3. Run `node setup.js` once, then `node server.js`.
4. Open http://127.0.0.1:3000 for the site and http://127.0.0.1:3000/admin for the admin.

### Creating the admin account without prompts

`setup.js` can read the account from environment variables, for scripts and hosting platforms:

```bash
ADMIN_USER=admin ADMIN_PASSWORD='a long unique passphrase' node setup.js
```

The username may use letters, numbers and `. _ @ -`. Running `setup.js` again replaces the existing account.

---

## npm scripts

| Command | Runs | Purpose |
| --- | --- | --- |
| `npm run setup` | `node setup.js` | Create or replace the admin account |
| `npm run build` | `node build.js` | Bundle and minify `src/main.jsx` into `public/build/app.js` |
| `npm start` | `node server.js` | Start the server |
| `npm test` | `node test/smoke.js` | Run the end-to-end smoke test |

---

## Configuration

Everything is set with environment variables. All are optional.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to bind. Use `0.0.0.0` to accept outside connections directly. |
| `DATA_DIR` | `./data` | Where content, the admin account and uploads are stored. Used by both `server.js` and `setup.js`. |
| `COOKIE_SECURE` | off | Set to `1` when the site is served over HTTPS, so the session cookie is only sent over HTTPS |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy, so rate limits use the visitor's address from `X-Forwarded-For` |
| `ALLOW_SUBMISSIONS` | off | Set to `1` to turn on the public submission endpoint (see [API reference](#api-reference)) |
| `ADMIN_USER`, `ADMIN_PASSWORD` | — | Used only by `setup.js`, to create the account without prompts |

---

## Using the admin

Sign in at `/admin`. Edits are kept in the page until you press **Save changes**, which saves everything at once. If someone else saved in the meantime, the button turns into **Reload** so you don't overwrite their work.

| Tab | What you edit |
| --- | --- |
| **Main** | Site name, the line above the headline, the headline, intro paragraphs (a blank line starts a new paragraph) and the footer notice. Also a fallback hero picture, background pictures for the main, calendar and community sections, and how strongly a veil covers them (None, Light, Medium or Strong). |
| **Gallery** | Add, replace, reorder and delete photos. Each photo has a picture and an event, and its caption and date come from the event. You can also rename events and change their dates here. |
| **Upcoming** | Events: name, date and time (entered in your local time), place, description and an optional link that makes the name clickable. Past events and meet-ups are in a section below. Any event that has photos becomes a gallery filter button. |
| **Alternative** | The Starlit Eve page. **Page settings:** page name, doors / start / end times, the venue's UTC offset (for example `+08:00`) and time zone label, one or more locations with optional map links, and the footer notice. **Tabs:** add, rename, reorder and delete them, and give each one a background picture with a veil and an up/down position slider. **Blocks:** build each tab from heading, text, picture, picture gallery, table, list, cards, timeline, button, links, title banner, sideways picture strip, ticket card, numbered steps, date/time/venue box and countdown. Blocks set to *Left column* and *Right column* that follow each other sit side by side. A button or ticket can link to a web address or to another tab. |
| **Talent** | Page title and intro, then the people: name, generation (people with the same text share a filter button), birthday, short bio, picture and a YouTube video or playlist link. When you upload a picture you can choose its file name. A birthday appears in pink on the home calendar every year and counts up, so a birthday of 22 March 2017 shows as the "10th birthday" on 22 March 2027. |
| **FAQ** | Questions and answers shown at the bottom of the home page. |
| **Account** | Change the admin password. Other signed-in devices are signed out. |

YouTube links can be `watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`, `/live/` or playlist links. Any link that contains `list=` becomes a playlist.

Uploaded images must be PNG, JPG, GIF or WebP and no larger than 6 MB. When a save leaves an uploaded image unused, it is deleted once it is more than 10 minutes old.

---

## Project structure

```
server.js            The whole back end: routes, login, validation, uploads, static files
setup.js             Creates or replaces the admin account
build.js             esbuild script: src/main.jsx -> public/build/app.js
package.json         Scripts; dev dependencies are React, React DOM and esbuild

src/                 React source for the public pages
  main.jsx             Entry point: picks the page from the address and loads its stylesheet
  lib.js               Shared helpers: content loading, tiny router and <Link>, theme switching,
                       generated sample artwork, date helpers
  shared.jsx           Top bar (SiteNav), footer and theme button
  pages/
    Home.jsx           Hero slideshow, gallery with filters, lightbox, calendar, FAQ
    Upcoming.jsx       Upcoming events list
    Talent.jsx         Talent icons, generation filter, portfolio window, YouTube players
    Alternative.jsx    Starlit Eve page: sideways tabs and the block renderers

public/              Files the browser loads
  app.html             Page shell shared by all public pages (it loads build/app.js)
  build/app.js         Built React bundle (generated; do not edit by hand)
  admin.html           Admin page
  admin.js             Admin editor (plain JavaScript, no build step)
  art.js               Sample artwork generator used by the admin
  style.css            Styles for Home, Upcoming and Talent
  alt.css              Styles for Starlit Eve
  admin.css            Admin styles
  readable.css         Readability tweaks
  theme-fx.css/.js     Animated light/dark switch
  theme-mask.svg/.gif  Mask image used by that animation

data/                Created on first run (ignored by git). BACK THIS UP.
  content.json         All site content
  admin.json           Admin username and salted password hash (file mode 600)
  uploads/             Images used by the site
  pending/             Public submissions waiting for review (only with ALLOW_SUBMISSIONS=1)
  submissions.json     List of those pending submissions

test/smoke.js        End-to-end test
```

---

## How it works

### Request flow

1. All public addresses (`/`, `/upcoming`, `/talent`, `/alternative`) return the same `public/app.html` shell.
2. The shell loads `build/app.js`. `main.jsx` reads the address, applies the saved theme, loads the right stylesheet (`style.css`, or `alt.css` for Starlit Eve) and renders the page.
3. The page fetches all content once from `GET /api/content`.
4. The admin (`admin.html` and `admin.js`) loads the same content, lets you edit it, and sends it all back with `PUT /api/admin/content`.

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

Every save goes through `cleanContent()` in `server.js`. It drops unknown keys, limits lengths and list sizes, gives each item a unique id, keeps only safe `http(s)` links and `/uploads/...` image paths, and checks YouTube links. If `content.json` is missing, the server creates it with sample content. When the server starts, it also converts content from older versions to the current shape, for example the old category tags and the first version of the Starlit Eve page with fixed fields.

Files are written to a temporary file first and then renamed into place, so a crash cannot leave a half-written file.

---

## API reference

All responses are JSON. Admin endpoints need the session cookie, plus an `X-CSRF-Token` header for anything other than `GET`.

| Method and path | Auth | Description |
| --- | --- | --- |
| `GET /api/content` | — | All public content |
| `GET /api/me` | — | `{ authed, user, csrf }` when signed in, otherwise `{ authed: false, setup }`, where `setup` says whether an admin account exists |
| `POST /api/login` | — | Body `{ user, password }`. Sets the session cookie and returns `{ user, csrf }`. 5 failed attempts block that address for 15 minutes. |
| `POST /api/logout` | — | Ends the session |
| `PUT /api/admin/content` | admin | Body `{ rev, content }`. Returns `409` if `rev` is not the current revision. Returns the cleaned, saved content. |
| `POST /api/admin/upload` | admin | Body `{ data: "data:image/...;base64,...", name? }`. Returns `{ path: "/uploads/<name>.<ext>" }`. An existing file is never overwritten. |
| `POST /api/admin/password` | admin | Body `{ current, next }`. `next` must be at least 10 characters. |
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
- **Static files:** paths that try to leave `public/` are refused (403). Uploaded images are served only if their names match a strict pattern.
- **Conflicts:** two people editing at once cannot silently overwrite each other. The second save gets a conflict message.

---

## Testing

```bash
npm test
```

`test/smoke.js` starts the server on a random port with a temporary data folder, so your real `data/` is not touched. It checks:

- the public pages, their security headers, and the redirects from old addresses
- that path traversal is blocked
- login, logout, the rate limit and password changes
- CSRF tokens and origin checks
- image uploads, and that a fake image is refused
- saving content, cleaning it and the conflict on a stale save
- converting old content formats
- cleaning of links, YouTube links, dates and the Starlit Eve blocks
- the submission flow, from sending to approval

Run it after any change to `server.js`.

---

## Deployment

Use any host that runs Node: Render, Railway, Fly.io or a VPS.

- **Build command:** `npm install && npm run build`
- **Start command:** `node server.js`
- **Persistent storage:** the host must keep `data/` (or the folder set in `DATA_DIR`) between restarts and deploys, using a persistent disk or volume. It holds all content, the admin login and the uploaded images.
- Create the admin account once on the server with `node setup.js`, or with `ADMIN_USER` and `ADMIN_PASSWORD`.

A static-only host such as Netlify or GitHub Pages **cannot** run the admin.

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
