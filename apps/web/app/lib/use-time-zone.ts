import { useRouteLoaderData } from "react-router";

/** The deployment time zone (IP_TIMEZONE) the root loader read from the server; UTC when absent. */
export function useTimeZone(): string {
  const root = useRouteLoaderData("root") as { timeZone?: string } | undefined;
  return root?.timeZone ?? "UTC";
}
