# PostgreSQL backup and recovery check

Use Python 3.11 or later on a restricted operations host. The source requires PostgreSQL 16 client tools and a dedicated role with read access to all application tables and sequences. Use a direct server endpoint with TLS and a trusted CA. The verification host requires Docker with the approved `postgres:16` image and enough memory for the full restored database, transaction logs and indexes. Keep its swap encrypted or disabled. Run the commands from the repository root.

## Rehearse with no application data

```sh
python3 deploy/backup/postgres.py self-test
```

This creates one disposable source, writes synthetic rows across ten tables and takes a custom-format archive. It verifies restoration into a second disposable PostgreSQL instance, then checks rejection of a damaged archive. Both containers use private temporary storage, have networking disabled and publish no ports. Local trust applies only inside the disposable containers. No existing database is targeted.

## Capture a reviewed snapshot

Confirm the source environment, database, customer data authorization, current release, available space, backup window, retention and recovery owners. Use a separate encrypted destination per environment outside the working tree. Restrict access to the backup operator. Provision the password file with mode 0600 from secure storage. Use a host-specific entry matching the database, user and port. Do not pass passwords on the command line.

```sh
export PGHOST="$APPROVED_DB_HOST" PGPORT=5432 PGUSER="$BACKUP_READER"
export PGDATABASE="$APPROVED_DB_NAME"
export PGPASSFILE="$PRIVATE_CONFIG/pgpass" PGSSLROOTCERT="$PRIVATE_CONFIG/ca.pem"
snapshot="$ENCRYPTED_BACKUP_ROOT/$(date -u +%Y%m%dT%H%M%SZ)"
python3 deploy/backup/postgres.py backup "$snapshot"
```

The command enforces certificate and hostname verification. It exports a read-only repeatable-read snapshot and shares it with `pg_dump`. The resulting directory is private and must be new. Treat both `database.dump` and `manifest.json` as sensitive. They contain plaintext data, internal identifiers and financial totals. Secure the pair together with authenticated, encrypted, versioned storage. The SHA-256 digest detects accidental corruption. Independently verify provenance before restoring, since a modified dump could execute SQL and a changed manifest could mask tampering.

## Verify a retained copy

Retrieve the approved copy on the isolated verification host. Use an authenticated storage channel and a protected directory that other users cannot change while verification runs.

```sh
python3 deploy/backup/postgres.py verify "$snapshot"
```

The verifier has no destination connection option. It restores in one transaction to a fresh network-disabled container and checks counts and totals for orders, payment attempts and reviews, ledger components, settlement batches, payouts and checks, notification and push queues, and migrations. It discards the container on exit. Record the source release, snapshot start and completion, restore time, host capacity and measured data loss window in the private release register.

- Stop the release if any command fails. Check disk and memory capacity, client and server versions, source grants, CA and password-file paths, Docker availability and schema compatibility. Treat any partial output as sensitive and unusable. Escalate discrepancies without overwriting earlier snapshots. Schedule snapshots and independent restore drills according to approved recovery objectives. Alert on missed or failed runs.
- Memberships, cluster-wide roles, extensions, privileges, media, external secrets and deployment configuration require separate recovery planning. Restore verification omits owners and grants. Row aggregates cannot prove individual order integrity or application compatibility.
- Follow [the recovery rehearsal](../../docs/backend/Recovery.md) for order-by-order checks, previous-version rollback and staging release rehearsal. Before reopening traffic, reconcile subsequent activity and reapply any approved privacy decisions made after the snapshot. Keep outbound jobs paused until authorized.
