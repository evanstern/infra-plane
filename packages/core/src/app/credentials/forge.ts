// A forge-change port that opens each pull request with a short-lived credential (spec 115 D4):
// ask the broker for an installation credential limited to the repository and the permissions a
// pull request needs, pass it to the one write, revoke it in `finally`. With a broker that does
// not mint (the default) the port is returned unchanged. Fail closed: when the broker cannot
// issue, the write is not made.
import { PortError } from "../../ports/errors.js";
import type { ForgeChangePort } from "../../ports/forge-change.js";
import type { CredentialService } from "./service.js";

/** A pull request writes files and a pull request; GitHub adds metadata read itself. */
const PULL_REQUEST_PERMISSIONS = { contents: "write", pull_requests: "write" } as const;
const FORGE_TTL_SECONDS = 600;

export const withCredentialBroker = (
  port: ForgeChangePort,
  credentials: Pick<CredentialService, "issue" | "revoke" | "mints"> | undefined,
): ForgeChangePort => {
  if (!credentials || !credentials.mints("github")) return port;
  return {
    name: port.name,
    readFile: (req, deadline) => port.readFile(req, deadline),
    async openPullRequest(req, deadline, wopts) {
      let credential: Awaited<ReturnType<typeof credentials.issue>>;
      try {
        credential = await credentials.issue({
          kind: "github",
          request: {
            target: { kind: "github", repo: req.repo, permissions: PULL_REQUEST_PERMISSIONS },
            purpose: `open a pull request on ${req.repo}`,
            planId: null,
            ttlSeconds: FORGE_TTL_SECONDS,
          },
        });
      } catch (e) {
        throw new PortError(
          "Unreachable",
          `credentials.unavailable: ${e instanceof Error ? e.message : "no credential was issued"}`,
        );
      }
      try {
        return await port.openPullRequest(req, deadline, credential ? { credential } : wopts);
      } finally {
        if (credential) await credentials.revoke(credential, null);
      }
    },
  };
};
