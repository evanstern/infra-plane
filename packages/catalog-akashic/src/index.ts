// Akashic service-catalog adapter (ADR-0028, spec 046 research R2). One curated knowledge entry per
// service: category `notes`, tags `infra-plane-catalog` and `infra-plane-service:<name>`, title
// `Service: <name>`, scope `global`. The body is the purpose as a human paragraph followed by one
// fenced `infra-plane-service` block holding the entry as JSON (valid YAML; see deviations D1). Only
// the block is read back. It speaks Akashic's MCP knowledge tools through the shared client of
// `source-akashic`.
//
// Concurrency is check-then-write, not atomic: `put` re-reads the entry, refuses with Conflict when
// the stored version is not the expected one, then writes version + 1. Two writers inside that gap
// can both succeed (ADR-0028 decision 4).
import {
  type CatalogEntry,
  type CatalogEntryInput,
  type CatalogList,
  PortError,
  parseCatalogRecord,
  type ServiceCatalogPort,
  toCatalogRecord,
  validateCatalogInput,
} from "@infra-plane/core";
import {
  type AkashicClient,
  type AkashicClientOptions,
  createAkashicClient,
  ToolFailure,
} from "@infra-plane/source-akashic";

export const CATALOG_TAG = "infra-plane-catalog";
export const serviceTag = (name: string): string => `infra-plane-service:${name}`;
export const entryTitle = (name: string): string => `Service: ${name}`;

/** Akashic's kind for a Compose service resource (internal/parser/compose/compose.go). */
export const COMPOSE_SERVICE_KIND = "compose_service";

const FENCE = "```infra-plane-service";
const CLOSE = "```";
const RESOURCE_LIMIT = 1000;
const READ_PARALLEL = 8;

export interface AkashicCatalogOptions extends AkashicClientOptions {
  /** The source name from configuration. Default "akashic". */
  readonly name?: string;
  /** Share an existing connection instead of opening one from `url`/`token`/`transport`. */
  readonly client?: AkashicClient;
  /** Refuse writes (`capabilities().write` is false). */
  readonly readOnly?: boolean;
}

/** The entry body Akashic stores: the purpose, then the block. */
export const renderEntryBody = (entry: CatalogEntry): string => {
  const record = { ...toCatalogRecord(entry), sourceId: null };
  const paragraph = entry.purpose.trim();
  return `${paragraph === "" ? "" : `${paragraph}\n\n`}${FENCE}\n${JSON.stringify(record, null, 2)}\n${CLOSE}\n`;
};

const blockBounds = (lines: string[]): { open: number; close: number } | null => {
  let open = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]?.trimEnd() === FENCE) {
      open = i;
      break;
    }
  }
  if (open < 0) return null;
  for (let i = open + 1; i < lines.length; i++) {
    if (lines[i]?.trimEnd() === CLOSE) return { open, close: i };
  }
  return null;
};

/**
 * The body for an update: the existing body with only the purpose paragraph and the last block
 * replaced. Operator text before or after the block is kept (deviation D8). The purpose paragraph
 * is the old purpose when the body starts with it; otherwise the new purpose is put first and the
 * rest is left alone. A body without a closed block is rendered afresh.
 */
export const mergeEntryBody = (
  existing: string,
  entry: CatalogEntry,
  oldPurpose: string,
): string => {
  const lines = existing.split("\n");
  const bounds = blockBounds(lines);
  if (!bounds) return renderEntryBody(entry);
  const record = { ...toCatalogRecord(entry), sourceId: null };
  const block = [FENCE, ...JSON.stringify(record, null, 2).split("\n"), CLOSE];
  let before = bounds.open > 0 ? `${lines.slice(0, bounds.open).join("\n")}\n` : "";
  const after = lines.slice(bounds.close + 1).join("\n");
  const tail = after === "" ? "\n" : `\n${after}`;
  const old = oldPurpose.trim();
  const next = entry.purpose.trim();
  if (old !== "" && before.trimStart().startsWith(old)) {
    const rest = before.trimStart().slice(old.length).replace(/^\n+/, "");
    before = next === "" ? rest : rest === "" ? `${next}\n\n` : `${next}\n\n${rest}`;
  } else if (next !== "") {
    before = before.trim() === "" ? `${next}\n\n` : `${next}\n\n${before.replace(/^\n+/, "")}`;
  }
  return `${before}${block.join("\n")}${tail}`;
};

