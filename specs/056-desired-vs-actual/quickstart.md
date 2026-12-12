# Quickstart: spec 056

Demo (`IP_DESIRED_STATE=fake`, fake runtime): the fake source declares the demo stacks with one
image bumped, one extra unit, and one stack not declared.

1. Open `/estate/reports/drift`: three drifted rows (image-differs, unit-extra, undeclared), the rest in sync.
2. Open the drifted stack's Changes tab: the declared vs running section shows the image pair.
3. Open the Inbox: one `drift.detected` item per drifted stack under This week.
4. Open a service whose catalog placement names a stack that is not running: its Docs tab lists the disagreement.
