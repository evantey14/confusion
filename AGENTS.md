# Agent notes

Read `DESIGN.md` first. It explains what we're building and records every decision.

## How to work here

- **Minimal, simple code.** Fewest files, fewest dependencies, fewest abstractions that do the job.
  No framework or library unless it clearly removes more code than it adds. Prefer the platform
  (standard library, plain HTML/CSS/JS) over packages.
- **Minimal UI.** Plain HTML, classless or near-classless CSS. No component framework or build step
  for the frontend unless we decide otherwise in `DESIGN.md`.
- **The server is an API.** Pages are static and talk to the server over HTTP JSON and WebSockets.
  Don't render data into HTML on the server; a future Zoom App needs to use the same API.
- **Record decisions.** When we make a meaningful choice (stack, storage, protocol, scope), add a row
  to the Decisions table in `DESIGN.md` with the date and the reason. Update open questions as
  they're resolved.
- **Ask before widening scope.** v1 scope is listed in `DESIGN.md`. Check with Evan before adding
  features outside it.

## Prior versions, for reference

- https://github.com/evantey14/consensus (Express + Socket.IO + Mongo)
- https://github.com/evantey14/django-consensus (Django + Channels). v1 scope matches this one.
