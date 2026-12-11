// The loader body shared by /timeline and the VM and node Changes tabs (spec 043). It lives here,
// not in a route module: React Router's route-chunk splitting keeps a route file's non-route
// exports out of its client chunk, so a loader that called them failed in the production build
// ("loadTimeline is not defined") while the dev server hid it.
import { ApiError, listTimeline } from "~/lib/api";
import { filtersFromParams, requestFromFilters } from "~/lib/timeline-filters";

export type TimelineLoad =
  | { page: Awaited<ReturnType<typeof listTimeline>>; error: null }
  | { page: null; error: string };

/** A refused filter (400) is shown on the page, not thrown to the error boundary. */
export async function loadTimeline(search: string, entity?: string): Promise<TimelineLoad> {
  const filters = filtersFromParams(new URLSearchParams(search));
  try {
    return {
      page: await listTimeline(requestFromFilters(filters, Date.now(), entity)),
      error: null,
    };
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return { page: null, error: e.message };
    throw e;
  }
}
