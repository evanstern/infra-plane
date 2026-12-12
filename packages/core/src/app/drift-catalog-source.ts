// The `catalog` desired-state adapter (spec 056 FR-002): the declared placement of each service in
// the service catalog, read through the catalog service. A placement names a stack as
// `<host>/<stack>`; the source says nothing about units or images, so the drift service compares
// stacks only. It imports no adapter: it sits on the catalog service the core already has.

import type {
  DeclaredStack,
  DesiredStateDescription,
  DesiredStateIssue,
  DesiredStateList,
  DesiredStatePort,
  DesiredStateRole,
  StackFile,
  StackRevision,
} from "../ports/desired-state.js";
import { PortError } from "../ports/errors.js";
import type { CatalogService } from "./catalog.js";

export interface CatalogDesiredStateOptions {
  /** The source id from configuration. */
  readonly id: string;
  /** Default `declared`. */
  readonly role?: DesiredStateRole;
  /**
   * The catalog service, as a function because the catalog may be built after the drift service.
   * Returns undefined while no catalog is configured.
   */
  readonly catalog: () => Pick<CatalogService, "list"> | undefined;
}

export const createCatalogDesiredState = (opts: CatalogDesiredStateOptions): DesiredStatePort => {
  const role = opts.role ?? "declared";
  return {
    describe(): DesiredStateDescription {
      return { id: opts.id, adapter: "catalog", role, units: false };
    },
    async list(): Promise<DesiredStateList> {
      const catalog = opts.catalog();
      if (!catalog) throw new PortError("Unreachable", "no service catalog is configured");
      const snap = await catalog.list();
      // A catalog that failed now but read once before serves its last good list (the catalog
      // service says so in `unreachable`); one that never read has nothing to give.
      if (snap.readAt === null && snap.unreachable !== null) {
        throw new PortError("Unreachable", "the service catalog cannot be read");
      }
      const byKey = new Map<string, DeclaredStack>();
      for (const e of snap.entries) {
        const placement = e.placement;
        if (!placement || !("stack" in placement)) continue;
        const slash = placement.stack.indexOf("/");
        if (slash <= 0 || slash === placement.stack.length - 1) continue;
        const host = placement.stack.slice(0, slash);
        const stack = placement.stack.slice(slash + 1);
        const key = `${host}/${stack}`;
        if (!byKey.has(key)) {
          byKey.set(key, { sourceId: opts.id, host, stack, units: [], file: null });
        }
      }
      const issues: DesiredStateIssue[] = snap.unreadable.map((u) => ({
        file: u.sourceId,
        message: `the catalog entry does not parse: ${u.reason}`,
        host: null,
        stack: null,
      }));
      return { stacks: [...byKey.values()], issues };
    },
    async revision(): Promise<StackRevision> {
      throw new PortError("Unsupported", "the service catalog holds no stack files");
    },
    async files(): Promise<readonly StackFile[]> {
      throw new PortError("Unsupported", "the service catalog holds no stack files");
    },
  };
};
