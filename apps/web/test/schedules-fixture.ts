// A stateful fake of the schedules API for the web tests (spec 047): GET /api/schedules,
// GET /:id/runs, POST create, PATCH, pause, resume, run, DELETE. Responses follow the contract
// shapes, so the real client parses them. Not a test file itself.
import type { ScheduleListView, ScheduleRunView, ScheduleView } from "@infra-plane/contracts";

export const NOW = new Date("2026-12-11T12:00:00.000Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const minutesAhead = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString();

export const JOB_KINDS: ScheduleListView["jobKinds"] = [
  { id: "sources.check", title: "Check sources", effect: "read" },
];

const actor = { kind: "operator", subject: "sub-example", issuer: "idp.example.internal" } as const;

export const run = (
  over: Partial<ScheduleRunView> & Pick<ScheduleRunView, "id">,
): ScheduleRunView => ({
  scheduleId: "schedule:one",
  jobKind: "sources.check",
  state: "succeeded",
  trigger: "schedule",
  scheduledFor: minutesAgo(15),
  startedAt: minutesAgo(15),
  finishedAt: minutesAgo(15),
  lateBy: 0,
  summary: "4 of 4 sources answered",
  rows: [],
  errorCode: null,
  ...over,
});

export const schedule = (
  over: Partial<ScheduleView> & Pick<ScheduleView, "id" | "title">,
): ScheduleView => ({
  jobKind: "sources.check",
  input: {},
  cadence: { kind: "every", n: 15, unit: "minutes" },
  cadenceText: "Every 15 minutes",
  enabled: true,
  nextRunAt: minutesAhead(10),
  lastRunId: null,
  lastRun: null,
  createdBy: actor,
  createdAt: minutesAgo(600),
  updatedAt: minutesAgo(600),
  version: 1,
  ...over,
});

export const RUN_OK = run({
  id: "run:ok",
  scheduleId: "schedule:one",
  startedAt: minutesAgo(5),
  finishedAt: new Date(NOW.getTime() - 5 * 60_000 + 420).toISOString(),
});
export const SCHEDULE_ONE = schedule({
  id: "schedule:one",
  title: "Check sources every 15 minutes",
  lastRunId: RUN_OK.id,
  lastRun: RUN_OK,
});
export const SCHEDULE_PAUSED = schedule({
  id: "schedule:two",
  title: "Weekly source check",
  cadence: { kind: "weekly", day: "mon", at: "06:30" },
  cadenceText: "Weekly on Monday at 06:30",
  enabled: false,
});

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

export interface FakeSchedules {
  fetch: typeof fetch;
  calls: Call[];
  schedules: ScheduleView[];
  runs: Record<string, ScheduleRunView[]>;
  /** The next write answers with this bad-input message. */
  failNext: { message: string } | null;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export function createFakeSchedules(
  initial: ScheduleView[] = [SCHEDULE_ONE, SCHEDULE_PAUSED],
  runs: Record<string, ScheduleRunView[]> = { "schedule:one": [RUN_OK] },
): FakeSchedules {
  const fake: FakeSchedules = {
    calls: [],
    schedules: [...initial],
    runs: { ...runs },
    failNext: null,
    fetch: async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = (init?.method ?? "GET").toUpperCase();
      const path = decodeURIComponent(url.pathname);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      fake.calls.push({ method, path: path + url.search, body });
      if (method !== "GET" && fake.failNext) {
        const { message } = fake.failNext;
        fake.failNext = null;
        return json({ error: { code: "bad-input", message } }, 400);
      }
      const find = (id: string) => fake.schedules.find((s) => s.id === id);
      if (method === "GET" && path === "/api/schedules") {
        return json({ schedules: fake.schedules, jobKinds: JOB_KINDS });
      }
      const m = /^\/api\/schedules\/([^/]+)(?:\/(runs|pause|resume|run))?$/.exec(path);
      if (method === "POST" && path === "/api/schedules") {
        const s = schedule({
          id: `schedule:new${fake.schedules.length}`,
          title: body.title,
          jobKind: body.jobKind,
          cadence: body.cadence,
          cadenceText: "Every 15 minutes",
        });
        fake.schedules.push(s);
        return json(s, 201);
      }
      const target = m?.[1] ? find(m[1]) : undefined;
      if (!m || !target)
        return json({ error: { code: "not-found", message: "no such schedule" } }, 404);
      const replace = (next: ScheduleView) => {
        fake.schedules = fake.schedules.map((s) => (s.id === next.id ? next : s));
        return json(next);
      };
      if (m[2] === "runs") return json({ runs: fake.runs[target.id] ?? [], nextCursor: null });
      if (m[2] === "pause") return replace({ ...target, enabled: false });
      if (m[2] === "resume") return replace({ ...target, enabled: true });
      if (m[2] === "run") {
        const started = run({
          id: "run:started",
          scheduleId: target.id,
          state: "running",
          trigger: "manual",
          finishedAt: null,
          summary: "",
        });
        fake.runs[target.id] = [started, ...(fake.runs[target.id] ?? [])];
        replace({ ...target, lastRunId: started.id, lastRun: started });
        return json(started);
      }
      if (method === "PATCH") return replace({ ...target, ...body });
      if (method === "DELETE") {
        fake.schedules = fake.schedules.filter((s) => s.id !== target.id);
        return json({ deleted: true, id: target.id });
      }
      return json({ error: { code: "not-found", message: "no route" } }, 404);
    },
  };
  return fake;
}
