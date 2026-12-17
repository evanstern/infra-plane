# Retrospective miner: knowledge gaps

Id: `knowledge-gaps`. Enable with `IP_RETRO_MINERS=knowledge-gaps`; see [the retrospective](retrospective.md).

## What it finds

Assistant turns in the window whose answer abstained, was retracted, or was answered with a citation
the source did not support. They are grouped by topic: the two terms the questions share most, after
dropping stop words, short words, numbers and a plural "s", plus the sources searched. No model is
involved. A group of at least `IP_RETRO_GAP_MIN_QUESTIONS` distinct questions (default 3) becomes
one finding.

A turn is known to the window through an audit row that carries its turn id, which the assistant's
tool calls write. An abstained turn that made no tool call has no such row and is not counted.

## What it proposes

"Add knowledge about <topic>". The finding cites the first audit row of each turn. Accepting opens
a `research.open` Inbox item (ADR-0051 D4) that holds every question and the sources searched, so
you write the knowledge. The miner never writes any.

## Facts the wording is built from

The topic terms, the number of questions, how many abstained and how many had an unsupported
citation, and the source names. Never a whole question.

## Configuration

`IP_RETRO_GAP_MIN_QUESTIONS` (default 3). The shared settings are in [the retrospective](retrospective.md).
