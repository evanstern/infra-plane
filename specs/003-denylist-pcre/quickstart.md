# Quickstart: validate the deny-list fix

Prerequisites: a checkout of this branch; git with PCRE (`git grep -P -e x HEAD` exits 0 or 1).

1. Run the self-test:

   ```bash
   bash scripts/test-check-denylist.sh
   ```

   Expected: every line starts with `ok:` and the exit code is 0. The four new cases are the
   word-boundary match, the word-boundary non-match, the word-boundary commit-message match and
   the invalid pattern.

2. Run the real scan against your local deny-list:

   ```bash
   bash scripts/check-denylist.sh
   ```

   Expected: `check-denylist: clean (<n> patterns).` A new hit means a pattern now matches text
   that `-E` missed on macOS: report it, do not commit a fix in this PR.

3. CI: the `denylist` job of `data-scan.yml` runs both on Ubuntu. Both must pass.
