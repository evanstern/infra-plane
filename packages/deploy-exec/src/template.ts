// Argument templates (spec 058, R3): `{host}`, `{stack}`, `{revision}` and `{keyFile}` are replaced
// inside each element of an argument vector, one element at a time. No element is ever split,
// joined or handed to a shell. A substituted value that could pass for an option, or that holds an
// unusual character, is refused.
import { PortError } from "@infra-plane/core";

export const DOC = "docs/deploy-runners.md";

export const PLACEHOLDERS = ["host", "stack", "revision", "keyFile"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];
export type TemplateVars = Readonly<Partial<Record<Placeholder, string>>>;

const SAFE_VALUE = /^[A-Za-z0-9_][A-Za-z0-9._:@+/=-]{0,199}$/;
const TOKEN = /\{([A-Za-z]+)\}/g;

/** Throws Invalid, naming the key and the doc, when a template uses an unknown placeholder. */
export const checkTemplate = (runnerId: string, key: string, elements: readonly string[]): void => {
  for (const el of elements) {
    for (const m of el.matchAll(TOKEN)) {
      if (!(PLACEHOLDERS as readonly string[]).includes(m[1] ?? "")) {
        throw new PortError(
          "Invalid",
          `runner ${runnerId}: ${key} uses {${m[1]}}; the placeholders are {host}, {stack}, {revision} and {keyFile} (see ${DOC})`,
        );
      }
    }
  }
};

export const expand = (elements: readonly string[], vars: TemplateVars): string[] =>
  elements.map((el) =>
    el.replace(TOKEN, (_all, name: string) => {
      const v = vars[name as Placeholder];
      if (v === undefined) {
        throw new PortError(
          "Invalid",
          `the template needs {${name}}, which this runner has no value for`,
        );
      }
      if (name !== "keyFile" && !SAFE_VALUE.test(v)) {
        throw new PortError("Invalid", `the value of {${name}} is not allowed in a command`);
      }
      return v;
    }),
  );
