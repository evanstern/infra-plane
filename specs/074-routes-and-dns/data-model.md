# Data model

- **Declarations file** (YAML or JSON): `routes[]` {`name` [a-z0-9-], `proxy`, `hosts[]`,
  `path|null`, `target` (url | `service:<n>` | `stack:<h>/<s>`), `port|null`, `entryPoints[]`,
  `middlewares[]`, `tls` bool|string}; `records[]` {`name`, `dns`, `type` A|AAAA|CNAME, `value`,
  `adopt` bool default false}.
- **Route row view**: `name`, `state` in-sync|changed|missing|extra|unresolved|unknown, `declared|null`,
  `live|null` (rendered text), `file`.
- **Record row view**: `name`, `type`, `state` in-sync|changed|missing|extra|unmanaged|conflict|unknown,
  `declared|null`, `live|null`.
- **network-sync record**: `id`, `planId`, `action`, `instance`, `revision`, `changes[]`
  {`item`, `op` add|change|remove, `ok`, `errorWord|null`}, `outcome`, `startedAt`, `finishedAt`.
- **dns-managed record**: `instance`, `names[]` (name+type).
- **Instance config**: proxies[] {`id`, `adapter` traefik-file|fake, `service` (catalog name),
  `dir`, `transport` local|ssh, `host` (host-access entity for ssh), `prefix` default `ip-`};
  dns[] {`id`, `adapter` pihole|fake, `service`, `url`, `passwordEnv` or `passwordFile`,
  `caFile|null`}.
- Error words: `unreachable`, `auth`, `timeout`, `refused`, `conflict`, `unparseable`.
