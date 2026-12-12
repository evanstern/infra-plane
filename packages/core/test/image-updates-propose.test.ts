// Spec 075 T011: the confirmation an operator's "Open bump PR" press prepares. It lives on a
// conversation answer so the existing confirm, cancel and settled-link flow (spec 040) settles it.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createImageBumpProposer } from "../src/app/image-updates/propose.js";
import { operationRegistry } from "../src/app/operations/index.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createQaConfirmations } from "../src/app/qa-confirmations.js";
import { getAnswerRecord } from "../src/app/qa-records.js";
import { createImageUpdatesService, type SourceFinding } from "../src/index.js";
import type { DesiredStatePort } from "../src/ports/desired-state.js";
import { agent, operator } from "./support/harness.js";
import { NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubForge } from "./support/stub-knowledge.js";

const IMAGE = "registry.example.internal/shop/web";
const COMPOSE = `services:\n  web:\n    image: ${IMAGE}:4.2.0\n`;
const finding: SourceFinding = {
  image: IMAGE,
  current: "4.2.0",
  candidate: "5.0.0",
  updateType: "major",
  uses: [{ host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 }],
  notes: { text: null, url: null },
  proposal: null,
};
const ID = `${IMAGE}@5.0.0`;

const setup = async () => {
  const store = createMiniStore();
  const clock = () => NOW;
  const desired: DesiredStatePort = {
    describe: () => ({ id: "iac", adapter: "fake", role: "declared", units: true }),
    list: async () => ({ stacks: [], issues: [] }),
    revision: async () => ({ revision: "rev1", kind: "git", history: true }),
    files: async () => [{ path: "shop/compose.yaml", content: COMPOSE }],
  };
  const imageUpdates = createImageUpdatesService({
    store,
    clock,
    sources: [
      {
        port: {
          describe: () => ({ id: "reg", adapter: "registry", proposes: false }),
          listFindings: async () => ({ findings: [finding], notChecked: [], notComparable: 0 }),
        },
        bump: { repo: "owner/repo", base: "main", pathPrefix: "" },
        desiredState: desired,
      },
    ],
  });
  await imageUpdates.read();
  const forge = createStubForge({ "owner/repo@main:shop/compose.yaml": COMPOSE });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    imageUpdates,
    forgeChange: { port: forge, repos: ["owner/repo"] },
  } as unknown as OperationServices;
  const proposer = createImageBumpProposer({
    store,
    registry: operationRegistry,
    services: () => services,
    clock,
  });
  const confirmations = createQaConfirmations({
    store,
    registry: operationRegistry,
    services: () => services,
    clock,
  });
  return { store, proposer, confirmations, imageUpdates, forge };
};

describe("createImageBumpProposer", () => {
  it("puts one pending confirmation with the diff on a new conversation answer", async () => {
    const { proposer, store } = await setup();
    const out = await proposer.propose(operator, ID);
    expect(out.confirmation.state).toBe("pending");
    expect(out.confirmation.operation).toBe("image_open_bump_pr");
    expect(out.confirmation.diff?.lines.some((l) => l.text.includes("5.0.0"))).toBe(true);
    const answer = await getAnswerRecord(store, out.answerId);
    expect(answer?.confirmation?.id).toBe(out.confirmation.id);
    expect(answer?.state).toBe("answered");
  });

  it("is settled by the existing confirm flow: a draft pull request opens and the update has a proposal", async () => {
    const { proposer, confirmations, imageUpdates, forge } = await setup();
    const out = await proposer.propose(operator, ID);
    const settled = await confirmations.confirm(operator, out.answerId, out.confirmation.id);
    expect(settled.state).toBe("confirmed");
    expect(settled.link?.href).toMatch(/\/pull\/1$/);
    expect(forge.opened).toHaveLength(1);
    const view = await imageUpdates.get(ID);
    expect(view?.proposal?.number).toBe(1);
    expect(view?.canBump).toBe(false);
  });

  it("refuses an agent and an unknown update, and offers nothing for one that has a proposal", async () => {
    const { proposer, confirmations } = await setup();
    await expect(proposer.propose(agent, ID)).rejects.toMatchObject({ code: "forbidden" });
    await expect(proposer.propose(operator, `${IMAGE}@9.9.9`)).rejects.toMatchObject({
      code: "not-found",
    });
    const out = await proposer.propose(operator, ID);
    await confirmations.confirm(operator, out.answerId, out.confirmation.id);
    await expect(proposer.propose(operator, ID)).rejects.toMatchObject({ code: "bad-input" });
  });
});
