// Settings → Realm (spec 125 D5, ADR-0115): the effective configuration and where each part came
// from (the manifest, a deprecated variable or file, the environment, or a default). Read only:
// editing stays in the manifest and the app overlays. A secret shows its name and set or missing, never a value.
import type { RealmView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useEffect, useState } from "react";
import { getRealm } from "~/lib/api";
import { COULD_NOT_BE_READ, realmState } from "~/lib/settings-states";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

const SOURCE_LABEL = {
  realm: "Manifest",
  "env (deprecated)": "Environment (deprecated)",
  env: "Environment",
  default: "Default",
} as const;

export function RealmPanel({ view }: { view: RealmView }) {
  const listed = view.variables.filter((v) => v.secret || v.source !== "default");
  const [details, setDetails] = useState<{ kind: "section" | "variable"; name: string } | null>(
    null,
  );
  const section =
    details?.kind === "section" ? view.sections.find((x) => x.section === details.name) : undefined;
  const variable =
    details?.kind === "variable" ? listed.find((x) => x.name === details.name) : undefined;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground" data-slot="realm-manifest">
        {view.manifest === null ? (
          "No manifest: this deployment is configured by variables and files."
        ) : (
          <>
            Manifest: <code>{view.manifest}</code>. The manifest replaces non-secret variables and
            files; one that is still set loads as a deprecated fallback. To change a value, edit the
            manifest and restart; docs/adopting.md.
          </>
        )}
      </p>
      {view.warnings.map((w) => (
        <p key={w} className="text-sm text-muted-foreground" data-slot="realm-warning">
          {w}
        </p>
      ))}
      <SettingsRows label="Configuration sections">
        {view.sections.map((s) => (
          <SettingsRow
            key={s.section}
            name={<code>{s.section}</code>}
            state={SOURCE_LABEL[s.source]}
            actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Details of section ${s.section}`}
                onClick={() => setDetails({ kind: "section", name: s.section })}
              >
                Details
              </Button>
            }
          />
        ))}
      </SettingsRows>
      <SettingsRows label="Configuration variables">
        {listed.map((v) => (
          <SettingsRow
            key={v.name}
            name={<code>{v.name}</code>}
            state={
              v.secret
                ? `Secret, ${v.state === "set" ? "set" : "missing"}.`
                : SOURCE_LABEL[v.source]
            }
            mark={v.secret && v.state !== "set" ? "fail" : null}
            markText="Missing"
            actions={
              v.secret ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Details of variable ${v.name}`}
                  onClick={() => setDetails({ kind: "variable", name: v.name })}
                >
                  Details
                </Button>
              )
            }
          />
        ))}
      </SettingsRows>
      <RowDialog
        open={section !== undefined || variable !== undefined}
        onClose={() => setDetails(null)}
        title={`Details of ${details?.name ?? ""}`}
      >
        {section ? (
          <DetailList
            items={[
              ["Section", <code key="s">{section.section}</code>],
              ["About", section.description],
              ["Source", SOURCE_LABEL[section.source]],
              ["Replaces", <code key="r">{section.variable}</code>],
              ["Format", section.doc],
            ]}
          />
        ) : variable ? (
          <DetailList
            items={[
              ["Variable", <code key="v">{variable.name}</code>],
              ["Source", SOURCE_LABEL[variable.source]],
              ["Value", <code key="x">{variable.value ?? ""}</code>],
            ]}
          />
        ) : null}
      </RowDialog>
    </div>
  );
}

/** Loads the view and shows it in a Settings card. */
export function RealmSection() {
  const [view, setView] = useState<RealmView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const next = await getRealm();
        if (live) setView(next);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  useReportSettingsSection(view ? realmState(view) : failed ? COULD_NOT_BE_READ : null);
  return (
    <div>
      {view !== null ? (
        <RealmPanel view={view} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {failed ? "The configuration view could not be loaded." : "Loading..."}
        </p>
      )}
    </div>
  );
}
