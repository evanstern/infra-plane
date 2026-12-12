// The vm-proposals.read job kind (spec 076, effect read): reads the pull request state of every
// open VM proposal, so a merge moves its Inbox item on without anyone opening the page. It writes
// nothing but the proposal's own state (which is what a page open does too).
import { z } from "zod";
import { defineJob, type JobKind } from "../scheduler/job-types.js";
import type { ProvisioningService } from "./service.js";

export const VM_PROPOSALS_READ_JOB_ID = "vm-proposals.read";

export const createVmProposalsReadJob = (
  provisioning: Pick<ProvisioningService, "refresh">,
): JobKind =>
  defineJob({
    id: VM_PROPOSALS_READ_JOB_ID,
    title: "Read the pull requests of open VM proposals",
    input: z.object({}).strict(),
    effect: "read",
    async run() {
      const r = await provisioning.refresh();
      return {
        outcome: "succeeded",
        summary: `${r.checked} open proposal${r.checked === 1 ? "" : "s"} read, ${r.changed} changed`,
        rows: [{ checked: r.checked, changed: r.changed }],
      };
    },
  });
