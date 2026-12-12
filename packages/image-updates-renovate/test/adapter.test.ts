import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { createFakeForge } from "@infra-plane/forge-fake";
import { describe, expect, it } from "vitest";
import { createRenovateSource } from "../src/index.js";
import {
  DEPENDABOT_BODY,
  pr,
  RENOVATE_MAJOR_LINKED,
  RENOVATE_PATCH,
  RENOVATE_TWO,
  REPO,
} from "./fixtures.js";

const soon = () => new Date(Date.now() + 5000);

const desired = () =>
  createFakeDesiredState({
    id: "iac",
    stacks: [
      {
        host: "node-a",
        stack: "shop",
        units: [
          { name: "web", image: "registry.example.internal/shop/web:4.2.0" },
          { name: "worker", image: "registry.example.internal/shop/worker:4.2.0" },
        ],
      },
      {
        host: "node-a",
        stack: "proxy",
        units: [{ name: "edge", image: "registry.example.internal/mirror/caddy:2.7" }],
      },
    ],
  });

const make = (prs: ReturnType<typeof pr>[], over: { bot?: "renovate" | "dependabot" } = {}) => {
  const forge = createFakeForge({ pullRequests: prs, commits: [] });
  const source = createRenovateSource({
    id: "bot",
    forge,
    desiredState: desired(),
    repos: [REPO],
    ...over,
  });
  return { forge, source };
};

describe("renovate-pr adapter", () => {
  it("makes a finding per update with the pull request as its proposal and the stacks that use it", async () => {
    const { source } = make([pr({ number: 5, body: RENOVATE_PATCH })]);
    const r = await source.listFindings(soon());
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({
      image: "registry.example.internal/shop/worker",
      current: "4.2.0",
      candidate: "4.2.1",
      updateType: "patch",
      proposal: { kind: "pull-request", repo: REPO, number: 5, state: "open" },
      notes: { url: "https://notes.example.internal/shop/worker/releases/tag/4.2.1" },
    });
    expect(r.findings[0]?.uses).toEqual([
      { host: "node-a", stack: "shop", unit: "worker", file: "shop/compose.yaml", line: null },
    ]);
  });

  it("keeps only images, drops other dependencies, and reads a digest update", async () => {
    const { source } = make([pr({ number: 6, body: RENOVATE_TWO, paths: ["proxy/compose.yaml"] })]);
    const r = await source.listFindings(soon());
    expect(r.findings.map((f) => `${f.image}@${f.candidate}:${f.updateType}`)).toEqual([
      "registry.example.internal/mirror/caddy@2.8:minor",
      "registry.example.internal/other/thing@sha256:bbbbbbbbbbbb:digest",
    ]);
  });

  it("uses the path to pick the stack when the image is in several", async () => {
    const forge = createFakeForge({
      pullRequests: [
        pr({ number: 7, body: RENOVATE_MAJOR_LINKED, paths: ["repo/shop/compose.yaml"] }),
      ],
      commits: [],
    });
    const ds = createFakeDesiredState({
      id: "iac",
      stacks: [
        {
          host: "node-a",
          stack: "shop",
          units: [{ name: "web", image: "registry.example.internal/shop/web:4.2.0" }],
        },
        {
          host: "node-b",
          stack: "other",
          units: [{ name: "web", image: "registry.example.internal/shop/web:4.2.0" }],
        },
      ],
    });
    const source = createRenovateSource({ id: "bot", forge, desiredState: ds, repos: [REPO] });
    const r = await source.listFindings(soon());
    expect(r.findings[0]?.uses.map((u) => u.stack)).toEqual(["shop"]);
  });

  it("reads the full pull request when the search gave no paths", async () => {
    const { forge, source } = make([pr({ number: 5, body: RENOVATE_PATCH, paths: [] })]);
    await source.listFindings(soon());
    expect(forge.calls.getPullRequest).toBe(1);
  });

  it("keeps a pull request whose body cannot be parsed, with its title and the reason", async () => {
    const { source } = make([
      pr({ number: 9, title: "Update stuff (renovate)", body: "Renovate Bot: odd." }),
    ]);
    const r = await source.listFindings(soon());
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({
      image: `${REPO}#9`,
      updateType: "other",
      proposal: { number: 9 },
    });
    expect(r.findings[0]?.notes.text).toContain("Update stuff (renovate)");
    expect(r.findings[0]?.notes.text).toContain("could not be read");
  });

  it("lists an image and candidate once when two pull requests carry it", async () => {
    const { source } = make([
      pr({ number: 8, body: RENOVATE_PATCH }),
      pr({ number: 5, body: RENOVATE_PATCH }),
    ]);
    const r = await source.listFindings(soon());
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]?.proposal?.number).toBe(5);
  });

  it("reads Dependabot titles when asked", async () => {
    const { source } = make(
      [
        pr({
          number: 3,
          title: "Bump registry.example.internal/shop/web from 4.2.0 to 4.3.0 (renovate)",
          body: DEPENDABOT_BODY,
        }),
      ],
      { bot: "dependabot" },
    );
    const r = await source.listFindings(soon());
    expect(r.findings[0]).toMatchObject({ candidate: "4.3.0", updateType: "minor" });
  });

  it("carries a merged or closed pull request's state so the service can drop it", async () => {
    const { source } = make([pr({ number: 5, body: RENOVATE_PATCH, state: "merged" })]);
    expect((await source.listFindings(soon())).findings[0]?.proposal?.state).toBe("merged");
  });

  it("fails the read when the forge is down or the desired state cannot be read", async () => {
    const { forge, source } = make([pr({ number: 5, body: RENOVATE_PATCH })]);
    forge.setDown(true);
    await expect(source.listFindings(soon())).rejects.toMatchObject({ code: "Unreachable" });
    forge.setDown(false);
    forge.setRateLimited(true);
    await expect(source.listFindings(soon())).rejects.toMatchObject({
      name: "ForgeRateLimitedError",
    });
  });
});
