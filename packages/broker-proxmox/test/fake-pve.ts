// A fake Proxmox VE API for the broker's tests: the token, ACL and delete routes the broker uses.
// It checks the root token's header, keeps the tokens it created and their ACLs, and expires none
// by itself (the test reads `expire`). Every secret-looking string is built at run time.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";

export interface FakeToken {
  readonly userid: string;
  readonly name: string;
  readonly value: string;
  readonly expire: number;
  readonly privsep: number;
  readonly comment: string;
}

export interface FakePve {
  readonly baseUrl: string;
  readonly rootValue: string;
  readonly tokens: Map<string, FakeToken>;
  /** ACL entries as `path|roles|tokens`. */
  readonly acl: string[];
  /** Every request as `METHOD path`. */
  readonly requests: string[];
  /** Makes the next ACL write fail with this status. */
  failAclWith(status: number | null): void;
  close(): Promise<void>;
}

export const startFakePve = async (): Promise<FakePve> => {
  const rootSecret = randomBytes(16).toString("hex");
  const rootValue = `root@pam!ip-root=${rootSecret}`;
  const tokens = new Map<string, FakeToken>();
  const acl: string[] = [];
  const requests: string[] = [];
  let aclFail: number | null = null;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      const path = url.pathname.replace(/^\/api2\/json/, "");
      requests.push(`${req.method} ${path}`);
      const send = (status: number, data: unknown, message = "") => {
        res.statusMessage = message || (status === 200 ? "OK" : "Error");
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data }));
      };
      if (req.headers.authorization !== `PVEAPIToken=${rootValue}`) {
        return send(401, null, "no ticket");
      }
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      const tokenRoute = /^\/access\/users\/([^/]+)\/token\/([^/]+)$/.exec(path);
      if (tokenRoute && req.method === "POST") {
        const userid = decodeURIComponent(tokenRoute[1] as string);
        const name = tokenRoute[2] as string;
        const key = `${userid}!${name}`;
        if (tokens.has(key)) return send(500, null, "token already exists");
        const value = `${randomBytes(8).toString("hex")}-minted`;
        tokens.set(key, {
          userid,
          name,
          value,
          expire: Number(form.get("expire") ?? 0),
          privsep: Number(form.get("privsep") ?? 0),
          comment: form.get("comment") ?? "",
        });
        return send(200, {
          "full-tokenid": key,
          info: { expire: Number(form.get("expire")) },
          value,
        });
      }
      if (tokenRoute && req.method === "DELETE") {
        const key = `${decodeURIComponent(tokenRoute[1] as string)}!${tokenRoute[2]}`;
        if (!tokens.delete(key)) return send(500, null, `no such token '${tokenRoute[2]}'`);
        for (let i = acl.length - 1; i >= 0; i--) if (acl[i]?.endsWith(`|${key}`)) acl.splice(i, 1);
        return send(200, null);
      }
      if (path === "/access/acl" && req.method === "PUT") {
        if (aclFail !== null) {
          const status = aclFail;
          aclFail = null;
          return send(status, null, "ACL refused");
        }
        acl.push(`${form.get("path")}|${form.get("roles")}|${form.get("tokens")}`);
        return send(200, null);
      }
      return send(404, null, "not found");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    rootValue,
    tokens,
    acl,
    requests,
    failAclWith: (s) => {
      aclFail = s;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};
