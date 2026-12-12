# Surfaces: image updates

- **Port** `ImageUpdateSourcePort`: `describe(): { id, adapter, proposes: boolean }`;
  `listFindings(deadline): Promise<{ findings, notChecked[], notComparable }>`; throws PortError
  (`Unreachable`, `Forbidden`, `RateLimited`) only.
- **API**: `GET /api/image-updates` (findings with summary and proposal, sources' state, last
  check), `GET /api/image-updates/:id`, `GET /api/image-update-checks?limit=`.
- **Operations**: `list_image_updates` (read, all actors); `image_open_bump_pr` (record,
  operator-only, confirm-card preview with diff, `settledLink` to the PR).
- **Inbox kind** `image.update`: group by update type, title "<image> <current> → <candidate>",
  entity = first stack, next action "Open bump PR" | "Review pull request".
- **Job kind** `image-updates.read` (effect `read`).
- **Timeline**: `image.bump-opened` (repo, number, image, candidate).
- **Errors**: `image.up_to_date`, `image.not_literal`, `image.has_proposal`, `image.unknown`.
- **Web**: `/updates`; stack page "Updates" section; evidence body `image.update`.
