# Plan: Synology adapter for a non-admin account

Tier: sonnet. The design decisions in `spec.md` settle every judgment call.

| File | Change |
| --- | --- |
| `packages/storage-synology/src/index.ts` | D1 to D8 |
| `packages/storage-synology/test/fixtures/dsm-fixture-server.ts` | 402 for a login with `session`; a non-admin mode (105 on the admin calls); `list_share` in the shape of the spec; a home entry |
| `packages/storage-synology/test/adapter.test.ts`, `contract.test.ts` | SC1 to SC3, SC5; the port contract suite also runs in non-admin mode |
| `packages/core/test` or `apps/server/test` (storage) | SC4, if no present test covers null share use and an `unknown` volume |
| `docs/storage.md` | The account section: the application rights (DSM and File Station), what a non-admin account does not show (volume health, quotas, share use), and that only readable shares appear |

Fixture data stays invented. No real host name, address, account or share list enters the repository.
