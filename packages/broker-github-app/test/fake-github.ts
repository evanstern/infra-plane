// A fake GitHub API for the App broker's tests. It verifies the App JWT's RS256 signature against
// the public half of a key pair the test generated at run time, and keeps the installation tokens
// it handed out. No key or token is a literal in this repository.
import { createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";

export interface FakeGithub {
  readonly apiUrl: string;
  /** The App's private key (PEM), generated for this server. */
  readonly privateKeyPem: string;
  readonly appId: string;
  readonly installationId: string;
  /** Installation tokens by value, each with the body it was requested with. */
  readonly tokens: Map<string, { repositories: unknown; permissions: unknown }>;
  readonly requests: string[];
  /** JWT claims seen on App-authenticated calls. */
  readonly claims: { iat: number; exp: number; iss: string }[];
  close(): Promise<void>;
}

const decode = (part: string): unknown =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

export const startFakeGithub = async (): Promise<FakeGithub> => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const appId = "424242";
  const installationId = "9001";
  const tokens = new Map<string, { repositories: unknown; permissions: unknown }>();
  const requests: string[] = [];
  const claims: { iat: number; exp: number; iss: string }[] = [];

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      requests.push(`${req.method} ${req.url}`);
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(body === null ? undefined : JSON.stringify(body));
      };
      const bearer = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
      const isJwt = bearer.split(".").length === 3;
      let appOk = false;
      if (isJwt) {
        const [h, p, s] = bearer.split(".") as [string, string, string];
        const verify = createVerify("RSA-SHA256").update(`${h}.${p}`);
        const header = decode(h) as { alg?: string };
        const payload = decode(p) as { iat: number; exp: number; iss: string };
        if (
          header.alg === "RS256" &&
          verify.verify(publicPem, Buffer.from(s, "base64url")) &&
          payload.iss === appId
        ) {
          appOk = true;
          claims.push(payload);
        }
      }
      const body = Buffer.concat(chunks).toString("utf8");
      if (req.method === "GET" && /^\/repos\/[^/]+\/[^/]+\/installation$/.test(req.url ?? "")) {
        if (!appOk) return send(401, { message: "bad credentials" });
        return send(200, { id: Number(installationId) });
      }
      if (
        req.method === "POST" &&
        req.url === `/app/installations/${installationId}/access_tokens`
      ) {
        if (!appOk) return send(401, { message: "bad credentials" });
        const parsed = JSON.parse(body) as { repositories: unknown; permissions: unknown };
        const token = `ghs_${randomBytes(18).toString("hex")}`;
        tokens.set(token, parsed);
        return send(201, {
          token,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
          permissions: parsed.permissions,
        });
      }
      if (req.method === "DELETE" && req.url === "/installation/token") {
        if (!tokens.delete(bearer)) return send(401, { message: "bad credentials" });
        return send(204, null);
      }
      return send(404, { message: "not found" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");
  return {
    apiUrl: `http://127.0.0.1:${addr.port}`,
    privateKeyPem,
    appId,
    installationId,
    tokens,
    requests,
    claims,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};
