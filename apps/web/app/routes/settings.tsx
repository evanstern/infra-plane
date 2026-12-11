import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useState } from "react";
import { useRouteLoaderData } from "react-router";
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

// Later cards add their sections here (the assistant panel mode, sources, models, routing).
export default function SettingsPage() {
  const root = useRouteLoaderData<typeof rootLoader>("root");
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Appearance</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ThemeChoiceSetting initial={root?.theme ?? "system"} />
        </CardContent>
      </Card>
    </section>
  );
}
