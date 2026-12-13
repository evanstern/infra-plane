// The configured context engines as the Sources line needs them (spec 071 D4, spec 082 D12): which
// sources are engines (their names link to the engine's page) and which are personal (marked
// "(personal)"). Read from the engine list once per page session. Built-in sources are not engines
// and keep their plain rendering.
import { useEffect, useState } from "react";
import { getEngines } from "./api";

export interface EngineNames {
  readonly all: readonly string[];
  readonly personal: readonly string[];
}

const NONE: EngineNames = { all: [], personal: [] };

let names: Promise<EngineNames> | null = null;

/** The configured engines' names, read once. A failed read is empty and tried again later. */
function loadEngineNames(): Promise<EngineNames> {
  names ??= getEngines().then(
    (list) => ({
      all: list.engines.map((e) => e.name),
      personal: list.engines.filter((e) => e.personal).map((e) => e.name),
    }),
    () => {
      names = null;
      return NONE;
    },
  );
  return names;
}

/** Forgets the read names. For tests and for `resetSession`. */
export function resetPersonalSourceNames(): void {
  names = null;
}

/** The configured engines' names; empty until read, and when the read fails. */
export function useEngineNames(): EngineNames {
  const [list, setList] = useState<EngineNames>(NONE);
  useEffect(() => {
    let cancelled = false;
    void loadEngineNames().then((n) => {
      if (!cancelled) setList(n);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return list;
}

/** The configured personal engines' names; empty until read, and when the read fails. */
export function usePersonalSourceNames(): readonly string[] {
  return useEngineNames().personal;
}

/** A source name as the Sources line shows it: "notes (personal)" for a personal source. */
export const sourceLabel = (name: string, personal: readonly string[]): string =>
  personal.includes(name) ? `${name} (personal)` : name;

/** The address of an engine's page. */
export const engineAddress = (name: string): string =>
  `/estate/engines/${encodeURIComponent(name)}`;

/** The bundled app-docs wiki's name, as the server names it (the citation's source) (spec 096). */
export const APP_DOCS_SOURCE = "app-docs";

/**
 * A source's name as a citation chip and the Sources line show it: "App docs" for the bundled
 * guides, every other source as named. The version shows on the chip's hover card like any document.
 */
export const displaySourceName = (name: string): string =>
  name === APP_DOCS_SOURCE ? "App docs" : name;
