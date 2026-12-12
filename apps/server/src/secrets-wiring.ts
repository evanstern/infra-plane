// Secret inventory wiring (spec 057): builds the sources named by the configuration and the
// service over them. The core sees only SecretSourcePort. Unset configuration builds nothing and
// the feature is absent everywhere (the routes answer empty, list_secrets is left out of every
// tool set). No value is read here: a bearer token comes from the environment variable the file
// names and goes only to the adapter that sends it.
import {
  type CatalogService,
  createSecretsService,
  createStackRefsSource,
  type DesiredStatePort,
  type SecretMappingRule,
  type SecretSourcePort,
  type SecretsService,
} from "@infra-plane/core";
import { demoSecretSource } from "@infra-plane/secrets-fake";
import { createVaultwardenSecretSource } from "@infra-plane/secrets-vaultwarden";
import type { Config, Env, SecretSourceEntry } from "./config.js";

export interface SecretsWiringOptions {
  readonly clock: () => Date;
  /** The desired-state ports `stack-refs` reads; built from the same configuration as drift. */
  readonly desired: () => readonly DesiredStatePort[];
  /** The catalog, as a function because it is built after the Inbox, which reads secrets. */
  readonly catalog: () => CatalogService | undefined;
  /** Where the bearer token variables are read from. Default: process.env. */
  readonly env?: Env;
}

/** The demo rules (quickstart): the shop and blog folders rotate; `shared` has no rule. */
const DEMO_MAPPING: readonly SecretMappingRule[] = [{ ref: "*/*", entry: "{stack}/{kebab}" }];
const DEMO_ROTATION = [
  { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/runbooks/rotate" },
  { match: "blog/*", rotateEveryDays: 90, runbook: null },
] as const;

const portOf = (e: SecretSourceEntry, options: SecretsWiringOptions): SecretSourcePort => {
  if (e.adapter === "vaultwarden") {
    const token = e.tokenEnv !== undefined ? (options.env ?? process.env)[e.tokenEnv] : undefined;
    return createVaultwardenSecretSource({
      id: e.id,
      url: e.url as string,
      ...(token ? { token } : {}),
    });
  }
  if (e.adapter === "stack-refs") {
    return createStackRefsSource({
      id: e.id,
      desired: options.desired(),
      ...(e.keyPatterns !== undefined ? { keyPatterns: e.keyPatterns } : {}),
      ...(e.secretPaths !== undefined ? { secretPaths: e.secretPaths } : {}),
    });
  }
  return demoSecretSource({ now: options.clock });
};

/** The secrets service for the configuration, or null when no secret source is configured. */
export const buildSecrets = (
  config: Config,
  options: SecretsWiringOptions,
): SecretsService | null => {
  const sc = config.secrets;
  if (sc === null) return null;
  if (sc.source === "fake") {
    return createSecretsService({
      sources: [demoSecretSource({ now: options.clock })],
      mapping: DEMO_MAPPING,
      rotation: DEMO_ROTATION,
      catalog: options.catalog,
      clock: options.clock,
    });
  }
  return createSecretsService({
    sources: sc.sources.map((e) => portOf(e, options)),
    mapping: sc.mappings,
    rotation: sc.rotation,
    catalog: options.catalog,
    clock: options.clock,
  });
};
