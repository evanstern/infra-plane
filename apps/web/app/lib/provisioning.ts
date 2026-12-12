// Provision a VM through IaC (spec 076): what the New VM form needs that is not React. The form
// holds every field as text (a checkbox as a boolean); this turns it into the request values the
// server validates, finds what is missing before a round trip, and names the states a proposal is
// in. No credential is ever a field value: a secret the cloud-init template needs is a reference
// the operator's template names, shown as written.
import type {
  HvTemplateView,
  ProvisioningFieldView,
  ProvisioningProfileView,
  VmProposalState,
} from "@infra-plane/contracts";

/** One field's value as the form holds it. */
export type FormValue = string | boolean;
export type FormValues = Record<string, FormValue>;

export const PROVISION_PATH = "/provision";

/** The form's address, optionally preselecting the node (a node page's "New VM"). */
export const provisionPath = (node?: string): string =>
  node === undefined ? PROVISION_PATH : `${PROVISION_PATH}?node=${encodeURIComponent(node)}`;

/** The proposal page the Inbox links to. */
export const proposalPath = (id: string): string =>
  `/estate/vms/proposals/${encodeURIComponent(id)}`;

const labelOf = (f: ProvisioningFieldView): string => f.field.label ?? f.field.name;

export { labelOf as fieldLabel };

/** The field that picks the node: the enum fed by the hypervisor's nodes. */
const isNodeField = (f: ProvisioningFieldView): boolean =>
  f.field.type === "enum" && f.field.enum?.source === "hv:nodes";

/**
 * The form's starting values: each field's default, the node a node page asked for, and the only
 * option of a picker that has just one.
 */
export function initialForm(
  profile: ProvisioningProfileView,
  prefill: { node?: string | null } = {},
): FormValues {
  const out: FormValues = {};
  for (const f of profile.fields) {
    const d = f.field.default;
    if (f.field.type === "bool") out[f.field.name] = d === true;
    else if (Array.isArray(d)) out[f.field.name] = d.join("\n");
    else out[f.field.name] = d === undefined ? "" : String(d);
    if (isNodeField(f) && prefill.node && f.options?.includes(prefill.node)) {
      out[f.field.name] = prefill.node;
    } else if (f.field.type === "enum" && out[f.field.name] === "" && f.options?.length === 1) {
      out[f.field.name] = f.options[0] ?? "";
    }
  }
  return out;
}

/**
 * The values to send: text for a string and an enum, a number for an int, a boolean, a list of
 * non-empty lines. An empty optional field is left out so its default applies on the server.
 */
export function requestValues(
  profile: ProvisioningProfileView,
  form: Readonly<FormValues>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { field } of profile.fields) {
    const v = form[field.name];
    if (field.type === "bool") {
      out[field.name] = v === true;
      continue;
    }
    const text = typeof v === "string" ? v.trim() : "";
    if (text === "") continue;
    if (field.type === "int") out[field.name] = /^-?\d+$/.test(text) ? Number(text) : text;
    else if (field.type === "list") {
      out[field.name] = text
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l !== "");
    } else out[field.name] = text;
  }
  return out;
}

/** What is wrong before anything is sent: a required field with no value and no default. */
export function missingFields(
  profile: ProvisioningProfileView,
  form: Readonly<FormValues>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { field } of profile.fields) {
    if (!field.required || field.type === "bool") continue;
    const v = form[field.name];
    if (typeof v !== "string" || v.trim() === "") out[field.name] = "A value is required";
  }
  return out;
}

/** The field a server refusal names (`details.field` of a vm.field_invalid), or null. */
export function refusedField(details: unknown): string | null {
  if (typeof details !== "object" || details === null) return null;
  const f = (details as { field?: unknown }).field;
  return typeof f === "string" ? f : null;
}

/** The words a proposal's state is shown with. */
export const PROPOSAL_STATE_WORD: Record<VmProposalState, string> = {
  open: "Pull request open",
  merged: "Merged, not applied",
  closed: "Closed without merging",
  provisioned: "Provisioned",
  failed: "Apply failed",
};

/** The templates of one node. */
export const templatesOn = (templates: readonly HvTemplateView[], node: string): HvTemplateView[] =>
  templates.filter((t) => t.node === node).sort((a, b) => a.name.localeCompare(b.name));

/** What to say of a template's clones: their names when the hypervisor says, else that it cannot. */
export function cloneWords(
  t: HvTemplateView,
  nameOf: (vmid: number) => string | null,
): { known: boolean; names: { vmid: number; name: string | null }[] } {
  if (t.clones === null) return { known: false, names: [] };
  return {
    known: true,
    names: t.clones.map((vmid) => ({ vmid, name: nameOf(vmid) })),
  };
}
