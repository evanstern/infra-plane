// The cert family (spec 111, ADR-0094): `cert.renew` renews one declared certificate by running its
// renew command, and its reload command after that, on a host through the cert-renewal port, after
// an operator approved the plan that shows the exact argv lists. Plan time finds the renewal entry
// that covers the expiry item and the item's current not-after; the fingerprint holds that
// not-after and a hash of the commands, so a certificate renewed elsewhere, or an entry edited
// since, is drift. Apply runs the commands, asks the expiry watch to re-check that item now, and
// succeeds only when the new not-after is later than the planned one (ADR-0094 decision 3): exit
// code 0 with the old certificate still served is a failed apply. infra-plane takes no snapshot
// and has no inverse for a renewal.
import {
  type CertRenewParams,
  certRenewParamsSchema,
  type DeployPreview,
} from "@infra-plane/contracts";
import { renewalCommandsHash } from "../domain/cert-renewal.js";
import {
  type CertRenewalFingerprint,
  certRenewalDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  type CertRenewalPlanTarget,
  GateError,
  isCertRenewalTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import type { CertRenewalPort, CertRenewalTarget } from "../ports/cert-renewal.js";
import { isPortError } from "../ports/errors.js";
import { wordsTime } from "./brief-words.js";
import type { ExpiryService } from "./expiry/service.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { storeResultLine } from "./gate-family.js";

/** What the family needs: the renewal port and the expiry service it re-checks through. */
export interface CertGateOptions {
  readonly port: CertRenewalPort;
  readonly expiry: Pick<ExpiryService, "report" | "recheck">;
}

const counterRef = (renewalId: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:cert-renewal:${encodeURIComponent(renewalId)}`,
  target: { kind: "cert-renewal", renewalId },
});

const day = (iso: string): string => iso.slice(0, 10);

export const createCertFamily = (kit: GateKit, opts: CertGateOptions): ActionFamily => {
  const { port, expiry } = opts;

  const targetOf = (plan: PlanRecord): CertRenewalPlanTarget => {
    if (!isCertRenewalTarget(plan.target)) throw new Error(`plan ${plan.id} is not a cert plan`);
    return plan.target;
  };

  const paramsOf = (plan: PlanRecord): CertRenewParams => {
    const parsed = certRenewParamsSchema.safeParse(plan.params);
    if (!parsed.success) throw new Error(`plan ${plan.id} has no item`);
    return parsed.data;
  };

  const entryFor = (item: string): CertRenewalTarget | null =>
    port.targets().find((t) => t.item === item) ?? null;

  const itemNow = async (item: string) =>
    (await expiry.report()).items.find((i) => i.id === item) ?? null;

  const finish = async (
    plan: PlanRecord,
    step: PlanStep,
    status: PlanStep["status"],
    message: string,
  ): Promise<PlanStep["status"]> => {
    // The message becomes the plan's outcome and the audit entry's reason: no command output in it.
    const line = redactSecrets(message).slice(0, 500);
    await storeResultLine(kit, plan, step, `cert-renewal:${plan.id}`, line);
    await kit.setStep(plan.id, step.index, {
      status,
      taskRef: `cert-renewal:${plan.id}`,
      endedAt: kit.iso(),
      message: line,
    });
    return status;
  };

  return {
    noun: "certificate",
    owns: (action) => action === "cert.renew",

    async plan(input: PlanInput): Promise<PlannedChange> {
      const parsed = certRenewParamsSchema.safeParse(input.params ?? {});
      if (!parsed.success) {
        throw new GateError("bad-input", "cert.renew takes params.item, the expiry item to renew");
      }
      const { item: itemId } = parsed.data;
      const entry = entryFor(itemId);
      if (entry === null) {
        throw new GateError(
          "unsupported",
          "no renewal entry covers that certificate; declare one in IP_CERT_RENEWAL_FILE (docs/cert-renewal.md)",
        );
      }
      const item = await itemNow(itemId);
      if (item === null || item.kind !== "certificate") {
        throw new GateError(
          "bad-input",
          "the expiry watch does not report that item as a certificate",
        );
      }
      let text: string;
      try {
        text = await port.preview(entry.id);
      } catch (e) {
        if (isPortError(e)) {
          throw new GateError("unsupported", redactSecrets(e.message).slice(0, 300));
        }
        throw e;
      }
      const vmid = entry.host.startsWith("vm:") ? Number(entry.host.slice(3)) : null;
      const counter = await kit.ensureCounter(counterRef(entry.id));
      const preview: DeployPreview = {
        kind: "cert-renewal",
        ok: true,
        text: `certificate: ${item.subject}\nnot valid after: ${item.notAfter}\n${text}`,
        error: null,
        truncated: false,
      };
      const fingerprint: CertRenewalFingerprint = {
        notAfter: item.notAfter,
        commandsSha256: renewalCommandsHash(entry),
        timeoutSec: entry.timeoutSec,
        account: entry.account,
        targetCounter: counter,
      };
      return {
        target: {
          kind: "cert-renewal",
          renewalId: entry.id,
          item: itemId,
          entity: entry.host,
          account: entry.account,
          name: item.subject,
          vmid,
        },
        vmid,
        params: { item: itemId },
        steps: [
          newStep(0, "cert.renew", {
            renewalId: entry.id,
            entity: entry.host,
            account: entry.account,
            timeoutSec: entry.timeoutSec,
          }),
        ],
        fingerprint,
        destructive: false,
        brief: {
          title: `Renew the certificate ${item.subject}`,
          sentence: `Runs the renew${entry.reload ? " and reload" : ""} command${entry.reload ? "s" : ""} on ${entry.host}, then checks that the certificate now expires later.`,
          facts: [
            { label: "Certificate", value: item.subject },
            { label: "Expires now", value: wordsTime(new Date(item.notAfter), kit.timeZone) },
            { label: "Runs on", value: entry.host, detail: `As the account ${entry.account}` },
            {
              label: "Commands",
              value: entry.reload ? "Renew, then reload" : "Renew",
              detail: "The exact text is under Exactly what will run",
            },
            { label: "Done when", value: "The expiry watch sees a later expiry" },
            { label: "Cannot be undone", value: "No snapshot is taken first" },
          ],
        },
        expectedResult:
          `The renew command${entry.reload ? " and then the reload command" : ""} shown run on ${entry.host} as the account ${entry.account}, ` +
          `then the expiry watch reads ${item.subject} again; the renewal counts as done only when it expires after ${day(item.notAfter)}. ` +
          "infra-plane cannot undo a renewal, and takes no snapshot first.",
        previews: [preview],
      };
    },

    counterOf(plan) {
      return counterRef(targetOf(plan).renewalId);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const entry = entryFor(t.item);
      if (entry === null || entry.id !== t.renewalId) return null;
      const item = await itemNow(t.item);
      if (item === null) return null;
      return {
        notAfter: item.notAfter,
        commandsSha256: renewalCommandsHash(entry),
        timeoutSec: entry.timeoutSec,
        account: entry.account,
        targetCounter: await kit.readCounter(counterRef(t.renewalId)),
      } satisfies CertRenewalFingerprint;
    },

    driftFields: (planned, current) =>
      certRenewalDriftFields(
        planned as CertRenewalFingerprint,
        current as CertRenewalFingerprint | null,
      ),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const planned = plan.fingerprint as CertRenewalFingerprint;
      const itemId = paramsOf(plan).item;
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const entry = entryFor(itemId);
      if (entry === null) {
        return finish(plan, step, "failed", "the renewal entry is gone; nothing ran");
      }
      // Renew and reload each have the entry's budget; the re-check gets the same again.
      const budgetMs = entry.timeoutSec * 1000;
      const deadline = new Date(kit.clock().getTime() + budgetMs * (entry.reload ? 2 : 1));
      let steps: readonly { name: string; exitCode: number }[];
      try {
        steps = (await port.renew(entry.id, deadline)).steps;
      } catch (e) {
        const detail = isPortError(e) ? redactSecrets(e.message).slice(0, 300) : kit.errText(e);
        // The command never started for these: a definite failure. Anything else may have run.
        if (
          isPortError(e, "Forbidden") ||
          isPortError(e, "NotFound") ||
          isPortError(e, "Unsupported")
        ) {
          return finish(plan, step, "failed", `the renewal did not run: ${detail}`);
        }
        return finish(
          plan,
          step,
          "unknown",
          `the renewal did not report a result: ${detail}. It may have run; check the host before planning again.`,
        );
      }
      const bad = steps.find((s) => s.exitCode !== 0);
      if (bad) {
        return finish(
          plan,
          step,
          "failed",
          `the ${bad.name} command exited with code ${bad.exitCode}${bad.name === "renew" && entry.reload ? "; reload did not run" : ""}`,
        );
      }
      let after: Awaited<ReturnType<typeof itemNow>>;
      try {
        after = await expiry.recheck(itemId, new Date(kit.clock().getTime() + budgetMs));
      } catch (e) {
        return finish(
          plan,
          step,
          "unknown",
          `the commands exited 0 but the expiry watch could not re-check: ${kit.errText(e)}`,
        );
      }
      if (after === null || after.stale) {
        return finish(
          plan,
          step,
          "unknown",
          `the commands exited 0 but the expiry watch could not re-read ${t.name} (${after?.error ?? "not reported"}); check it before planning again`,
        );
      }
      if (Date.parse(after.notAfter) > Date.parse(planned.notAfter)) {
        return finish(
          plan,
          step,
          "succeeded",
          `renewed: ${t.name} now expires ${after.notAfter} (was ${planned.notAfter})`,
        );
      }
      return finish(
        plan,
        step,
        "failed",
        `the commands exited 0 but the certificate still expires ${after.notAfter}`,
      );
    },
  };
};
