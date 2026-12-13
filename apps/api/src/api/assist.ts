// Assist profiles (spec 042). Operator session only.
//
// GET /api/assist/profiles/:id → 200 assistProfileViewSchema (assist.profile)
//   The panel's view of a profile: name, tools (view tools first, then the base set, then the
//   view's writes) with titles and effect marks, plan kinds, count, the 15-tool limit, preamble,
//   suggestions with their strongest effect, and the UI intents. An unknown id → 400 bad-input.
//   Tools that need a port feature the adapter lacks are left out, as in a turn.
import {
  type AssistProfileView,
  assistProfileParamSchema,
  type DeepReadonly,
} from "@infra-plane/contracts";
import {
  assistProfileView,
  buildExtOperations,
  getAssistProfile,
  operationRegistry,
  portFeatures,
} from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const assistRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/profiles/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "assist.profile", { target: { profileId: id } }, async () => {
      const ext = await buildExtOperations(c.get("services"), { servers: "*" });
      const { id: profileId } = parseInput(assistProfileParamSchema, c.req.param());
      const profile = getAssistProfile(profileId);
      if (!profile) throw new Error("profile registry lacks a declared id");
      const features = portFeatures({ hypervisor: c.get("services").hypervisor });
      const models = c.get("services").models;
      return c.json({
        ...assistProfileView(operationRegistry, profile, features, ext),
        ...(models ? { toolsAvailable: models.toolsAvailable() } : {}),
      } satisfies DeepReadonly<AssistProfileView>);
    });
  });

  return r;
};
