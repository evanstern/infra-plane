// The registry image-updates adapter (ADR-0063, spec 075 FR-003, R2): for each image a declared unit
// uses, lists the tags its OCI registry offers (`/v2/<name>/tags/list`, with the bearer-token
// challenge and paging), picks the highest tag of the same family above the declared one, and
// reports it as a finding. It never opens anything and holds no state between reads. A request
// budget and a per-read tag cache keep it polite; an image that cannot be checked is named with a
// reason and the read continues. Credentials arrive already resolved, are sent only to the
// registry and its token realm, and are never put in a message.
import {
  type DesiredStatePort,
  globMatches,
  type ImageNotChecked,
  ImageRateLimitedError,
  type ImageSourceDescription,
  type ImageSourceResult,
  type ImageUpdateSourcePort,
  type ImageUse,
  isLiteralImage,
  PortError,
  pickCandidate,
  type SourceFinding,
  splitImageRef,
} from "@infra-plane/core";

export interface RegistryCredentials {
  /** The registry host as written in images (`registry.example.internal`, `ghcr.io`, `docker.io`). */
  readonly host: string;
  readonly username?: string;
  readonly password?: string;
}

export interface RegistrySourceOptions {
  readonly id: string;
  readonly desiredState: DesiredStatePort;
  readonly registries?: readonly RegistryCredentials[];
  /** Most requests per read (tag pages and token calls). Default 60. */
  readonly budget?: number;
  /** Pre-release tags are candidates. Default false. */
  readonly prerelease?: boolean;
  /** Release-note URL templates by image glob; `{image}`, `{name}`, `{current}`, `{candidate}`. */
  readonly releaseNotes?: readonly { readonly image: string; readonly url: string }[];
  /** Replaces the global `fetch`, for tests. */
  readonly fetch?: typeof fetch;
  /** Talk plain http to the registry (a local test registry); never set from configuration. */
  readonly plainHttp?: boolean;
}

const DOCKER_HUB = "registry-1.docker.io";
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

class Budget extends Error {}

/** The registry host and repository path of an image; Docker Hub when no host is written. */
export const registryOf = (image: string): { host: string; name: string } => {
  const slash = image.indexOf("/");
  const first = slash < 0 ? "" : image.slice(0, slash);
  if (first === "docker.io" || first === "index.docker.io") {
    const rest = image.slice(slash + 1);
    return { host: DOCKER_HUB, name: rest.includes("/") ? rest : `library/${rest}` };
  }
  if (slash >= 0 && (first.includes(".") || first.includes(":") || first === "localhost")) {
    return { host: first, name: image.slice(slash + 1) };
  }
  return { host: DOCKER_HUB, name: slash < 0 ? `library/${image}` : image };
};

const challengeOf = (
  header: string | null,
): { realm: string; service?: string; scope?: string } | null => {
  if (!header || !/^bearer\s/i.test(header)) return null;
  const attr = (k: string): string | undefined =>
    new RegExp(`${k}="([^"]*)"`, "i").exec(header)?.[1];
  const realm = attr("realm");
  if (!realm) return null;
  const service = attr("service");
  const scope = attr("scope");
  return { realm, ...(service ? { service } : {}), ...(scope ? { scope } : {}) };
};

const nextLink = (header: string | null): string | null =>
  header ? (/<([^>]+)>\s*;\s*rel="?next"?/i.exec(header)?.[1] ?? null) : null;

