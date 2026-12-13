# Tasks: Out-of-process adapter plugins

- [x] T001 Contracts: plugin protocol zod schemas (describe, four ports' tools, error result), JSON Schemas in docs/plugin-protocol/ with drift test (D1)
- [x] T002 packages/plugin-kit and examples/plugin-example serving the four read ports (D6)
- [x] T003 packages/adapter-plugin-mcp: four port adapters over MCP, validation, limits, error mapping; contract suites against the example plugin (D4, D7)
- [x] T004 Config: `plugins` realm section (IP_PLUGINS_FILE), `kind: plugin` on the four ports' configs, server wiring, realm `plugin-check` command (D2, D3, D5, D7)
- [x] T005 Settings view marks out-of-process adapters with Check; demo runs the example plugin; e2e (D8)
- [x] T006 docs/plugins.md, docs/deploy.md row, docs/adopting.md pointer, ADR-0117; `pnpm check` (D9, D10)
