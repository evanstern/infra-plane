# Tasks: Adopter manifest

- [x] T001 Realm layer in front of loadConfig: manifest schema (version, settings, sections table from every non-secret IP_*_FILE), merged env, virtual `realm:` files, secret refusal list in contracts, problems naming the manifest; unit tests and the equivalence test (D1, D2, D7)
- [x] T002 JSON Schema generation and drift test at docs/realm.schema.json (D3); realm CLI init/check/show with tests (D4)
- [x] T003 Settings > Realm read-only view (API + web) with sources and secrets by name (D5); e2e
- [ ] T004 deploy/compose.yaml documented for adopters, docs/adopting.md, docs/deploy.md row for IP_REALM_FILE, ADR-0115 (D6, D8); `pnpm check`
