// The `command` certificate renewal adapter (ADR-0094, spec 111). It runs a declared renew argv
// and, only after renew exits 0, an optional reload argv, on a host-access entity as its runbook
// account. It does not open a second SSH path: every command goes through the host-command port
// (spec 119), which holds the keys by reference and checks host keys strictly. Each argv word is
// single-quoted into the one command line the port hands to the host's shell, so nothing is
// interpreted or interpolated. Output tails are capped and redacted.
import {
  argvLine,
  CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
  type CertRenewalEntry,
  type CertRenewalPort,
  type CertRenewalResult,
  type CertRenewalStep,
  type CertRenewalTarget,
  type HostCommandPort,
  isHostCommandError,
  outputTail,
  PortError,
  renewalPreviewText,
} from "@infra-plane/core";

export interface CommandCertRenewalOptions {
  readonly entries: readonly CertRenewalEntry[];
  /** The host-command port; a host is a valid target only while it has a runbook account here. */
  readonly hostCommand: HostCommandPort;
  readonly clock?: () => Date;
}

const toPortError = (err: unknown): PortError => {
  if (err instanceof PortError) return err;
  if (isHostCommandError(err)) {
    switch (err.word) {
      case "unauthorized":
      case "host-key-mismatch":
        return new PortError("Forbidden", `the host refused the runbook account (${err.word})`);
      case "unsupported":
        return new PortError("Unsupported", "the host did not accept the command");
      case "timeout":
        return new PortError("Unreachable", "the command timed out before it finished");
      default:
        return new PortError("Unreachable", "the host could not be reached over SSH");
    }
  }
  return new PortError("Unreachable", "the renewal could not run");
};

export const createCommandCertRenewal = (opts: CommandCertRenewalOptions): CertRenewalPort => {
  const clock = opts.clock ?? (() => new Date());
  const held = new Map<string, CertRenewalTarget>(
    opts.entries.map((e) => [
      e.id,
      {
        id: e.id,
        item: e.item,
        host: e.host,
        account: e.account,
        renew: e.renew,
        reload: e.reload ?? null,
        timeoutSec: e.timeoutSec ?? CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
      },
    ]),
  );

  /** The entry, after checking that its host still has a runbook account in host access. */
  const need = async (id: string): Promise<CertRenewalTarget> => {
    const t = held.get(id);
    if (!t) throw new PortError("NotFound", "no such renewal entry");
    try {
      await opts.hostCommand.refresh?.();
    } catch {
      throw new PortError("Unreachable", "host access could not be read");
    }
    if (!opts.hostCommand.targets().some((h) => h.entity === t.host)) {
      throw new PortError(
        "NotFound",
        `the host ${t.host} is not a host-access entity with a runbook account`,
      );
    }
    return t;
  };

  const run = async (
    t: CertRenewalTarget,
    name: CertRenewalStep["name"],
    argv: readonly string[],
    deadline: Date,
  ): Promise<CertRenewalStep> => {
    try {
      const r = await opts.hostCommand.run(
        { entity: t.host },
        { command: argvLine(argv), timeoutMs: t.timeoutSec * 1000 },
        deadline,
      );
      const text =
        r.stderr === "" ? r.stdout : `${r.stdout}${r.stdout === "" ? "" : "\n"}${r.stderr}`;
      return { name, exitCode: r.exitCode, outputTail: outputTail(text) };
    } catch (err) {
      throw toPortError(err);
    }
  };

  return {
    kind: "command",
    targets: () => [...held.values()],
    async preview(id) {
      return renewalPreviewText(await need(id));
    },
    async renew(id, deadline): Promise<CertRenewalResult> {
      const t = await need(id);
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", "the renewal did not start before its deadline");
      }
      const steps: CertRenewalStep[] = [];
      const renew = await run(t, "renew", t.renew, deadline);
      steps.push(renew);
      if (renew.exitCode !== 0 || !t.reload) return { steps };
      steps.push(await run(t, "reload", t.reload, deadline));
      return { steps };
    },
  };
};