/** Reads the last `infra-plane-service` block of a body. A fence quoted earlier never wins. */
export const parseEntryBody = (
  body: string,
): { ok: true; entry: CatalogEntry } | { ok: false; reason: string } => {
  const lines = body.split("\n");
  let open = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]?.trimEnd() === FENCE) {
      open = i;
      break;
    }
  }
  if (open < 0) return { ok: false, reason: "no infra-plane-service block" };
  let close = -1;
  for (let i = open + 1; i < lines.length; i++) {
    if (lines[i]?.trimEnd() === CLOSE) {
      close = i;
      break;
    }
  }
  if (close < 0) return { ok: false, reason: "block is not closed" };
  let raw: unknown;
  try {
    raw = JSON.parse(lines.slice(open + 1, close).join("\n"));
  } catch {
    return { ok: false, reason: "block is not valid JSON" };
  }
  return parseCatalogRecord(raw);
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

interface Stored {
  readonly id: string;
  readonly body: string;
  readonly tags: string[];
  readonly parsed: { ok: true; entry: CatalogEntry } | { ok: false; reason: string };
}

export const createAkashicCatalog = (options: AkashicCatalogOptions): ServiceCatalogPort => {
  const clock = options.clock ?? Date.now;
  const akashic = options.client ?? createAkashicClient(options);

  /** A tool call; an error result becomes `Invalid` without Akashic's text, `null` when not found. */
  const tool = async (
    name: string,
    args: Record<string, unknown>,
    deadline: Date,
  ): Promise<unknown> => {
    try {
      return await akashic.call(name, args, deadline);
    } catch (err) {
      if (err instanceof ToolFailure) {
        if (/not found/i.test(err.message)) return null;
        throw new PortError("Invalid", `akashic ${name} failed`);
      }
      throw err;
    }
  };

  const headersByTag = async (tag: string, deadline: Date): Promise<string[]> => {
    const raw = await tool("get_knowledge_by_tag", { tag }, deadline);
    if (!isRecord(raw) || (raw.entries !== null && !Array.isArray(raw.entries))) {
      throw new PortError("Invalid", "akashic get_knowledge_by_tag returned no entries list");
    }
    // Akashic answers `entries: null` (not `[]`) when no entry carries the tag.
    const found: unknown[] = raw.entries ?? [];
    const ids: string[] = [];
    for (const h of found) {
      const id = isRecord(h) ? str(h.id) : null;
      if (id && strings(isRecord(h) ? h.tags : []).includes(CATALOG_TAG)) ids.push(id);
    }
    return ids;
  };

  const read = async (id: string, deadline: Date): Promise<Stored | null> => {
    const raw = await tool("get_knowledge", { id }, deadline);
    if (raw === null) return null;
    if (!isRecord(raw))
      throw new PortError("Invalid", "akashic get_knowledge returned a non-object");
    const tags = strings(raw.tags);
    const body = typeof raw.body === "string" ? raw.body : "";
    const parsed = parseEntryBody(body);
    if (parsed.ok) {
      if (!tags.includes(serviceTag(parsed.entry.name))) {
        return {
          id,
          body,
          tags,
          parsed: { ok: false, reason: "name does not match the entry's tag" },
        };
      }
      return { id, body, tags, parsed: { ok: true, entry: { ...parsed.entry, sourceId: id } } };
    }
    return { id, body, tags, parsed };
  };

  const readAll = async (ids: string[], deadline: Date): Promise<Stored[]> => {
    const out: (Stored | null)[] = new Array(ids.length).fill(null);
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < ids.length; i = next++) {
        out[i] = await read(ids[i] as string, deadline);
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_PARALLEL, ids.length) }, worker));
    return out.filter((s): s is Stored => s !== null);
  };

  /** The one Compose service resource with this name, or null. A nicety: failures give null. */
  const findCompose = async (name: string, deadline: Date): Promise<string | null> => {
    try {
      const raw = await tool(
        "list_resources",
        { kind: COMPOSE_SERVICE_KIND, limit: RESOURCE_LIMIT },
        deadline,
      );
      const list = isRecord(raw) && Array.isArray(raw.resources) ? raw.resources : [];
      const refs = list
        .map((r) => (isRecord(r) ? str(r.ref) : null))
        .filter((ref): ref is string => ref !== null && ref.split("#").pop() === name);
      return refs.length === 1 ? (refs[0] as string) : null;
    } catch {
      return null;
    }
  };

  const readByName = async (name: string, deadline: Date): Promise<Stored[]> =>
    readAll(await headersByTag(serviceTag(name), deadline), deadline);

  return {
    name: options.name ?? "akashic",
    kind: "akashic",
    capabilities: () => ({ write: !options.readOnly }),

    async list(deadline): Promise<CatalogList> {
      const stored = await readAll(await headersByTag(CATALOG_TAG, deadline), deadline);
      const counts = new Map<string, number>();
      for (const s of stored) {
        if (s.parsed.ok)
          counts.set(s.parsed.entry.name, (counts.get(s.parsed.entry.name) ?? 0) + 1);
      }
      const entries: CatalogEntry[] = [];
      const unreadable: CatalogList["unreadable"] = [];
      for (const s of stored) {
        if (!s.parsed.ok) unreadable.push({ sourceId: s.id, reason: s.parsed.reason });
        else if ((counts.get(s.parsed.entry.name) ?? 0) > 1) {
          unreadable.push({ sourceId: s.id, reason: "duplicate name" });
        } else entries.push(s.parsed.entry);
      }
      return { entries, unreadable };
    },

    async get(name, deadline): Promise<CatalogEntry | null> {
      const stored = await readByName(name, deadline);
      const only = stored.length === 1 ? stored[0] : undefined;
      return only?.parsed.ok ? only.parsed.entry : null;
    },

    async put(input: CatalogEntryInput, expectedVersion, actor, deadline): Promise<CatalogEntry> {
      if (options.readOnly) throw new PortError("Unsupported", "this catalog is read-only");
      validateCatalogInput(input);
      const stored = await readByName(input.name, deadline);
      if (expectedVersion === null && stored.length > 0) {
        throw new PortError("Exists", "a service with this name exists");
      }
      if (expectedVersion !== null) {
        if (stored.length === 0) throw new PortError("NotFound", "no service with this name");
        if (stored.length > 1) {
          throw new PortError("Conflict", "the catalog holds this name more than once");
        }
      }
      const current = stored[0] ?? null;
      if (expectedVersion !== null && current) {
        if (!current.parsed.ok) throw new PortError("Conflict", "the stored entry cannot be read");
        if (current.parsed.entry.version !== expectedVersion) {
          throw new PortError("Conflict", "the service changed since it was read");
        }
      }
      const base = {
        ...input,
        dependsOn: input.dependsOn ?? [],
        version: (current?.parsed.ok ? current.parsed.entry.version : 0) + 1,
        updatedAt: new Date(clock()),
        updatedBy: actor,
      };
      const about = await findCompose(input.name, deadline);
      const relations = about
        ? [{ predicate: "about", object_kind: COMPOSE_SERVICE_KIND, object_ref: about }]
        : null;

      if (!current) {
        const raw = await tool(
          "add_knowledge",
          {
            title: entryTitle(input.name),
            body: renderEntryBody({ ...base, sourceId: null }),
            category: "notes",
            tags: [CATALOG_TAG, serviceTag(input.name)],
            scope: "global",
            ...(relations ? { relations } : {}),
          },
          deadline,
        );
        const id = isRecord(raw) ? str(raw.id) : null;
        if (!id) throw new PortError("Invalid", "akashic add_knowledge returned no id");
        return { ...base, sourceId: id };
      }

      const tags = [
        CATALOG_TAG,
        serviceTag(input.name),
        ...current.tags.filter((t) => t !== CATALOG_TAG && t !== serviceTag(input.name)),
      ];
      const raw = await tool(
        "update_knowledge",
        {
          id: current.id,
          title: entryTitle(input.name),
          body: mergeEntryBody(
            current.body,
            { ...base, sourceId: null },
            current.parsed.ok ? current.parsed.entry.purpose : "",
          ),
          tags,
          ...(relations ? { relations } : {}),
        },
        deadline,
      );
      if (raw === null) throw new PortError("Conflict", "the service entry was removed");
      return { ...base, sourceId: current.id };
    },
  };
};
