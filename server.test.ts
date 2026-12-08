import { afterAll, expect, test } from "bun:test";

process.env.PORT = "0";
process.env.DB_PATH = ":memory:";
const { server } = await import("./server.ts");
afterAll(() => server.stop(true));

const base = `http://localhost:${server.port}`;

async function createRoom(name = "Physics"): Promise<any> {
  const res = await fetch(`${base}/api/rooms`, { method: "POST", body: JSON.stringify({ name }) });
  return res.json();
}

// A WebSocket whose messages you can await one at a time.
function open(path: string) {
  const ws = new WebSocket(`ws://localhost:${server.port}${path}`);
  const queue: any[] = [];
  const waiters: ((m: any) => void)[] = [];
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    const waiter = waiters.shift();
    waiter ? waiter(msg) : queue.push(msg);
  };
  const closed = new Promise<number>((resolve) => (ws.onclose = (e) => resolve(e.code)));
  return {
    ws,
    closed,
    next: () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r))),
    send: (msg: object) => ws.send(JSON.stringify(msg)),
    ready: new Promise((r) => (ws.onopen = r)),
  };
}

test("rejects an empty room name", async () => {
  const res = await fetch(`${base}/api/rooms`, { method: "POST", body: JSON.stringify({ name: "  " }) });
  expect(res.status).toBe(400);
});

test("teacher sees students join, get confused, and leave", async () => {
  const room = await createRoom();
  expect(room.studentCode).toHaveLength(6);
  expect(room.teacherCode).toHaveLength(10);
  expect(room.studentCode).toMatch(/^[A-HJ-NP-Z]+$/);

  const teacher = open(`/ws/teacher/${room.teacherCode}`);
  expect(await teacher.next()).toMatchObject({ type: "room", name: "Physics", studentCode: room.studentCode, history: [] });

  const student = open(`/ws/student/${room.studentCode}`);
  expect(await student.next()).toEqual({ type: "room", name: "Physics" });
  expect(await teacher.next()).toMatchObject({ type: "count", present: 1, confused: 0 });

  student.send({ type: "confused", value: true });
  expect(await teacher.next()).toMatchObject({ type: "count", present: 1, confused: 1 });

  student.send({ type: "confused", value: true }); // no change, no update
  student.ws.close();
  expect(await teacher.next()).toMatchObject({ type: "count", present: 0, confused: 0 });

  // A teacher who reconnects gets the full history.
  const teacher2 = open(`/ws/teacher/${room.teacherCode}`);
  const { history } = await teacher2.next();
  expect(history.map((c: any) => [c.present, c.confused])).toEqual([[1, 0], [1, 1], [0, 0]]);

  teacher.ws.close();
  teacher2.ws.close();
});

test("closing a room ends it for everyone", async () => {
  const room = await createRoom();
  const teacher = open(`/ws/teacher/${room.teacherCode}`);
  await teacher.next();
  const student = open(`/ws/student/${room.studentCode}`);
  await student.next();
  await teacher.next();

  teacher.send({ type: "close" });
  expect(await student.closed).toBe(4404);
  expect(await teacher.closed).toBe(4404);

  // The links are dead now.
  expect(await open(`/ws/student/${room.studentCode}`).closed).toBe(4404);
});

test("unknown codes are rejected, and student codes don't work as teacher codes", async () => {
  const room = await createRoom();
  expect(await open("/ws/student/nope").closed).toBe(4404);
  expect(await open(`/ws/teacher/${room.studentCode}`).closed).toBe(4404);
});

test("codes are case-insensitive", async () => {
  const room = await createRoom();
  const student = open(`/ws/student/${room.studentCode.toLowerCase()}`);
  expect(await student.next()).toEqual({ type: "room", name: "Physics" });
  student.ws.close();
});

test("pages are served", async () => {
  for (const path of ["/", "/s/abc", "/t/abc", "/app.js", "/style.css"]) {
    expect((await fetch(base + path)).status).toBe(200);
  }
  expect((await fetch(base + "/nope")).status).toBe(404);
});
