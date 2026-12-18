# Script: M. Deploy and adopt

UC-M01 to UC-M03 ([../13-deploy-and-adopt.md](../13-deploy-and-adopt.md)). These tests are shell
steps, not browser steps: Do is a command, Expect is its output. They start from a checkout of the
repository with Docker available. M01 is the one place where a test restarts the whole demo; run M01
before the other area files or after the last one. M03 tests are Prod checks. Gaps are in
[gaps/lane-2.md](gaps/lane-2.md).

---

### M01-S1 Up and sign in

| Use case  | Actor    | Help note                 | e2e today | Automate |
| --------- | -------- | ------------------------- | --------- | -------- |
| UC-M01 S1 | Deployer | none (see docs/deploy.md) | none      | yes      |

**Start:** a checkout of the repository · no demo running
**Setup:** none

| #   | Do                                                                | Expect                                                                         |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | `docker compose -f deploy/compose.demo.yaml up -d --build --wait` | Exits 0 after the services are healthy                                         |
| 2   | `docker compose -f deploy/compose.demo.yaml ps`                   | `app`, `db` and `fake-issuer` are running; `db` and `fake-issuer` show healthy |
| 3   | Open `http://localhost:8080` in a browser                         | You are signed in as the demo owner; the Account menu names the owner          |

**Reset:** none
**Notes:**

---

### M01-S2 Another person

| Use case  | Actor    | Help note                 | e2e today | Automate |
| --------- | -------- | ------------------------- | --------- | -------- |
| UC-M01 S2 | Deployer | none (see docs/deploy.md) | none      | partly   |

**Start:** the demo running (M01-S1) · signed in as the owner
**Setup:** none

| #   | Do                                                                                               | Expect                                                                                |
| --- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| 1   | `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer` | The `fake-issuer` container is recreated                                              |
| 2   | In the browser choose "Sign out" in the Account menu, then sign in again                         | You are signed in as the viewer                                                       |
| 3   | Open `http://localhost:8080/settings`                                                            | "The other settings are managed by owners. Ask an owner if something needs changing." |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in
**Notes:**

---

### M01-S3 Reset

| Use case  | Actor    | Help note                 | e2e today | Automate |
| --------- | -------- | ------------------------- | --------- | -------- |
| UC-M01 S3 | Deployer | none (see docs/deploy.md) | none      | yes      |

**Start:** the demo running, with some state changed (for example a service added in C06-S1)
**Setup:** none

| #   | Do                                                                | Expect                                                                            |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | `docker compose -f deploy/compose.demo.yaml down -v`              | Containers, network and volumes are removed                                       |
| 2   | `docker compose -f deploy/compose.demo.yaml up -d --build --wait` | Exits 0                                                                           |
| 3   | Open `http://localhost:8080/estate`                               | The "Service coverage" table shows only `shop`, `proxy`, `dns` and `scratch` rows |

**Reset:** none (this is the reset)
**Notes:**

---

### M02-S1 Manifest

| Use case  | Actor                  | Help note                   | e2e today     | Automate |
| --------- | ---------------------- | --------------------------- | ------------- | -------- |
| UC-M02 S1 | Deployer; AI assistant | none (see docs/adopting.md) | realm.spec.ts | partly   |

**Start:** a checkout with the app image built (`docker compose -f deploy/compose.demo.yaml build app`) · an empty folder `/tmp/realm-test`
**Setup:** `mkdir -p /tmp/realm-test`

| #   | Do                                                                                                                         | Expect                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `docker compose -f deploy/compose.demo.yaml run --rm app node apps/server/dist/realm.js init > /tmp/realm-test/realm.yaml` | A starter manifest in the file: `version: 1`, a `settings` map, every section present and commented out                                          |
| 2   | Run the same command with `init --out /tmp/realm-test/realm.yaml` inside a mounted folder that already has the file        | "realm init: <path> already exists or cannot be written; it was not changed"; exit 1                                                             |
| 3   | Edit the file: set `IP_PUBLIC_URL: https://infra-plane.example.internal` under `settings` (leave the rest commented)       | The file is valid YAML                                                                                                                           |
| 4   | Run `realm check` (see Notes for the mount)                                                                                | "ok: the configuration loads" or, if other required variables are missing, lines that name them; exit 0 or 1                                     |
| 5   | Run `realm show`                                                                                                           | Each section and variable with its source (`realm`, `env (deprecated)`, `env` or `default`); a secret prints `set` or `missing`, never its value |

**Reset:** `rm -r /tmp/realm-test`
**Notes:** Mount the folder and point the check at it: add `-v /tmp/realm-test:/config:ro -e IP_REALM_FILE=/config/realm.yaml` to the `docker compose ... run --rm` command. Settings in the demo's own environment can clash with the manifest; a clash is reported by name.

---

### M02-S2 Secret in the manifest

| Use case  | Actor    | Help note                   | e2e today | Automate |
| --------- | -------- | --------------------------- | --------- | -------- |
| UC-M02 S2 | Deployer | none (see docs/adopting.md) | none      | yes      |

