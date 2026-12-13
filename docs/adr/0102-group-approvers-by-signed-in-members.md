---

number: 0102
title: A group counts as an approver only through its signed-in members
date: 2026-12-13
status: Accepted
tags: [architecture, security, authorization]
---

# ADR-0102: A group counts as an approver only through its signed-in members

Amends ADR-0100, decision 6.

## Context

ADR-0100 decision 6 lets the proposer of a destructive plan approve it only when no one else
could. It counted a group binding that covers the plan as one more approver, because the
members of a group cannot be listed from the identity provider.

A deployment that seeds its owners from `IP_OIDC_OPERATOR_GROUP` therefore always had another
approver, even with one operator. That operator could never approve their own destructive plan.
The operator chose on 2026-12-13, by decision card, "Yes, if no one else can": the sole approver
may approve. Production signs in by group, so the old count went against that choice.

## Decision

A group binding counts through its members whom infra-plane knows: the people who have signed in
and whose groups, as last seen at sign-in, include the bound group. The proposer is never counted.
`otherApprovers` is the number of distinct other people bound by user, or known members of an
approving group, whose binding covers the plan's target.

## Consequences

- A single operator who signs in by group can approve their own destructive plan. The approval is
  still flagged and audited as a self-approval.
- A group member who has never signed in is not counted. Once they sign in, they count, and the
  second-person rule applies again to plans the proposer has not yet approved.
- Group membership is as fresh as each person's last sign-in. Someone removed from the group still
  counts until they sign in again. The cost is an extra approver being assumed, never one missing.
