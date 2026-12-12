# Research: spec 056

## R1. How a realm declares its registry (W2-OC-1)

- **Decision (recommended, card pending)**: a `desired-state` port with several adapters chosen
  in a config file; the first real adapter, `iac-dir`, reads a directory through a layout manifest
  of path patterns (`services/{host}/{stack}/compose.yaml`) and a host-name map. No repository
  shape is assumed. The `catalog` adapter adds placement-only declarations.
- **Rationale**: the operator's 2026-12-12 rule (flexibility, configuration, adapters, docs for AI
  setup). The operator's own repository already uses `services/<host>/<stack>/`, so the default
  example fits it with no change.
- **Alternatives**: the catalog as the only registry (cannot diff units or images); waiting for the
  adopter manifest (TASK-74) (blocks the card).

## R2. YAML

Compose files are YAML and the repo has no YAML parser. Add the `yaml` package (eemeli/yaml, ISC,
no dependencies) to the `iac-dir` adapter only. Parse with `prettyErrors` and report file and line.

## R3. Matching

Key a stack by (runtime host, stack name). The manifest `hosts` map turns repo host names into
runtime host names; unmapped names pass through. Units match by name; a workload with no `unit`
(adapter cannot say) is matched by the `<stack>-<unit>-<n>` naming convention only when the
adapter declares it, else listed as `unit unknown`.

## R4. Images

Compare refs after normalising an implicit `:latest` and `docker.io/library/`. Digest pins
(`@sha256:`) compare by digest when the runtime reports one.

## R5. On-host role

The port carries a role so an on-host reader slots in with no core change. No on-host adapter
ships here: reading host files needs the host-access port (TASK-42). The On host column appears
only when a source with role `on-host` is configured.
