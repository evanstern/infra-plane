import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistrySource, registryOf } from "../src/index.js";
import { type FakeRegistry, startFakeRegistry } from "./fake-registry.js";

const soon = () => new Date(Date.now() + 10_000);
let reg: FakeRegistry | null = null;
afterEach(async () => {
  await reg?.close();
  reg = null;
});

const desired = (host: string, images: Record<string, string>) =>
  createFakeDesiredState({
    id: "iac",
    stacks: [
      {
        host: "node-a",
        stack: "shop",
        units: Object.entries(images).map(([unit, image]) => ({
          name: unit,
          image: image.replace("HOST", host),
        })),
      },
    ],
  });

describe("registryOf", () => {
  it.each([
    ["registry.example.internal/team/web", "registry.example.internal", "team/web"],
    ["registry.example.internal:5000/web", "registry.example.internal:5000", "web"],
    ["nginx", "registry-1.docker.io", "library/nginx"],
    ["team/web", "registry-1.docker.io", "team/web"],
    ["docker.io/library/nginx", "registry-1.docker.io", "library/nginx"],
    ["docker.io/team/web", "registry-1.docker.io", "team/web"],
    ["localhost/web", "localhost", "web"],
  ])("%s", (image, host, name) => {
    expect(registryOf(image)).toEqual({ host, name });
  });
});

describe("registry adapter", () => {
  it("finds the highest comparable tag above the declared one and ranks the update type", async () => {
    reg = await startFakeRegistry({
      repos: {
        "team/web": ["4.2.0", "4.2.1", "4.3.0", "5.0.0", "latest", "5.1.0-rc1", "nightly"],
        "team/db": ["16-alpine", "17-alpine", "17", "16"],
      },
    });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { web: "HOST/team/web:4.2.0", db: "HOST/team/db:16-alpine" }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(
      r.findings.map(
        (f) => `${f.image.replace(reg?.host ?? "", "H")}@${f.candidate}:${f.updateType}`,
      ),
    ).toEqual(["H/team/db@17-alpine:major", "H/team/web@5.0.0:major"]);
    expect(r.findings[1]?.proposal).toBeNull();
    expect(r.findings[1]?.uses).toEqual([
      { host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: null },
    ]);
  });

  it("counts a declared tag that is not version-shaped and a unit with no tag as not comparable", async () => {
    reg = await startFakeRegistry({ repos: { "team/web": ["1.0.0", "2.0.0"] } });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, {
        a: "HOST/team/web:latest",
        b: "HOST/team/web",
        c: "HOST/team/web:release",
      }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings).toEqual([]);
    expect(r.notComparable).toBe(3);
  });

  it("names an image written with a variable as not checked", async () => {
    reg = await startFakeRegistry({ repos: {} });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/web:${TAG}" }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.notChecked).toEqual([
      { image: `${reg.host}/team/web:\${TAG}`, reason: "written with a variable" },
    ]);
  });

  it("answers the bearer challenge with basic credentials built at run time and never repeats them", async () => {
    const pass = ["p", Math.random().toString(36).slice(2), "w"].join("-");
    reg = await startFakeRegistry({
      repos: { "team/private": ["1.0.0", "1.1.0"] },
      secured: ["team/private"],
      basic: { user: "reader", pass },
    });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/private:1.0.0" }),
      registries: [{ host: reg.host, username: "reader", password: pass }],
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings[0]?.candidate).toBe("1.1.0");
    expect(JSON.stringify(r)).not.toContain(pass);
    expect(reg.tokenAuth[0]).toBe(`Basic ${Buffer.from(`reader:${pass}`).toString("base64")}`);
  });

  it("reports one refused image and goes on with the rest", async () => {
    reg = await startFakeRegistry({
      repos: { "team/pub": ["1.0.0", "1.0.1"], "team/locked": ["1.0.0", "2.0.0"] },
      secured: ["team/locked"],
      basic: { user: "reader", pass: ["x", "y"].join("") },
    });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/locked:1.0.0", b: "HOST/team/pub:1.0.0" }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings.map((f) => f.candidate)).toEqual(["1.0.1"]);
    expect(r.notChecked).toEqual([{ image: `${reg.host}/team/locked`, reason: "not authorised" }]);
  });

  it("follows paging", async () => {
    reg = await startFakeRegistry({
      repos: { "team/web": ["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0"] },
      pageSize: 2,
    });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/web:1.0.0" }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings[0]?.candidate).toBe("1.4.0");
    expect(reg.seen.filter((s) => s.includes("tags/list"))).toHaveLength(3);
  });

  it("lists an image's tags once per read, whatever the units that use it", async () => {
    reg = await startFakeRegistry({ repos: { "team/web": ["1.0.0", "1.1.0"] } });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/web:1.0.0", b: "HOST/team/web:1.0.0" }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]?.uses).toHaveLength(2);
    expect(reg.seen).toHaveLength(1);
  });

  it("stops at the request budget and names what it did not check", async () => {
    reg = await startFakeRegistry({
      repos: {
        "team/a": ["1.0.0", "1.1.0"],
        "team/b": ["1.0.0", "1.1.0"],
        "team/c": ["1.0.0", "1.1.0"],
      },
    });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, {
        a: "HOST/team/a:1.0.0",
        b: "HOST/team/b:1.0.0",
        c: "HOST/team/c:1.0.0",
      }),
      budget: 2,
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings).toHaveLength(2);
    expect(r.notChecked).toEqual([{ image: `${reg.host}/team/c`, reason: "request budget used" }]);
    expect(reg.seen).toHaveLength(2);
  });

  it("names a rate-limited image and stops asking that registry", async () => {
    reg = await startFakeRegistry({
      repos: {
        "team/a": ["1.0.0", "1.1.0"],
        "team/b": ["1.0.0", "1.1.0"],
        "team/c": ["1.0.0", "1.1.0"],
      },
      limited: ["team/b"],
    });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, {
        a: "HOST/team/a:1.0.0",
        b: "HOST/team/b:1.0.0",
        c: "HOST/team/c:1.0.0",
      }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings.map((f) => f.image.split("/").pop())).toEqual(["a"]);
    expect(r.notChecked.map((n) => [n.image.split("/").pop(), n.reason])).toEqual([
      ["b", "rate-limited"],
      ["c", "rate-limited"],
    ]);
  });

  it("fills release-note URLs from the first template whose glob matches", async () => {
    reg = await startFakeRegistry({ repos: { "team/web": ["1.0.0", "1.1.0"] } });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/web:1.0.0" }),
      releaseNotes: [
        { image: "*/other", url: "https://wrong.example.internal" },
        { image: "*/team/*", url: "https://notes.example.internal/{name}/releases/{candidate}" },
      ],
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings[0]?.notes).toEqual({
      text: null,
      url: "https://notes.example.internal/web/releases/1.1.0",
    });
  });

  it("merges two declared tags of one image that point at one candidate", async () => {
    reg = await startFakeRegistry({ repos: { "team/web": ["1.0.0", "1.1.0", "2.0.0"] } });
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired(reg.host, { a: "HOST/team/web:1.0.0", b: "HOST/team/web:1.1.0" }),
      plainHttp: true,
    });
    const r = await source.listFindings(soon());
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]?.uses.map((u) => u.unit)).toEqual(["a", "b"]);
  });

  it("fails the read when no registry can be reached", async () => {
    const source = createRegistrySource({
      id: "reg",
      desiredState: desired("127.0.0.1:1", { a: "HOST/team/web:1.0.0" }),
      plainHttp: true,
    });
    await expect(source.listFindings(soon())).rejects.toMatchObject({ code: "Unreachable" });
  });
});
