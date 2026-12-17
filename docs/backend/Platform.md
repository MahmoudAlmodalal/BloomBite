# First platform administrator

Run this once per installation, from the backend directory after applying migrations. Restrict shell access to authorized operators. Use a private terminal, a named operator account and an independently verified recipient address. Keep Django's secret key in a secret manager. The platform authenticator key depends on it, so back it up separately from the database and plan re-encryption before changing it.

1. Have the intended administrator register, verify their own email through BloomBite and sign out. Confirm their account and identity. Never ask the administrator to share their password or code.
2. Run the command below, replacing the email with the verified address. The operator identifier must trace back to the person running the command. Correlate it with the host's access log.
3. Have the administrator sign in and select platform access. Enroll the displayed setup key in a time-based authenticator app and enter the current six-digit code. Keep the setup key private. Only the most recent pending setup in the same sign-in session can be completed. An enrolled key cannot be displayed again.
4. Verify access to the platform workspace. Sign out and check that the next sign-in requires a fresh authenticator code. A code can only be accepted once per time step. If throttled, wait five minutes and check the device clock.

```sh
uv run --locked python manage.py bootstrap_platform admin@example.org --operator "$(id -un)"
```

The command revokes all previous web and native sessions for the elevated account. It records the operator, recipient email, account ID when found, timestamp and success flag in `accounts_bootstrapattempt`. An unverified or inactive recipient fails. A successful bootstrap or an existing platform grant blocks further bootstrap. Investigate unexpected attempts before retrying. A lost device or suspected account takeover requires operator intervention. Use another authorized administrator to suspend the affected account when available. Re-running bootstrap will not recover a lost authenticator.

## Rehearsal

Run the following against an isolated PostgreSQL test environment. The tests create their own accounts, exercise the management command, check audit outcomes and verify workspace access through Django's HTTP boundary.

```sh
uv run --locked pytest apps/accounts/tests/test_staff.py
```
