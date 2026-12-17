// Settings → MCP servers → Callers and delegation (spec 180): whether OAuth callers are on, who
// issues their tokens, and which delegation adapters the deployment turned on. Read only: all of it is set in
// the deployment config. No key, secret or token appears here, only names and on or off.
import type { GatewayCallerAuthStatus } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { getGatewayCallers } from "~/lib/api";
import { DetailList } from "./settings-row";

export function GatewayCallersPanel({ status }: { status: GatewayCallerAuthStatus }) {
  const { oauth, delegation } = status;
  return (
    <div className="space-y-4" data-testid="gateway-callers">
      <h3 className="text-sm font-semibold">Callers and delegation</h3>
      <p className="text-sm text-muted-foreground">
        Agents sign in with a key or, when turned on, an OAuth token from your identity provider. An
        upstream can use a short-lived token for the caller instead of a shared header. Both are off
        until the deployment config turns them on; see docs/identity/oauth-callers.md.
      </p>
      <DetailList
        items={[
          [
            "OAuth callers",
            <span key="o" data-testid="oauth-state">
              {oauth.enabled ? "on" : "off"}
            </span>,
          ],
          ...(oauth.enabled
            ? ([
                ["Issuer", <code key="i">{oauth.issuer}</code>],
                ["Audience", <code key="a">{oauth.audience}</code>],
                ["Upstreams claim", <code key="c">{oauth.upstreamsClaim}</code>],
              ] as [string, React.ReactNode][])
            : []),
          [
            "Delegation adapters",
            <span key="d" data-testid="delegation-adapters">
              {delegation.adapters.length > 0 ? delegation.adapters.join(", ") : "none"}
            </span>,
          ],
        ]}
      />
    </div>
  );
}

/** Loads the status; a failed load is said, quietly, beside the servers. */
export function GatewayCallersCard() {
  const [status, setStatus] = useState<GatewayCallerAuthStatus | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getGatewayCallers().then(setStatus, () => setFailed(true));
  }, []);
  if (status === null) {
    return failed ? (
      <p className="text-sm text-muted-foreground">Caller authentication could not be loaded.</p>
    ) : null;
  }
  return <GatewayCallersPanel status={status} />;
}
