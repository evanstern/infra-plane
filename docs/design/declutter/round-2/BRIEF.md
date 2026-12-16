# Declutter, design round 2: option A with tabs

Task: TASK-158. Round 1 is in `../round-1/`.

## The operator's answer to round 1 (2026-12-16)

> I like Drawers (Option A) -- But, I don't like the hidden divs for each section (steps ->
> history). My first impression was that each hidden div was a separate step with more info, not
> that each one was a separate section with different purpose. Maybe a tabbed UI would work better
> for this.

So A is the base, and its stack of closed drawers is the fault: five rows that look alike read as
five steps. A row that opens in place should mean one thing only.

## What round 2 changes

- **Sections are tabs**: Steps, Checks, Exactly what will run, What it touches, History. The
  Steps tab is selected, so the steps show as one line each without a click.
- **Only steps open in place.** A row with a number and a state is a step, and nothing else on
  the page looks like one.
- **The runbook page follows**: Steps, About this runbook, Earlier runs.
- Everything above the tabs is round 1's option A, unchanged: the title, the sentence, the key
  facts, the buttons, the "approved, not run yet" band, the progress line.

Proposals P1 to P8 and questions Q1 to Q4 of round 1 stand. Q1 now reads: the raw change is a tab
on a plan that is not destructive, and stays open in view on a destructive one.

## The operator's answer to round 2 (2026-12-16)

"I like it." One change: JSON is shown formatted, with two-space indents and every brace on its
own line. The mock-up now draws it so, and the build must format every JSON view the same way.
