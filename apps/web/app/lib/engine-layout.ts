import type { EngineDetail } from "~/lib/api";

/** What the engine layout route hands its tab routes through the outlet context. */
export interface EngineLayoutData {
  detail: EngineDetail;
}
