---

name: delegation
title: Delegated credentials
description: What it means for an upstream to receive a token for the calling operator and agent, how to set it in Settings, and what the Inbox item "needs to sign in again" asks of you.
kind: concept
page: null
related: [settings, tool-bundles, inbox, agents]
---

# Delegated credentials

By default every call an agent makes to an MCP server carries one shared credential, so the server
cannot tell which operator, or which agent for which operator, made it. **Delegation** changes that
for a server you choose: infra-plane sends a short-lived token that names the operator and the agent.
It is off until your deployment turns an adapter on, and a server uses it only when you set it.

## Set it for a server

On the Sources tab open "MCP servers", open "Edit" for the server and, under "Delegation", choose an
adapter, the audience the server expects and, if it needs them, scopes and a token lifetime. Choose
"None" to go back to the shared header. "Callers and delegation" under the servers shows whether
OAuth callers are on and which adapters your deployment turned on; it changes only in the
deployment configuration.

## When it fails

A call to a server set up for delegation never uses the shared credential instead. If a token
cannot be made, the call fails and the audit entry says why. Check on such a server is not available:
a check has no caller to act for.

## Sign in again

With the Keycloak adapter, infra-plane needs the operator's sign-in to make tokens for their agents.
When it cannot, the [[inbox]] shows "An operator needs to sign in again for their agents' delegated
calls". The operator signs out and in; the item clears by itself.

More: [[settings]] for the page, [[tool-bundles]] for serving agents a short list of tools.
