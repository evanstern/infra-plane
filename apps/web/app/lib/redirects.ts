// Redirect targets for the old addresses (spec 032 D2, D3). Pure, so the route modules stay thin.

import { redirect } from "react-router";
import { landingPath } from "~/lib/sections";

/** `?a=b` of the incoming request, or "" when there is none. */
export function searchOf(request: Request): string {
  return new URL(request.url).search;
}

/** `/` goes to the landing page; a 302, because the landing page changes as sections turn on. */
export function landingRedirect(): Response {
  return redirect(landingPath(), 302);
}

export function permanent(request: Request, to: string): Response {
  return redirect(`${to}${searchOf(request)}`, 301);
}

/** Where `/backups/:key` now lives: a VM's Backups tab, else the report's subject page. */
export function backupKeyTarget(key: string): string {
  const vm = /^vm:(\d+)$/.exec(key);
  if (vm) return `/estate/vms/${vm[1]}/backups`;
  return `/estate/reports/backups/${encodeURIComponent(key)}`;
}
