import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type DnsChange, isNetworkError } from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import { createPiholeDns, type PiholeOptions } from "../src/index.js";
import { type FakePihole, startFakePihole } from "./fake-pihole.js";

const PW = `pw-${randomBytes(8).toString("hex")}`;
const future = (ms = 10_000) => new Date(Date.now() + ms);
let server: FakePihole | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

const make = async (over: Partial<PiholeOptions> = {}, pw = PW) => {
  server = await startFakePihole(PW);
  return createPiholeDns({
    id: "lan",
    url: server.url,
    passwordEnv: "PIHOLE_TEST_PW",
    env: { PIHOLE_TEST_PW: pw },
    ...over,
  });
};
const word = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  return isNetworkError(e) ? e.word : "other";
};
const add = (name: string, value: string, type: DnsChange["type"] = "A"): DnsChange => ({
  op: "add",
  name,
  type,
  value,
  previous: null,
  adopt: false,
});

describe("pihole adapter", () => {
  it("logs in with the app password once, sends the sid on every other call, and logs out", async () => {
    const p = await make();
    server?.hosts.push("192.0.2.5 a.example.internal");
    await p.listLive(future());
    const reqs = server?.requests ?? [];
    expect(reqs.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/auth",
      "GET /api/config/dns/hosts",
      "GET /api/config/dns/cnameRecords",
      "DELETE /api/auth",
    ]);
    expect(JSON.parse(reqs[0]?.body ?? "{}")).toEqual({ password: PW });
    expect(reqs[0]?.sid).toBeNull();
    for (const r of reqs.slice(1)) expect(r.sid).toBe("sid-test-1");
    // The password appears in the auth body and nowhere else.
    for (const r of reqs.slice(1)) {
      expect(r.body).not.toContain(PW);
      expect(r.path).not.toContain(PW);
    }
  });

  it("reads the password from a file, dropping the final newline", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ip-pihole-"));
    try {
      await writeFile(join(dir, "pw"), `${PW}\n`);
      const p = await make({ passwordEnv: "", passwordFile: join(dir, "pw") });
      await p.listLive(future());
      expect(JSON.parse(server?.requests[0]?.body ?? "{}")).toEqual({ password: PW });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("names a missing, wrong or unreadable credential `auth`, never echoing it", async () => {
    const wrong = await make({}, "not-the-password");
    const e = await wrong.listLive(future()).catch((x: unknown) => x);
    expect(isNetworkError(e, "auth")).toBe(true);
    expect((e as Error).message).not.toContain("not-the-password");
    expect((e as Error).message).not.toContain(PW);
    const none = await make({ env: {} });
    expect(await word(none.listLive(future()))).toBe("auth");
    const nofile = await make({ passwordEnv: "", passwordFile: "/nonexistent/pw" });
    expect(await word(nofile.listLive(future()))).toBe("auth");
    expect(server?.requests).toEqual([]);
  });

  it("maps server failures and a non-JSON answer to the words", async () => {
    const p = await make();
    server?.failures.set("GET /api/config/dns/hosts", 500);
    expect(await word(p.listLive(future()))).toBe("unreachable");
    server?.failures.clear();
    server?.failures.set("GET /api/config/dns/hosts", 403);
    expect(await word(p.listLive(future()))).toBe("auth");
    server?.failures.clear();
    if (server) server.garbage = true;
    expect(await word(p.listLive(future()))).toBe("unparseable");
    const down = createPiholeDns({
      id: "x",
      url: "http://127.0.0.1:1",
      passwordEnv: "P",
      env: { P: PW },
    });
    expect(await word(down.listLive(future()))).toBe("unreachable");
  });

  it("lists A, AAAA and CNAME records and lists a multi-name entry without editing it", async () => {
    const p = await make({ managed: () => ["multi.example.internal A"] });
    server?.hosts.push(
      "192.0.2.1 a.example.internal",
      "2001:db8::1 v6.example.internal",
      "192.0.2.9 multi.example.internal alias.example.internal",
    );
    server?.cnames.push("c.example.internal,a.example.internal");
    const live = await p.listLive(future());
    expect(live.map((r) => `${r.name} ${r.type} ${r.value}`)).toEqual([
      "a.example.internal A 192.0.2.1",
      "alias.example.internal A 192.0.2.9",
      "c.example.internal CNAME a.example.internal",
      "multi.example.internal A 192.0.2.9",
      "v6.example.internal AAAA 2001:db8::1",
    ]);
    const r = await p.apply(
      [
        {
          op: "remove",
          name: "multi.example.internal",
          type: "A",
          value: null,
          previous: "192.0.2.9",
          adopt: false,
        },
      ],
      future(),
    );
    expect(r[0]).toMatchObject({ ok: false, errorWord: "conflict" });
    expect(server?.hosts).toContain("192.0.2.9 multi.example.internal alias.example.internal");
  });

  it("puts and deletes through the documented paths", async () => {
    const p = await make();
    await p.apply(
      [
        add("a.example.internal", "192.0.2.5"),
        add("c.example.internal", "a.example.internal", "CNAME"),
      ],
      future(),
    );
    expect(server?.hosts).toEqual(["192.0.2.5 a.example.internal"]);
    expect(server?.cnames).toEqual(["c.example.internal,a.example.internal"]);
    const puts = (server?.requests ?? []).filter((r) => r.method === "PUT").map((r) => r.path);
    expect(puts).toEqual([
      "/api/config/dns/hosts/192.0.2.5%20a.example.internal",
      "/api/config/dns/cnameRecords/c.example.internal%2Ca.example.internal",
    ]);
    await p.apply(
      [
        {
          op: "remove",
          name: "a.example.internal",
          type: "A",
          value: null,
          previous: "192.0.2.5",
          adopt: false,
        },
      ],
      future(),
    );
    expect(server?.hosts).toEqual([]);
  });

  it("never removes a record that was not created or listed as managed", async () => {
    const p = await make();
    server?.hosts.push("192.0.2.77 printer.example.internal");
    const r = await p.apply(
      [
        {
          op: "remove",
          name: "printer.example.internal",
          type: "A",
          value: null,
          previous: "192.0.2.77",
          adopt: false,
        },
      ],
      future(),
    );
    expect(r[0]).toMatchObject({ ok: false, errorWord: "conflict" });
    expect(
      (server?.requests ?? []).some((x) => x.method === "DELETE" && x.path.includes("hosts/")),
    ).toBe(false);
    expect(server?.hosts).toEqual(["192.0.2.77 printer.example.internal"]);
  });

  it("refuses values that could break a path or do not fit the type, without calling the server", async () => {
    const p = await make();
    const r = await p.apply(
      [
        add("bad name.example.internal", "192.0.2.5"),
        add("a.example.internal", "192.0.2.5 evil.example.internal"),
        add("a.example.internal", "not-an-ip"),
        add("b.example.internal", "192.0.2.5", "AAAA"),
        add("c.example.internal", "x/../y", "CNAME"),
      ],
      future(),
    );
    expect(r.map((x) => x.errorWord)).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
    expect((server?.requests ?? []).filter((x) => x.method === "PUT")).toEqual([]);
  });

  it("puts the old record back when a change cannot write the new one", async () => {
    const p = await make({ managed: () => ["a.example.internal A"] });
    server?.hosts.push("192.0.2.5 a.example.internal");
    // The first PUT (the new value) fails; the restore PUT must then succeed.
    server?.failures.set("PUT /api/config/dns/hosts/192.0.2.6", 400);
    const r = await p.apply(
      [
        {
          op: "change",
          name: "a.example.internal",
          type: "A",
          value: "192.0.2.6",
          previous: "192.0.2.5",
          adopt: false,
        },
      ],
      future(),
    );
    expect(r[0]).toMatchObject({ ok: false, errorWord: "refused" });
    expect(server?.hosts).toEqual(["192.0.2.5 a.example.internal"]);
  });

  it("throws timeout for a deadline that has passed, before any request", async () => {
    const p = await make();
    expect(await word(p.listLive(new Date(Date.now() - 1)))).toBe("timeout");
    expect(
      await word(p.apply([add("a.example.internal", "192.0.2.5")], new Date(Date.now() - 1))),
    ).toBe("timeout");
    expect(server?.requests).toEqual([]);
  });
});
