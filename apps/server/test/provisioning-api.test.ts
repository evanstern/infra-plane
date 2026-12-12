// Spec 076 T011: provisioning over HTTP with the demo fakes (IP_IAC=fake): the profile list with
// its pickers, a preview, the confirm card of "Open draft PR" and its settle, the proposal list,
// the Inbox item, a merge through the demo control, the apply plan through the gate and the VM in
// the fake hypervisor, the Timeline events and the templates. No forge, tool or host is contacted.
import {
  confirmationViewSchema,
  hvTemplatesResponseSchema,
  inboxListSchema,
  planSchema,
  provisioningProfilesResponseSchema,
  vmPreviewSchema,
  vmProposalSchema,
  vmProposalsResponseSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const enc = encodeURIComponent;

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const api = (h: Harness, op: Operator, method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const values = {
  name: "demo-api-vm",
  node: "node-a",
  template: "demo-template",
  cores: 2,
  memory: 2048,
};

describe("provisioning over HTTP with the demo fakes", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness({ configEnv: { IP_IAC: "fake" } });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("lists the demo profile as available with the hypervisor's options", async () => {
    const res = await api(h, op, "GET", "/api/provisioning/profiles");
    expect(res.status).toBe(200);
    const { profiles } = provisioningProfilesResponseSchema.parse(await res.json());
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ id: "demo-vm", available: true, hasCloudInit: true });
    const node = profiles[0]?.fields.find((f) => f.field.name === "node");
    expect(node?.options).toEqual(["node-a", "node-b"]);
  });

  it("previews the file, the cloud-init and one resource to add; a bad field names the field", async () => {
    const res = await api(h, op, "POST", "/api/provisioning/preview", {
      profile: "demo-vm",
      values,
    });
    expect(res.status).toBe(200);
    const preview = vmPreviewSchema.parse(await res.json());
    expect(preview.file.path).toBe("vms/demo-api-vm.tf");
    expect(preview.speculative).toMatchObject({ state: "planned" });
    expect(preview.cloudInit?.content).toContain("hostname:");

    const bad = await api(h, op, "POST", "/api/provisioning/preview", {
      profile: "demo-vm",
      values: { ...values, cores: 99 },
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({
      error: { code: "vm.field_invalid", details: { field: "cores" } },
    });
    const taken = await api(h, op, "POST", "/api/provisioning/preview", {
      profile: "demo-vm",
      values: { ...values, name: "demo-web" },
    });
    expect(await taken.json()).toMatchObject({ error: { code: "vm.name_taken" } });
    expect(
      (await api(h, op, "POST", "/api/provisioning/preview", { profile: "nope", values })).status,
    ).toBe(400);
  });

  it("an agent key is not accepted on /api", async () => {
    const res = await h.app.request("/api/provisioning/profiles", {
      headers: { authorization: "Bearer not-a-session" },
    });
    expect(res.status).toBe(401);
  });

  it("propose prepares a confirm card; confirming opens the draft pull request; then merge, plan, apply", async () => {
    const proposed = await api(h, op, "POST", "/api/provisioning/propose", {
      profile: "demo-vm",
      values,
    });
    expect(proposed.status).toBe(200);
    const { answerId, confirmation } = (await proposed.json()) as {
      answerId: string;
      confirmation: unknown;
    };
    const card = confirmationViewSchema.parse(confirmation);
    expect(card).toMatchObject({ state: "pending", operation: "vm_propose" });
    expect(card.note).toContain("1 to add");
    expect(
      vmProposalsResponseSchema.parse(await (await api(h, op, "GET", "/api/vm-proposals")).json())
        .proposals,
    ).toEqual([]);

    const base = `/api/qa/answers/${enc(answerId)}/confirmations/${enc(card.id)}`;
    const confirmed = await api(h, op, "POST", `${base}/confirm`, {});
    expect(confirmed.status).toBe(200);
    const settled = confirmationViewSchema.parse(await confirmed.json());
    expect(settled.state).toBe("confirmed");
    expect(settled.link?.href).toMatch(/\/example\/infra\/pull\/\d+$/);

    const list = vmProposalsResponseSchema.parse(
      await (await api(h, op, "GET", "/api/vm-proposals")).json(),
    );
    expect(list.proposals).toHaveLength(1);
    const proposal = list.proposals[0];
    if (!proposal) throw new Error("expected a proposal");
    expect(proposal).toMatchObject({ name: "demo-api-vm", state: "open" });
    const one = vmProposalSchema.parse(
      await (await api(h, op, "GET", `/api/vm-proposals/${enc(proposal.id)}`)).json(),
    );
    expect(one.id).toBe(proposal.id);
    expect((await api(h, op, "GET", "/api/vm-proposals/nope")).status).toBe(404);

    // The Inbox shows the open proposal with "Review pull request".
    const inbox = inboxListSchema.parse(await (await api(h, op, "GET", "/api/inbox")).json());
    const item = inbox.groups
      .flatMap((g) => g.items)
      .find((i) => i.id === `vm.proposal:${proposal.id}`);
    expect(item?.action).toMatchObject({ label: "Review pull request", href: proposal.pr.url });

    // The pull request merges on the forge; the proposals read moves the item on.
    h.provisioning?.demo?.merge(proposal.pr.number);
    const created = await api(h, op, "POST", "/api/schedules", {
      title: "VM proposals",
      jobKind: "vm-proposals.read",
      cadence: { kind: "every", n: 1, unit: "days" },
    });
    expect(created.status).toBe(201);
    const scheduleId = ((await created.json()) as { id: string }).id;
    expect((await api(h, op, "POST", `/api/schedules/${enc(scheduleId)}/run`)).status).toBe(200);
    await h.scheduler.idle();
    const merged = vmProposalSchema.parse(
      await (await api(h, op, "GET", `/api/vm-proposals/${enc(proposal.id)}`)).json(),
    );
    expect(merged.state).toBe("merged");
    const inbox2 = inboxListSchema.parse(await (await api(h, op, "GET", "/api/inbox")).json());
    const item2 = inbox2.groups
      .flatMap((g) => g.items)
      .find((i) => i.id === `vm.proposal:${proposal.id}`);
    expect(item2?.action.label).toBe("Plan apply");
    expect(item2?.action.href).toBe(`/estate/vms/proposals/${enc(proposal.id)}`);

    // Plan the apply, approve it as the operator and apply: the VM appears.
    const plan = await api(h, op, "POST", "/api/plans", {
      action: "iac.apply",
      params: { proposal: proposal.id },
    });
    expect(plan.status).toBe(201);
    const p = planSchema.parse(await plan.json());
    expect(p.target).toMatchObject({ kind: "iac", proposalId: proposal.id });
    expect(p.previews?.map((x) => x.kind)).toContain("iac-plan");
    const approved = await api(h, op, "POST", `/api/plans/${enc(p.id)}/approve`, {
      planVersion: p.version,
    });
    expect(approved.status).toBe(200);
    const applied = await api(h, op, "POST", `/api/plans/${enc(p.id)}/apply`, { waitSec: 20 });
    expect(applied.status).toBe(200);
    await h.gate.idle();
    const done = planSchema.parse(
      await (await api(h, op, "GET", `/api/plans/${enc(p.id)}`)).json(),
    );
    expect(done.status).toBe("applied");
    expect((await h.hypervisor.listVms()).map((v) => v.name)).toContain("demo-api-vm");
    const after = vmProposalSchema.parse(
      await (await api(h, op, "GET", `/api/vm-proposals/${enc(proposal.id)}`)).json(),
    );
    expect(after.state).toBe("provisioned");

    const timeline = (await (await api(h, op, "GET", "/api/timeline")).json()) as {
      events: { kind: string }[];
    };
    const kinds = timeline.events.map((e) => e.kind);
    expect(kinds).toContain("vm.proposed");
    expect(kinds).toContain("iac.applied");
  });

  it("lists the hypervisor's templates with their clones", async () => {
    const res = await api(h, op, "GET", "/api/hypervisor/templates");
    expect(res.status).toBe(200);
    const body = hvTemplatesResponseSchema.parse(await res.json());
    expect(body.supported).toBe(true);
    expect(body.templates.find((t) => t.name === "demo-template")).toMatchObject({
      node: "node-a",
      clones: [9004],
    });
  });
});

describe("provisioning without a profile", () => {
  it("answers empty lists and refuses a preview", async () => {
    const h = await startHarness();
    try {
      const op = await operatorOf(h);
      expect(await (await api(h, op, "GET", "/api/provisioning/profiles")).json()).toEqual({
        profiles: [],
      });
      expect(await (await api(h, op, "GET", "/api/vm-proposals")).json()).toEqual({
        proposals: [],
      });
      const res = await api(h, op, "POST", "/api/provisioning/preview", {
        profile: "x",
        values: {},
      });
      expect(res.status).toBe(422);
    } finally {
      await h.close();
    }
  });
});
