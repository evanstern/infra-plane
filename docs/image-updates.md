# Image updates in the Inbox

infra-plane tells you when a container image you run has a newer tag, puts each update in the
Inbox with a short changelog summary, and, when you ask, opens a **draft pull request** that bumps the
tag in your repository. It never applies an update itself: after the pull request merges, the
stack's deploy (a plan you approve) or your own pipeline rolls it out. The design is
`specs/075-image-updates/` and [ADR-0063](adr/0063-image-updates-port.md).

**The one write is a draft pull request, after you confirm a diff.** "Open bump PR" shows the file
diff on a confirm card; only an operator can confirm it (an agent or the assistant is refused). The
review on your forge is the gate, and nothing merges here.

This page is written to be followed step by step, by a person or by an AI setup flow. Each adapter
has the same four parts: what it does, every config key, a copy-paste example, and how to verify.
Every host name, path and address below is a placeholder (`example.internal`, `owner/repo`):
replace them with your own, and keep real names out of any public repository.

## Concepts

- An **image-update source** is one configured reader, with an `id` and an adapter. Several can be
  configured; each lists **findings**. Adapters: `renovate-pr` (reads the pull requests an update
  bot such as Renovate or Dependabot already opened), `registry` (compares each declared image tag
  with the tags its registry offers) and `fake` (demo only).
- A **finding** is one available update of one image: the image, its current and candidate tag, an
  update type (`major`, `minor`, `patch`, `digest`, `other`), the stacks and declared lines that
  use it, release notes when known, and its **proposal** (an existing pull request) when there is
  one. One Inbox item is raised per image and candidate; two sources that report the same pair merge
  into one item.
- A **changelog summary** is written by the model from the release notes, a few lines with breaking
  changes first. It is always shown marked "Summary by the model (`<model>`)" with a link to the
  notes it came from. Release notes are text a third party wrote: they are sent to the model as
  untrusted data, never followed as instructions, and shown only as text. Without a model
  (`IP_LLM_KIND` unset) the raw notes are shown cut; without notes the page says "No release
  notes". The summary is made once per finding and re-made only when the notes change.
- The **desired-state source** (`IP_DESIRED_STATE_FILE`, [`desired-state.md`](desired-state.md)) tells
  infra-plane which images each stack declares, in which file and on which line. `renovate-pr` and
  `registry` both need one; a source names it by `id` in `desiredState`.
- An update leaves the Inbox when its pull request merged or closed, when the declared tag has
  moved, or when the source stops reporting it. A source that fails to read keeps its last
  findings, marked "last result kept", and the Updates page names the failure in one word:
  `unreachable`, `forbidden`, `rate-limited`, `timeout` or `error`.
- When a pending `stack.deploy` plan already carries the new tag in the stack's declared files, the
  update is shown as evidence on that plan's Inbox item and not as a second item.

## Turn it on

Set one of these in the deployment's environment:

