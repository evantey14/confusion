# Confusion: design doc

A live pulse on how confused a class is.

## Why

Students often don't ask questions because they don't know *what* to ask. They just have a vague
feeling of being lost. Asking a question takes a specific question and the nerve to hold up the
class. Teachers can't read faces well, either: a student who looks checked out may be following
fine. So the teacher has no signal.

This app gives every student one anonymous "I'm confused" toggle, and gives the teacher a live count
of how many students are confused, out of how many are present.

## History

1. **consensus** (2018, Design for America project with @jynnie, @kelvin-lu, @mlarash and Hoang Nguyen):
   Express, Socket.IO, MongoDB, Pug, Semantic UI. Had a confusion counter plus student questions
   with upvotes and teacher resolve.
2. **django-consensus** (2020): Django, Channels, Postgres, Redis, plain HTML with Tacit CSS and Plotly.
   Dropped questions and kept just the confusion toggle, plus attendance and a history graph.
3. **This version.** Same product as v2, with a stack we like, and an API that can serve a
   Zoom App as well as the website.

## What it does (v1 scope, same as django-consensus)

- **Home:** enter a room name and go straight to the teacher page, which shows the student link.
  The teacher page's own URL is the secret teacher link, so the teacher bookmarks it. The room
  lasts one week (or until the teacher closes it); after that both links are dead.
- **Student page:** room name and one button that toggles between "I'm confused" and "I'm no
  longer confused." Closing the tab clears your confusion.
- **Teacher page:** live count of students present and students confused, a graph of both over
  time, and a "close room" button that ends the session for everyone.
- Anonymous. No accounts, no names.
- Minimal UI: same look as django-consensus (centered, system font, light gray buttons, simple graph).

Out of scope for v1: questions and upvotes, accounts, saving room history after a room closes.

## How it fits together

```
  web student page ─┐                    ┌─ web teacher page
                    ├── HTTP + WebSocket ┤
  Zoom App (later) ─┘      server        └─ Zoom App teacher view (later)
                             │
                          storage
```

- **HTTP JSON API** for things that happen once: create a room, look up a room.
- **One WebSocket per open page** for the live part: students send toggle events, and the server
  pushes counts to teachers.
- **The pages are just clients of that API.** The server doesn't render HTML with data in it; it
  serves static pages that call the API. That keeps the Zoom App easy: it is just another client.

### Zoom App, later

A Zoom App is a web page that Zoom loads in an embedded browser inside the meeting, plus the Zoom
Apps JS SDK. So supporting it means:

- one more page (or the same pages) served by us, loading the Zoom SDK,
- using the SDK to get the meeting ID (to map a meeting to a room automatically) and the user's
  role (host is the teacher, everyone else is a student),
- Zoom's OAuth flow and some required security headers on our server.

None of that changes the core API, so we don't need to build anything for it now. We just need to
keep the API clean and the pages thin.

## Decisions

Each decision gets a date, what we chose, and why.

