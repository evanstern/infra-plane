// UI intent operations (spec 042, ADR-0025 decision 8, SPEC 11.9). Each is a `ui` operation: it
// acts on the operator's current page and writes nothing on the server. The chat tool phase never
// calls `run`: it validates the input against the view's declared intents, records the step and
// emits a `ui-intent` part for the browser. `run` refuses, so no other surface can execute one.
import { type UiIntent, uiIntentInputSchemas } from "@infra-plane/contracts";
import type { z } from "zod";
import { defineOperation } from "./registry.js";
import { type AnyOperation, OperationRefusal } from "./types.js";

/** The operation id of an intent, for example `ui.filter`. */
export const uiOperationId = (intent: UiIntent): string => `ui.${intent}`;

/** The intent an operation id names, or null when it is not a `ui.*` id. */
export const intentOfOperation = (id: string): UiIntent | null => {
  if (!id.startsWith("ui.")) return null;
  const name = id.slice(3);
  return Object.hasOwn(uiIntentInputSchemas, name) ? (name as UiIntent) : null;
};

const HINTS = { readOnly: true, destructive: false, idempotent: true } as const;

const make = <K extends UiIntent>(intent: K, title: string, description: string): AnyOperation =>
  defineOperation<unknown, Record<string, unknown>>({
    id: uiOperationId(intent),
    title,
    description:
      `${description} Acts on the operator's current page only and writes nothing; it never ` +
      "fills in a form. The page applies it if this view supports it.",
    input: uiIntentInputSchemas[intent] as z.ZodType<unknown>,
    effect: "ui",
    hints: HINTS,
    run: async () => {
      throw new OperationRefusal(
        "a ui intent runs in the browser, not on the server",
        "unsupported",
      );
    },
  });

export const uiSelect = make(
  "select",
  "Select on the page",
  "Selects items on the page by id (up to 20).",
);
export const uiFilter = make(
  "filter",
  "Filter the page",
  "Filters the list on the page to rows whose field equals the value, for example field " +
    '"entity" and value "vm:101".',
);
export const uiHighlight = make(
  "highlight",
  "Highlight on the page",
  "Highlights items on the page by id (up to 20).",
);
export const uiNavigate = make(
  "navigate",
  "Go to a page",
  "Goes to an app page. For an entity page (a VM, node, stack, service, share, engine, plan, " +
    "incident, ...) give `entity: { kind, key, tab? }` and never compose its path. Use `to` only " +
    "for a section such as /estate or /inbox. Give exactly one of `entity` and `to`. A path no " +
    "page serves is refused.",
);
export const uiGroup = make("group", "Group the page", "Groups the page's items by a field.");
export const uiSort = make(
  "sort",
  "Sort the page",
  "Sorts the page's items by a field, ascending or descending.",
);

export const uiOperations: readonly AnyOperation[] = [
  uiSelect,
  uiFilter,
  uiHighlight,
  uiNavigate,
  uiGroup,
  uiSort,
];