**Start:** the manifest of M02-S1, mounted as in its Notes
**Setup:** add `IP_SESSION_SECRET: not-a-real-secret` under `settings` in the manifest

| #   | Do                                      | Expect                                                                                                                                                                  |
| --- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Run `realm check`                       | A line `settings.IP_SESSION_SECRET: refused, secrets never go in the manifest; set IP_SESSION_SECRET or IP_SESSION_SECRET_FILE in the environment`; "1 problem"; exit 1 |
| 2   | Start the server with the same manifest | Start-up stops and prints the same problem; the secret value is not printed                                                                                             |

**Reset:** remove the line from the manifest
**Notes:**

---

### M02-S3 Migrate

| Use case  | Actor    | Help note                   | e2e today | Automate |
| --------- | -------- | --------------------------- | --------- | -------- |
| UC-M02 S3 | Deployer | none (see docs/adopting.md) | none      | partly   |

**Start:** the demo's environment (variables and files set, no manifest)
**Setup:** none

| #   | Do                                                                                               | Expect                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | `docker compose -f deploy/compose.demo.yaml run --rm app node apps/server/dist/realm.js migrate` | A manifest on standard output: a header comment, `version: 1`, a `settings` map, one section per `IP_*_FILE`; no secret value |
| 2   | Read standard error                                                                              | A list of the variables you can remove once the manifest is mounted                                                           |
| 3   | Run the same command with `--out /tmp/realm-migrated.yaml` inside a mounted folder               | The file is written; running it a second time prints "already exists or cannot be written; it was not changed"                |

**Reset:** `rm /tmp/realm-migrated.yaml`
**Notes:**

---

### M02-S4 Wrong value

| Use case  | Actor    | Help note                   | e2e today | Automate |
| --------- | -------- | --------------------------- | --------- | -------- |
| UC-M02 S4 | Deployer | none (see docs/adopting.md) | none      | yes      |

**Start:** the demo stopped (`docker compose -f deploy/compose.demo.yaml down`)
**Setup:** none

| #   | Do                                                                                                                               | Expect                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | Start the app with a bad value, for example `docker compose -f deploy/compose.demo.yaml run --rm -e IP_PUBLIC_URL=not-a-url app` | The server stops at start with "invalid configuration:" and a line that names `IP_PUBLIC_URL`; exit not 0 |
| 2   | Run it again with `-e IP_FAKE_CONTROL_PORT=abc`                                                                                  | The server stops and says "IP_FAKE_CONTROL_PORT must be a port number"                                    |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --build --wait`
**Notes:** The use case names a wrong `IP_*` value; the two examples above are ones the code states. Write down the exact output of step 1.

---

### M03-S1 Automatic upgrade

| Use case  | Actor                            | Help note                 | e2e today | Automate |
| --------- | -------------------------------- | ------------------------- | --------- | -------- |
| UC-M03 S1 | Deployer; timer on production VM | none (see docs/deploy.md) | none      | no       |

**Start:** Prod · production access with the owner's go-ahead · a new `:main` image pushed
**Setup:** none. GAP-L2-15: the timer and its script live in the deployment repository, outside this one, so its unit name and log text are not in this repository.

| #   | Do                                                                                               | Expect                                                               |
| --- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 1   | Wait up to 15 minutes after the push; read the timer's log (name from the deployment repository) | A database dump, a pull, `up -d`, and a wait for healthy (GAP-L2-15) |
| 2   | `docker compose -f deploy/compose.yaml ps`                                                       | Both services show `healthy`                                         |
| 3   | Open `IP_PUBLIC_URL` and then Settings, Realm                                                    | The app answers; the new image is running                            |

**Reset:** none
**Notes:** Read-only on production. The by-hand steps in `docs/deploy.md` ("Upgrade": backup, `pull`, `up -d`) are the same sequence.

---

### M03-S2 Unhealthy after upgrade

| Use case  | Actor                            | Help note                 | e2e today | Automate |
| --------- | -------------------------------- | ------------------------- | --------- | -------- |
| UC-M03 S2 | Deployer; timer on production VM | none (see docs/deploy.md) | none      | no       |

**Start:** Prod · an upgrade that left `app` unhealthy (do not cause this on production; use a copy)
**Setup:** none. GAP-L2-16: how the timer reports an unhealthy upgrade is not in this repository.

| #   | Do                                                                                                                                                             | Expect                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1   | Read the timer's report (GAP-L2-16)                                                                                                                            | It says the app did not become healthy                                  |
| 2   | Set `IP_IMAGE` back to the previous version; stop the app: `docker compose -f deploy/compose.yaml stop app`                                                    | The app is stopped                                                      |
| 3   | Restore the dump: `docker compose -f deploy/compose.yaml exec -T db psql -U infra_plane infra_plane < backup.sql` (after dropping and recreating the database) | The load finishes without error                                         |
| 4   | `docker compose -f deploy/compose.yaml start app`                                                                                                              | The app starts; run the audit integrity check in the UI: "chain intact" |

**Reset:** none
**Notes:** `docs/deploy.md` says a downgrade needs a database restore, not an older image.
