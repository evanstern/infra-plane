# Research: Deny-list scan uses one regex dialect

Probes run 2026-12-09 on Apple Git 2.54 (Apple Git-157), in throwaway repositories.

## R1. Regex dialect for tracked files

- **Decision**: `git grep -P` (Perl-compatible).
- **Rationale**: `git grep -E '\b…\b'` exits 1 on macOS for a whole-word match that Linux finds.
  `git grep -P` matches on both. One dialect removes the platform split.
- **Alternatives considered**: rewriting `\b` as `(^|[^[:alnum:]_])…` in POSIX ERE (fragile, and
  silently wrong for every future pattern that uses a Perl escape); requiring GNU grep on macOS
  (a new dependency for the operator).

## R2. Regex dialect for commit messages

- **Decision**: `git log --format=%H -i -P --grep="$pattern" "$BASE..HEAD"`, one call per pattern.
- **Rationale**: macOS `grep` has no `-P`. Git's own PCRE keeps one engine for both checks.
  Probed: exit 0 with SHAs on a match, exit 0 with no output on no match, exit 128 on an invalid
  pattern. It also replaces the per-commit loop with one query.
- **Alternatives considered**: `git grep --no-index -P` on a temp file holding each message
  (works: 0 / 1 / 128, but one process per commit per pattern); `perl -ne` (a second PCRE
  implementation, with different flag handling).

## R3. Detecting an unusable pattern

- **Decision**: treat any exit other than 0 or 1 from `git grep`, and any non-zero exit from
  `git log`, as "could not be evaluated"; exit 3 after the loop.
- **Rationale**: an invalid `-P` pattern exits 128. Git's stderr quotes the pattern, so it is
  discarded and only the pattern number is printed.

## R4. PCRE availability

- **Decision**: probe once before the loop; exit 3 with a named cause when PCRE is missing.
- **Rationale**: a git build without PCRE exits 128 on every `-P` call. Without the probe, the
  operator would see every pattern reported unusable with no hint why.

## R5. Existing pattern portability

- **Decision**: no conversion step. POSIX ERE constructs the self-test uses (`.`, `\.`, `[...]`,
  `|`, `+`, `*`, `?`, `{n}`, `^`, `$`, `[[:space:]]`) mean the same in PCRE.
- **Follow-up**: the orchestrator runs the fixed script against the operator's local deny-list
  before the PR. A new hit on already-tracked text is a pre-existing leak and goes to the
  operator, not into this PR.
