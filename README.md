# infra-plane

A self-hosted, web-based management plane for small infrastructure: homelabs and small
self-hosted estates.

infra-plane puts one operator-facing UI, API and MCP server over the systems you already run.
It covers hypervisors and VMs, container deployments, logs and monitoring, and a knowledge
layer that answers questions with citations back to the original sources.

**Status:** design phase. Nothing runs yet. Decisions live in [`docs/adr/`](docs/adr/);
work is tracked on a [Backlog.md](https://github.com/MrLesk/Backlog.md) board in `backlog/`.

## Design principles

- **Ports and adapters everywhere.** Context engines, LLM providers, agent runtimes and
  infrastructure back ends all plug in through ports this project defines. Nothing is a hard
  dependency on one vendor or one tool.
- **Query sources in place.** The knowledge layer does not copy content into its own index;
  it queries each source where the content lives and cites it back there.
- **Gate writes at the tool.** Every write action is plan → operator approval → apply,
  enforced by infra-plane's own tools, whichever agent or client calls them.
- **Vertical slices.** Features land one at a time, each done in full, write actions included.
- **No personal data in this repository.** Site-specific values live in deployment
  configuration and in the knowledge sources that feed the system, never in the code.

## Data checks

CI blocks secrets and site-specific or personal data (ADR-0002):

- **secrets:** [gitleaks](https://github.com/gitleaks/gitleaks) scans the full history.
- **deny-list:** `scripts/check-denylist.sh` matches tracked files and PR commit messages
  against a private pattern list held in the `DATA_SCAN_DENYLIST` repository secret. The list
  is never committed. Locally, the script reads `~/.config/infra-plane/denylist`.

Both checks print only locations, never matched values. Run them before pushing:

```bash
bash scripts/check-denylist.sh
```

## License

[MIT](LICENSE).
