# Data model: image updates

- **ImageUpdateFinding**: `id` (`<image>@<candidate>`), `sourceIds[]`, `image`, `current`,
  `candidate`, `updateType`, `uses[]` (`host`, `stack`, `unit`, `file`, `line|null`),
  `notes` (`text|null`, `url|null`), `proposal` (`{ kind: "pull-request", repo, number, url,
  state }` or null), `firstSeen`, `lastSeen`.
- **image-update-check** record (ring of 60): `id`, `at`, `durationMs`, `sources[]` (`id`, `state`
  `ok|failed`, `error` word, `findings`, `notChecked[]` with reason, `notComparable` count),
  `findingIds[]`. No credentials, no note text.
- **image-update** record (one per finding id): `id`, `summary` (`text`, `model`, `notesHash`,
  `at`) or null, `proposal` (from a bump PR) or null, `resolvedAt` when it left the Inbox.
- **Config** (`IP_IMAGE_UPDATES_FILE`): `sources[]`: `id`, `adapter` (`renovate-pr`|`registry`|
  `fake`), `ignore[]` (image globs), `ignoreStacks[]`, `majors` (`include`|`separate`|`exclude`),
  `prerelease` (bool); `renovate-pr`: `repos[]`, `query`, `bot`, `desiredState` (source id);
  `registry`: `desiredState` (source id), `registries[]` (`host`, `usernameEnv`, `passwordEnv`),
  `budget`, `releaseNotes[]` (`image` glob, `url` template); `bump`: `repo`, `base`, `pathPrefix`.
