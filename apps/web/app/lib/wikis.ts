// Wiki settings form helpers (spec 121 D2): the add/edit form's state, its checks (the contract's
// own schemas, so the browser and the API agree) and the conversion to the fields a PUT sends. A
// wiki is a folder path inside the container and a version rule: nothing here holds a secret.
import {
  type WikiFields,
  type WikiView,
  wikiFieldsSchema,
  wikiNameSchema,
} from "@infra-plane/contracts";

export interface WikiFormState {
  name: string;
  label: string;
  path: string;
  basis: "fixed" | "mtime";
  value: string;
}

export const EMPTY_WIKI_FORM: WikiFormState = {
  name: "",
  label: "",
  path: "",
  basis: "mtime",
  value: "",
};

/** The form for an existing wiki (its effective values), or an empty one for a new wiki. */
export function formFromWiki(wiki: WikiView | null): WikiFormState {
  if (wiki === null) return { ...EMPTY_WIKI_FORM };
  return {
    name: wiki.name,
    label: wiki.label,
    path: wiki.path ?? "",
    basis: wiki.versionConfig?.basis ?? "mtime",
    value: wiki.versionConfig?.basis === "fixed" ? wiki.versionConfig.value : "",
  };
}

export type WikiFormResult =
  | { ok: true; fields: WikiFields }
  | { ok: false; errors: Record<string, string> };

/**
 * Builds the fields a save sends, or the errors to show. The PUT replaces the app's record, so the
 * result starts from the record's current overrides and sets only what the editor changed from the
 * effective values: a field the file supplies stays the file's until the editor changes it. A new
 * wiki (`wiki` null) sends every field.
 */
export function fieldsFromForm(form: WikiFormState, wiki: WikiView | null): WikiFormResult {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (wiki === null && !wikiNameSchema.safeParse(name).success) {
    errors.name =
      name === "app-docs"
        ? "app-docs is the bundled wiki; choose another name."
        : "Use lower-case words joined by hyphens, for example lab-wiki.";
  }
  const label = form.label.trim();
  if (label === "") errors.label = "A label is required.";
  const path = form.path.trim();
  if (!path.startsWith("/")) errors.path = "The folder is an absolute path inside the container.";
  const value = form.value.trim();
  if (form.basis === "fixed" && value === "") {
    errors.value = "A fixed version needs its text.";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const base: WikiFields = wiki?.overrides ?? {};
  const next: WikiFields = { ...base };
  if (wiki === null || label !== wiki.label || base.label !== undefined) next.label = label;
  if (wiki === null || path !== (wiki.path ?? "") || base.path !== undefined) next.path = path;
  if (wiki === null || base.adapter !== undefined) next.adapter = "folder";
  const version =
    form.basis === "fixed" ? { basis: "fixed" as const, value } : { basis: "mtime" as const };
  const effective = wiki?.versionConfig ?? null;
  const same =
    effective !== null &&
    effective.basis === version.basis &&
    (effective.basis !== "fixed" ||
      (version.basis === "fixed" && effective.value === version.value));
  if (wiki === null || !same || base.version !== undefined) next.version = version;

  const parsed = wikiFieldsSchema.safeParse(next);
  if (!parsed.success) {
    return {
      ok: false,
      errors: { form: parsed.error.issues.map((i) => i.message).join("; ") || "Check the fields." },
    };
  }
  return { ok: true, fields: parsed.data };
}

/** The names of the fields the app's record sets, for the remove confirmation. */
export const wikiOverrideNames = (fields: WikiFields): string[] =>
  Object.keys(fields).filter((k) => (fields as Record<string, unknown>)[k] !== undefined);

/** "2 problems", "1 problem", or null. */
export const problemSummary = (wiki: WikiView): string | null =>
  wiki.problems.length === 0
    ? null
    : `${wiki.problems.length} problem${wiki.problems.length === 1 ? "" : "s"}`;

/** What the Version column shows: the citation version, or why there is none. */
export const versionText = (wiki: WikiView): string =>
  wiki.version ?? (wiki.status === "disabled" ? "disabled" : "not read");
