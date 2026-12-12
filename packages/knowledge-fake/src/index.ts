// In-memory knowledge store for tests and the demo (spec 072 D3). Holds validated copies, so a
// caller cannot change a stored record by changing the object it passed in.
import {
  type KnowledgeRecord,
  type KnowledgeStorePort,
  knowledgeRecordSchema,
  PortError,
} from "@infra-plane/core";

export interface FakeKnowledgeStore extends KnowledgeStorePort {
  /** Every record held, oldest first. */
  readonly records: () => readonly KnowledgeRecord[];
  /** true: every call throws Unreachable. */
  setDown(down: boolean): void;
}

export interface FakeKnowledgeOptions {
  readonly name?: string;
  /** Refuse writes (`capabilities().write` is false). */
  readonly readOnly?: boolean;
}

export const createFakeKnowledgeStore = (
  options: FakeKnowledgeOptions = {},
): FakeKnowledgeStore => {
  const held = new Map<string, KnowledgeRecord>();
  let down = false;
  const up = (): void => {
    if (down) throw new PortError("Unreachable", "knowledge store is down");
  };
  const copy = (r: KnowledgeRecord): KnowledgeRecord => knowledgeRecordSchema.parse(r);

  return {
    name: options.name ?? "knowledge-fake",
    kind: "fake",
    capabilities: () => ({ write: !options.readOnly, types: ["lesson", "decision", "postmortem"] }),
    records: () => [...held.values()].map(copy),
    setDown(d) {
      down = d;
    },
    async put(record) {
      up();
      if (options.readOnly) throw new PortError("Unsupported", "this knowledge store is read-only");
      const parsed = knowledgeRecordSchema.safeParse(record);
      if (!parsed.success) throw new PortError("Invalid", "the record does not match its schema");
      if (held.has(parsed.data.id)) throw new PortError("Exists", "a record with this URN exists");
      held.set(parsed.data.id, parsed.data);
      return copy(parsed.data);
    },
    async get(urn) {
      up();
      const r = held.get(urn);
      return r ? copy(r) : null;
    },
    async delete(urn) {
      up();
      if (options.readOnly) throw new PortError("Unsupported", "this knowledge store is read-only");
      return held.delete(urn);
    },
  };
};
