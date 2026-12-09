# Quickstart: validate the new state families

Prerequisites: this branch, `pnpm install`, and the demo stack for steps 3–5
(`docker compose -f deploy/compose.demo.yaml up -d --build --wait`).

1. `pnpm check`. Expected: green. The token check reports 35 state entries in 10 families, and
   `docs/design/design-system/token-check-report.md` is regenerated with no rule failures.
2. `grep -rn "components/ui/badge" apps/web/app/routes`. Expected: no output.
3. Open `/design` in light and dark. Expected: the states matrix shows Node, VM lock and Agent key.
   The greyscale strip shows them with distinct icons and labels. The sample row shows
   `locked: backup`.
4. Open the inventory. Expected: each node header shows a Node pill. A VM locked in the fake
   hypervisor shows a `locked: <name>` pill in its row.
5. Open a VM detail page. Expected: `unlocked` when the VM holds no lock, and `locked: <name>` when
   it does. Open Agent keys, create a key and revoke it. Expected: one `active` pill and one
   `revoked` pill.
6. Run `pnpm exec playwright test e2e/gallery.spec.ts` in both colour schemes (orchestrator only).
   Expected: pass with the count of 35.
