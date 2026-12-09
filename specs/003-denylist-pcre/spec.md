# Feature Specification: Deny-list scan uses one regex dialect and fails closed

**Feature Branch**: `task-8-denylist-pcre`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-8. `scripts/check-denylist.sh` runs `git grep -E`. On macOS, git grep's
extended regex ignores `\b`, so a word-boundary pattern matches nothing there while the Linux CI
runner matches it. The script also discards git grep's error output and treats every non-zero
exit as "no match", so a pattern that cannot be evaluated passes silently. Fix: one regex
dialect on every platform (Perl-compatible), fail on an evaluation error, and self-test both
cases.

## Context

The deny-list scan (ADR-0002) is the last guard against site-specific or personal data entering
this public repository. A guard that passes on the operator's laptop and fails in CI is a
nuisance; a guard that passes silently when it cannot evaluate a pattern is a hole. Probes on
2026-12-09 (Apple Git 2.54) confirmed the defect and the fix:

- `git grep -E '\b…\b'` misses silently and exits 1.
- `git grep -P '\b…\b'` matches.
- An invalid `-P` pattern exits 128.

The scan also checks commit messages with the system `grep -E`, a second dialect. That check
moves to the same dialect so a pattern means one thing everywhere.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Same verdict on every platform (Priority: P1)

The operator runs the scan locally on macOS before pushing. The result matches the result CI
produces on Linux for the same tree, commit range and deny-list, including word-boundary
patterns.

**Why this priority**: the local run exists to catch a leak before it is pushed to a public
repository. A local pass that CI then fails means the leak is already public.

**Independent Test**: in a throwaway repository, commit a file containing a deny-listed word
and run the scan with a `\b<word>\b` pattern on macOS and on Linux. Both fail with exit 1.

**Acceptance Scenarios**:

1. **Given** a tracked file containing `zz-private-host` as a whole word, **When** the scan runs
   with the pattern `\bzz-private-host\b`, **Then** it reports a match and exits 1 on macOS and
   on Linux.
2. **Given** a tracked file containing `zz-private-hostname` only, **When** the scan runs with
   the pattern `\bzz-private-host\b`, **Then** it reports no match for that pattern.
3. **Given** a commit message in the range under review containing the whole word, **When** the
   scan runs with the same word-boundary pattern and `BASE` set, **Then** it reports the commit
   and exits 1.

---

### User Story 2 - An unusable pattern fails the scan (Priority: P1)

The operator or the CI secret holds a pattern that the regex engine cannot compile. The scan
fails and names the pattern by number, instead of passing.

**Why this priority**: a silent pass on an unusable pattern removes that pattern's protection
with no signal at all.

**Independent Test**: run the scan with a deny-list containing an unbalanced bracket. It exits
non-zero with a message naming the pattern number, and the output does not contain the pattern
text.

**Acceptance Scenarios**:

1. **Given** a deny-list containing an invalid pattern, **When** the scan runs, **Then** it exits
   with the evaluation-error code and prints `pattern #<n>` and no pattern text.
2. **Given** a deny-list containing an invalid pattern and `BASE` set, **When** the scan reaches
   the commit-message check, **Then** the same failure applies.
3. **Given** a git build without Perl-compatible regex support, **When** the scan runs, **Then**
   it fails with the evaluation-error code and a message saying the git build lacks PCRE support.

---

### User Story 3 - The self-test proves both fixes (Priority: P2)

CI runs the self-test before the real scan. The self-test covers a word-boundary match, a
word-boundary non-match, a word-boundary match in a commit message, and an invalid pattern.

**Why this priority**: the self-test is what stops a future edit from reintroducing either
defect.

**Independent Test**: run `bash scripts/test-check-denylist.sh` on macOS and on Linux. Every case
prints `ok`.

**Acceptance Scenarios**:

1. **Given** the fixed script, **When** the self-test runs, **Then** every existing case and the
   new cases print `ok` and the self-test exits 0.
2. **Given** the script reverted to `git grep -E`, **When** the self-test runs on macOS, **Then**
   the word-boundary case fails.

### Edge Cases

- Existing patterns written as POSIX extended regex: every construct the self-test uses (`.`,
  `\.`, `[...]`, `|`, `+`, `*`, `?`, `{n}`, `^`, `$`) means the same in Perl-compatible regex.
  POSIX bracket classes such as `[[:space:]]` also work.
- Case-insensitive matching stays: `ZZ-Private-Host` still matches `zz-private-host`.
- Binary files stay skipped.
- An empty or missing deny-list keeps its current behaviour (skip, or exit 2 when required).
- Git's error output quotes the failing pattern. The scan must never print git's or grep's raw
  error text, because CI logs of this repository are public.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The scan MUST evaluate every deny-list pattern with one regex dialect,
  Perl-compatible regex, for both tracked files and commit messages, on every platform.
- **FR-002**: Matching MUST stay case-insensitive and MUST keep skipping binary files.
- **FR-003**: When a pattern cannot be evaluated in either check, the scan MUST record the
  failure, finish the loop, and exit 3, naming each failing pattern by number only.
- **FR-004**: Before the pattern loop, the scan MUST confirm that git supports Perl-compatible
  regex. When it does not, the scan MUST exit 3 with a message that names the missing support.
- **FR-005**: The scan MUST NOT print pattern text, matched text, or raw error output from git or
  grep.
- **FR-006**: A match MUST still exit 1. When matches and evaluation errors both occur, the scan
  MUST exit 3, because an unevaluated pattern makes the verdict incomplete.
- **FR-007**: The header comment MUST describe the patterns as Perl-compatible regex and list
  exit code 3.
- **FR-008**: The self-test MUST add cases for: a word-boundary match in a file, a word-boundary
  non-match, a word-boundary match in a commit message in range, and an invalid pattern that
  exits 3 without printing its text.

### Key Entities

- **Deny-list pattern**: one non-comment line of the private deny-list, now read as a
  Perl-compatible regex.
- **Scan verdict**: exit 0 clean, 1 match found, 2 deny-list required but not configured,
  3 a pattern could not be evaluated.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The self-test passes on macOS and on the Linux CI runner with every case `ok`.
- **SC-002**: A word-boundary pattern produces the same verdict on macOS and Linux in 100% of the
  self-test cases.
- **SC-003**: Zero self-test cases print a pattern or matched text.
- **SC-004**: The real scan on this repository's `main` stays clean in CI after the change.

## Assumptions

- Git on the CI runner (Ubuntu) and on the operator's Mac is built with PCRE support; probed on
  2026-12-09 for the Mac. FR-004 turns any other build into a loud failure, not a silent pass.
- The private deny-list's patterns are portable to Perl-compatible regex. The operator reviews the
  private list once after merge; that list never enters this repository.
- No new dependency is added: the fix uses git's own Perl-compatible regex support.
