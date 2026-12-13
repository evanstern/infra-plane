// Akashic knowledge-store adapter (ADR-0011 decision 8, spec 072 D3). One curated knowledge entry
// per lesson or decision: category `notes`, scope `global`, tags `infra-plane:lesson` or
// `infra-plane:decision`, the record's URN, then the operator's own tags. The body is the record
// as readable markdown followed by one fenced `infra-plane-record` block holding the record as
// JSON; only the block is read back, so an engine edit to the prose never changes the record.
// The entry is found by its URN tag (`get_knowledge_by_tag`). It speaks Akashic's MCP knowledge
// tools through the shared client of `source-akashic`, the same one `catalog-akashic` uses.
import {
  type KnowledgeRecord,
  type KnowledgeStorePort,
  knowledgeRecordSchema,
  knowledgeTypeOfUrn,
  PortError,
} from "@infra-plane/core";
import {
  type AkashicClient,
  type AkashicClientOptions,
  createAkashicClient,
  ToolFailure,
} from "@infra-plane/source-akashic";

export const typeTag = (type: KnowledgeRecord["type"]): string => `infra-plane:${type}`;
/** The URN is itself a tag: that is how an entry is found again. */
export const urnTag = (urn: string): string => urn;

const FENCE = "```infra-plane-record";
const CLOSE = "```";

export interface AkashicKnowledgeOptions extends AkashicClientOptions {
  /** The store name from configuration. Default "akashic". */
  readonly name?: string;
  /** Share an existing connection instead of opening one from `url`/`token`/`transport`. */
  readonly client?: AkashicClient;
  /** Refuse writes (`capabilities().write` is false). */
  readonly readOnly?: boolean;
}

const list = (items: readonly string[]): string => items.map((i) => `- ${i}`).join("\n");

/** The record as the markdown an operator reads in Akashic. */
export const renderRecordMarkdown = (r: KnowledgeRecord): string => {
  const parts: string[] = [];
  if (r.type === "decision") {
    parts.push(`## Context\n\n${r.context.trim()}`);
    if (r.options.length > 0) parts.push(`## Options\n\n${list(r.options)}`);
    parts.push(`## Choice\n\n${r.choice}`);
    if (r.reasons.length > 0) parts.push(`## Reasons\n\n${list(r.reasons)}`);
    if (r.body.trim() !== "") parts.push(`## Notes\n\n${r.body.trim()}`);
  } else {
    parts.push(r.body.trim());
  }
  if (r.sources.length > 0) {
    parts.push(
      `## Sources\n\n${list(r.sources.map((s) => (s.title ? `${s.title}: ${s.ref}` : s.ref)))}`,
    );
  }
  return parts.join("\n\n");
};

/** The entry body Akashic stores: the readable record, then the block. */
export const renderEntryBody = (r: KnowledgeRecord): string =>
  `${renderRecordMarkdown(r)}\n\n${FENCE}\n${JSON.stringify(r, null, 2)}\n${CLOSE}\n`;

/** Reads the last `infra-plane-record` block of a body. A fence quoted earlier never wins. */
export const parseEntryBody = (
  body: string,
): { ok: true; record: KnowledgeRecord } | { ok: false; reason: string } => {
  const lines = body.split("\n");
  let open = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]?.trimEnd() === FENCE) {
      open = i;
      break;
    }
  }
  if (open < 0) return { ok: false, reason: "no infra-plane-record block" };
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
  const parsed = knowledgeRecordSchema.safeParse(raw);
  return parsed.success
    ? { ok: true, record: parsed.data }
    : { ok: false, reason: "block does not match the record schema" };
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export const createAkashicKnowledgeStore = (
  options: AkashicKnowledgeOptions,
): KnowledgeStorePort => {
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

  /** The ids of the entries carrying this URN as a tag (a stray entry with the tag but not the URN is skipped). */
  const idsByUrn = async (urn: string, deadline: Date): Promise<string[]> => {
    const raw = await tool("get_knowledge_by_tag", { tag: urnTag(urn) }, deadline);
    if (!isRecord(raw) || (raw.entries !== null && !Array.isArray(raw.entries))) {
      throw new PortError("Invalid", "akashic get_knowledge_by_tag returned no entries list");
    }
    // Akashic answers `entries: null` (not `[]`) when no entry carries the tag.
    const found: unknown[] = raw.entries ?? [];
    const ids: string[] = [];
    for (const h of found) {
      const id = isRecord(h) ? str(h.id) : null;
      if (id && strings(isRecord(h) ? h.tags : []).includes(urnTag(urn))) ids.push(id);
    }
    return ids;
  };

  const readEntry = async (id: string, urn: string, deadline: Date) => {
    const raw = await tool("get_knowledge", { id }, deadline);
    if (raw === null) return null;
    if (!isRecord(raw))
      throw new PortError("Invalid", "akashic get_knowledge returned a non-object");
    const parsed = parseEntryBody(typeof raw.body === "string" ? raw.body : "");
    // An entry whose block names another URN is not this record, whatever its tags say.
    if (!parsed.ok || parsed.record.id !== urn) {
      throw new PortError("Invalid", "the stored entry cannot be read as this record");
    }
    return parsed.record;
  };

  const requireWrite = (): void => {
    if (options.readOnly) throw new PortError("Unsupported", "this knowledge store is read-only");
  };

  return {
    name: options.name ?? "akashic",
    kind: "akashic",
    capabilities: () => ({ write: !options.readOnly, types: ["lesson", "decision", "postmortem"] }),

    async put(record, deadline) {
      requireWrite();
      const parsed = knowledgeRecordSchema.safeParse(record);
      if (!parsed.success) throw new PortError("Invalid", "the record does not match its schema");
      const r = parsed.data;
      if ((await idsByUrn(r.id, deadline)).length > 0) {
        throw new PortError("Exists", "a record with this URN exists");
      }
      const raw = await tool(
        "add_knowledge",
        {
          title: r.title,
          body: renderEntryBody(r),
          category: "notes",
          tags: [typeTag(r.type), urnTag(r.id), ...r.tags],
          scope: "global",
        },
        deadline,
      );
      if (!(isRecord(raw) && str(raw.id))) {
        throw new PortError("Invalid", "akashic add_knowledge returned no id");
      }
      return r;
    },

    async get(urn, deadline) {
      if (knowledgeTypeOfUrn(urn) === null) return null;
      const ids = await idsByUrn(urn, deadline);
      const id = ids[0];
      return id === undefined ? null : readEntry(id, urn, deadline);
    },

    async delete(urn, deadline) {
      requireWrite();
      if (knowledgeTypeOfUrn(urn) === null) return false;
      const ids = await idsByUrn(urn, deadline);
      if (ids.length === 0) return false;
      for (const id of ids) {
        // Never delete an entry that is not this record: check its block first.
        if ((await readEntry(id, urn, deadline)) === null) continue;
        await tool("delete_knowledge", { id }, deadline);
      }
      return true;
    },
  };
};
