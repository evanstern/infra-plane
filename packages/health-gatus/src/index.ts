// Gatus check source (ADR-0027, spec 045 R3): reads Gatus's status API and maps it to the neutral
// check port. Read-only: only GET /api/v1/endpoints/statuses. Every failure leaves as a PortError;
// the bearer token never appears in a message. Field names are recorded in
// specs/045-unified-health/deviations.md as assumptions to verify against a live Gatus.
import {
  type CheckResult,
  type CheckSourceCapabilities,
  type CheckSourcePort,
  MAX_CHECK_RESULTS,
  PortError,
  type SourceCheck,
  type SourceCheckKind,
} from "@infra-plane/core";

export interface GatusOptions {
  /** The source name from configuration. */
  readonly name: string;
  /** Origin of Gatus, for example "http://gatus.example.internal:8080". */
  readonly baseUrl: string;
  /** Sent as `Authorization: Bearer <token>` when set. */
  readonly token?: string;
  /** Endpoints per page. Default 100. */
  readonly pageSize?: number;
}

const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGES = 50;
const ROUTE = "/api/v1/endpoints/statuses";

interface GatusConditionResult {
  condition?: unknown;
  success?: unknown;
}
interface GatusResult {
  success?: unknown;
  timestamp?: unknown;
  duration?: unknown;
  errors?: unknown;
  conditionResults?: unknown;
}
interface GatusEndpoint {
  key?: unknown;
  group?: unknown;
  name?: unknown;
  results?: unknown;
}

const kindOf = (conditions: readonly string[]): SourceCheckKind => {
  const first = conditions.find((c) => /^\[[A-Z_]+\]/.test(c)) ?? "";
  if (first.startsWith("[STATUS]")) return "http";
  if (first.startsWith("[CONNECTED]")) return "tcp";
  if (first.startsWith("[DNS_RCODE]")) return "dns";
  return "other";
};

/** Median gap between consecutive results, in whole seconds; null under three results. */
const estimateInterval = (times: readonly number[]): number | null => {
  if (times.length < 3) return null;
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push(((times[i - 1] ?? 0) - (times[i] ?? 0)) / 1000);
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median =
    gaps.length % 2 === 1 ? (gaps[mid] ?? 0) : ((gaps[mid - 1] ?? 0) + (gaps[mid] ?? 0)) / 2;
  const rounded = Math.round(median);
  return rounded > 0 ? rounded : null;
};

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

const mapEndpoint = (e: GatusEndpoint): SourceCheck | null => {
  const key = text(e.key);
  const name = text(e.name);
  if (key === null || name === null || !Array.isArray(e.results)) return null;
  const parsed: { result: CheckResult; conditions: string[] }[] = [];
  for (const raw of e.results as GatusResult[]) {
    const ts = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) : Number.NaN;
    if (Number.isNaN(ts) || typeof raw.success !== "boolean") continue;
    const conds = Array.isArray(raw.conditionResults)
      ? (raw.conditionResults as GatusConditionResult[]).flatMap((c) =>
          typeof c.condition === "string" ? [{ text: c.condition, ok: c.success === true }] : [],
        )
      : [];
    const errors = Array.isArray(raw.errors)
      ? (raw.errors as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    parsed.push({
      result: {
        at: new Date(ts),
        success: raw.success,
        durationMs:
          typeof raw.duration === "number" && raw.duration >= 0
            ? Math.round(raw.duration / 1e6)
            : null,
        failedConditions: conds.filter((c) => !c.ok).map((c) => c.text),
        error: errors.length > 0 ? errors.join("; ").slice(0, 300) : null,
      },
      conditions: conds.map((c) => c.text),
    });
  }
  parsed.sort((a, b) => b.result.at.getTime() - a.result.at.getTime());
  const group = text(e.group);
  const newest = parsed[0];
  return {
    id: key,
    group: group === null || group === "" ? null : group,
    name,
    kind: kindOf(newest?.conditions ?? []),
    intervalSec: estimateInterval(parsed.map((p) => p.result.at.getTime())),
    results: parsed.slice(0, MAX_CHECK_RESULTS).map((p) => p.result),
  };
};

export const createGatusCheckSource = (opts: GatusOptions): CheckSourcePort => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  const caps: CheckSourceCapabilities = { conditions: true, interval: true, history: true };

  const getPage = async (page: number, deadline: Date): Promise<GatusEndpoint[]> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
    const url = new URL(`${prefix}${ROUTE}`, base.origin);
    url.searchParams.set("page", String(page));
    url.searchParams.set("pageSize", String(pageSize));
    const headers: Record<string, string> = { Accept: "application/json" };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    let res: Response;
    try {
      res = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(remaining) });
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new PortError(
        "Unreachable",
        `${opts.name} unreachable: ${timedOut ? "timed out" : "connection failed"}`,
      );
    }
    if (res.status === 401 || res.status === 403)
      throw new PortError("Forbidden", `${opts.name} refused the credential`);
    if (res.status >= 500)
      throw new PortError("Unreachable", `${opts.name} answered ${res.status}`);
    if (res.status < 200 || res.status >= 300)
      throw new PortError("Invalid", `${opts.name} answered ${res.status} for the status API`);
    let body: unknown;
    try {
      body = await res.json();
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new PortError(
        timedOut ? "Unreachable" : "Invalid",
        `${opts.name} returned an unreadable response`,
      );
    }
    if (!Array.isArray(body))
      throw new PortError("Invalid", `${opts.name} returned an unexpected response shape`);
    return body as GatusEndpoint[];
  };

  return {
    name: opts.name,
    kind: "gatus",
    capabilities: () => ({ ...caps }),
    async listChecks(deadline) {
      const out: SourceCheck[] = [];
      const seen = new Set<string>();
      for (let page = 1; page <= MAX_PAGES; page++) {
        const items = await getPage(page, deadline);
        let fresh = 0;
        for (const item of items) {
          const c = mapEndpoint(item);
          if (!c || seen.has(c.id)) continue;
          seen.add(c.id);
          out.push(c);
          fresh++;
        }
        // A short page ends the walk; so does a page with nothing new (a server that ignores `page`).
        if (items.length < pageSize || fresh === 0) break;
      }
      return out;
    },
  };
};
