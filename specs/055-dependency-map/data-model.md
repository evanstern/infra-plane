# Data model: spec 055

- **Relation**: `runs-on` | `mounts-volume` | `joins-network` | `placed-on` | `depends-on`.
- **DependencyEdge**: `{ from: EntityKey, to: EntityKey, relation, origin: "discovered" | "declared",
  via: string | null }` (`via`: the shared volume or network name, or the declared label).
- **DependencyGraph**: `{ entities: Array<{ key, kind, name }>, edges: DependencyEdge[],
  missing: Array<{ source: "hypervisor" | "runtime" | "catalog", reason: string }>, readAt }`.
- **BlastRadiusEntry**: `{ key, kind, name, relation, via, hop, sentence }`.
- **BlastRadius**: `{ target: EntityKey, effect: "unavailable" | "stopped" | "none",
  entries: BlastRadiusEntry[], untouched: number, truncated: boolean, complete: boolean,
  missing: DependencyGraph["missing"], computedAt }`.
- **Plan** (extended): optional `blastRadius: BlastRadius`.
- **CatalogFields** (extended): optional `dependsOn: Array<{ service: string; label: string }>`,
  default `[]`, max 20, label 1 to 40 chars, no self-reference.
