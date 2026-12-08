# Confusion

A live count of how many of your students are confused. Students get one anonymous "I'm confused"
button; the teacher sees how many are confused, out of how many are present, over time.

See `DESIGN.md` for the why, the API and every decision.

## Run locally

```sh
bun install   # only installs editor types
bun dev       # http://localhost:3000, restarts on changes
bun test
```

## Deploy (Coolify)

Build from the `Dockerfile`. The app listens on port 3000 and stores its SQLite database at
`/data/confusion.db`, so mount a persistent volume at `/data`.
