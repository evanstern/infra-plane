// The network.read job kind (spec 074, FR-007, effect read): reads every proxy and DNS instance
// against the declarations and reports which are out of sync. It writes nothing; the Inbox reads
// the same facts on its own, so a scheduled run only keeps the instances warm and leaves a line in
// the schedule's run history.
import { z } from "zod";
import { defineJob, type JobKind } from "../scheduler/job-types.js";
import type { NetworkService } from "./service.js";

export const NETWORK_READ_JOB_ID = "network.read";

export const createNetworkReadJob = (
  network: Pick<NetworkService, "drift" | "proxyIds" | "dnsIds">,
): JobKind =>
  defineJob({
    id: NETWORK_READ_JOB_ID,
    title: "Read proxy routes and DNS records",
    input: z.object({}).strict(),
    effect: "read",
    async run() {
      const total = network.proxyIds().length + network.dnsIds().length;
      const drift = await network.drift();
      return {
        outcome: "succeeded",
        summary: `${total} instance${total === 1 ? "" : "s"} read, ${drift.length} out of sync`,
        rows: drift.map((d) => ({
          instance: d.instance,
          kind: d.kind,
          changed: d.changed,
          missing: d.missing,
          extra: d.extra,
        })),
      };
    },
  });
