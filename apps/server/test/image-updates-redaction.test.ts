// Spec 075 T010 (FR-010, SC-003): a credential given to the registry adapter, and credential-shaped
// text in a source's error, in release notes, in the model's reply or in a forge failure, appears
// nowhere an operator, an agent or a log could see it: not in records, views, operation results,
// model prompts, the bump pull request or console output. Secrets are built at run time. No
// registry, forge or model is contacted: each is an injected fake and the store is in memory.
import { randomBytes } from "node:crypto";
import {
  createImageSummarizer,
  createImageUpdatesService,
  type ImageUpdateSourcePort,
  invokeOperation,
  type LlmProviderPort,
  type OperationServices,
  operationRegistry,
} from "@infra-plane/core";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { createFakeImageSource } from "@infra-plane/image-updates-fake";
import { createRegistrySource } from "@infra-plane/image-updates-registry";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const secret = (tag: string): string => `${tag}-${randomBytes(12).toString("hex")}`;
const PASSWORD = secret("pw");
const USER = secret("user");
const MODEL_LEAK = secret("leak");
const HOST = "registry.example.internal";
const IMAGE = `${HOST}/team/web`;
const COMPOSE = `services:\n  web:\n    image: ${IMAGE}:1.0.0\n`;

/** A registry as an injected fetch. Every error body echoes the credentials it was sent. */
const fakeRegistry = (accept: string) => {
  const sent: string[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const auth = String((init?.headers as Record<string, string> | undefined)?.authorization ?? "");
    sent.push(`${url.host}${url.pathname}`);
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", ...headers },
      });
    if (url.pathname === "/token") {
      return auth === `Basic ${Buffer.from(`${USER}:${accept}`).toString("base64")}`
        ? json(200, { token: "tok-example" })
        : json(401, { errors: [{ message: `bad credentials ${auth}` }] });
    }
    if (auth !== "Bearer tok-example") {
      return json(
        401,
        { errors: [{ message: `unauthorized ${auth}` }] },
        { "www-authenticate": `Bearer realm="https://${HOST}/token",service="${HOST}"` },
      );
    }
    return json(200, { name: "team/web", tags: ["1.0.0", "1.1.0"] });
  }) as typeof fetch;
  return { doFetch, sent };
};

const sinks: string[] = [];
beforeEach(() => {
  sinks.length = 0;
  for (const name of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, name).mockImplementation((...a: unknown[]) => {
      sinks.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "write").mockImplementation(((c: unknown) => {
      sinks.push(String(c));
      return true;
    }) as never);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const asText = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

describe("credentials never leave the adapters (FR-010)", () => {
  it("the registry password, a hostile error, notes and model reply appear nowhere", async () => {
    const store = createMemoryStore();
    const seen: string[] = [];
    const prompts: string[] = [];

    for (const how of ["right", "wrong"] as const) {
      const reg = fakeRegistry(PASSWORD);
      const desiredState = createFakeDesiredState({
        id: "iac",
        stacks: [
          { host: "node-a", stack: "shop", units: [{ name: "web", image: `${IMAGE}:1.0.0` }] },
        ],
      });
      const registry = createRegistrySource({
        id: "reg",
        desiredState,
        registries: [
          { host: HOST, username: USER, password: how === "right" ? PASSWORD : secret("other") },
        ],
        fetch: reg.doFetch,
      });
      // A source whose own error and notes carry credential-shaped text.
      const fake = createFakeImageSource({
        id: "fake",
        findings: [
          {
            image: `${HOST}/team/notes`,
            current: "2.0.0",
            candidate: "2.1.0",
            updateType: "minor",
            uses: [
              { host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 },
            ],
            notes: { text: `Fixed login. password=${PASSWORD} token=${PASSWORD}`, url: null },
            proposal: null,
          },
        ],
      });
      const hostile: ImageUpdateSourcePort = {
        describe: () => ({ id: "hostile", adapter: "fake", proposes: false }),
        listFindings: async () => {
          throw new Error(`auth failed: Bearer ${PASSWORD} password=${PASSWORD}`);
        },
      };
      const llm: LlmProviderPort = {
        capabilities: () => ({ streaming: false, nativeCitations: false }),
        // biome-ignore lint/correctness/useYield: an empty stream
        stream: async function* () {
          return { stopReason: "stop" as const };
        },
        complete: async (req) => {
          prompts.push(req.messages.map((m) => m.content).join("\n"));
          return `Echo: password=${MODEL_LEAK} and Bearer ${MODEL_LEAK}`;
        },
      };
      const svc = createImageUpdatesService({
        store,
        sources: [
          {
            port: registry,
            bump: { repo: "owner/repo", base: "main", pathPrefix: "" },
            desiredState,
          },
          { port: fake },
          { port: hostile },
        ],
        summarizer: createImageSummarizer({ llm, model: "model-example" }),
      });
      const check = await svc.read();
      seen.push(asText(check), asText(await svc.list()), asText(await svc.checks()));
      expect(check.sources.find((s) => s.id === "hostile")).toMatchObject({
        state: "failed",
        error: "error",
      });
      if (how === "wrong") {
        // The registry refused the credentials: the image is named as not checked, nothing echoed.
        expect(check.sources.find((s) => s.id === "reg")?.notChecked).toEqual([
          { image: IMAGE, reason: "not authorised" },
        ]);
      } else {
        expect(check.sources.find((s) => s.id === "reg")?.state).toBe("ok");
      }

      const opened: unknown[] = [];
      const services = {
        audit: { record: async (i: unknown) => i },
        clock: () => new Date(),
        imageUpdates: svc,
        forgeChange: {
          repos: ["owner/repo"],
          port: {
            name: "stub",
            readFile: async () => COMPOSE,
            openPullRequest: async (req: unknown) => {
              opened.push(req);
              throw new Error(`forge said password=${PASSWORD}`);
            },
          },
        },
      } as unknown as OperationServices;
      const list = await invokeOperation(
        operationRegistry,
        "list_image_updates",
        {},
        {
          services,
          actor: { kind: "agent", keyId: "k" } as never,
          surface: "mcp",
        },
      );
      seen.push(asText(list));
      if (how === "right") {
        const bump = await invokeOperation(
          operationRegistry,
          "image_open_bump_pr",
          { id: `${IMAGE}@1.1.0` },
          {
            services,
            actor: {
              kind: "operator",
              subject: "op",
              issuer: "https://idp.example.internal",
            } as never,
            surface: "ui",
          },
        );
        seen.push(asText(bump), asText(opened));
      }
    }

    for (const type of ["image-update-check", "image-update"] as const) {
      seen.push(asText((await store.export(type, null)).items));
    }
    const everything = [...seen, ...prompts, ...sinks].join("\n");
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain(USER);
    expect(everything).not.toContain(MODEL_LEAK);
    expect(everything).toContain("[redacted]");
    expect(prompts.length).toBeGreaterThan(0);
    expect(everything.length).toBeGreaterThan(500);
  });
});
