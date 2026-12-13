// get_knowledge_graph (spec 132, ADR-0125): a read. The dependency map around one entity with the
// documents about it. Offered with the dependency map; the knowledge-graph service exists whenever
// that does. A bad or unknown focus is a refusal carrying its registry code, as on the HTTP route.
import { knowledgeGraphRequestSchema, knowledgeGraphViewSchema } from "@infra-plane/contracts";
import { GateError, isGateError } from "../../domain/plan.js";
import { filterKnowledgeGraph } from "../authz/filters.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

export const getKnowledgeGraph = defineOperation({
  id: "get_knowledge_graph",
  description:
    "Reads the dependency map around one entity with the documents about it: what it needs and " +
    "what needs it up to two steps away, and the documents linked to those entities. A link is " +
    "`declared` (the document's front matter lists the entity), `catalog` (the service's catalog " +
    "docs) or `search` (a guess: the document matched a search for the entity). Without `focus` " +
    "the whole estate is returned with catalog links only. `skipped` names a source that failed " +
    "or ran out of time, so the answer may be incomplete.",
  input: knowledgeGraphRequestSchema,
  output: knowledgeGraphViewSchema,
  effect: "read",
  requires: { port: "dependencies", feature: "graph" },
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: { target: (a) => ({ entity: a.focus ?? null }) },
  evidence: { target: (a) => `knowledge graph of ${a.focus ?? "the estate"}` },
  scopeFilter: (r, allow) => filterKnowledgeGraph(r, allow),
  run: async ({ services }, input) => {
    if (!services.knowledgeGraph) {
      throw new GateError("dependencies.not_found", "The knowledge graph is not available.");
    }
    try {
      return await services.knowledgeGraph.view(input);
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
