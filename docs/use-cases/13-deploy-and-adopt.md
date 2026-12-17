# M. Deploy and adopt

The deployer's use cases. They run in a shell, not the app, and the script covers them as setup
checks rather than browser tests.

## UC-M01 Try the demo

Actors: Deployer
Scenes:

- **S1 Up and sign in (main).** `docker compose -f deploy/compose.demo.yaml up -d --build --wait`;
  `http://localhost:8080`; signed in as the demo owner.
- **S2 Another person.** `DEMO_USER=viewer@example.internal ... up -d fake-issuer` signs in as viewer.
- **S3 Reset.** `down -v` and up again returns the demo to its seed.

Grounding: `docs/deploy.md`.

## UC-M02 Adopt infra-plane for a new estate

Actors: Deployer; AI assistant guiding setup
Scenes:

- **S1 Manifest (main).** `realm init` writes a starter manifest; the deployer fills it; `realm check`
  passes; secrets stay in files or variables.
- **S2 Secret in the manifest (failure).** Start-up stops and names the variable.
- **S3 Migrate.** `realm migrate` writes the manifest from an existing variable-based deployment.
- **S4 Wrong value (failure).** A wrong `IP_*` value stops the server at start and names it.

Grounding: `docs/adopting.md`; e2e `realm.spec.ts`.

## UC-M03 Upgrade production

Actors: Deployer; the timer on the production VM
Scenes:

- **S1 Automatic upgrade (main, Prod).** A new `:main` image is pushed; within 15 minutes the timer
  dumps the database, upgrades, waits for healthy.
- **S2 Unhealthy after upgrade (failure, Prod).** The timer reports it and the previous image can be
  restored from the dump.

Grounding: the deployment repository (outside this repo); `docs/deploy.md`.
