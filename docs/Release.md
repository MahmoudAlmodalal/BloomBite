# BloomBite release register

Create one private register per candidate. Keep evidence in access-controlled CI or operations storage. Never commit customer data, secrets, signing keys or unredacted logs.

```sh
revision=$(git rev-parse HEAD)
node scripts/release-gate.mjs --new "$revision" > "$HOME/bloombite-$revision.json"
node scripts/release-gate.mjs "$revision" < "$HOME/bloombite-$revision.json"
```

Assign a release owner and an accountable owner to each line. The initial result is blocked. Record the actual build, platform, environment, reproducible steps, expected and observed results and evidence URI. Use pending, skipped, failed or passed. A changed candidate requires a new register. The command checks completeness and revision consistency. The release owner must inspect evidence and signatures independently. A passing register only opens human review. It cannot activate a feature or publish a release.

## Evidence checklist

- Recheck #6–18 against the exact candidate, including customer, platform, restaurant and driver journeys. Link CI job results, migration checks, visual diffs and manual findings. Include keyboard and screen reader checks, both languages and themes, and phone through desktop widths.
- Record the approved subset of restaurants, delivery modes, geographic boundaries, support hours, terms, commissions and currency. Record infrastructure and provider decisions including disabled options. The candidate is cash only. Keep live electronic methods, unapproved providers and unsupported delivery modes off.
- Attach reviewed media rights, store listings, retention policy and privacy notices, permission and closure results. Test a signed install and upgrade on physical Android and iOS phones, noting device, OS, app version, lost network during handoff, backgrounding, push and location denial, revocation and deep links. Compile-only checks cannot satisfy device acceptance.
- Link staging records for resource isolation, scoped operations and suspension, pause/resume controls, monitoring and alert delivery, marketplace reconciliation, recovery ownership and measured restore times. Missing or skipped evidence blocks release.

## Activation requires a separate decision

Record the owner, time window, area, participants, approved modes, support roster and explicit written authorization for a restricted pilot. Keep public access disabled. Follow real order outcomes through statement reconciliation. Stop expansion for any duplicate order or charge, unauthorized access, lost order, unreconciled payout or failed restore. Pause affected new work, preserve in-flight access and evidence, reconcile and document the incident, recovery and owner approval before resuming. Public rollout needs its own recorded decision after the pilot.

## Deployment

See [the isolated stack and deployment checks](../deploy/README.md). The release workflow runs manually or on pushes to `release/**` branches. It does not publish images, enable orders or sign store binaries.
