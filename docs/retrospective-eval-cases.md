# Retrospective miner: eval cases

Id: `eval-cases`. Enable with `IP_RETRO_MINERS=eval-cases`; see [the retrospective](retrospective.md).

## What it finds

- An answer that abstained although sources were found, or that cited a source that did not support
  it (an abstain with no sources is a knowledge gap instead).
- A plan an assistant proposed in a conversation that you rejected.
- A call the assistant made in a conversation that policy or the guard refused.

Each is one finding, citing the audit row of the turn, the plan or the refused call.

## What it proposes

"Make an eval case". Accepting makes an `eval-case-draft` the same way "Make eval case" on a
conversation does (spec 176): an answer case from the turn, or a task case with a minefield that
fails if the assistant makes the same call again. A task case from a rejection has an empty
`expect` and does not validate until you fill it in. You review the draft before it joins a set;
nothing is added to a set by accepting.

## Not mined yet

An operator thumbs-down is not recorded anywhere, so it is not a signal.

## Configuration

None of its own. The shared settings are in [the retrospective](retrospective.md).
