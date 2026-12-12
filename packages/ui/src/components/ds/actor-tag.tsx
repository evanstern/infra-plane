import { CircleDashed, Hexagon } from "lucide-react";
import { cn } from "../../lib/utils";

export type ActorKind = "operator" | "agent" | "anonymous";

export interface ActorTagProps {
  kind: ActorKind;
  /** Operator subject, agent key name, or the label of an anonymous caller. */
  name?: string;
  className?: string;
}

interface ApiActor {
  kind: string;
  subject?: string;
  /** An operator's display name, when the record has one (spec 099 D5). */
  name?: string;
  keyId?: string;
  /** An agent key's label, when known. */
  label?: string;
}

/**
 * Maps an API actor to tag props. A kind the design system does not know, such as the internal
 * "system" actor, renders as the anonymous shape with its kind as the label: it is never an operator.
 */
export function toActorTag(
  actor: ApiActor | null | undefined,
): Pick<ActorTagProps, "kind" | "name"> {
  if (actor?.kind === "operator") return { kind: "operator", name: actor.name || actor.subject };
  if (actor?.kind === "agent") return { kind: "agent", name: actor.label || actor.keyId };
  if (actor && actor.kind !== "anonymous") return { kind: "anonymous", name: actor.kind };
  return { kind: "anonymous", name: undefined };
}

/**
 * Who acted (FR-012, decision record C6). Kind is carried by shape and by label, not by colour:
 * an operator is a solid square with an initial, an agent a hexagon outline, an anonymous caller
 * a dashed circle. Names render as text, truncate, and keep the full value in a tooltip.
 */
export function ActorTag({ kind, name, className }: ActorTagProps) {
  const label = kind === "anonymous" ? (name ?? "anonymous") : (name ?? kind);
  return (
    <span
      data-slot="actor-tag"
      data-kind={kind}
      className={cn("inline-flex max-w-full items-center gap-1.5 font-medium", className)}
    >
      {label === kind ? null : <span className="sr-only">{kind} </span>}
      {kind === "operator" ? (
        <span
          data-shape="square"
          aria-hidden="true"
          className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[3px] bg-avatar-bg text-micro leading-none font-bold text-avatar-fg"
        >
          {label.trim().charAt(0).toUpperCase() || "?"}
        </span>
      ) : kind === "agent" ? (
        <span
          data-shape="hexagon"
          aria-hidden="true"
          className="inline-flex shrink-0 text-ic-actor"
        >
          <Hexagon className="size-[18px]" />
        </span>
      ) : (
        <span
          data-shape="dashed-circle"
          aria-hidden="true"
          className="inline-flex shrink-0 text-ic-neutral"
        >
          <CircleDashed className="size-[18px]" />
        </span>
      )}
      <span title={label} className="max-w-[24ch] min-w-0 truncate">
        {label}
      </span>
    </span>
  );
}
