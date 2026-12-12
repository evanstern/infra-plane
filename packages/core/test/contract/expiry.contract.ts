// Contract suite for ExpirySourcePort (ADR-0044, spec 065). A case whose fixture the harness omits
// is skipped; so is one whose capability the adapter does not declare.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type ExpiryItemKind,
  type ExpirySourcePort,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface ExpiryFixtures {
  /** An item the source reports; `id` and `kind` are what the port must say. */
  readonly item?: { readonly id: string; readonly kind: ExpiryItemKind; readonly subject: string };
  /** A tunnel the source reports. */
  readonly tunnel?: { readonly id: string; readonly subject: string; readonly online: boolean };
}

export interface ExpiryHarness {
  readonly port: ExpirySourcePort;
  readonly fixtures: ExpiryFixtures;
  /** A port of the same kind whose source cannot be reached. */
  unreachable?(): ExpirySourcePort;
  /** A port of the same kind whose credential the source refuses. */
  forbidden?(): ExpirySourcePort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const KINDS: readonly ExpiryItemKind[] = ["certificate", "domain", "vpn-key"];

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const expiryContract = (name: string, setup: () => Promise<ExpiryHarness>): void => {
  describe(`ExpirySourcePort contract: ${name}`, () => {
    let h: ExpiryHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("names its instance and kind", () => {
      expect(h.port.name).not.toBe("");
      expect(h.port.kind).not.toBe("");
    });

    it("reads items with valid dates, known kinds and unique ids", async () => {
      const read = await h.port.read(future(10_000));
      const ids = new Set<string>();
      for (const i of read.items) {
        expect(KINDS).toContain(i.kind);
        expect(i.notAfter).toBeInstanceOf(Date);
        expect(Number.isNaN(i.notAfter.getTime())).toBe(false);
        expect(i.subject).not.toBe("");
        expect(ids.has(i.id)).toBe(false);
        ids.add(i.id);
      }
      for (const t of read.tunnels) {
        expect(typeof t.online).toBe("boolean");
        expect(t.lastSeen === null || !Number.isNaN(t.lastSeen.getTime())).toBe(true);
      }
      if (!h.port.capabilities().items) expect(read.items).toHaveLength(0);
      if (!h.port.capabilities().tunnels) expect(read.tunnels).toHaveLength(0);
    });

    it("reports the fixture item", async () => {
      if (!h.fixtures.item) return;
      const read = await h.port.read(future(10_000));
      const item = read.items.find((i) => i.id === h.fixtures.item?.id);
      expect(item?.kind).toBe(h.fixtures.item.kind);
      expect(item?.subject).toBe(h.fixtures.item.subject);
    });

    it("reports the fixture tunnel", async () => {
      if (!h.fixtures.tunnel || !h.port.capabilities().tunnels) return;
      const read = await h.port.read(future(10_000));
      const t = read.tunnels.find((x) => x.id === h.fixtures.tunnel?.id);
      expect(t?.online).toBe(h.fixtures.tunnel.online);
      expect(t?.subject).toBe(h.fixtures.tunnel.subject);
    });

    it("refuses a deadline already past with Unreachable", async () => {
      await expectPortError(h.port.read(new Date(Date.now() - 1000)), "Unreachable");
    });

    it("throws Unreachable when the source cannot be reached", async () => {
      if (!h.unreachable) return;
      await expectPortError(h.unreachable().read(future(5_000)), "Unreachable");
    });

    it("throws Forbidden when the credential is refused", async () => {
      if (!h.forbidden) return;
      await expectPortError(h.forbidden().read(future(5_000)), "Forbidden");
    });
  });
};
