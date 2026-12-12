# Deviations: Log store (spec 061)

Record of every place the build departs from, or could not verify, the spec, plan, research and
contract. The spec files themselves are unchanged.

## D1. VictoriaLogs endpoints and field names are unverified (T005)

The adapter was written from research R2 and recalled documentation, against a local fixture
server only. No live VictoriaLogs was contacted. Unverified, to check against a live instance
before production:

- `GET|POST /select/logsql/query` with `query`, `limit`, `start`, `end`, answering JSON lines with
  `_time`, `_msg`, `_stream` and other fields.
- `GET|POST /select/logsql/hits` with `query`, `start`, `end`, `step`, answering
  `hits[].timestamps` and `hits[].values`.
- The default level field name `level` and the stream-filter versus field-filter choice.
- `limit` semantics: the adapter asks for `limit + 1` lines to learn whether more exist.
- Retention is never read from the store; it comes from the configured `retentionDays` or is null.
- Bearer and basic authentication headers.
