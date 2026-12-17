// Spec 057 T007: the list_secrets operation and the secret.rotation-overdue Inbox kind.
import type { SecretInventory, SecretRow } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { InboxItem } from "../src/domain/inbox.js";
import {
  type AuditInput,
  createSecretsService,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
  type SecretSourcePort,
} from "../src/index.js";
import { ctxOf } from "./support/inbox-fixtures.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const source: SecretSourcePort = {
  describe: () => ({ id: "demo", kind: "fake", roles: ["references", "manager"] }),
  async list() {
    return {
      secrets: [
        {
          sourceId: "demo",
          name: "db-password",
          folder: "shop",
          createdAt: ago(400),
          revisedAt: ago(200),
        },
      ],
      references: [
        {
          sourceId: "demo",
          host: "docker-example-01",
          stack: "shop",
          unit: "web",
          name: "DB_PASSWORD",
          via: "env",
          inlineValue: false,
        },
      ],
      issues: [],
    };
  },
};

const setup = (withService = true) => {
  const entries: AuditInput[] = [];
  const secrets = createSecretsService({
    sources: [source],
    mapping: [{ ref: "*/*", entry: "{stack}/{kebab}" }],
    rotation: [
      { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/rotate" },
    ],
    clock: () => NOW,
  });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    ...(withService ? { secrets } : {}),
  } as unknown as OperationServices;
  const call = (input: unknown) =>
    invokeOperation(operationRegistry, "list_secrets", input, {
      services,
      actor: { kind: "agent", keyId: "k1" } as never,
      surface: "mcp",
    });
  return { call, entries, secrets };
};

describe("list_secrets", () => {
  it("is a read operation offered only when a secrets service exists", () => {
    const op = operationRegistry.get("list_secrets");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "secrets", feature: "sources" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_secrets");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("list_secrets");
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("list_secrets");
    expect(ids(portFeatures({ hypervisor: hv, secrets: {} as never }))).toContain("list_secrets");
  });

  it("answers the whole inventory, audited with no target", async () => {
    const { call, entries } = setup();
    const r = await call({});
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as unknown as SecretInventory;
    expect(out.rows.map((x) => [x.name, x.state, x.ageDays])).toEqual([
      ["db-password", "overdue", 200],
    ]);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["list_secrets", "allowed"],
      ["list_secrets", "succeeded"],
    ]);
  });

  it("answers one entity and refuses a bad one with secrets.bad_entity", async () => {
    const { call } = setup();
    const ok = await call({ entity: "docker-example-01/shop" });
    expect(ok.kind).toBe("ok");
    const bad = await call({ entity: "nope" });
    expect(bad.kind).toBe("refused");
    if (bad.kind === "refused") expect(bad.code).toBe("secrets.bad_entity");
  });

  it("refuses cleanly when called without the service", async () => {
    expect((await setup(false).call({})).kind).toBe("refused");
  });

  it("holds the value-request refusal: no operation can return a value", () => {
    // A request for a value has nothing to answer from because no registered operation reads one.
    const names = operationRegistry.list.map((o) => o.id);
    for (const id of names)
      expect(id).not.toMatch(/secret_value|get_secret|reveal|read_secret|show_secret/);
    const op = operationRegistry.get("list_secrets");
    expect(op?.description).toMatch(/never return a secret's value/i);
    expect(op?.effect).toBe("read");
  });
});

describe("secret.rotation-overdue", () => {
  const kind = INBOX_KINDS.find((k) => k.id === "secret.rotation-overdue");
  const row = (over: Partial<SecretRow> = {}): SecretRow => ({
    key: "entry:shop/db-password",
    name: "db-password",
    entry: {
      sourceId: "demo",
      name: "db-password",
      folder: "shop",
      createdAt: ago(400),
      revisedAt: ago(200),
    },
    refs: [
      {
        sourceId: "demo",
        host: "docker-example-01",
        stack: "shop",
        unit: "web",
        name: "DB_PASSWORD",
        via: "env",
        inlineValue: false,
      },
    ],
    ageDays: 200,
    rule: { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/rotate" },
    state: "overdue",
    findings: [],
    ...over,
  });
  const inv = (rows: SecretRow[]): SecretInventory => ({
    rows,
    sources: [],
    readAt: NOW.toISOString(),
  });
  const collect = async (i?: SecretInventory) =>
    [...(await (kind?.collect(ctxOf(i ? { secrets: i } : {})) ?? []))] as InboxItem[];

  it("is registered in When you can, last of the kinds before the expiry kinds", () => {
    expect(kind?.group).toBe("when-you-can");
    // The expiry kinds of spec 065 and vm.proposal of spec 076 come after it.
    const own = INBOX_KINDS.filter(
      (k) =>
        !k.id.startsWith("expiry.") &&
        k.id !== "tunnel.down" &&
        k.id !== "vm.proposal" &&
        k.id !== "device.unknown" &&
        k.id !== "delegation.sign_in_needed",
    );
    expect(own.at(-1)?.id).toBe("secret.rotation-overdue");
  });

  it("collects nothing without an inventory, and only for overdue rows", async () => {
    expect(await collect()).toEqual([]);
    expect(await collect(inv([row({ state: "due" }), row({ state: "fresh" })]))).toEqual([]);
  });

  it("is one item per overdue secret whose action opens the runbook", async () => {
    const items = await collect(
      inv([row(), row({ key: "entry:shop/other", name: "other", state: "fresh" })]),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "secret.rotation-overdue:entry:shop/db-password",
      group: "when-you-can",
      pill: { family: "Secret", state: "overdue" },
      title: "Secret db-password is overdue for rotation",
      action: { label: "Open the runbook", href: "https://example.internal/rotate" },
      secondary: { label: "Open the Secrets page", href: "/secrets" },
    });
    expect(items[0]?.evidence.map((e) => e.fact)).toEqual([
      "Last revised 200 days ago; the rule rotates it every 180 days",
      "Referenced by docker-example-01/shop",
    ]);
  });

  it("opens the Secrets page when the rule has no runbook", async () => {
    const items = await collect(
      inv([row({ rule: { match: "shop/*", rotateEveryDays: 180, runbook: null } })]),
    );
    expect(items[0]?.action).toEqual({ label: "Open the Secrets page", href: "/secrets" });
    expect(items[0]?.secondary).toBeNull();
  });
});
