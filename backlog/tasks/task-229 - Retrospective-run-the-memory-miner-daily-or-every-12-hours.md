---
id: TASK-229
title: 'Retrospective: run the memory miner daily or every 12 hours'
status: To Do
assignee: []
created_date: '2026-12-17T23:36:34Z'
labels:
  - agent-gateway
  - retrospective
  - memory
dependencies: []
priority: medium
ordinal: 199000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Evan 2026-12-17: the memory miner should run daily, or every 12 hours if it is cheap enough, not weekly. Today one IP_RETRO_SCHEDULE drives all miners and the runner reads only rows since the last run, so a faster run would make the routine-time pattern (spec 185) see even less. Give miners their own cadence (memory default daily, 12h allowed) and let a miner ask for a lookback window independent of the incremental cursor, so routine time reads its full IP_RETRO_WINDOW_DAYS. Measure a run's time and model calls on a realistic audit log first and pick daily or 12h from that. Changes spec 177 D2/D3, so it needs a spec (and an ADR only if the de-dup or chain-verify rules change).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each miner can run on its own cadence; the memory miner defaults to daily and accepts 12 hours
- [ ] #2 A miner can read a lookback window independent of the incremental cursor, with chain verification over the rows it reads; routine time fires on a daily schedule over a 21+ day window
- [ ] #3 A measured run time and model-call count is recorded on this card and the chosen default follows from it
- [ ] #4 De-dup still holds across the faster runs: no note is proposed twice
<!-- AC:END -->
