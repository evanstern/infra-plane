// Spec 115: a write call made with a per-call credential authenticates with that credential, not the
// configured token; without one the configured token is used as before.
import { createServer } from "node:http";
import { createIssuedCredential } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";

const serve = async () => {
  const seen: { method: string; url: string; auth: string }[] = [];
  const server = createServer((req, res) => {
    seen.push({
      method: req.method ?? "",
      url: req.url ?? "",
      auth: String(req.headers.authorization ?? ""),
    });
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: "UPID:node-a:1:1:1:qmstart:101:u@pve:" }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    seen,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};

describe("per-call credentials", () => {
  it("authenticates a write with the credential and the next one with the configured token", async () => {
    const srv = await serve();
    try {
      const configured = `cfg-${Math.random().toString(36).slice(2)}`;
      const minted = `minted-${Math.random().toString(36).slice(2)}`;
      const hv = createProxmoxHypervisor({
        baseUrl: srv.url,
        tokenId: "infra-plane@pve!ci",
        tokenSecret: configured,
      });
      const credential = createIssuedCredential(
        { id: "root@pam!ip-aaaaaaaaaaaa", kind: "proxmox", expiresAt: new Date(Date.now() + 1000) },
        `root@pam!ip-aaaaaaaaaaaa=${minted}`,
      );
      const ref = { node: "node-a", vmid: 101 };
      await hv.start(ref, { credential });
      await hv.shutdown(ref, { credential });
      await hv.start(ref);
      expect(srv.seen.map((s) => s.auth)).toEqual([
        `PVEAPIToken=root@pam!ip-aaaaaaaaaaaa=${minted}`,
        `PVEAPIToken=root@pam!ip-aaaaaaaaaaaa=${minted}`,
        `PVEAPIToken=infra-plane@pve!ci=${configured}`,
      ]);
    } finally {
      await srv.close();
    }
  });
});
