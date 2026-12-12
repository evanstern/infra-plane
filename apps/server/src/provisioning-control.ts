// Demo only (IP_IAC=fake, IP_PROVISIONING_CONTROL_PORT): an HTTP port that plays the forge's merge
// of a fake pull request "out of band" (spec 076 quickstart step 3 and the e2e walk).
//
//   POST /pulls/:number/merge   marks the pull request merged and commits its file into the checkout
//   POST /pulls/:number/close   marks the pull request closed without merging
import { createServer, type Server } from "node:http";
import type { ProvisioningDemo } from "./provisioning-wiring.js";

export interface ProvisioningControl {
  readonly port: number;
  close(): Promise<void>;
}

/**
 * Starts the control port named by IP_PROVISIONING_CONTROL_PORT, if any. It exists only with the
 * demo's fake IaC (IP_IAC=fake); with a real one the variable is refused.
 */
export const startConfiguredProvisioningControl = async (
  demo: Pick<ProvisioningDemo, "merge" | "close"> | null | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<ProvisioningControl | null> => {
  const value = env.IP_PROVISIONING_CONTROL_PORT;
  if (!value) return null;
  if (!demo) throw new Error("IP_PROVISIONING_CONTROL_PORT is only allowed with IP_IAC=fake");
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("IP_PROVISIONING_CONTROL_PORT must be a port number");
  }
  const control = await startProvisioningControl(demo, port);
  console.log(`fake provisioning control listening on :${control.port}`);
  return control;
};

export const startProvisioningControl = (
  demo: Pick<ProvisioningDemo, "merge" | "close">,
  port: number,
): Promise<ProvisioningControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      const parts = new URL(req.url ?? "/", "http://localhost").pathname.split("/").filter(Boolean);
      const number = Number(parts[1]);
      const action = parts[2];
      if (
        req.method !== "POST" ||
        parts[0] !== "pulls" ||
        !Number.isInteger(number) ||
        (action !== "merge" && action !== "close")
      ) {
        return void res.writeHead(404).end("not found\n");
      }
      try {
        const body =
          action === "merge" ? demo.merge(number) : (demo.close(number), { number, closed: true });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      } catch {
        res.writeHead(404).end("no such pull request\n");
      }
    });
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      const addr = server.address();
      resolve({
        port: typeof addr === "object" && addr ? addr.port : port,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
