import { Button } from "@infra-plane/ui/components/ui/button";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { applyThemeChoice, nextThemeChoice, type ThemeChoice } from "~/lib/theme";

const themeIcons = { system: Monitor, light: Sun, dark: Moon } as const;

/** Cycles system, light, dark. The choice persists; "system" follows the operating system. */
export function ThemeToggle({ initial }: { initial: ThemeChoice }) {
  const [choice, setChoice] = useState<ThemeChoice>(initial);
  const next = nextThemeChoice(choice);
  const Icon = themeIcons[choice];
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-testid="theme-toggle"
      aria-label={`Theme: ${choice}. Switch to ${next}.`}
      title={`Theme: ${choice}`}
      onClick={() => {
        applyThemeChoice(next);
        setChoice(next);
      }}
    >
      <Icon aria-hidden className="size-4" />
    </Button>
  );
}
