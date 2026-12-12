# Quickstart: spec 058

Demo (`IP_DEPLOY=fake`, fake desired state with two revisions of the shop stack):

1. Open the shop stack, press Deploy: the plan shows revision old → new, a compose diff and a check diff, and the blast radius.
2. Approve, apply: events stream into the task log; the plan ends succeeded.
3. Open the shop's Changes tab: the deploy is listed; the earlier one offers "Roll back to this".
4. Roll back, approve, apply: a deploy of kind rollback is recorded.
5. With the fake runner set to fail: apply ends failed and the Inbox shows `deploy.failed`.
