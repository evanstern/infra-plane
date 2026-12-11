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
  PortError,
  parseCatalogRecord,
  toCatalogRecord,
  validateCatalogInput,
} from "@infra-plane/core";
import { createAkashicClient, ToolFailure } from "@infra-plane/source-akashic";
export const CATALOG_TAG = "infra-plane-catalog";
export const serviceTag = (name) => `infra-plane-service:${name}`;
export const entryTitle = (name) => `Service: ${name}`;
/** Akashic's kind for a Compose service resource (internal/parser/compose/compose.go). */
export const COMPOSE_SERVICE_KIND = "compose_service";
const FENCE = "```infra-plane-service";
const CLOSE = "```";
const RESOURCE_LIMIT = 1000;
const READ_PARALLEL = 8;
/** The entry body Akashic stores: the purpose, then the block. */
export const renderEntryBody = (entry) => {
  const record = { ...toCatalogRecord(entry), sourceId: null };
  const paragraph = entry.purpose.trim();
  return `${paragraph === "" ? "" : `${paragraph}\n\n`}${FENCE}\n${JSON.stringify(record, null, 2)}\n${CLOSE}\n`;
};
/** Reads the last `infra-plane-service` block of a body. A fence quoted earlier never wins. */
export const parseEntryBody = (body) => {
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
  let raw;
  try {
    raw = JSON.parse(lines.slice(open + 1, close).join("\n"));
  } catch {
    return { ok: false, reason: "block is not valid JSON" };
  }
  return parseCatalogRecord(raw);
};
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v) => (typeof v === "string" && v !== "" ? v : null);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
export const createAkashicCatalog = (options) => {
  const clock = options.clock ?? Date.now;
  const akashic = options.client ?? createAkashicClient(options);
  /** A tool call; an error result becomes `Invalid` without Akashic's text, `null` when not found. */
  const tool = async (name, args, deadline) => {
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
  const headersByTag = async (tag, deadline) => {
    const raw = await tool("get_knowledge_by_tag", { tag }, deadline);
    if (!isRecord(raw) || !Array.isArray(raw.entries)) {
      throw new PortError("Invalid", "akashic get_knowledge_by_tag returned no entries list");
    }
    const ids = [];
    for (const h of raw.entries) {
      const id = isRecord(h) ? str(h.id) : null;
      if (id && strings(isRecord(h) ? h.tags : []).includes(CATALOG_TAG)) ids.push(id);
    }
    return ids;
  };
  const read = async (id, deadline) => {
    const raw = await tool("get_knowledge", { id }, deadline);
    if (raw === null) return null;
    if (!isRecord(raw))
      throw new PortError("Invalid", "akashic get_knowledge returned a non-object");
    const tags = strings(raw.tags);
    const body = typeof raw.body === "string" ? raw.body : "";
    const parsed = parseEntryBody(body);
    if (parsed.ok) {
      if (!tags.includes(serviceTag(parsed.entry.name))) {
        return { id, tags, parsed: { ok: false, reason: "name does not match the entry's tag" } };
      }
      return { id, tags, parsed: { ok: true, entry: { ...parsed.entry, sourceId: id } } };
    }
    return { id, tags, parsed };
  };
  const readAll = async (ids, deadline) => {
    const out = new Array(ids.length).fill(null);
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < ids.length; i = next++) {
        out[i] = await read(ids[i], deadline);
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_PARALLEL, ids.length) }, worker));
    return out.filter((s) => s !== null);
  };
  /** The one Compose service resource with this name, or null. A nicety: failures give null. */
  const findCompose = async (name, deadline) => {
    try {
      const raw = await tool(
        "list_resources",
        { kind: COMPOSE_SERVICE_KIND, limit: RESOURCE_LIMIT },
        deadline,
      );
      const list = isRecord(raw) && Array.isArray(raw.resources) ? raw.resources : [];
      const refs = list
        .map((r) => (isRecord(r) ? str(r.ref) : null))
        .filter((ref) => ref !== null && ref.split("#").pop() === name);
      return refs.length === 1 ? refs[0] : null;
    } catch {
      return null;
    }
  };
  const readByName = async (name, deadline) =>
    readAll(await headersByTag(serviceTag(name), deadline), deadline);
  return {
    name: options.name ?? "akashic",
    kind: "akashic",
    capabilities: () => ({ write: !options.readOnly }),
    async list(deadline) {
      const stored = await readAll(await headersByTag(CATALOG_TAG, deadline), deadline);
      const counts = new Map();
      for (const s of stored) {
        if (s.parsed.ok)
          counts.set(s.parsed.entry.name, (counts.get(s.parsed.entry.name) ?? 0) + 1);
      }
      const entries = [];
      const unreadable = [];
      for (const s of stored) {
        if (!s.parsed.ok) unreadable.push({ sourceId: s.id, reason: s.parsed.reason });
        else if ((counts.get(s.parsed.entry.name) ?? 0) > 1) {
          unreadable.push({ sourceId: s.id, reason: "duplicate name" });
        } else entries.push(s.parsed.entry);
      }
      return { entries, unreadable };
    },
    async get(name, deadline) {
      const stored = await readByName(name, deadline);
      const only = stored.length === 1 ? stored[0] : undefined;
      return only?.parsed.ok ? only.parsed.entry : null;
    },
    async put(input, expectedVersion, actor, deadline) {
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
          body: renderEntryBody({ ...base, sourceId: null }),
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
