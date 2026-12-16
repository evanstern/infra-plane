import { useEffect } from "react";
import { useSearchParams } from "react-router";
import { type RunEntity, runItemsFor, runPrompt } from "~/lib/commands";

/**
 * What a page shows for `?run=<id>` (spec 035 D2): a one-line prompt ("Plan a reboot of demo-web?")
 * and focus on the page's own control marked `data-run="<id>"`, or on the Actions menu when the
 * action sits inside it (`data-run-menu`). Nothing is posted here: the plan is
 * made only by that control's normal click. A command the entity does not offer now says so.
 */
export function RunRequest({ entity, ids }: { entity: RunEntity; ids: readonly string[] }) {
  const [params] = useSearchParams();
  const run = params.get("run");
  const wanted = run && ids.includes(run) ? run : null;
  const item = wanted ? runItemsFor(entity).find((i) => i.id === wanted) : undefined;
  const usable = Boolean(item && !item.disabledReason);

  useEffect(() => {
    if (!wanted || !usable) return;
    // An action inside an Actions menu is not on the page until the menu opens: focus the menu.
    const target =
      document.querySelector<HTMLElement>(`[data-run="${wanted}"]`) ??
      document.querySelector<HTMLElement>("[data-run-menu]");
    target?.focus();
  }, [wanted, usable]);

  if (!wanted) return null;
  const prompt = usable ? runPrompt(wanted, entity.name) : null;
  return (
    <p
      role="status"
      data-slot="run-prompt"
      className="rounded-md border border-border-strong bg-bg-sunken p-3 text-sm"
    >
      {prompt ??
        `${item?.label ?? "That action"} is not available for ${entity.name} now.${
          item?.disabledReason ? ` ${item.disabledReason}.` : ""
        }`}
    </p>
  );
}
