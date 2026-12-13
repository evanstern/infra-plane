import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useEffect, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { AgentRuntimesSettings } from "~/components/agents/agent-runtimes";
import { useOptionalAssistant } from "~/components/assistant/assistant-provider";
import { LogsSettings } from "~/components/logs/logs-settings";
import { AnswerQualitySection } from "~/components/settings/answer-quality-section";
import { AuditExportSection } from "~/components/settings/audit-export-section";
import { BackupSkipSection } from "~/components/settings/backup-skip-section";
import { CredentialsSection } from "~/components/settings/credentials-section";
import { DiscoverySection } from "~/components/settings/discovery-section";
import { EnginesLinkSection } from "~/components/settings/engines-link-section";
import { ExpiryWindowsSection } from "~/components/settings/expiry-windows-section";
import { HostAccessSection } from "~/components/settings/host-access-section";
import { McpServersSection } from "~/components/settings/mcp-servers-section";
import { ModelsSection } from "~/components/settings/models-section";
import { NotificationsSection } from "~/components/settings/notifications-section";
import { PeopleAccessSection } from "~/components/settings/people-access-section";
import { PluginsSection } from "~/components/settings/plugins-section";
import { RealmSection } from "~/components/settings/realm-section";
import { WikisSection } from "~/components/settings/wikis-section";
import { StorageSettings } from "~/components/storage/storage-settings";
import { getAuthzMe } from "~/lib/api";
import { type AssistantMode, applyAssistantMode } from "~/lib/assistant-mode";
import { applyThemeChoice, type ThemeChoice } from "~/lib/theme";
import { settingsView } from "~/lib/views";
import type { loader as rootLoader } from "../root";

export const handle = { view: settingsView };

export function meta() {
  return [{ title: "Settings - infra-plane" }];
}

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** The theme choice, as a group of radios. The header toggle cycles the same three values. */
export function ThemeChoiceSetting({ initial }: { initial: ThemeChoice }) {
  const [choice, setChoice] = useState<ThemeChoice>(initial);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Theme</legend>
      {CHOICES.map((c) => (
        <div key={c.value} className="flex items-center gap-2">
          <input
            id={`theme-${c.value}`}
            type="radio"
            name="theme"
            value={c.value}
            checked={choice === c.value}
            onChange={() => {
              applyThemeChoice(c.value);
              setChoice(c.value);
            }}
          />
          <Label htmlFor={`theme-${c.value}`}>{c.label}</Label>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">System follows the operating system.</p>
    </fieldset>
  );
}

const MODES: { value: AssistantMode; label: string }[] = [
  { value: "docked", label: "Docked" },
  { value: "overlay", label: "Overlay" },
];

/**
 * The assistant panel's mode (spec 033 D5), kept per operator like the theme. Inside the shell it
 * goes through the provider so an open panel follows; alone it just stores the choice.
 */
export function AssistantModeSetting({ initial }: { initial: AssistantMode }) {
  const assistant = useOptionalAssistant();
  const [own, setOwn] = useState<AssistantMode>(initial);
  const choice = assistant?.mode ?? own;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Assistant panel</legend>
      {MODES.map((m) => (
        <div key={m.value} className="flex items-center gap-2">
          <input
            id={`assistant-mode-${m.value}`}
            type="radio"
            name="assistant-mode"
            value={m.value}
            checked={choice === m.value}
            onChange={() => {
              if (assistant) assistant.setMode(m.value);
              else applyAssistantMode(m.value);
              setOwn(m.value);
            }}
          />
          <Label htmlFor={`assistant-mode-${m.value}`}>{m.label}</Label>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Docked sits beside the page. Overlay floats over it and closes when you change page. Under
        1000 px the panel always lies over the page.
      </p>
    </fieldset>
  );
}

// Later cards add their sections here (sources, models, routing).
export default function SettingsPage() {
  const root = useRouteLoaderData<typeof rootLoader>("root");
  // Settings belong to owners (ADR-0100 D6): everyone else sees why, and only Appearance.
  const [owner, setOwner] = useState<boolean | null>(null);
  useEffect(() => {
    getAuthzMe().then(
      (me) => setOwner(me.settings),
      () => setOwner(true),
    );
  }, []);
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Appearance</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <ThemeChoiceSetting initial={root?.theme ?? "system"} />
          <AssistantModeSetting initial={root?.assistantMode ?? "docked"} />
        </CardContent>
      </Card>
      {owner === false ? (
        <p role="status" className="text-sm text-muted-foreground" data-slot="settings-owner-only">
          The other settings are managed by owners. Ask an owner if something needs changing.
        </p>
      ) : null}
      {owner === true ? <SettingsForOwners csrf={root?.csrf ?? null} /> : null}
    </section>
  );
}

function SettingsForOwners({ csrf }: { csrf: string | null }) {
  return (
    <>
      <PeopleAccessSection csrf={csrf} />
      <HostAccessSection csrf={csrf} />
      <CredentialsSection />
      <BackupSkipSection csrf={csrf} />
      <McpServersSection csrf={csrf} />
      <NotificationsSection csrf={csrf} />
      <ExpiryWindowsSection csrf={csrf} />
      <DiscoverySection csrf={csrf} />
      <AgentRuntimesSettings />
      <LogsSettings />
      <StorageSettings />
      <PluginsSection csrf={csrf} />
      <EnginesLinkSection />
      <ModelsSection csrf={csrf} />
      <WikisSection csrf={csrf} />
      <AuditExportSection csrf={csrf} />
      <AnswerQualitySection />
      <RealmSection />
    </>
  );
}
