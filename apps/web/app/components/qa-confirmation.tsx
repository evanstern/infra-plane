// The record write the assistant asked for, or a capture the operator drafted (spec 040, spec 072):
// the Confirmation, settled through the confirmation endpoints. Shared by a turn and the capture flow.
import { Confirmation } from "@infra-plane/ui/components/ds/confirmation";
import { useEffect, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, settleConfirmation } from "~/lib/api";
import type { ConfirmationView } from "~/lib/qa-turn";
import { useNowMs } from "~/lib/use-now";
import type { loader as rootLoader } from "../root";

const message = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/**
 * The Confirmation, settled by the operator through the confirmation endpoints. The view the
 * server returns replaces the one shown, so a second click can never write twice.
 */
export function TurnConfirmation({
  answerId,
  confirmation,
  onChange,
}: {
  answerId: string;
  confirmation: ConfirmationView;
  /** Told each view the server returns, so a caller can tell when the confirmation settled. */
  onChange?: (view: ConfirmationView) => void;
}) {
  const csrf = useCsrf();
  const root = useRouteLoaderData<typeof rootLoader>("root");
  const [view, setView] = useState(confirmation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nowMs = useNowMs();
  // A confirmation the stream sent again (settled elsewhere) replaces the one held here.
  useEffect(() => setView(confirmation), [confirmation]);

  async function settle(action: "confirm" | "cancel" | "undo", reason?: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await settleConfirmation(answerId, view.id, action, csrf, reason);
      setView(next);
      onChange?.(next);
    } catch (e) {
      if (e instanceof ApiError && e.code === "expired") {
        setError(
          action === "undo"
            ? "Undo is no longer offered. Remove the entry where it lives."
            : "This confirmation expired. Ask again.",
        );
      } else if (e instanceof ApiError && e.code === "not-pending") {
        setError("This confirmation was already settled. Reload to see how.");
      } else {
        setError(message(e));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Confirmation
      confirmation={view}
      actor={{ kind: "operator", name: root?.operator?.displayName ?? "operator" }}
      nowMs={nowMs}
      busy={busy}
      error={error}
      onConfirm={(reason) => void settle("confirm", reason)}
      onCancel={() => void settle("cancel")}
      onUndo={() => void settle("undo")}
    />
  );
}
