import { Database } from "bun:sqlite";
import type { ServerWebSocket } from "bun";

const WEEK = 7 * 24 * 60 * 60 * 1000;

type Room = { id: number; name: string; student_code: string };
type Socket = ServerWebSocket<{ room: Room | null; role: "student" | "teacher"; confused: boolean }>;

// --- Storage -----------------------------------------------------------------

const db = new Database(process.env.DB_PATH ?? "confusion.db", { create: true });
db.run(`CREATE TABLE IF NOT EXISTS rooms (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  student_code TEXT NOT NULL UNIQUE,
  teacher_code TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  closed_at    INTEGER
)`);
db.run(`CREATE TABLE IF NOT EXISTS counts (
  room_id  INTEGER NOT NULL REFERENCES rooms(id),
  t        INTEGER NOT NULL,
  present  INTEGER NOT NULL,
  confused INTEGER NOT NULL
)`);
db.run("CREATE INDEX IF NOT EXISTS counts_room_t ON counts(room_id, t)");

// Capital letters only, minus I and O (easy to misread as 1 and 0). Codes are case-insensitive.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
function randomCode(length: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

function createRoom(name: string) {
  const now = Date.now();
  while (true) {
    const studentCode = randomCode(6);
    const teacherCode = randomCode(10);
    try {
      db.query(
        "INSERT INTO rooms (name, student_code, teacher_code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      ).run(name, studentCode, teacherCode, now, now + WEEK);
      return { studentCode, teacherCode };
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e; // retry on a code collision
    }
  }
}

function findOpenRoom(role: "student" | "teacher", code: string): Room | null {
  const column = role === "student" ? "student_code" : "teacher_code";
  return db
    .query(`SELECT id, name, student_code FROM rooms WHERE ${column} = ? AND closed_at IS NULL AND expires_at > ?`)
    .get(code.toUpperCase(), Date.now()) as Room | null;
}

// --- Live state --------------------------------------------------------------

// Every open socket, by room. This is the source of truth for the counts.
const live = new Map<number, Set<Socket>>();

function recordCount(room: Room) {
  const sockets = [...(live.get(room.id) ?? [])];
  const students = sockets.filter((ws) => ws.data.role === "student");
  const count = { t: Date.now(), present: students.length, confused: students.filter((ws) => ws.data.confused).length };
  db.query("INSERT INTO counts (room_id, t, present, confused) VALUES (?, ?, ?, ?)").run(
    room.id, count.t, count.present, count.confused,
  );
  for (const ws of sockets) if (ws.data.role === "teacher") ws.send(JSON.stringify({ type: "count", ...count }));
}

function endRoom(roomId: number) {
  db.query("UPDATE rooms SET closed_at = ? WHERE id = ? AND closed_at IS NULL").run(Date.now(), roomId);
  const sockets = live.get(roomId) ?? [];
  live.delete(roomId);
  for (const ws of sockets) ws.close(4404, "Room ended");
}

// Close sockets in expired rooms, and delete expired rooms' data.
function sweep() {
  const now = Date.now();
  const expired = db.query("SELECT id FROM rooms WHERE expires_at <= ?").all(now) as { id: number }[];
  for (const { id } of expired) endRoom(id);
  db.query("DELETE FROM counts WHERE room_id IN (SELECT id FROM rooms WHERE expires_at <= ?)").run(now);
  db.query("DELETE FROM rooms WHERE expires_at <= ?").run(now);
}
sweep();
setInterval(sweep, 60 * 60 * 1000);

// --- Server ------------------------------------------------------------------

const page = (file: string) => () => new Response(Bun.file(`${import.meta.dir}/public/${file}`));

export const server = Bun.serve({
  hostname: "0.0.0.0",
  port: process.env.PORT ?? 3000,
  routes: {
    "/": page("index.html"),
    "/s/:code": page("student.html"),
    "/t/:code": page("teacher.html"),
    "/app.js": page("app.js"),
    "/style.css": page("style.css"),

    "/api/rooms": {
      POST: async (req) => {
        const body: any = await req.json().catch(() => ({}));
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 100) return Response.json({ error: "Name must be 1-100 characters." }, { status: 400 });
        return Response.json(createRoom(name));
      },
    },

    "/ws/:role/:code": (req, server) => {
      const role = req.params.role;
      if (role !== "student" && role !== "teacher") return new Response("Not found", { status: 404 });
      const room = findOpenRoom(role, req.params.code);
      if (server.upgrade(req, { data: { room, role, confused: false } })) return;
      return new Response("Expected a WebSocket", { status: 400 });
    },
  },

  fetch: () => new Response("Not found", { status: 404 }),

  websocket: {
    open(ws: Socket) {
      const { room, role } = ws.data;
      if (!room) return ws.close(4404, "Room not found"); // the page shows "This room has ended."

      if (!live.has(room.id)) live.set(room.id, new Set());
      live.get(room.id)!.add(ws);

      if (role === "teacher") {
        const history = db.query("SELECT t, present, confused FROM counts WHERE room_id = ? ORDER BY t").all(room.id);
        ws.send(JSON.stringify({ type: "room", name: room.name, studentCode: room.student_code, history }));
      } else {
        ws.send(JSON.stringify({ type: "room", name: room.name }));
        recordCount(room);
      }
    },

    message(ws: Socket, raw) {
      const { room, role } = ws.data;
      if (!room) return;
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (role === "student" && msg.type === "confused" && typeof msg.value === "boolean" && msg.value !== ws.data.confused) {
        ws.data.confused = msg.value;
        recordCount(room);
      }
      if (role === "teacher" && msg.type === "close") endRoom(room.id);
    },

    close(ws: Socket) {
      const { room, role } = ws.data;
      const sockets = room && live.get(room.id);
      if (!sockets) return; // room never existed, or already ended
      sockets.delete(ws);
      if (sockets.size === 0) live.delete(room.id);
      if (role === "student") recordCount(room);
    },
  },
});

console.log(`Listening on http://localhost:${server.port}`);
