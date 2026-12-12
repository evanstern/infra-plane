// Expiry states and windows (spec 065 D6, D7). Pure: the caller passes the clock.
import {
  EXPIRY_DEFAULT_NOTICE_DAYS,
  EXPIRY_DEFAULT_SOON_DAYS,
  EXPIRY_KINDS,
  type ExpiryEffectiveWindows,
  type ExpiryKind,
  type ExpiryState,
  type ExpiryWindow,
  type ExpiryWindowSource,
  type ExpiryWindowsPatch,
  type TunnelState,
} from "@infra-plane/contracts";

export const DAY_MS = 86_400_000;
export const MINUTE_MS = 60_000;

export const DEFAULT_WINDOW: ExpiryWindow = {
  noticeDays: EXPIRY_DEFAULT_NOTICE_DAYS,
  soonDays: EXPIRY_DEFAULT_SOON_DAYS,
};

export interface LayeredWindows {
  readonly effective: ExpiryEffectiveWindows;
  readonly baseline: ExpiryEffectiveWindows;
  readonly sources: Record<ExpiryKind, Record<keyof ExpiryWindow, ExpiryWindowSource>>;
}

/** Defaults, then the file, then the app's overrides, field by field. */
export const layerWindows = (file: ExpiryWindowsPatch, app: ExpiryWindowsPatch): LayeredWindows => {
  const effective = {} as Record<ExpiryKind, ExpiryWindow>;
  const baseline = {} as Record<ExpiryKind, ExpiryWindow>;
  const sources = {} as LayeredWindows["sources"];
  for (const kind of EXPIRY_KINDS) {
    const eff = { ...DEFAULT_WINDOW };
    const base = { ...DEFAULT_WINDOW };
    const src = {
      noticeDays: "default" as ExpiryWindowSource,
      soonDays: "default" as ExpiryWindowSource,
    };
    for (const f of ["noticeDays", "soonDays"] as const) {
      const fv = file[kind]?.[f];
      if (fv !== undefined) {
        eff[f] = fv;
        base[f] = fv;
        src[f] = "file";
      }
      const av = app[kind]?.[f];
      if (av !== undefined) {
        eff[f] = av;
        src[f] = "app";
      }
    }
    effective[kind] = eff;
    baseline[kind] = base;
    sources[kind] = src;
  }
  return { effective, baseline, sources } as LayeredWindows;
};

/** The first kind whose effective window has a soon window wider than its notice window. */
export const windowProblems = (w: ExpiryEffectiveWindows): string[] =>
  EXPIRY_KINDS.filter((k) => w[k].soonDays > w[k].noticeDays).map(
    (k) => `${k}: soonDays must not be more than noticeDays`,
  );

/**
 * Expired once `notAfter` has passed; expiring inside the notice window; valid otherwise.
 * `daysLeft` is whole days rounded down, negative once passed.
 */
export const deriveExpiryState = (
  notAfter: Date,
  window: ExpiryWindow,
  now: Date,
): { state: ExpiryState; daysLeft: number } => {
  const left = notAfter.getTime() - now.getTime();
  const daysLeft = Math.floor(left / DAY_MS);
  if (left <= 0) return { state: "expired", daysLeft };
  if (left <= window.noticeDays * DAY_MS) return { state: "expiring", daysLeft };
  return { state: "valid", daysLeft };
};

/** True inside the soon window (including after expiry). */
export const insideSoon = (notAfter: Date, window: ExpiryWindow, now: Date): boolean =>
  notAfter.getTime() - now.getTime() <= window.soonDays * DAY_MS;

/**
 * A tunnel is up when online; down when it is offline and was last seen longer ago than the
 * limit; silent when it is offline and was never seen. Offline but seen recently is still up.
 */
export const deriveTunnelState = (
  t: { readonly online: boolean; readonly lastSeen: Date | null },
  downAfterMinutes: number,
  now: Date,
): TunnelState => {
  if (t.online) return "up";
  if (t.lastSeen === null) return "silent";
  return now.getTime() - t.lastSeen.getTime() > downAfterMinutes * MINUTE_MS ? "down" : "up";
};