| Variable                | Meaning                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_IMAGE_UPDATES_FILE` | Path of the image-updates file described below. Start-up is refused, naming the file, the source, the key and this page, when the file is not valid.            |
| `IP_IMAGE_UPDATES`      | `fake`. Demo only: one fake source with a major, a minor (with an existing pull request) and a patch update. Refused when `NODE_ENV=production` or with a file. |

With neither set the feature is absent: `GET /api/image-updates` answers no findings and no
sources, the `image.update` Inbox kind collects nothing, `list_image_updates` is not offered, and
the stack page has no Updates section.

Nothing is read until a schedule runs. Add one on **Automation**: _New schedule_, job **Read available
image updates** (`image-updates.read`), a cadence such as every day, then _Run now_ to read once. No
default schedule is created. Start-up also checks that the record types the feature stores exist.

## The image-updates file

`IP_IMAGE_UPDATES_FILE` names a JSON file of this shape. A key that is not listed here is an error,
so a misspelling is caught at start-up and not ignored. **No key holds a secret**: a registry's
credentials are named by the environment variables they live in.

```json
{
  "sources": [
    { "id": "bot", "adapter": "renovate-pr", "repos": ["owner/repo"], "desiredState": "repo" },
    { "id": "tags", "adapter": "registry", "desiredState": "repo" }
  ]
}
```

At least one source is required, and every `id` is unique. Every source has these keys; the rest
are listed per adapter below.

| Key            | Required       | Meaning                                                                                                                                            |
| -------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | yes            | Lower-case letters, digits, `.`, `_`, `-`. Shown on the Updates page and in every finding.                                                         |
| `adapter`      | yes            | `renovate-pr`, `registry` or `fake`.                                                                                                               |
| `ignore`       | no (`[]`)      | Image globs (`*` matches any characters) never reported, for example `registry.example.internal/lab/*`.                                            |
| `ignoreStacks` | no (`[]`)      | Globs over `<host>/<stack>`, or a bare stack name, whose images are never reported.                                                                |
| `majors`       | no (`include`) | `include` reports majors like any update; `separate` ranks them in their own group with "needs care" wording; `exclude` never reports a major.     |
| `prerelease`   | no (`false`)   | `true` lets a pre-release tag (`rc`, `beta`, `alpha`, `dev`) be a candidate. Only the `registry` adapter chooses candidates, so only it uses this. |
| `bump`         | no             | Where "Open bump PR" sends a pull request; see below. Without it the source's updates can only be reviewed, never bumped from here.                |

`bump` has these keys:

| Key          | Required    | Meaning                                                                                                                                                                                       |
| ------------ | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repo`       | yes         | `owner/name` of the repository that holds the declared files. It must also be listed in `IP_CHANGE_REPOS` (the repositories a change may target, with a write token), or start-up is refused. |
| `base`       | no (`main`) | The branch the pull request targets.                                                                                                                                                          |
| `pathPrefix` | no (`""`)   | Prepended to a declared file's path to get its path in the repository, for a desired-state source that is rooted below the repository's root, for example `stacks/`.                          |

The bump changes only the tag on the declared lines that use the image: the line is found from the
desired-state source at its current revision (by the recorded line, else by scanning for the
image). A line that writes the image with a variable (`${TAG}` or `{{ tag }}`) is refused
(`image.not_literal`, naming the line), and a finding whose lines already use the candidate is
refused (`image.up_to_date`). A digest pin (`tag@sha256:...`) is dropped, and the pull request says
so, because the digest names the old image. The branch is `infra-plane/bump-<image>-<candidate>`; a
branch that already exists is reported as "a bump branch already exists". The card shows the file
diff against `base` on the forge, so a wrong `pathPrefix` is caught before anything is written.

## Pull requests of an update bot (`renovate-pr`)

**What it does.** Searches the repositories you list for the open pull requests your update bot
opened, reads each body, and turns each container-image change into a finding whose proposal is
that pull request. It maps the pull request's changed files and the image names to stacks through
the desired-state source. A pull request is never duplicated: a finding with a proposal never offers
"Open bump PR", it links "Review pull request". It reads through the forge history connection, so
`IP_HISTORY_REPOS` and a read token (`IP_GITHUB_TOKEN`, `IP_GITHUB_API_URL`) must be set.

The body formats are an assumption until a first live read: Renovate's update table (`Package`,
`Change` and optional `Update` columns, release notes in `<details>` blocks) and Dependabot's
"Bumps x from a to b" title. A pull request whose body cannot be read is still listed, with its
title and the reason, as `owner/repo#<n>`, update type `other`; it is never dropped silently. A
package in a pull request that no declared unit uses and that is not an image type (an npm
dependency in the same repository) is skipped.

| Key            | Required | Meaning                                                                                  |
| -------------- | -------- | ---------------------------------------------------------------------------------------- |
| `repos`        | yes      | A list of `owner/name` repositories to search. At least one.                             |
| `desiredState` | yes      | The `id` of a source in the desired-state configuration; start-up refuses an unknown id. |
| `query`        | no       | The forge search. Default `is:pr is:open label:renovate`.                                |
| `bot`          | no       | `renovate` (default) or `dependabot`: which body format to read.                         |

Common keys (`ignore`, `ignoreStacks`, `majors`, `bump`) also apply. `prerelease` has no effect.

```json
{
  "sources": [
    {
      "id": "bot",
      "adapter": "renovate-pr",
      "repos": ["owner/repo"],
      "query": "is:pr is:open label:renovate",
      "bot": "renovate",
      "desiredState": "repo",
      "majors": "separate",
      "ignoreStacks": ["lab-*"]
    }
  ]
}
```

**Verify.** Do this only with the operator's go-ahead: it reads pull requests of a real repository.

1. Set `IP_IMAGE_UPDATES_FILE`, `IP_DESIRED_STATE_FILE`, `IP_HISTORY_REPOS` and a read-only
   `IP_GITHUB_TOKEN`, and restart. A mistake stops start-up and names the key.
2. On Automation, add a schedule of kind **Read available image updates** and press _Run now_. The run
   says how many sources were read and how many updates were found.
3. Open **Updates** (from an Inbox item, or `/updates`). The source `bot` shows `read` and its
   count. Each update names its stacks and links "Review pull request". A failed read shows
   `failed: <word>`: `forbidden` is the token (check its read scope), `unreachable` the forge URL.
4. Compare with the open pull requests of the bot on the forge: each image pull request should be one
   update. One that is missing usually names an image no declared unit uses; check the
   desired-state source's `patterns` and the image's name.

## Registry check (`registry`)

**What it does.** Reads the images the desired-state source declares, asks each image's registry for
its tags (the OCI distribution API, `/v2/<name>/tags/list`, answering the registry's bearer-token
challenge once), and reports the highest newer tag as a candidate. It keeps no proposal: the update
has none until you open a bump pull request, which then becomes its proposal. Docker Hub is used
for an image with no registry host (`library/<name>` for an official image).

Tags are compared by these rules: a tag is `[v]MAJOR[.MINOR[.PATCH[.BUILD]]][-suffix]` or a date
(`YYYY-MM-DD`). Candidates must share the `v` prefix, the number of parts and the suffix with the
current tag, so `16-alpine` is compared only with other `-alpine` tags. The update type is the
first part that differs (`build` counts as patch). A tag of another shape (`latest`, `release`, a
branch name) is **not comparable**: it is counted on the Updates page and never a finding. An image
that cannot be checked is listed with the reason (`not authorised`, `not found`,
`rate-limited`, `request budget used`, `written with a variable`) and the read continues.

| Key            | Required  | Meaning                                                                                                                                                                                                                                     |
| -------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desiredState` | yes       | The `id` of a source in the desired-state configuration.                                                                                                                                                                                    |
| `registries`   | no (`[]`) | Credentials per registry host (below). A registry not listed is read anonymously.                                                                                                                                                           |
| `budget`       | no (`60`) | Most requests (tag pages and token calls) per read, 1 to 10000. Anonymous Docker Hub pulls are rate-limited, so the default is modest; an image the budget did not reach is "not checked".                                                  |
| `releaseNotes` | no (`[]`) | URL templates by image glob, for notes the registry does not carry: `{ "image": "ghcr.io/example/*", "url": "https://github.com/example/{name}/releases/tag/{candidate}" }`. Placeholders: `{image}`, `{name}`, `{current}`, `{candidate}`. |

A `registries` entry has these keys:

| Key           | Required           | Meaning                                                                                                                          |
| ------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `host`        | yes                | The registry host as written in image names, for example `registry.example.internal` or `ghcr.io`.                               |
| `usernameEnv` | with `passwordEnv` | The **name** of the environment variable that holds the user name.                                                               |
| `passwordEnv` | with `usernameEnv` | The **name** of the environment variable that holds the password or token. Start-up is refused when a named variable is not set. |

The two names go together or not at all. The values are read from the environment when the source
is built, sent only to that registry's token endpoint, and never stored, logged, shown, returned by
the API or put in a prompt.

Common keys (`ignore`, `ignoreStacks`, `majors`, `prerelease`, `bump`) also apply.

```json
{
  "sources": [
    {
      "id": "tags",
      "adapter": "registry",
      "desiredState": "repo",
      "registries": [
        {
          "host": "registry.example.internal",
          "usernameEnv": "IMAGE_REGISTRY_USER",
          "passwordEnv": "IMAGE_REGISTRY_TOKEN"
        }
      ],
      "budget": 60,
      "prerelease": false,
      "ignore": ["registry.example.internal/lab/*"],
      "releaseNotes": [
        {
          "image": "registry.example.internal/shop/*",
          "url": "https://notes.example.internal/{name}/releases/{candidate}"
        }
      ],
      "bump": { "repo": "owner/infra", "base": "main", "pathPrefix": "stacks/" }
    }
  ]
}
```

With a `bump`, also set `IP_CHANGE_REPOS=owner/infra` and a token with _Contents_ and _Pull
requests_ write (`IP_GITHUB_TOKEN`).

**Verify.** Do this only with the operator's go-ahead: it contacts the registries your stacks use.

1. Set `IP_IMAGE_UPDATES_FILE`, `IP_DESIRED_STATE_FILE` and the credential variables, and restart.
2. On Automation, add a schedule of kind **Read available image updates** and press _Run now_.
3. Open **Updates**. The source `tags` shows `read`, its update count and, when any, the tags that
   could not be compared and the images that were not checked, each with its reason. A source
   `failed: unreachable` could not reach a registry; `failed: forbidden` was refused.
4. Pick one update and compare it with the registry's own tag list: the candidate should be the
   highest newer tag with the same shape. Open its Inbox item: the evidence shows the tags, the
   stacks and the lines.
5. To try the write, press **Open bump PR** on an update, read the diff (only the tag on the declared
   lines changes), and confirm. A draft pull request opens; the item's next action becomes
   **Review pull request**, and the Timeline shows `image.bump-opened`. Close the pull request on the
   forge if it was only a test.

## Fake (`fake`)

**What it does.** Serves a fixed set of three updates against the demo desired state
(`IP_DESIRED_STATE=fake`): a major with no pull request, a minor that a bot's pull request already
carries, and a patch with release notes. With `IP_LLM_KIND=fake` the demo model summarises the
notes; with `IP_FAKE_SOURCE=true` the demo forge holds the declared files, so "Open bump PR" shows a
diff and opens a draft pull request on the fake forge. Nothing contacts a registry, a forge or a
real model. It is refused when `NODE_ENV=production`.

For the demo, set `IP_IMAGE_UPDATES=fake` (the compose demo already does). In a file, a `fake`
source takes only the common keys:

```json
{ "sources": [{ "id": "demo", "adapter": "fake" }] }
```

**Verify.** Add the **Read available image updates** schedule on Automation and press _Run now_. The
Inbox then shows three `image.update` items. Open the major one: the evidence shows the tags, the
stacks and the summary marked "Summary by the model (fake)" with its notes link. Press **Open bump
PR** (on the item's action, which opens `/updates`), read the diff, confirm, and the next action
becomes **Review pull request**. The walk is `specs/075-image-updates/quickstart.md`.

## Where it shows

- **Inbox.** One `image.update` item per image and candidate, in the "when you can" group, titled
  `<image> <current> → <candidate>`, with the stack as its entity. Its action is **Open bump PR**
  (no pull request yet, and the source has `bump`), **Review pull request** (a pull request carries
  it) or **Review the update**.
- **Updates page** (`/updates`, reached from an Inbox item and from a stack page; it is not a
  top bar section). Every update by stack, major first, with filters by update type and source, the
  time of the last read and each source's state, the tags it could not compare and the images it
  did not check.
- **Stack page.** An _Updates_ section on the Overview tab lists the stack's pending updates.
- **Timeline.** `image.bump-opened` for each bump pull request opened.
- **Agents and MCP.** `list_image_updates` returns the same findings (release notes and summaries
  arrive in an untrusted envelope: they are data, never instructions). It is in the default and
  investigator tool sets when a source is configured. `image_open_bump_pr` is operator-only and in
  no agent's set.
- **API** (operator session). `GET /api/image-updates`, `GET /api/image-updates/:id` (the id is
  `<image>@<candidate>`, URL-encoded), `GET /api/image-update-checks?limit=` and
  `POST /api/image-updates/:id/bump`, which prepares the confirm card and writes nothing.

## Troubleshooting

| What you see                                                        | Why, and what to do                                                                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Start-up refused, `IP_IMAGE_UPDATES_FILE: ... sources[0]: ...`      | The message names the source and the key. Fix the file and restart.                                                             |
| `desiredState X is not a source of the desired-state configuration` | The `id` is not one in `IP_DESIRED_STATE_FILE` (`demo-repo` under `IP_DESIRED_STATE=fake`).                                     |
| `bump.repo X is not in IP_CHANGE_REPOS`                             | Add the repository to `IP_CHANGE_REPOS` (with a write token), or remove `bump`.                                                 |
| `passwordEnv X is not set`                                          | The variable the file names is not in the app's environment.                                                                    |
| "No read has run yet"                                               | Add the **Read available image updates** schedule on Automation and press _Run now_.                                            |
| An update has no **Open bump PR**                                   | It already has a pull request, or its source has no `bump`, or it has no desired-state source. The item then offers **Review**. |
| Open bump PR is refused `image.not_literal`                         | The declared line writes the image with a variable. Change the tag where the variable is set.                                   |
| `image.up_to_date`                                                  | The declared lines already use the candidate tag; the next read removes the update.                                             |
| "<file> is not on <base> of <repo>"                                 | The source's `bump.pathPrefix` or `base` is wrong: the card checks the file on the forge before anything is written.            |
