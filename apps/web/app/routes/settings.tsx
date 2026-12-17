import { Label } from "@infra-plane/ui/components/ui/label";
import { useEffect, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { AgentRuntimesSettings } from "~/components/agents/agent-runtimes";
import { useOptionalAssistant } from "~/components/assistant/assistant-provider";
import { LogsSettings } from "~/components/logs/logs-settings";
import { AgentKeysSection } from "~/components/settings/agent-keys-section";
import { AnswerQualitySection } from "~/components/settings/answer-quality-section";
import { AuditExportSection } from "~/components/settings/audit-export-section";
import { BackupSkipSection } from "~/components/settings/backup-skip-section";
import { CredentialsSection } from "~/components/settings/credentials-section";
import { DiscoverySection } from "~/components/settings/discovery-section";
import { EnginesLinkSection } from "~/components/settings/engines-link-section";
import { ExpiryWindowsSection } from "~/components/settings/expiry-windows-section";
import { HostAccessSection } from "~/components/settings/host-access-section";
import { McpServersSection } from "~/components/settings/mcp-servers-section";
import { MemorySection } from "~/components/settings/memory-section";
import { ModelsSection } from "~/components/settings/models-section";
import { NotificationsSection } from "~/components/settings/notifications-section";
import { PeopleAccessSection } from "~/components/settings/people-access-section";
import { PluginsSection } from "~/components/settings/plugins-section";
import { RealmSection } from "~/components/settings/realm-section";
import { RetrospectiveSection } from "~/components/settings/retrospective-section";
import { SandboxSection } from "~/components/settings/sandbox-section";
import { SettingsShell, useReportSettingsSection } from "~/components/settings/settings-shell";
import { WikisSection } from "~/components/settings/wikis-section";
import { StorageSettings } from "~/components/storage/storage-settings";
import { getAuthzMe } from "~/lib/api";
import { type AssistantMode, applyAssistantMode } from "~/lib/assistant-mode";
import { appearanceState } from "~/lib/settings-states";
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
export function ThemeChoiceSetting({
  initial,
  onChange,
}: {
  initial: ThemeChoice;
  onChange?: (choice: ThemeChoice) => void;
}) {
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
              onChange?.(c.value);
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
export function AssistantModeSetting({
  initial,
  onChange,
}: {
  initial: AssistantMode;
  onChange?: (mode: AssistantMode) => void;
}) {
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
              onChange?.(m.value);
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

/** The body of Appearance: the theme and the assistant panel mode, and the row's sentence. */
function AppearanceBody({
  theme: initialTheme,
  mode: initialMode,
  report,
}: {
  theme: ThemeChoice;
  mode: AssistantMode;
  report: boolean;
}) {
  const [theme, setTheme] = useState<ThemeChoice>(initialTheme);
  const [mode, setMode] = useState<AssistantMode>(initialMode);
  useReportSettingsSection(report ? appearanceState(theme, mode) : null);
  return (
    <div className="space-y-6">
      <ThemeChoiceSetting initial={initialTheme} onChange={setTheme} />
      <AssistantModeSetting initial={initialMode} onChange={setMode} />
    </div>
  );
}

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
  const theme = root?.theme ?? "system";
  const mode = root?.assistantMode ?? "docked";
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      {owner === true ? (
        <SettingsForOwners csrf={root?.csrf ?? null} theme={theme} mode={mode} />
      ) : (
        <>
          <section className="space-y-4 rounded-lg border p-4">
            <h2 className="text-sm font-medium">Appearance</h2>
            <AppearanceBody theme={theme} mode={mode} report={false} />
          </section>
          {owner === false ? (
            <p
              role="status"
              className="text-sm text-muted-foreground"
              data-slot="settings-owner-only"
            >
              The other settings are managed by owners. Ask an owner if something needs changing.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

function SettingsForOwners({
  csrf,
  theme,
  mode,
}: {
  csrf: string | null;
  theme: ThemeChoice;
  mode: AssistantMode;
}) {
  return (
    <SettingsShell
      bodies={{
        appearance: <AppearanceBody theme={theme} mode={mode} report />,
        realm: <RealmSection />,
        people: <PeopleAccessSection csrf={csrf} />,
        "host-access": <HostAccessSection csrf={csrf} />,
        credentials: <CredentialsSection />,
        "agent-keys": <AgentKeysSection />,
        "agent-runtimes": <AgentRuntimesSettings />,
        sandbox: <SandboxSection csrf={csrf} />,
        "source-of-truth": <DiscoverySection csrf={csrf} />,
        "skipped-disks": <BackupSkipSection csrf={csrf} />,
        wikis: <WikisSection csrf={csrf} />,
        "context-engines": <EnginesLinkSection />,
        "adapter-plugins": <PluginsSection csrf={csrf} />,
        "mcp-servers": <McpServersSection csrf={csrf} />,
        logs: <LogsSettings />,
        storage: <StorageSettings />,
        models: <ModelsSection csrf={csrf} />,
        "answer-quality": <AnswerQualitySection />,
        retrospective: <RetrospectiveSection csrf={csrf} />,
        memory: <MemorySection />,
        notifications: <NotificationsSection csrf={csrf} />,
        "expiry-windows": <ExpiryWindowsSection csrf={csrf} />,
        "audit-export": <AuditExportSection csrf={csrf} />,
      }}
    />
  );
}
