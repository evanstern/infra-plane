// Blast radius sentences (spec 055, research R4): a fixed table keyed by relation and effect.
// No free text from a model; the only variable parts are entity names and a declared label.
import type { BlastEffect, DependencyRelation, PlanAction } from "@infra-plane/contracts";

/** What a plan action does to the things that need its target; undefined means a bare "goes away". */
export const blastEffectOf = (action: PlanAction | undefined): BlastEffect => {
  switch (action) {
    case "vm.shutdown":
    case "workload.stop":
      return "stopped";
    case "snapshot.create":
    case "vm.backup":
    case "vm.start":
    // Drill actions act on a disposable restore target, never on a mapped entity (D20).
    case "drill.run":
    case "drill.cleanup":
    // A patch changes packages, not availability: a reboot it may need is planned on its own.
    case "host.patch":
    // A package-list refresh changes no package and no availability (ADR-0093).
    case "node.updates.refresh":
      return "none";
    default:
      return "unavailable";
  }
};

const capital = (s: string): string => (s === "" ? s : s[0]?.toUpperCase() + s.slice(1));

/** One sentence for an entity reached from `parent` by `relation` (`via` is a resource name or label). */
export const relationSentence = (
  relation: DependencyRelation,
  effect: Exclude<BlastEffect, "none">,
  ctx: { readonly parent: string; readonly via: string | null },
): string => {
  const { parent } = ctx;
  const via = ctx.via ?? "";
  const down = effect === "unavailable";
  switch (relation) {
    case "runs-on":
      return down ? `Unavailable while ${parent} restarts.` : `Stops with ${parent}.`;
    case "placed-on":
      return down ? `Unavailable while ${parent} restarts.` : `Stops with ${parent}.`;
    case "mounts-volume":
      return down
        ? `Shares volume ${via} with ${parent}; writes from ${parent} stop while it restarts.`
        : `Shares volume ${via} with ${parent}; writes from ${parent} stop.`;
    case "joins-network":
      return down
        ? `Shares network ${via} with ${parent}; loses it as a peer while it restarts.`
        : `Shares network ${via} with ${parent}; loses it as a peer.`;
    case "depends-on":
      return down
        ? `${capital(via)} ${parent}; loses it while it restarts.`
        : `${capital(via)} ${parent}; loses it while it is stopped.`;
  }
};
