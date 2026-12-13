// Settings > Models (spec 122): the API calls, and the small pure helpers the section reads.
// A key is only ever a NAME here: nothing in this file has a place for a key value.
import {
  type ModelJudgeCheckView,
  type ModelList,
  type ModelProviderView,
  type ModelRoleName,
  type ModelRoleSetting,
  type ModelRoleView,
  type ModelTestResult,
  modelIgnoredResponseSchema,
  modelJudgeCheckResponseSchema,
  modelJudgeCheckViewSchema,
  modelListSchema,
  modelProviderViewSchema,
  modelRoleViewSchema,
  modelTestResultSchema,
} from "@infra-plane/contracts";
import { ApiError, request } from "./api";

export type { ModelJudgeCheckView, ModelList, ModelProviderView, ModelRoleView, ModelTestResult };

const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const providerPath = (name: string) => `/api/models/providers/${encodeURIComponent(name)}`;

/** GET /api/models: providers, roles, probe results, local-only and the off-LAN report. */
export const getModels = (): Promise<ModelList> => request("/api/models", null, modelListSchema);

export interface ProviderForm {
  adapter?: "openai-compatible" | "fake";
  url: string;
  keyEnv?: string;
  keyFile?: string;
  toolCalling?: "auto" | "on" | "off";
  timeoutMs?: number;
}

/** PUT /api/models/providers/:name. A stale version answers 409 `models.conflict`. */
export const putModelProvider = (
  name: string,
  fields: ProviderForm,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<ModelProviderView> =>
  request(
    providerPath(name),
    csrf,
    modelProviderViewSchema,
    jsonBody("PUT", { ...fields, expectedVersion }),
  );

/** DELETE /api/models/providers/:name: drops the app's settings for the provider. */
export const removeModelProvider = (
  name: string,
  expectedVersion: number | null,
  csrf: string | null,
): Promise<unknown> =>
  request(
    providerPath(name),
    csrf,
    modelIgnoredResponseSchema,
    jsonBody("DELETE", { expectedVersion }),
  );

/** POST /api/models/providers/:name/test: one short completion; nothing is stored. */
export const testModelProvider = (
  name: string,
  model: string | null,
  csrf: string | null,
): Promise<ModelTestResult> =>
  request(
    `${providerPath(name)}/test`,
    csrf,
    modelTestResultSchema,
    jsonBody("POST", model ? { model } : {}),
  );

/** PUT /api/models/roles/:role: a provider and model, or null to drop the app's choice. */
export const putModelRole = (
  role: ModelRoleName,
  value: ModelRoleSetting | null,
  csrf: string | null,
): Promise<ModelRoleView> =>
  request(`/api/models/roles/${role}`, csrf, modelRoleViewSchema, jsonBody("PUT", { value }));

/** PUT /api/models/local-only. Refused with 409 `models.not_local` naming the address. */
export const putModelLocalOnly = (localOnly: boolean, csrf: string | null): Promise<unknown> =>
  request(
    "/api/models/local-only",
    csrf,
    modelIgnoredResponseSchema,
    jsonBody("PUT", { localOnly }),
  );

/** GET /api/models/judge-check: the last result (or null) and the bar. */
export const getJudgeCheck = (): Promise<{
  check: ModelJudgeCheckView | null;
  minAgreement: number;
}> => request("/api/models/judge-check", null, modelJudgeCheckResponseSchema);

/** POST /api/models/judge-check: runs the judge role over the calibration cases. */
export const runJudgeCheck = (csrf: string | null): Promise<ModelJudgeCheckView> =>
  request("/api/models/judge-check", csrf, modelJudgeCheckViewSchema, jsonBody("POST", {}));

export const messageOfError = (e: unknown): string =>
  e instanceof ApiError
    ? (e.detail ?? e.message)
    : e instanceof Error
      ? e.message
      : "Unexpected error";

/** The warning the role table and Answer quality show below the bar; null when there is none. */
export function judgeWarning(check: ModelJudgeCheckView | null): string | null {
  if (!check || !check.belowBar) return null;
  return `Judge below the quality bar (${Math.round(check.agreement * 100)}%)`;
}

/** The sentence under the result: how many of the cases the judge read as expected. */
export function judgeSummary(check: ModelJudgeCheckView): string {
  const pct = Math.round(check.agreement * 100);
  const unparsed = check.unparsed > 0 ? `, ${check.unparsed} without a usable verdict` : "";
  return `${pct}% agreement (${check.correct} of ${check.total} cases${unparsed}) with ${check.model} on ${check.provider}`;
}

/** The tool-calling cell of a role: what the model can do, in words. */
export function toolCallingText(role: ModelRoleView): string {
  switch (role.toolCalling) {
    case "available":
      return "Tools available";
    case "unavailable":
      return "Tools not available";
    case "unchecked":
      return role.probe?.state === "error" ? "Not checked (probe failed)" : "Not checked yet";
    default:
      return "-";
  }
}
