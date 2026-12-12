// The web side of proxy routes and DNS records (spec 074): the words a row is shown in, which
// instances a service page owns, and the loaders the tabs use. Pure helpers plus small loaders; no
// React. Rows hold declared and live text of routes and records; no credential is ever read.
import type { NetworkErrorWord, RecordRow, RouteRow } from "@infra-plane/contracts";
import {
  getNetworkRecords,
  getNetworkRoutes,
  type NetworkSource,
  type RecordsResponse,
  type RoutesResponse,
} from "~/lib/api";

/** What a failed instance read says, in one sentence per error word. */
export const ERROR_WORD_TEXT: Record<NetworkErrorWord, string> = {
  unreachable: "could not be reached",
  auth: "refused the credential",
  timeout: "did not answer in time",
  refused: "refused the request",
  conflict: "holds something that is not what was expected",
  unparseable: "answered with something that could not be read",
};

/** The sentence under an instance that was not read. */
export const sourceProblem = (s: NetworkSource): string | null =>
  s.ok
    ? null
    : `${s.instance} ${s.errorWord ? ERROR_WORD_TEXT[s.errorWord] : "could not be read"}.`;

/** The instances of one kind that a catalog service owns. */
export const sourcesOf = (
  sources: readonly NetworkSource[],
  kind: "proxy" | "dns",
  service: string,
): NetworkSource[] => sources.filter((s) => s.kind === kind && s.service === service);

/** Rows that differ from the declarations (a sync would change them). */
export const routeNeedsSync = (r: RouteRow): boolean =>
  r.state === "changed" || r.state === "missing" || r.state === "extra";
export const recordNeedsSync = (r: RecordRow): boolean =>
  r.state === "changed" || r.state === "missing" || r.state === "extra";

/** True when a sync of the instance has something to do and the instance was read. */
export const canPlanSync = (source: NetworkSource, needs: number): boolean =>
  source.ok && needs > 0;

/** One instance a service page owns, with its rows. */
export interface NetworkGroup<R> {
  readonly source: NetworkSource;
  readonly rows: R[];
}

/** One service's Routes tab data: each proxy instance mapped to it, with its rows. */
export async function loadRoutesTab(service: string): Promise<NetworkGroup<RouteRow>[]> {
  const all = await getNetworkRoutes();
  return Promise.all(
    sourcesOf(all.sources, "proxy", service).map(async (s) => {
      const one = await getNetworkRoutes(s.instance);
      return { source: one.sources.find((x) => x.instance === s.instance) ?? s, rows: one.rows };
    }),
  );
}

export async function loadRecordsTab(service: string): Promise<NetworkGroup<RecordRow>[]> {
  const all = await getNetworkRecords();
  return Promise.all(
    sourcesOf(all.sources, "dns", service).map(async (s) => {
      const one = await getNetworkRecords(s.instance);
      return { source: one.sources.find((x) => x.instance === s.instance) ?? s, rows: one.rows };
    }),
  );
}

/** For the layout loader: which of the two tabs the service has. A failed read leaves both hidden. */
export async function loadNetworkTabsOrNull(
  service: string,
): Promise<{ routes: boolean; records: boolean }> {
  const [r, d] = await Promise.all([
    getNetworkRoutes().catch((): RoutesResponse | null => null),
    getNetworkRecords().catch((): RecordsResponse | null => null),
  ]);
  return {
    routes: r !== null && sourcesOf(r.sources, "proxy", service).length > 0,
    records: d !== null && sourcesOf(d.sources, "dns", service).length > 0,
  };
}
