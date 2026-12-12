// Rendering a provisioning profile's form values into a file (spec 076, research R4).
//
// A template holds `{{field}}` placeholders and no logic. Every value is validated against its
// field first, then escaped for the template's format:
//   - hcl: strings and enums are inserted as the CONTENT of a string literal (the template writes
//     the quotes): `"` and `\` are escaped, `${` becomes `$${`, `%{` becomes `%%{`, and a newline or
//     other control character is refused (it cannot be escaped on one line). Lists become
//     `["a", "b"]` of escaped strings. Numbers and bools are inserted bare.
//   - json: every value is `JSON.stringify` of itself, so the template writes the placeholder bare.
//   - yaml: every string is a double-quoted scalar by the `yaml` package, a list a flow sequence.
// A placeholder written `{{secret:NAME}}` is a reference, not a field: it is left exactly as
// written, never filled, so no credential can enter a rendered file (FR-009).
// Values are substituted in one pass, so a value that looks like a placeholder is not expanded.
import { createHash } from "node:crypto";
import {
  type ErrorCode,
  type FieldValue,
  type ProvisioningField,
  type ProvisioningFormat,
  type ProvisioningProfile,
  type RenderedFile,
  templatePlaceholders,
  VM_NAME_RE,
} from "@infra-plane/contracts";
import { stringify as yamlStringify } from "yaml";

/** The page every refusal points at. */
export const PROVISIONING_DOC = "docs/provisioning.md";

/** The registry codes provisioning refuses with (spec 076). */
export type ProvisioningErrorCode = Extract<
  ErrorCode,
  | "vm.field_invalid"
  | "vm.template_missing"
  | "vm.name_taken"
  | "iac.behind"
  | "iac.plan_stale"
  | "iac.plan_failed"
  | "iac.apply_unsupported"
>;

/** A refusal while validating, rendering or planning a provisioning change. */
export class ProvisioningError extends Error {
  constructor(
    readonly code: ProvisioningErrorCode,
    message: string,
    /** The field at fault, when one is. */
    readonly field: string | null = null,
  ) {
    super(message);
    this.name = "ProvisioningError";
  }
}

const refuse = (profile: ProvisioningProfile, field: string | null, what: string): never => {
  const where = field === null ? `profile ${profile.id}` : `profile ${profile.id}, field ${field}`;
  throw new ProvisioningError(
    "vm.field_invalid",
    `${where}: ${what} (see ${PROVISIONING_DOC})`,
    field,
  );
};

const SECRET_REF = /^secret:[A-Za-z0-9_.-]+$/;
const isSecretRef = (name: string): boolean => SECRET_REF.test(name);

/** Option lists for `enum` fields that read from the hypervisor, by field name. */
export type EnumOptions = Readonly<Record<string, readonly string[]>>;

const optionsOf = (f: ProvisioningField, resolved: EnumOptions): readonly string[] | null => {
  if (!f.enum) return null;
  return f.enum.source === "static" ? f.enum.values : (resolved[f.name] ?? null);
};

const asInt = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^-?\d{1,15}$/.test(v.trim())) return Number(v.trim());
  return null;
};

const asBool = (v: unknown): boolean | null => {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return null;
};

const checkString = (
  profile: ProvisioningProfile,
  f: ProvisioningField,
  v: string,
  label: string,
): void => {
  if (f.min !== undefined && v.length < f.min)
    refuse(profile, f.name, `${label} is shorter than ${f.min}`);
  if (f.max !== undefined && v.length > f.max)
    refuse(profile, f.name, `${label} is longer than ${f.max}`);
  if (f.pattern !== undefined && !new RegExp(`^(?:${f.pattern})$`).test(v)) {
    refuse(profile, f.name, `${label} does not match the pattern`);
  }
};

/**
 * Validates the form's values against the profile and returns them typed, with defaults filled.
 * Form strings are coerced for `int` and `bool`. A value for a field the profile does not declare
 * is refused. The VM name must be a DNS label.
 */
export const normalizeValues = (
  profile: ProvisioningProfile,
  raw: Readonly<Record<string, unknown>>,
  enumOptions: EnumOptions,
): Record<string, FieldValue> => {
  const known = new Set(profile.fields.map((f) => f.name));
  for (const k of Object.keys(raw)) {
    if (!known.has(k)) refuse(profile, k, "this profile has no such field");
  }
  const out: Record<string, FieldValue> = {};
  for (const f of profile.fields) {
    let v: unknown = raw[f.name];
    if (v === undefined || v === null || v === "") v = f.default;
    if (v === undefined || v === null || v === "") {
      if (f.required) refuse(profile, f.name, "a value is required");
      continue;
    }
    switch (f.type) {
      case "string": {
        if (typeof v !== "string") refuse(profile, f.name, "expected text");
        checkString(profile, f, v as string, "the value");
        out[f.name] = v as string;
        break;
      }
      case "int": {
        const n = asInt(v);
        if (n === null) refuse(profile, f.name, "expected a whole number");
        if (f.min !== undefined && (n as number) < f.min)
          refuse(profile, f.name, `the value is below ${f.min}`);
        if (f.max !== undefined && (n as number) > f.max)
          refuse(profile, f.name, `the value is above ${f.max}`);
        out[f.name] = n as number;
        break;
      }
      case "bool": {
        const b = asBool(v);
        if (b === null) refuse(profile, f.name, "expected true or false");
        out[f.name] = b as boolean;
        break;
      }
      case "enum": {
        if (typeof v !== "string") refuse(profile, f.name, "expected one of the options");
        const options = optionsOf(f, enumOptions);
        if (options === null) {
          refuse(
            profile,
            f.name,
            `no options are available from ${f.enum?.source ?? "the profile"}`,
          );
        }
        if (!(options as readonly string[]).includes(v as string)) {
          refuse(profile, f.name, "the value is not one of the options");
        }
        out[f.name] = v as string;
        break;
      }
      case "list": {
        const items = Array.isArray(v)
          ? v
          : typeof v === "string"
            ? v
                .split(/[\n,]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : null;
        if (items === null || !items.every((i) => typeof i === "string")) {
          refuse(profile, f.name, "expected a list of text values");
        }
        const list = items as string[];
        if (f.min !== undefined && list.length < f.min)
          refuse(profile, f.name, `the list has fewer than ${f.min} items`);
        if (f.max !== undefined && list.length > f.max)
          refuse(profile, f.name, `the list has more than ${f.max} items`);
        out[f.name] = list;
        break;
      }
    }
  }
  const name = out.name;
  if (typeof name !== "string" || !VM_NAME_RE.test(name)) {
    refuse(profile, "name", "a VM name is lower-case letters, digits and dashes (a DNS label)");
  }
  return out;
};

const hasControl = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
};

