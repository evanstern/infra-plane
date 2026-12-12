// The New VM form (spec 076): pick a profile, fill the fields it declares (pickers fed by the
// hypervisor), press Preview to see the file, the cloud-init preview and the plan, then "Open draft
// PR" to prepare the confirm card. Nothing is written until the operator confirms the card; the
// forge's review and a later apply plan decide the rest. Changing any value clears the preview, so
// what is shown is always what would be opened.
import type { CaptureSubmitResponse } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useId, useState } from "react";
import { Link } from "react-router";
import { TurnConfirmation } from "~/components/qa-confirmation";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  type ProvisioningProfileView,
  previewVm,
  proposeVm,
  type VmPreview,
} from "~/lib/api";
import {
  type FormValue,
  type FormValues,
  fieldLabel,
  initialForm,
  missingFields,
  refusedField,
  requestValues,
} from "~/lib/provisioning";
import { PreviewPanel } from "./preview-panel";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

function FieldRow({
  id,
  view,
  value,
  error,
  onChange,
}: {
  id: string;
  view: ProvisioningProfileView["fields"][number];
  value: FormValue;
  error: string | undefined;
  onChange: (v: FormValue) => void;
}) {
  const { field, options } = view;
  const label = fieldLabel(view);
  const text = typeof value === "string" ? value : "";
  const describedBy = [field.help ? `${id}-help` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  const common = {
    id,
    "aria-describedby": describedBy || undefined,
    "aria-invalid": error ? true : undefined,
  } as const;
  let control: React.ReactNode;
  if (field.type === "bool") {
    control = (
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          {...common}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
        <Label htmlFor={id}>{label}</Label>
      </div>
    );
  } else if (field.type === "enum" && options !== null) {
    control = (
      <>
        <Label htmlFor={id}>{label}</Label>
        <select
          {...common}
          className={selectClass}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{field.required ? "Choose..." : "None"}</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </>
    );
  } else if (field.type === "list") {
    control = (
      <>
        <Label htmlFor={id}>{label}</Label>
        <Textarea {...common} rows={3} value={text} onChange={(e) => onChange(e.target.value)} />
        <p className="text-xs text-muted-foreground">One item per line.</p>
      </>
    );
  } else {
    control = (
      <>
        <Label htmlFor={id}>{label}</Label>
        <Input
          {...common}
          type={field.type === "int" ? "number" : "text"}
          {...(field.min !== undefined && field.type === "int" ? { min: field.min } : {})}
          {...(field.max !== undefined && field.type === "int" ? { max: field.max } : {})}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      </>
    );
  }
  return (
    <div className="space-y-1.5">
      {control}
      {field.help ? (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {field.help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ProvisionForm({
  profiles,
  node,
}: {
  profiles: readonly ProvisioningProfileView[];
  /** The node a node page's "New VM" asked for. */
  node: string | null;
}) {
  const csrf = useCsrf();
  const uid = useId();
  const [profileId, setProfileId] = useState(
    () => (profiles.find((p) => p.available) ?? profiles[0])?.id ?? "",
  );
  const profile = profiles.find((p) => p.id === profileId) ?? null;
  const [form, setForm] = useState<FormValues>(() =>
    profile ? initialForm(profile, { node }) : {},
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [preview, setPreview] = useState<VmPreview | null>(null);
  const [card, setCard] = useState<CaptureSubmitResponse | null>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState<"preview" | "propose" | null>(null);

  if (!profile) return null;

  const changed = () => {
    setPreview(null);
    setCard(null);
    setFailure(null);
  };
  const pick = (id: string) => {
    const next = profiles.find((p) => p.id === id);
    if (!next) return;
    setProfileId(id);
    setForm(initialForm(next, { node }));
    setErrors({});
    changed();
  };

  const problem = (e: unknown): void => {
    if (e instanceof ApiError) {
      const field = refusedField(e.details);
      if (field) setErrors({ [field]: e.detail ?? e.message });
      setFailure(e.detail ?? e.message);
    } else {
      setFailure(e instanceof Error ? e.message : "Unexpected error");
    }
  };

  /** Checks what can be checked here, then asks the server; returns the values or null. */
  const ready = (): Record<string, unknown> | null => {
    const missing = missingFields(profile, form);
    setErrors(missing);
    setFailure(null);
    return Object.keys(missing).length > 0 ? null : requestValues(profile, form);
  };

  async function runPreview(event: React.FormEvent) {
    event.preventDefault();
    const values = ready();
    if (values === null) return;
    setBusy("preview");
    setCard(null);
    try {
      setPreview(await previewVm(profile?.id ?? "", values, csrf));
    } catch (e) {
      setPreview(null);
      problem(e);
    } finally {
      setBusy(null);
    }
  }

  async function openPr() {
    const values = ready();
    if (values === null) return;
    setBusy("propose");
    try {
      setCard(await proposeVm(profile?.id ?? "", values, csrf));
    } catch (e) {
      problem(e);
    } finally {
      setBusy(null);
    }
  }

  const planned = preview?.speculative.state === "planned";
  const id = (name: string) => `${uid}-${name}`;
  return (
    <div className="space-y-6">
      <form aria-label="New VM" onSubmit={runPreview} className="space-y-4" noValidate>
        {profiles.length > 1 ? (
          <div className="space-y-1.5">
            <Label htmlFor={id("profile")}>Profile</Label>
            <select
              id={id("profile")}
              className={selectClass}
              value={profileId}
              onChange={(e) => pick(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                  {p.available ? "" : " (unavailable)"}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Profile: <span className="font-medium text-foreground">{profile.label}</span>
          </p>
        )}
        <p className="mono text-xs text-muted-foreground">
          Adds {profile.path} to {profile.repo} ({profile.base}), workspace {profile.workspace}.
        </p>
        {!profile.available ? (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            This profile is unavailable: {profile.unavailableReason ?? "unknown reason"}. See
            docs/provisioning.md.
          </p>
        ) : null}
        {profile.fields.map((view) => (
          <FieldRow
            key={view.field.name}
            id={id(view.field.name)}
            view={view}
            value={form[view.field.name] ?? ""}
            error={errors[view.field.name]}
            onChange={(v) => {
              setForm((f) => ({ ...f, [view.field.name]: v }));
              changed();
            }}
          />
        ))}
        {failure ? (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            {failure}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy !== null || !profile.available}>
            {busy === "preview" ? "Planning..." : "Preview"}
          </Button>
        </div>
      </form>

      {preview ? (
        <section aria-label="Preview" className="space-y-4">
          <PreviewPanel preview={preview} />
          {card === null ? (
            <div className="space-y-1">
              <Button
                type="button"
                disabled={busy !== null || !planned}
                onClick={() => void openPr()}
              >
                Open draft PR
              </Button>
              <p className="text-xs text-muted-foreground">
                Prepares a confirm card; nothing is written until you confirm it.
              </p>
            </div>
          ) : (
            <div data-slot="propose-card" className="space-y-2">
              <TurnConfirmation
                answerId={card.answerId}
                confirmation={card.confirmation}
                onChange={(view) => {
                  if (view.state === "confirmed") setOpened(true);
                  if (view.state === "cancelled") setCard(null);
                }}
              />
              {opened ? (
                <p className="text-sm">
                  The pull request is open. It shows in the{" "}
                  <Link to="/inbox" className="underline underline-offset-2">
                    Inbox
                  </Link>{" "}
                  until it is reviewed and merged.
                </p>
              ) : null}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
