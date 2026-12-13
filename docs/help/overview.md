---
name: overview
title: Overview
description: Read this first: what infra-plane is, how its pages fit together and which note to read for a task.
kind: overview
page: null
related:
  - inbox
  - estate
  - plans-and-approval
  - assistant
  - command-bar
---

# Overview

infra-plane shows the state of your estate (nodes, VMs, stacks, services, backups, secrets) and
lets you change it safely. Two rules hold everywhere: it reads before it says anything, and it
changes nothing without a plan that you approve. See [[plans-and-approval]].

## Where things are

- [[inbox]] ranks what needs you. Start there each day.
- [[estate]] lists your nodes, VMs and services. Each has a page with tabs, for example [[vm-page]].
- [[plans]] lists every change that was planned, and [[plan-page]] is where you approve one.
- [[agents]] has the schedules, agent runs, runbooks and reports.
- [[timeline]] shows what changed, failed and was done.
- [[secrets]] lists which secrets exist and how old they are, never their values.
- [[settings]] holds your preferences and the configuration you can change from the app.

## Getting help from the app

The [[assistant]] answers questions from your knowledge sources, the live state of the estate and
this wiki, and cites what it used. See [[citations-and-sources]]. The [[command-bar]] goes to a
page, starts a run or asks the assistant from anywhere.

## Common tasks

- Make something repeat: [[create-a-schedule]].
- Change a VM: [[start-shut-down-or-reboot-a-vm]] and [[take-a-snapshot]].
- Prove a backup works: [[run-a-restore-drill]].
- Work a failure: [[investigate-an-inbox-item]], [[declare-an-incident]] and [[resolve-an-incident]].
