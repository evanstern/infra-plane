// Image-updates wiring (spec 075): builds the sources named by the configuration, the service over
// them, the `image-updates.read` job kind. The core sees only
// ImageUpdateSourcePort, DesiredStatePort, ForgeHistoryPort and LlmProviderPort. Unset
// configuration builds nothing and the feature is absent everywhere (the routes answer empty,
// list_image_updates is left out of every tool set, the Inbox kind collects nothing). No registry,
// forge or model is contacted here; a registry's credentials are read from the environment
// variables the file names and handed to the adapter, never stored or logged.
import {
  createImageSummarizer,
  createImageUpdatesReadJob,
  createImageUpdatesService,
  type DesiredStatePort,
  type ForgeHistoryPort,
  type Gate,
  type ImageSourceInstance,
  type ImageSummarizer,
  type ImageUpdatesService,
  type JobKind,
  type LlmProviderPort,
  type RecordStorePort,
} from "@infra-plane/core";
import { createFakeForge, DEMO_FORGE_REPO } from "@infra-plane/forge-fake";
import { createGithubForge } from "@infra-plane/forge-github";
import { createDemoImageSource } from "@infra-plane/image-updates-fake";
import { createRegistrySource } from "@infra-plane/image-updates-registry";
import { createRenovateSource } from "@infra-plane/image-updates-renovate";
import type { Config, Env } from "./config.js";
import { modelLabel } from "./reports-wiring.js";

/** The id of the demo source (quickstart). */
export const DEMO_IMAGE_SOURCE_ID = "demo";

export interface ImageUpdatesWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The model summaries are written by; null: the raw notes are shown cut. */
  readonly llm: LlmProviderPort | null;
  /** The desired-state ports, named by a source's `desiredState`. */
  readonly desired: readonly DesiredStatePort[];
  /** The gate, for the pending `stack.deploy` plans an update is evidence on (SPEC 3.2). */
  readonly gate?: Pick<Gate, "listPlans">;
  /** Where registry credentials are read from. Default: process.env. */
  readonly env?: Env;
}

export interface ImageUpdatesWiring {
  readonly service: ImageUpdatesService;
  /** The `image-updates.read` job kind the scheduler offers. */
  readonly job: JobKind;
}

const portOf = (desired: readonly DesiredStatePort[], id: string): DesiredStatePort => {
  const found = desired.find((p) => p.describe().id === id);
  if (!found) {
    throw new Error(`the desired-state source ${id} is not configured (see docs/image-updates.md)`);
  }
  return found;
};

/** The forge the history side reads: GitHub over IP_HISTORY_REPOS, or the demo's fake. */
const historyForge = (config: Config): ForgeHistoryPort | undefined => {
  if (config.history) {
    return createGithubForge({ baseUrl: config.history.apiUrl, token: config.history.token });
  }
  return config.fakeSource ? createFakeForge() : undefined;
};

const absorbOf = (
  gate: Pick<Gate, "listPlans">,
  desired: readonly DesiredStatePort[],
): NonNullable<Parameters<typeof createImageUpdatesService>[0]["absorb"]> => ({
  async pending() {
    const out: { planId: string; host: string; stack: string; revision: string }[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const res = await gate.listPlans(
        { status: "pending" },
        { limit: 100, ...(cursor !== undefined ? { cursor } : {}) },
      );
      for (const p of res.items) {
        if (p.action === "stack.deploy" && p.target.kind === "stack") {
          out.push({
            planId: p.id,
            host: p.target.host,
            stack: p.target.stack,
            revision: p.target.revision,
          });
        }
      }
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  },
  async declaredText(host, stack, revision) {
    const texts: string[] = [];
    for (const port of desired) {
      try {
        for (const f of await port.files({ host, stack }, revision)) texts.push(f.content);
      } catch {
        // a source that does not declare this stack or keeps no history adds nothing
      }
    }
    return texts.join("\n");
  },
});

/** The image-updates wiring for the configuration, or null when no source is configured. */
export const buildImageUpdatesWiring = (
  config: Config,
  options: ImageUpdatesWiringOptions,
): ImageUpdatesWiring | null => {
  const ic = config.imageUpdates;
  if (ic === null) return null;
  const env = options.env ?? process.env;
  const forge = historyForge(config);
  const sources: ImageSourceInstance[] = [];

  if (ic.source === "fake") {
    const first = options.desired[0];
    sources.push({
      port: createDemoImageSource(DEMO_IMAGE_SOURCE_ID),
      bump: { repo: DEMO_FORGE_REPO, base: "main", pathPrefix: "" },
      ...(first ? { desiredState: first } : {}),
    });
  } else {
    for (const s of ic.sources) {
      const filter = { ignore: s.ignore, ignoreStacks: s.ignoreStacks, majors: s.majors };
      const bump = s.bump;
      let port: ImageSourceInstance["port"];
      let desiredState: DesiredStatePort | undefined;
      if (s.adapter === "renovate-pr") {
        desiredState = portOf(options.desired, s.desiredState);
        if (!forge) throw new Error(`source ${s.id}: no forge is configured (IP_HISTORY_REPOS)`);
        port = createRenovateSource({
          id: s.id,
          forge,
          desiredState,
          repos: s.repos,
          query: s.query,
          bot: s.bot,
        });
      } else if (s.adapter === "registry") {
        desiredState = portOf(options.desired, s.desiredState);
        port = createRegistrySource({
          id: s.id,
          desiredState,
          registries: s.registries.map((r) => ({
            host: r.host,
            ...(r.usernameEnv !== undefined && env[r.usernameEnv] !== undefined
              ? { username: env[r.usernameEnv] as string }
              : {}),
            ...(r.passwordEnv !== undefined && env[r.passwordEnv] !== undefined
              ? { password: env[r.passwordEnv] as string }
              : {}),
          })),
          budget: s.budget,
          prerelease: s.prerelease,
          releaseNotes: s.releaseNotes,
        });
      } else {
        port = createDemoImageSource(s.id);
        desiredState = options.desired[0];
      }
      sources.push({
        port,
        filter,
        ...(bump ? { bump } : {}),
        ...(desiredState ? { desiredState } : {}),
      });
    }
  }

  const model = modelLabel(config);
  const summarizer: ImageSummarizer | undefined =
    options.llm && model !== null
      ? createImageSummarizer({ llm: options.llm, model, clock: options.clock })
      : undefined;
  const service = createImageUpdatesService({
    store: options.store,
    clock: options.clock,
    sources,
    ...(summarizer ? { summarizer } : {}),
    ...(forge ? { forge } : {}),
    ...(options.gate ? { absorb: absorbOf(options.gate, options.desired) } : {}),
  });
  return { service, job: createImageUpdatesReadJob(service) };
};