const hclString = (profile: ProvisioningProfile, field: string, s: string): string => {
  if (hasControl(s)) {
    return refuse(
      profile,
      field,
      "the value holds a newline or control character that cannot be escaped in HCL",
    );
  }
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\$\{/g, () => "$${")
    .replace(/%\{/g, () => "%%{");
};

const yamlScalar = (v: string | number | boolean): string =>
  yamlStringify(v, {
    defaultStringType: "QUOTE_DOUBLE",
    defaultKeyType: "PLAIN",
    lineWidth: 0,
  }).trimEnd();

/** One value as text for the format. Strings are validated beforehand; this only escapes. */
export const escapeValue = (
  profile: ProvisioningProfile,
  format: ProvisioningFormat,
  field: string,
  value: FieldValue,
): string => {
  if (typeof value === "number" || typeof value === "boolean") {
    return format === "yaml" ? yamlScalar(value) : String(value);
  }
  if (format === "json") return JSON.stringify(value);
  if (format === "yaml") {
    return Array.isArray(value) ? `[${value.map(yamlScalar).join(", ")}]` : yamlScalar(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((i) => `"${hclString(profile, field, i)}"`).join(", ")}]`;
  }
  return hclString(profile, field, value);
};

/** Fills the placeholders of a template. Unknown names and fields without a value are refused. */
export const renderTemplate = (args: {
  readonly profile: ProvisioningProfile;
  readonly format: ProvisioningFormat;
  readonly template: string;
  readonly values: Readonly<Record<string, FieldValue>>;
}): string => {
  const { profile, format, template, values } = args;
  const fields = new Set(profile.fields.map((f) => f.name));
  return template.replace(/\{\{\s*([A-Za-z0-9_.:-]+)\s*\}\}/g, (whole, name: string) => {
    if (isSecretRef(name)) return whole;
    if (!fields.has(name))
      return refuse(
        profile,
        name,
        "the template names a placeholder this profile does not declare",
      );
    const v = values[name];
    if (v === undefined)
      return refuse(profile, name, "the template needs this field and it has no value");
    return escapeValue(profile, format, name, v);
  });
};

/** Start-up and preview check: every placeholder is a declared field or a secret reference. */
export const checkPlaceholders = (
  profile: ProvisioningProfile,
  text: string,
  which: "template" | "cloud-init template",
): void => {
  const fields = new Set(profile.fields.map((f) => f.name));
  for (const n of templatePlaceholders(text)) {
    if (isSecretRef(n) || fields.has(n)) continue;
    refuse(profile, n, `the ${which} names a placeholder this profile does not declare`);
  }
};

/** The new file's repository path: the workspace's place in the repository, then the path. */
export const repoPathFor = (profile: ProvisioningProfile, name: string): string => {
  const rel = filePathFor(profile, name);
  const base = profile.workspacePath.replace(/\/+$/, "");
  return base === "" ? rel : `${base}/${rel}`;
};

/** The new file's path in the workspace for a VM name. The name is a DNS label, so it cannot leave the directory. */
export const filePathFor = (profile: ProvisioningProfile, name: string): string => {
  if (!VM_NAME_RE.test(name))
    refuse(profile, "name", "a VM name is lower-case letters, digits and dashes");
  return profile.path.replaceAll("{name}", name);
};

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** The proposal's file: the template rendered with the values, at the profile's path. */
export const renderProposalFile = (
  profile: ProvisioningProfile,
  templateText: string,
  values: Readonly<Record<string, FieldValue>>,
): RenderedFile => {
  checkPlaceholders(profile, templateText, "template");
  const name = values.name;
  const content = renderTemplate({
    profile,
    format: profile.format,
    template: templateText,
    values,
  });
  return {
    path: repoPathFor(profile, typeof name === "string" ? name : ""),
    content,
    sha256: sha256(content),
  };
};

/**
 * The cloud-init preview: the profile's cloud-init template rendered with the same values, always
 * as YAML (cloud-init is YAML whatever the main file's format). Read only; it is shown, never
 * written by infra-plane. `path` is the template's path, as a label.
 */
export const renderCloudInit = (
  profile: ProvisioningProfile,
  templateText: string,
  values: Readonly<Record<string, FieldValue>>,
): RenderedFile => {
  checkPlaceholders(profile, templateText, "cloud-init template");
  const content = renderTemplate({ profile, format: "yaml", template: templateText, values });
  return { path: profile.cloudInit ?? "cloud-init", content, sha256: sha256(content) };
};
