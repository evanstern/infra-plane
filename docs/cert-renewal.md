# Renewing a certificate through an approved plan

The expiry watch (`docs/expiry.md`) warns about certificates that are about to expire. When a
renewal entry covers a certificate, infra-plane can also renew it: the operator approves a plan that
shows the exact commands, infra-plane runs them on a host over SSH, then asks the expiry watch to
read the certificate again. The design is `specs/111-cert-renewal/` and
`docs/adr/0094-certificate-renewal-port.md`.

Most proxies (Traefik, Caddy) renew their own certificates. Use this when that fails, or for a
certificate no proxy owns: a tailnet certificate, a service's own certificate, a certificate issued
by `certbot` or `lego`. infra-plane has no ACME client; it runs the one you already use.

What you get once it is configured:

- **Renew** on the Inbox item of an `expiry.expiring` or `expiry.expired` certificate that an entry
  covers, and on its row of the Expiry report. It opens a `cert.renew` plan showing the host, the
  account, the exact renew and reload commands, the time budget and the current expiry.
- Approval and apply are the operator's. An agent can propose the plan (`plan_change` with
  `cert.renew` and `{item}`) and read the entries (`list_cert_renewals`), never apply it.
- The apply runs the renew command, then the reload command only if renew exited 0, then the expiry
  watch re-checks that certificate now. It **succeeds only when the new expiry is later than the one
  in the plan**. Commands that exit 0 while the old certificate is still served (a missing reload,
  the wrong certificate name) fail with "the certificate still expires <date>".
- A timeline event `cert.renewed` and the usual audit entries.

A certificate with no entry shows no Renew. Nothing is guessed from the certificate.

## Turn it on

| Variable               | Value                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `IP_CERT_RENEWAL`      | `file` (the default when `IP_CERT_RENEWAL_FILE` is set) or `fake` (demo only).            |
| `IP_CERT_RENEWAL_FILE` | Path of the JSON file below. Checked at start-up; a problem names the file and this page. |

`file` also needs the expiry watch (`IP_EXPIRY_FILE`) and runbook commands (`IP_RUNBOOK_COMMANDS=ssh`),
because the commands run through host access as the host's `runbook` account.

## The file

```json
{
  "entries": [
    {
      "id": "wiki",
      "item": "web:certificate:wiki.example.internal:443",
      "host": "vm:9001",
      "account": "runbook",
      "renew": ["sudo", "-n", "certbot", "renew", "--cert-name", "wiki.example.internal"],
      "reload": ["sudo", "-n", "systemctl", "reload", "nginx"],
      "timeoutSec": 120
    }
  ]
}
```

| Key          | Meaning                                                                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | Unique name of the entry: lower case letters, digits, dot, dash, underscore.                                                                          |
| `item`       | The expiry item this entry renews: the item id the Expiry report and `list_expiry` show (`<source>:certificate:<host>:<port>`). One entry per item.   |
| `host`       | A host-access entity, `vm:<vmid>` or `node:<name>`, where the commands run. Need not be the host the certificate is served from.                      |
| `account`    | `runbook`, the only account a renewal runs as (below).                                                                                                |
| `renew`      | The renew command as a list of words (argv). No shell: every word is passed as one argument, never split, expanded or interpolated. At most 32 words. |
| `reload`     | Optional. Runs only after `renew` exits 0.                                                                                                            |
| `timeoutSec` | Time budget of each command, 1 to 600. Default 120.                                                                                                   |

`item` and `host` are checked each time they are used, not at start-up: expiry items come from
probes, and host access can change in the app. An `item` the expiry watch does not report as a
certificate, or a `host` that is not a host-access entity with a runbook account, fails that plan
with a message saying so.

Do not put a secret in an argument: the commands are shown in the plan and stored on it. A command
that needs a credential should read it from a file or an environment the account already has.

## Accounts and rights

Renewal runs as the host's `runbook` account (`docs/host-hygiene.md`, section 6), the same account
runbook command cells use, through the same SSH path: host keys are checked strictly and the key is
held by reference in host access. infra-plane gives that account no sudo rule. Renewing usually needs
one, so give it exactly what the entry runs and nothing more, for example:

```
ip-runbook ALL=(root) NOPASSWD: /usr/bin/certbot renew --cert-name wiki.example.internal, \
                                /usr/bin/systemctl reload nginx
```

and write `sudo -n` in the argv so a missing rule fails at once instead of waiting for a password.
The `patch` account cannot be used: it runs one fixed script, not commands.

## Examples

Use the path of the tool on your host.

```json
{
  "renew": ["sudo", "-n", "certbot", "renew", "--cert-name", "wiki.example.internal"],
  "reload": ["sudo", "-n", "systemctl", "reload", "nginx"]
}
```

```json
{
  "renew": [
    "sudo",
    "-n",
    "lego",
    "--path",
    "/etc/lego",
    "--email",
    "ops@example.internal",
    "--domains",
    "wiki.example.internal",
    "--accept-tos",
    "renew"
  ],
  "reload": ["sudo", "-n", "systemctl", "reload", "nginx"]
}
```

```json
{
  "renew": [
    "sudo",
    "-n",
    "tailscale",
    "cert",
    "--cert-file",
    "/etc/ssl/tailnet.crt",
    "--key-file",
    "/etc/ssl/tailnet.key",
    "node-example.tail-example.ts.net"
  ],
  "reload": ["sudo", "-n", "systemctl", "reload", "nginx"]
}
```

A `reload` is what makes the new certificate the one that is served; without it a long-running
server keeps the old one, the re-check sees the old expiry, and the plan fails. That is the check
doing its job.

## Verify

1. Start with the entry on a certificate you can afford to renew, and read the plan before approving:
   host, account and the exact words of both commands.
2. Approve and apply. The plan page shows the outcome line: `renewed: <subject> now expires <date>
   (was <date>)`, or why not.
3. Open the Expiry report: the row shows the new date and the Inbox item has left.
4. If a run is `unknown` (the link dropped), the commands may have run: check the host before
   planning again.

Output of the commands is not kept on the plan or in the audit entry. The port returns the last 2 KB
of each step, scrubbed of secret-shaped text, to the code that runs it; nothing stores it.

## Demo

`IP_CERT_RENEWAL=fake` (with `IP_EXPIRY=fake`) gives the demo's expiring wiki certificate one entry.
Applying its plan moves the certificate's expiry 90 days out in the fake source. No host is touched.

## Limits

No ACME client in infra-plane, no Traefik- or proxy-specific renewal, no domains or VPN keys, and no
scheduled automatic renewal: a person approves every renewal. Running a renewal on a real host needs
the owner's go-ahead.