export const createRegistrySource = (opts: RegistrySourceOptions): ImageUpdateSourcePort => {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const creds = new Map<string, RegistryCredentials>();
  for (const r of opts.registries ?? []) {
    creds.set(r.host, r);
    if (r.host === "docker.io" || r.host === "index.docker.io") creds.set(DOCKER_HUB, r);
  }
  const scheme = opts.plainHttp ? "http" : "https";

  return {
    describe(): ImageSourceDescription {
      return { id: opts.id, adapter: "registry", proposes: false };
    },

    async listFindings(deadline: Date): Promise<ImageSourceResult> {
      if (deadline.getTime() <= Date.now())
        throw new PortError("Unreachable", "the deadline had passed");
      let requests = 0;
      const budget = opts.budget ?? 60;
      const tokens = new Map<string, string>();
      const limited = new Set<string>();

      const request = async (url: string, headers: Record<string, string>): Promise<Response> => {
        if (requests >= budget) throw new Budget("budget");
        requests++;
        const left = deadline.getTime() - Date.now();
        if (left <= 0) throw new PortError("Unreachable", "the deadline passed during the read");
        return doFetch(url, { headers, signal: AbortSignal.timeout(left), redirect: "follow" });
      };

      /** One page, answering the bearer challenge once. */
      const page = async (host: string, url: string): Promise<Response> => {
        const cached = tokens.get(host);
        const base: Record<string, string> = { accept: "application/json" };
        const first = await request(
          url,
          cached ? { ...base, authorization: `Bearer ${cached}` } : base,
        );
        if (first.status !== 401) return first;
        const ch = challengeOf(first.headers.get("www-authenticate"));
        if (!ch) return first;
        const q = new URLSearchParams();
        if (ch.service) q.set("service", ch.service);
        if (ch.scope) q.set("scope", ch.scope);
        const c = creds.get(host);
        const auth: Record<string, string> =
          c?.username && c.password
            ? {
                authorization: `Basic ${Buffer.from(`${c.username}:${c.password}`).toString("base64")}`,
              }
            : {};
        const sep = ch.realm.includes("?") ? "&" : "?";
        const tr = await request(`${ch.realm}${q.size > 0 ? sep + q.toString() : ""}`, {
          ...base,
          ...auth,
        });
        if (!tr.ok) return tr.status === 401 || tr.status === 403 ? first : tr;
        const body = (await tr.json().catch(() => null)) as {
          token?: string;
          access_token?: string;
        } | null;
        const token = body?.token ?? body?.access_token;
        if (!token) return first;
        tokens.set(host, token);
        return request(url, { ...base, authorization: `Bearer ${token}` });
      };

      type Tags =
        | { ok: true; tags: string[] }
        | { ok: false; reason: string; unreachable?: boolean };
      const cache = new Map<string, Tags>();
      const tagsOf = async (image: string): Promise<Tags> => {
        const hit = cache.get(image);
        if (hit) return hit;
        const { host, name } = registryOf(image);
        const result = await (async (): Promise<Tags> => {
          if (limited.has(host)) return { ok: false, reason: "rate-limited" };
          const tags: string[] = [];
          let url: string | null = `${scheme}://${host}/v2/${name}/tags/list?n=${PAGE_SIZE}`;
          try {
            for (let i = 0; i < MAX_PAGES && url; i++) {
              const res = await page(host, url);
              if (res.status === 429) {
                limited.add(host);
                return { ok: false, reason: "rate-limited" };
              }
              if (res.status === 401 || res.status === 403)
                return { ok: false, reason: "not authorised" };
              if (res.status === 404) return { ok: false, reason: "not found" };
              if (!res.ok) return { ok: false, reason: `registry answered ${res.status}` };
              const body = (await res.json().catch(() => null)) as { tags?: unknown } | null;
              if (!body || !Array.isArray(body.tags)) {
                if (body && body.tags === null) break;
                return { ok: false, reason: "tag list not understood" };
              }
              tags.push(...body.tags.filter((t): t is string => typeof t === "string"));
              const next = nextLink(res.headers.get("link"));
              url = next ? new URL(next, `${scheme}://${host}`).toString() : null;
            }
            return { ok: true, tags };
          } catch (e) {
            if (e instanceof Budget) return { ok: false, reason: "request budget used" };
            if (e instanceof PortError) throw e;
            return { ok: false, reason: "unreachable", unreachable: true };
          }
        })();
        cache.set(image, result);
        return result;
      };

      const list = await opts.desiredState.list();
      const notChecked: ImageNotChecked[] = [];
      let notComparable = 0;
      // Distinct (image, current tag) pairs with the lines that use them.
      const pairs = new Map<string, { image: string; current: string; uses: ImageUse[] }>();
      for (const s of list.stacks) {
        for (const u of s.units) {
          if (u.image === null) continue;
          if (!isLiteralImage(u.image)) {
            notChecked.push({ image: u.image, reason: "written with a variable" });
            continue;
          }
          const ref = splitImageRef(u.image);
          if (ref.tag === null) {
            notComparable++;
            continue;
          }
          const key = `${ref.image}\n${ref.tag}`;
          const entry = pairs.get(key) ?? { image: ref.image, current: ref.tag, uses: [] };
          entry.uses.push({
            host: s.host,
            stack: s.stack,
            unit: u.name,
            file: u.file,
            line: u.line,
          });
          pairs.set(key, entry);
        }
      }

      const found = new Map<string, SourceFinding>();
      let checked = 0;
      let unreachable = 0;
      for (const p of [...pairs.values()].sort((a, b) =>
        (a.image + a.current).localeCompare(b.image + b.current),
      )) {
        const t = await tagsOf(p.image);
        if (!t.ok) {
          if (!notChecked.some((n) => n.image === p.image))
            notChecked.push({ image: p.image, reason: t.reason });
          if (t.unreachable) unreachable++;
          continue;
        }
        checked++;
        const pick = pickCandidate(p.current, t.tags, { prerelease: opts.prerelease ?? false });
        if (!pick.comparable) {
          notComparable++;
          continue;
        }
        if (pick.candidate === null || pick.updateType === null) continue;
        const key = `${p.image}@${pick.candidate}`;
        const prior = found.get(key);
        if (prior) {
          found.set(key, { ...prior, uses: [...prior.uses, ...p.uses] });
          continue;
        }
        const template = opts.releaseNotes?.find((r) => globMatches(r.image, p.image));
        const url = template
          ? template.url
              .replaceAll("{image}", p.image)
              .replaceAll("{name}", p.image.split("/").pop() ?? p.image)
              .replaceAll("{current}", p.current)
              .replaceAll("{candidate}", pick.candidate)
          : null;
        found.set(key, {
          image: p.image,
          current: p.current,
          candidate: pick.candidate,
          updateType: pick.updateType,
          uses: p.uses,
          notes: { text: null, url },
          proposal: null,
        });
      }
      if (checked === 0 && unreachable > 0) {
        throw new PortError("Unreachable", "no registry could be reached");
      }
      if (
        checked === 0 &&
        notChecked.length > 0 &&
        notChecked.every((n) => n.reason === "rate-limited")
      ) {
        throw new ImageRateLimitedError("every registry is rate-limited");
      }
      return { findings: [...found.values()], notChecked, notComparable };
    },
  };
};
