# L. Household

## UC-L01 See whether the services I use are working

Actors: Household member; Owner (writes notes, names incidents)
Goal: "Is the shop working, and if not, why?"
Scenes:

- **S1 Status page (main).** The household member signs in and lands on `/status`: the app name,
  "Signed in as ...", Sign out, one large row per marked service with its name, description and
  one word with an icon (Working, Slow, Not working, Unknown), never colour alone; "Updated ..." at
  the foot.
- **S2 A service breaks.** A check on the shop's stack goes down; within a minute the row says "Not
  working" with "since ...".
- **S3 Flapping.** "Slow".
- **S4 Silent or unwatched.** "Unknown".
- **S5 Reason from a note.** The owner's status note shows as the reason (UC-C07).
- **S6 Reason from an incident.** With no note, the newest open incident touching the service gives
  its title as the reason.
- **S7 Nothing else.** Any other address sends them back to `/status`; API reads are refused; no
  estate names, hosts or counts leak.
- **S8 Narrow screen.** Rows stack and stay readable at phone width.

Grounding: `docs/household-status.md`, ADR-0126; e2e `household-status.spec.ts`.
