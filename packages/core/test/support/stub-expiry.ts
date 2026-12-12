// A scripted ExpirySourcePort for the core's tests: a mutable list of items and tunnels, and
// switches that make the next reads fail, as a source would.
import type {
  ExpiryItem,
  ExpiryRead,
  ExpirySourcePort,
  ExpirySubjectError,
  ExpiryTunnel,
  PortError,
} from "../../src/index.js";

export interface StubExpiry extends ExpirySourcePort {
  items: ExpiryItem[];
  tunnels: ExpiryTunnel[];
  errors: ExpirySubjectError[];
  /** When set, `read` throws it. */
  failWith: PortError | null;
}

export const createStubExpiry = (
  name: string,
  items: ExpiryItem[] = [],
  tunnels: ExpiryTunnel[] = [],
  kind = "stub",
): StubExpiry => {
  const stub: StubExpiry = {
    name,
    kind,
    items,
    tunnels,
    errors: [],
    failWith: null,
    capabilities: () => ({ items: true, tunnels: true }),
    async read(): Promise<ExpiryRead> {
      if (stub.failWith) throw stub.failWith;
      return {
        items: stub.items.filter((i) => !stub.errors.some((e) => e.id === i.id)),
        tunnels: stub.tunnels,
        errors: stub.errors,
      };
    },
  };
  return stub;
};

export const certItem = (
  source: string,
  host: string,
  notAfter: Date,
  entity: string | null = null,
): ExpiryItem => ({
  id: `${source}:certificate:${host}:443`,
  kind: "certificate",
  subject: `${host}:443`,
  entity,
  notAfter,
  detail: `CN=${host}`,
});

export const DAY = 86_400_000;