| # | Date | Decision | Why |
|---|------|----------|-----|
| 1 | 2026-12-07 | Rewrite rather than extend django-consensus. | Don't want Django. |
| 2 | 2026-12-07 | Keep v2's product scope (toggle, attendance, graph, close room). | It worked; questions/upvotes added complexity without much use. |
| 3 | 2026-12-07 | Server exposes HTTP + WebSocket API; pages are static clients. | Lets a Zoom App reuse the same backend. |
| 4 | 2026-12-07 | Host with Coolify on a Hetzner VPS. | Evan's existing setup. Means: ship a Dockerfile, one long-running process (fine for WebSockets), and a persistent volume is available, so SQLite is an option. |
| 5 | 2026-12-07 | TypeScript on Bun; plain HTML/JS pages, no frontend framework or build step. | Bun has HTTP, WebSockets with pub/sub topics (a room is a topic) and SQLite built in, so few or no dependencies. One language with the browser and the Zoom SDK. Runs TS directly. Alternatives considered: Go (more stable, but a second language), Python (too close to Django), Node (needs more packages for the same thing). |
| 6 | 2026-12-07 | Storage: SQLite (`bun:sqlite`) for rooms and confusion history; who's connected and confused right now lives in memory. | Rooms survive redeploys, so links don't break mid-class. Live counts are derived from open sockets, so they can't drift; after a restart, clients reconnect and re-send their state. One file on a Coolify volume replaces Postgres + Redis. |
| 7 | 2026-12-07 | Rooms expire 1 week after creation (teacher can still close early). Links are never reused. | Covers a class session with slack; no long-lived state to manage. |
| 8 | 2026-12-07 | Name: **Confusion**. | Says what it does. |
| 9 | 2026-12-07 | Random codes for links: short student code (`/s/KXMRQP`), 10-letter secret teacher code (`/t/DWFBKWMFYT`). Room name is display-only and need not be unique. | v2's name-based slugs collided. Short student code is easy to type off a projector; 10 letters is 24^10 ≈ 63 trillion codes, so a teacher link can't be guessed within a room's one-week life. |
| 10 | 2026-12-07 | Live state (open sockets + each student's confused flag) is the source of truth, in memory. `counts` is an append-only log of totals, read only to send a teacher the graph history. | The server must hold sockets anyway to push updates. Counting open sockets can't drift. Rejected: DB as truth (stale rows after a crash, two copies of state); +1/-1 deltas (v2, drifts); memory-only history (graph lost on redeploy). Limit: single process, which is fine on one VPS. |
| 11 | 2026-12-07 | Keep django-consensus's look, but as our own ~150-line `style.css` (recreating Tacit) and a hand-drawn live SVG graph instead of Plotly. | Evan liked that style. Tacit and Plotly (4.5MB) were CDN loads for little use; now the app loads nothing external, which also suits a Zoom App's script allowlist. Gave up graph tooltips/zoom. |
| 12 | 2026-12-07 | Codes use capital letters only, without I and O, and are case-insensitive. | Easy to read off a projector and type. 24^6 is ~190M student codes. |
| 13 | 2026-12-07 | Deploy publicly at `confusion.evantey.com` (Coolify on hydra, port 3000, volume at `/data`). Once it's live, take down the old zoom-confusion deployment and DNS record; keep its repo. (Done 2026-12-11: Coolify app and DNS record deleted.) | Students join from their own devices, so it can't be tailnet-only. zoom-confusion was an earlier Zoom-only version of the same idea; its repo stays as a reference for the Zoom App. |

## API

### Pages (static files)

| Path | Page |
|------|------|
| `/` | Home: create a room |
| `/s/:code` | Student |
| `/t/:code` | Teacher |

The page reads the code from its own URL and opens a WebSocket.

### HTTP

`POST /api/rooms` with `{ "name": "Physics 101" }` returns
`{ "studentCode", "teacherCode" }`.

That's the only HTTP endpoint. Everything else goes over the WebSocket.

### WebSocket

`/ws/student/:code` and `/ws/teacher/:code` (codes are case-insensitive). If the room doesn't
exist, has expired or gets closed, the server closes the socket with code `4404` and the page says
the room has ended. On any other disconnect the page reconnects.

Student to server:
- `{ "type": "confused", "value": true | false }`: sent on each toggle, and again after any
  reconnect so the server relearns the state.

Teacher to server:
- `{ "type": "close" }`: ends the room.

Server to student:
- `{ "type": "room", "name" }`: on connect.

Server to teacher:
- `{ "type": "room", "name", "studentCode", "history": [{ "t", "present", "confused" }, ...] }`: on connect.
- `{ "type": "count", "t", "present", "confused" }`: whenever either number changes.

A refreshed student tab is a new student who isn't confused, same as v2.

### Storage

```sql
CREATE TABLE rooms (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,            -- display only, e.g. "Physics 101"
  student_code TEXT NOT NULL UNIQUE,     -- short, e.g. "KXMRQP"
  teacher_code TEXT NOT NULL UNIQUE,     -- 10-letter secret
  created_at   INTEGER NOT NULL,         -- unix ms
  expires_at   INTEGER NOT NULL,         -- created_at + 1 week
  closed_at    INTEGER                   -- set if the teacher closes early, else NULL
);

-- One row each time the present or confused count changes; this is the graph.
CREATE TABLE counts (
  room_id  INTEGER NOT NULL REFERENCES rooms(id),
  t        INTEGER NOT NULL,             -- unix ms
  present  INTEGER NOT NULL,             -- students connected at time t
  confused INTEGER NOT NULL              -- of those, how many are confused
);
```

`present` and `confused` are computed from open sockets and written to `counts` on each change.
An hourly sweep closes sockets in expired rooms and deletes expired rooms and their counts.

## Open questions

None right now.
