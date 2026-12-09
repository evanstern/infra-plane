# Implementation Plan: Deny-list scan uses one regex dialect and fails closed

**Branch**: `task-8-denylist-pcre` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/003-denylist-pcre/spec.md`

## Summary

Switch both checks in `scripts/check-denylist.sh` to git's Perl-compatible regex: `git grep -P`
for tracked files and `git log -P --grep` for commit messages. Keep exit 1 for matches, add exit 3
for a pattern git cannot evaluate, and probe PCRE support once before the loop. Never print git's
error text, which quotes the pattern. Extend `scripts/test-check-denylist.sh` with the four new
cases. See [research.md](research.md) for the probes behind each choice.

## Technical Context

**Language/Version**: Bash 3.2+ (macOS default) and Bash 5 (Ubuntu CI runner)

**Primary Dependencies**: git ≥ 2.x built with PCRE (Apple Git 2.54 probed; Ubuntu's git links
libpcre2)

**Storage**: N/A

**Testing**: `bash scripts/test-check-denylist.sh` (CI job `denylist` in
`.github/workflows/data-scan.yml` runs it before the real scan)

**Target Platform**: macOS (operator) and Ubuntu (GitHub Actions)

**Project Type**: repository tooling script

**Performance Goals**: one `git grep` and at most one `git log` per pattern; the per-commit loop
of today is replaced by one range query

**Constraints**: CI logs are public. No pattern text, matched text or raw git/grep stderr in the
output (FR-005).

**Scale/Scope**: two files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. This change strengthens the guard. The self-test
  keeps using the placeholder term `zz-private-host` and `example.internal`.
- **II. Ports and adapters**: N/A. Repository tooling, no core or adapter code.
- **III. Gate every write at the tool**: N/A.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. One task, one spec, one PR; the self-test ships with
  the fix.
- **Decision records**: ADR-0002 (public repo, no site data) is honoured, not changed. No new ADR.

Post-design re-check: PASS, unchanged.

## Design

### File check (FR-001, FR-002, FR-003)

Replace the `git grep -E` call with:

```
git grep -n -I -i -P -e "$pattern" HEAD -- .
```

Capture stdout; send stderr to `/dev/null`; read the exit code explicitly:

- `0` → matches; print `deny-list pattern #<n> matches <file>:<line>` per hit as today.
- `1` → no match.
- anything else → record pattern `#<n>` as unevaluable.

`set -e` must not abort on the non-zero codes: wrap the call so its status is captured
(`rc=0; out=$(…) || rc=$?`).

### Commit-message check (FR-001, FR-003)

Replace the per-commit `grep -E` loop with one range query per pattern:

```
git log --format=%H -i -P --grep="$pattern" "$BASE..HEAD"
```

Probed 2026-12-09: it exits 0 with the matching SHAs on a match, 0 with no output on no match,
and 128 on an invalid pattern. Print `deny-list pattern #<n> matches the message of commit <sha>`
per SHA. Any non-zero exit records the pattern as unevaluable.

### PCRE probe (FR-004)

Before the loop, run `git grep -q -P -e 'x' HEAD -- . >/dev/null 2>&1` and accept exit 0 or 1.
Any other code prints `check-denylist: git lacks Perl-compatible regex support (PCRE); cannot
scan.` to stderr and exits 3.

### Verdict (FR-006)

After the loop: unevaluable patterns → print
`check-denylist: pattern #<n> could not be evaluated` per pattern, then
`check-denylist: FAILED — fix or remove the unusable patterns.` and exit 3. Else hits → exit 1 as
today. Else clean.

### Header (FR-007)

Change "case-insensitive extended regex" to "case-insensitive Perl-compatible regex (PCRE)" and
add exit code 3 to the exit-code line.

### Self-test (FR-008)

Add to `scripts/test-check-denylist.sh`, using the existing `expect` helper (which already fails a
case that prints `zz-private-host`):

1. `\bzz-private-host\b` against a committed file containing `zz-private-host` → exit 1.
2. The same pattern against a file containing only `zz-private-hostname` → exit 0.
3. The same pattern with `BASE` set and a commit message containing the whole word → exit 1.
4. A deny-list containing `zz-private-host[` (invalid) → exit 3, and the output must not contain
   the pattern text. Extend the leak check for this case to also reject `[`-suffixed text by
   reusing the existing `zz-private-host` grep (the invalid pattern contains it).

Keep every existing case.

## Project Structure

### Documentation (this feature)

```text
specs/003-denylist-pcre/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
scripts/
├── check-denylist.sh        # changed
└── test-check-denylist.sh   # changed
```

**Structure Decision**: two existing tooling scripts; no new files outside the spec dir.

## Complexity Tracking

No violations.
