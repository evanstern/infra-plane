// Knowledge graph wiring (spec 132, ADR-0125): the service over the dependency map, the catalog
// and the context sources Q&A uses, plus the optional knowledge-graph source port of a context
// engine. `IP_KNOWLEDGE_GRAPH=fake` is the demo's engine; unset adds no engine edges. The view
// itself needs no configuration: it exists whenever the dependency map does.
import {
  type CatalogService,
  type ContextSourcePort,
  createKnowledgeGraphService,
  type DependencyService,
  type KnowledgeGraphService,
  type KnowledgeGraphSourcePort,
} from "@infra-plane/core";
import { createFakeKnowledgeGraphSource } from "@infra-plane/source-fake";
import type { Config } from "./config.js";

/** The configured knowledge-graph source, or null when none is. */
export const buildKnowledgeGraphSource = (
  config: Pick<Config, "knowledgeGraph">,
): KnowledgeGraphSourcePort | null =>
  config.knowledgeGraph === "fake" ? createFakeKnowledgeGraphSource() : null;

export interface KnowledgeGraphWiringOptions {
  readonly config: Pick<Config, "knowledgeGraph">;
  readonly dependencies: DependencyService;
  readonly catalog?: CatalogService | undefined;
  readonly sources: readonly ContextSourcePort[];
  readonly clock: () => Date;
  /** A port handed in (tests); undefined builds it from the configuration. */
  readonly source?: KnowledgeGraphSourcePort | null | undefined;
}

export const buildKnowledgeGraph = (opts: KnowledgeGraphWiringOptions): KnowledgeGraphService =>
  createKnowledgeGraphService({
    dependencies: opts.dependencies,
    ...(opts.catalog ? { catalog: opts.catalog } : {}),
    sources: opts.sources,
    engine: opts.source === undefined ? buildKnowledgeGraphSource(opts.config) : opts.source,
    clock: opts.clock,
  });
