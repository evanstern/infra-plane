// Certificate renewal operations (spec 111 R7, ADR-0094): `list_cert_renewals` reads the declared
// renewal entries, so an agent can see which expiring certificates have a renew command before it
// proposes a `cert.renew` plan through `plan_change`. Read only; the plan is approved and applied
// by an operator. Nothing here runs a command or reads a host.
import type { CertRenewalListView } from "@infra-plane/contracts";
import { z } from "zod";
import { argvLine } from "../../domain/cert-renewal.js";
import { GateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const listCertRenewals = defineOperation({
  id: "list_cert_renewals",
  description:
    "Lists the declared certificate renewals: for each one the expiry item it covers (an item id " +
    "from list_expiry), the host and runbook account the commands run as, the exact renew command " +
    "and the reload command that follows it, and the time budget per command. A certificate with " +
    "no entry here cannot be renewed through infra-plane. To renew one, propose plan_change with " +
    "action cert.renew and params {item}; an operator approves and applies it. The renewal counts " +
    "as done only when the expiry watch then sees a later expiry.",
  input: z.object({
    item: z.string().min(1).optional().describe("Only the entry covering this expiry item id."),
  }),
  effect: "read",
  requires: { port: "certRenewal", feature: "configured" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ item: a.item ?? null }) },
  evidence: { target: () => "cert-renewal" },
  run: async ({ services }, a): Promise<CertRenewalListView> => {
    const port = services.certRenewal;
    if (!port)
      throw refusalOf(new GateError("unsupported", "Certificate renewal is not configured."));
    return {
      configured: true,
      renewals: port
        .targets()
        .filter((t) => a.item === undefined || t.item === a.item)
        .map((t) => ({
          id: t.id,
          item: t.item,
          host: t.host,
          account: t.account,
          renew: argvLine(t.renew),
          reload: t.reload ? argvLine(t.reload) : null,
          timeoutSec: t.timeoutSec,
          kind: port.kind,
        })),
    };
  },
});
