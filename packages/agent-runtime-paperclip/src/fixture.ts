// A fixture Paperclip server (spec 079 D5): the REST calls the adapter makes, over node:http, with
// a scripted agent. Used by the package's contract suite and, in the demo (IP_PAPERCLIP_FIXTURE_PORT),
// by the e2e stack. Nothing here is Paperclip's code; it speaks the shapes fields.ts assumes.
//
// Progress is driven by reads, not timers: an issue starts `todo`; each read of it moves its script
// one step (start, a note, [a question when the task says "[blocked]"], finish). A blocked issue
// waits until a comment or a move back to in_progress arrives (the adapter's resume).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface FixtureComment {
  id: string;
  issueId: string;
  body: string;
  createdAt: string;
  authorAgentId: string | null;
  authorUserId: string | null;
}

export interface FixtureIssue {
  id: string;
  title: string;
  description: string;
  status: string;
  assigneeAgentId: string | null;
  projectId: string | null;
  kvLabels: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

export interface PaperclipFixtureOptions {
  /** The bearer key the server accepts. Default `fixture-key`. */
  readonly apiKey?: string;
  /** The company id the server knows. Default `company-example`. */
  readonly company?: string;
  readonly now?: () => Date;
}

export interface PaperclipFixture {
  readonly apiKey: string;
  readonly company: string;
  readonly issues: Map<string, FixtureIssue>;
  readonly comments: FixtureComment[];
  /** Every request seen, as `METHOD path`. */
  readonly requests: string[];
  listen(port?: number, host?: string): Promise<{ url: string; port: number }>;
  close(): Promise<void>;
}

type Action = "start" | "note" | "block" | "finish";

const BLOCK_MARK = "[blocked]";

export const createPaperclipFixture = (opts: PaperclipFixtureOptions = {}): PaperclipFixture => {
  const apiKey = opts.apiKey ?? "fixture-key";
  const company = opts.company ?? "company-example";
  const now = opts.now ?? (() => new Date());
  const issues = new Map<string, FixtureIssue>();
  const comments: FixtureComment[] = [];
  const requests: string[] = [];
  const scripts = new Map<string, Action[]>();
  const agentComment = (issue: FixtureIssue, body: string): void => {
    comments.push({
      id: `comment-${comments.length + 1}`,
      issueId: issue.id,
      body,
      createdAt: now().toISOString(),
      authorAgentId: issue.assigneeAgentId ?? "agent-example",
      authorUserId: null,
    });
  };
  const touch = (issue: FixtureIssue): void => {
    issue.updatedAt = now().toISOString();
  };

  const contextOf = (issue: FixtureIssue): string => {
    const m = /```infra-plane-context\n(.*)\n```/s.exec(issue.description);
    try {
      const ids = (JSON.parse(m?.[1] ?? "{}") as { contextIds?: string[] }).contextIds ?? [];
      return ids.length > 0 ? ids.join(", ") : "the subject";
    } catch {
      return "the subject";
    }
  };

  /** One read of an issue moves its script one step. */
  const advance = (issue: FixtureIssue): void => {
    const script = scripts.get(issue.id) ?? [];
    if (!["backlog", "todo", "in_progress"].includes(issue.status)) return;
    const next = script.shift();
    if (!next) return;
    if (next === "start") {
      issue.status = "in_progress";
      issue.startedAt = now().toISOString();
      agentComment(issue, `Reading the state of ${contextOf(issue)} through MCP.`);
    } else if (next === "note") {
      agentComment(issue, "Snapshots and backups are recent and healthy.");
    } else if (next === "block") {
      issue.status = "blocked";
      agentComment(issue, "Which snapshot should I compare against? Reply and I will carry on.");
    } else {
      agentComment(issue, `Checked ${contextOf(issue)}: nothing needs a change.`);
      issue.status = "done";
      issue.completedAt = now().toISOString();
    }
    touch(issue);
  };

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const readBody = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    try {
      const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  const unblock = (issue: FixtureIssue): void => {
    if (issue.status === "blocked" || issue.status === "in_review") issue.status = "in_progress";
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://fixture.invalid");
    const method = req.method ?? "GET";
    requests.push(`${method} ${url.pathname}`);
    if (req.headers.authorization !== `Bearer ${apiKey}`) {
      return send(res, 401, { error: "Unauthenticated" });
    }
    const path = url.pathname;

    let m = /^\/api\/companies\/([^/]+)$/.exec(path);
    if (m && method === "GET") {
      return m[1] === company
        ? send(res, 200, { id: company, name: "Example Company", status: "active" })
        : send(res, 404, { error: "Company not found" });
    }

    m = /^\/api\/companies\/([^/]+)\/issues$/.exec(path);
    if (m) {
      if (m[1] !== company) return send(res, 404, { error: "Company not found" });
      if (method === "GET") {
        const label = url.searchParams.get("kvLabel");
        const [k, v] = label ? label.split("=", 2) : [null, null];
        const list = [...issues.values()].filter((i) => k === null || i.kvLabels[k] === v);
        return send(res, 200, list);
      }
      if (method === "POST") {
        const b = await readBody(req);
        const id = `issue-${issues.size + 1}`;
        const stamp = now().toISOString();
        const description = typeof b.description === "string" ? b.description : "";
        const issue: FixtureIssue = {
          id,
          title: typeof b.title === "string" ? b.title : "",
          description,
          status: typeof b.status === "string" ? b.status : "backlog",
          assigneeAgentId: typeof b.assigneeAgentId === "string" ? b.assigneeAgentId : null,
          projectId: typeof b.projectId === "string" ? b.projectId : null,
          kvLabels: (b.kvLabels as Record<string, string> | undefined) ?? {},
          createdAt: stamp,
          updatedAt: stamp,
          startedAt: null,
          completedAt: null,
          cancelledAt: null,
        };
        issues.set(id, issue);
        const blocks = `${issue.title}\n${description}`.includes(BLOCK_MARK);
        scripts.set(
          id,
          blocks ? ["start", "note", "block", "finish"] : ["start", "note", "finish"],
        );
        return send(res, 201, issue);
      }
    }

    m = /^\/api\/issues\/([^/]+)(\/comments)?$/.exec(path);
    const issue = m?.[1] ? issues.get(m[1]) : undefined;
    if (!m || !issue) return send(res, 404, { error: "Issue not found" });
    if (m[2]) {
      if (method === "GET") {
        return send(
          res,
          200,
          comments.filter((c) => c.issueId === issue.id),
        );
      }
      if (method === "POST") {
        const b = await readBody(req);
        comments.push({
          id: `comment-${comments.length + 1}`,
          issueId: issue.id,
          body: String(b.body ?? ""),
          createdAt: now().toISOString(),
          authorAgentId: null,
          authorUserId: "user-example",
        });
        unblock(issue);
        touch(issue);
        return send(res, 201, comments.at(-1));
      }
    } else {
      if (method === "GET") {
        advance(issue);
        return send(res, 200, issue);
      }
      if (method === "PATCH") {
        const b = await readBody(req);
        const to = typeof b.status === "string" ? b.status : null;
        if (to !== null) {
          if (["done", "cancelled"].includes(issue.status)) {
            return send(res, 422, { error: "Invalid state transition" });
          }
          issue.status = to;
          if (to === "cancelled") issue.cancelledAt = now().toISOString();
        }
        if (typeof b.comment === "string") {
          comments.push({
            id: `comment-${comments.length + 1}`,
            issueId: issue.id,
            body: b.comment,
            createdAt: now().toISOString(),
            authorAgentId: null,
            authorUserId: "user-example",
          });
        }
        touch(issue);
        return send(res, 200, { ...issue, changes: {}, comment: null });
      }
    }
    return send(res, 405, { error: "Method not allowed" });
  };

  let server: Server | null = null;
  return {
    apiKey,
    company,
    issues,
    comments,
    requests,
    async listen(port = 0, host = "127.0.0.1") {
      server = createServer((req, res) => {
        handle(req, res).catch(() => send(res, 500, { error: "fixture error" }));
      });
      const s = server;
      await new Promise<void>((resolve, reject) => {
        s.once("error", reject);
        s.listen(port, host, resolve);
      });
      const addr = s.address();
      const actual = typeof addr === "object" && addr ? addr.port : port;
      return { url: `http://${host}:${actual}`, port: actual };
    },
    async close() {
      const s = server;
      server = null;
      if (!s) return;
      s.closeAllConnections();
      await new Promise<void>((resolve) => s.close(() => resolve()));
    },
  };
};
