---

title: Plans
page: /plans
---

# Plans

Every change infra-plane makes is a plan first: it states what will happen, you approve it, and
then it is applied. The Plans page lists them.

## Find a plan

Use "Status" and "VMID" and choose "Filter". The table shows "Created", "Action", "Status" and
"Requested by". Choose "Open" on a row to open the plan page.

## Approve a plan

Open the plan and read it: the target, the steps, any warnings and the raw change. Choose
"Approve". Opening the raw change is not required, but it is there to check. If you disagree,
choose "Reject".

## Approve a destructive plan

A destructive plan, such as a rollback or deleting snapshots, shows "What will be lost". First
acknowledge the loss ("Acknowledge the loss"), then approve. A destructive plan is approved only on
the plan page, not in the assistant.

## Apply a plan

After you approve, choose "Apply". Approving and applying are separate steps. If the state of the
target changed since the plan was made, apply is refused and you plan again.

## Read the outcome and the trail

The plan page shows the "Outcome" and a "Trail" table: time, actor, surface, tool, target and
outcome of each step taken.

## Reboot after a patch

A patch does not restart the VM. If the result says a reboot is required, choose "Plan a reboot".
It is its own plan, approved on its own.
