// Knowledge graph view on the wire (spec 132, ADR-0125). The dependency map of spec 055 with the
// documents about each entity added. Read on demand and never stored. Runtime-neutral: nothing
// here names a context engine or a document store.
import { z } from "zod";
import {
  DEPENDENCY_ENTITY_KEY_RE,
  dependencyEntityKeySchema,
  dependencyEntitySchema,
  dependencyRelationSchema,
  missingSourceSchema,
} from "./dependencies.js";

/** At most this many entities and documents are listed; the rest are counted in `truncated`. */
export const KNOWLEDGE_GRAPH_ENTITIES_MAX = 200;
export const KNOWLEDGE_GRAPH_DOCUMENTS_MAX = 100;
/** Hits per context source that are fetched to look for a link to the focused entity. */
export const KNOWLEDGE_GRAPH_HITS_PER_SOURCE = 5;

export const KNOWLEDGE_GRAPH_DEPTHS = [1, 2] as const;

/** Where a link between a document and an entity comes from. */
export const KNOWLEDGE_LINK_BASES = ["declared", "catalog", "search"] as const;
export const knowledgeLinkBasisSchema = z.enum(KNOWLEDGE_LINK_BASES);
export type KnowledgeLinkBasis = z.infer<typeof knowledgeLinkBasisSchema>;

/** The request: `GET /api/knowledge-graph?focus=&depth=&hints=` and the `get_knowledge_graph` tool. */
export const knowledgeGraphRequestSchema = z.object({
  /** An entity key; absent: the whole estate, with catalog links only. */
  focus: z
    .string()
    .regex(DEPENDENCY_ENTITY_KEY_RE, "must be an entity key such as vm:101")
    .optional()
    .describe("An entity key: vm:<vmid>, node:<name>, stack:<host>/<stack> or service:<name>."),
  depth: z
    .union([z.literal(1), z.literal(2)])
    .default(2)
    .describe("Steps from the focus to follow: 1 or 2."),
  hints: z
    .boolean()
    .default(true)
    .describe("Include documents that only matched a search for the focus (guesses)."),
});
export type KnowledgeGraphRequest = z.infer<typeof knowledgeGraphRequestSchema>;

export const KNOWLEDGE_EDGE_ORIGINS = ["discovered", "declared", "engine"] as const;
export const knowledgeEdgeOriginSchema = z.enum(KNOWLEDGE_EDGE_ORIGINS);

/** A dependency edge, or an edge a context engine's own graph added (`origin: "engine"`). */
export const knowledgeEdgeSchema = z.object({
  from: dependencyEntityKeySchema,
  to: dependencyEntityKeySchema,
  relation: dependencyRelationSchema,
  origin: knowledgeEdgeOriginSchema,
  via: z.string().nullable(),
  /** The engine that reported the edge; null for a dependency edge. */
  engine: z.string().nullable(),
});
export type KnowledgeEdge = z.infer<typeof knowledgeEdgeSchema>;

export const knowledgeLinkSchema = z.object({
  key: dependencyEntityKeySchema,
  basis: knowledgeLinkBasisSchema,
});
export type KnowledgeLink = z.infer<typeof knowledgeLinkSchema>;

export const knowledgeDocumentSchema = z.object({
  /** `<source>:<item id>`, the id `get_document` takes; a catalog link by URL carries the URL. */
  id: z.string().min(1),
  source: z.string().min(1),
  title: z.string(),
  url: z.string().nullable(),
  links: z.array(knowledgeLinkSchema).min(1),
});
export type KnowledgeDocument = z.infer<typeof knowledgeDocumentSchema>;

export const knowledgeGraphViewSchema = z.object({
  focus: dependencyEntityKeySchema.nullable(),
  depth: z.number().int().min(1).max(2),
  entities: z.array(dependencyEntitySchema),
  edges: z.array(knowledgeEdgeSchema),
  documents: z.array(knowledgeDocumentSchema),
  /** Dependency sources that could not be read. */
  missing: z.array(missingSourceSchema),
  /** Context sources or engines that failed or ran out of time during this read. */
  skipped: z.array(z.string()),
  truncated: z.object({
    entities: z.number().int().min(0),
    documents: z.number().int().min(0),
  }),
  readAt: z.string(),
});
export type KnowledgeGraphView = z.infer<typeof knowledgeGraphViewSchema>;
