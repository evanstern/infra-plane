import type * as React from "react";
import * as RechartsPrimitive from "recharts";
import { cn } from "../../lib/utils";

// The shadcn/ui Chart primitive (ChartContainer, ChartConfig), trimmed to what the display blocks
// use: no tooltip or legend, because a chart here is labelled at its line ends and its data sits in a
// table behind a disclosure (additions §3.1). Colours are token references, never literals.

export type ChartConfig = {
  [key: string]: { label?: React.ReactNode; color?: string };
};

/** What the container hands the chart before it has measured itself (server render, tests). */
const INITIAL_DIMENSION = { width: 320, height: 176 } as const;

/** Defines `--color-<key>` for each series from the config, then renders the chart in a
 * responsive container. The children are Recharts elements. */
function ChartContainer({
  config,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  config: ChartConfig;
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
}) {
  const style = Object.fromEntries(
    Object.entries(config).flatMap(([key, v]) => (v.color ? [[`--color-${key}`, v.color]] : [])),
  ) as React.CSSProperties;
  return (
    <div
      data-slot="chart"
      style={style}
      className={cn(
        "flex aspect-video w-full min-w-0 justify-center text-sm [&_.recharts-surface]:overflow-visible",
        className,
      )}
      {...props}
    >
      <RechartsPrimitive.ResponsiveContainer initialDimension={INITIAL_DIMENSION}>
        {children}
      </RechartsPrimitive.ResponsiveContainer>
    </div>
  );
}

export { ChartContainer };
