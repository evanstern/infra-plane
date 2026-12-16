# Declutter: the phases of the full-app run-through

Task: TASK-158. One rule runs through every phase: show only what the operator must see to decide
or to know what happened, and keep the rest one click away. Each phase is a design round of its
own: a brief, comparable mock-ups, the operator's pick, a decision record, then specs and cards.
The order follows where the live test of 2026-12-15 and 16 hurt most. The operator can reorder it.

| Phase | Screens                                                                                                         | Known findings it must settle                                                                                                                                               |
| ----- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | The plan page and the runbook page (round 1, this folder)                                                       | Plan title, backup named by file, temp VM id, raw steps, fixed 30% bar, missing command output, duplicate run buttons, plans across three pages                             |
| 2     | Everywhere a plan shows outside its page: the chat plan block, the Inbox item, the plans list, the Timeline row | An approved plan in chat does not say it still has to be applied. Phase 1's brief is reused, so this phase is small                                                         |
| 3     | Automation (was Agents): runs, schedules, digest, runbooks, reports, the run page                               | The menu name hid what is under it; renamed Automation on the operator's word                                                                                               |
| 4     | Estate entity pages and their tabs: node, VM, stack, service, share, engine                                     | proxmox-pools reads "0 shares" and shows no pools; every volume state reads "unknown" with no reason; the engine's Try a search shows whole documents in the Snippet column |
| 5     | Reports and the coverage matrix: backups, drift, hygiene, expiry, storage                                       | Not yet walked in a live test                                                                                                                                               |
| 6     | Settings and admin: host access, sources, secrets, policy, audit, agent keys                                    | Test connection's result is one line of text and needs a clear pass or fail mark                                                                                            |
| 7     | Inbox, Timeline, incidents and the assistant panel                                                              | Not yet walked in a live test                                                                                                                                               |

Each phase starts from a walk of the built screens, so its brief lists what is on screen today
before it proposes what to fold.
