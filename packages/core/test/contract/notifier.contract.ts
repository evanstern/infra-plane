// Contract suite for NotifierPort (ADR-0030, spec 059). A case whose harness hook is omitted is
// skipped.
import { describe, expect, it } from "vitest";
import {
  type Notification,
  type NotifierPort,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface NotifierHarness {
  readonly notifier: NotifierPort;
  /** A notifier of the same kind that cannot be reached. */
  unreachable?(): NotifierPort;
  /** A notifier of the same kind whose credential the service refuses. */
  forbidden?(): NotifierPort;
  /** A notifier of the same kind whose service refuses the request as malformed. */
  invalid?(): NotifierPort;
  /** The credential in use, to prove it never appears in an error message. */
  readonly secret?: string;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

export const sampleNotification = (over: Partial<Notification> = {}): Notification => ({
  title: "2 alerts on vm:101",
  body: "Disk almost full (3 times)\nBackup late",
  severity: "critical",
  url: "https://infra.example.internal/inbox/alert.group:g1",
  resolved: false,
  actions: [
    { label: "Open", url: "https://infra.example.internal/inbox/alert.group:g1" },
    { label: "Snooze 1 h", url: "https://infra.example.internal/inbox/alert.group:g1?snooze=1h" },
  ],
  groupId: "g1",
  ...over,
});

const errorOf = async (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<PortError> => {
  const err = await errorOf(p);
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
  return err as PortError;
};

export const notifierContract = (name: string, setup: () => Promise<NotifierHarness>): void => {
  describe(`NotifierPort contract: ${name}`, () => {
    let h: NotifierHarness;
    // Set up lazily so a failing setup fails the first case, not the collection.
    const harness = async (): Promise<NotifierHarness> => {
      h ??= await setup();
      return h;
    };

    it("1. names the notifier and the kind and declares its capabilities", async () => {
      const { notifier } = await harness();
      expect(notifier.name.length).toBeGreaterThan(0);
      expect(notifier.kind.length).toBeGreaterThan(0);
      const caps = notifier.capabilities();
      expect(typeof caps.actions).toBe("boolean");
      expect(typeof caps.priority).toBe("boolean");
      expect(typeof caps.markdown).toBe("boolean");
    });

    it("2. sends a notification and returns a provider id or null", async () => {
      const { notifier } = await harness();
      const out = await notifier.send(sampleNotification(), future(5000));
      expect(out.providerId === null || typeof out.providerId === "string").toBe(true);
    });

    it("3. sends each severity and a resolved notification", async () => {
      const { notifier } = await harness();
      for (const severity of ["critical", "warning", "info"] as const) {
        await notifier.send(sampleNotification({ severity }), future(5000));
      }
      await notifier.send(sampleNotification({ resolved: true, actions: [] }), future(5000));
    });

    it("4. sends a notification with no actions", async () => {
      const { notifier } = await harness();
      await notifier.send(sampleNotification({ actions: [] }), future(5000));
    });

    it("5. throws Unreachable for a deadline already past", async () => {
      const { notifier } = await harness();
      await expectPortError(
        notifier.send(sampleNotification(), new Date(Date.now() - 1000)),
        "Unreachable",
      );
    });

    it("6. maps an unreachable service to Unreachable", async (ctx) => {
      const { unreachable } = await harness();
      if (!unreachable) return ctx.skip();
      await expectPortError(unreachable().send(sampleNotification(), future(3000)), "Unreachable");
    });

    it("7. maps a refused credential to Forbidden", async (ctx) => {
      const { forbidden } = await harness();
      if (!forbidden) return ctx.skip();
      await expectPortError(forbidden().send(sampleNotification(), future(3000)), "Forbidden");
    });

    it("8. maps a refused request to Invalid", async (ctx) => {
      const { invalid } = await harness();
      if (!invalid) return ctx.skip();
      await expectPortError(invalid().send(sampleNotification(), future(3000)), "Invalid");
    });

    it("9. never puts the credential in an error message", async (ctx) => {
      const { secret, forbidden, unreachable } = await harness();
      if (!secret) return ctx.skip();
      for (const make of [forbidden, unreachable]) {
        if (!make) continue;
        const err = await errorOf(make().send(sampleNotification(), future(3000)));
        expect(err).toBeInstanceOf(PortError);
        expect((err as PortError).message).not.toContain(secret);
      }
    });

    it("10. cleans up", async () => {
      const { cleanup } = await harness();
      await cleanup();
    });
  });
};
