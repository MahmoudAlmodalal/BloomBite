# Local verification — 27 December 2026

The local integration started at `09e301c`. The application revision reviewed after the manager permission change was `19e5dc7` on `main`. The checks below ran in stages on isolated PostgreSQL 16, Chromium and Flutter 3.50.3. They do not establish a hosted release verdict. Recheck the exact release candidate with the [release register](Release.md).

| Work | Evidence | Outcome |
| --- | --- | --- |
| Django and database contracts | Full pytest run, then focused checks after later changes | 1,023 passed in the full run. The later 320-test contract and fallback group, 15 support finance tests, and 68 delivery and scope tests passed in separate runs. Counts overlap. |
| Customer web | Production Next.js build, public browser suite and separate QA build | 84 public checks passed. Both preview suites passed three checks each. Direct preview URLs remain restricted to QA builds. |
| Flutter | Analysis, launch tests in both modes, widget and responsive tests | Analysis passed and 1,975 visible tests passed. No signed-device acceptance was run. |
| Cross-client checkout | Playwright with BB_LIVE_FLUTTER enabled against the isolated Django server | Verified shared menu publication and prices, photos, dropped order responses for cash and sandbox electronic payment, and saved test methods. The finance fixture uses a separate restaurant after a collision with the shared menu fixture. |
| Platform and restaurant roles | Targeted Playwright suites, native HTTP contracts and Flutter driver tests | Verified denials, suspension, restaurant switching, kitchen actions, dispatch, handoff, balances and recovery. Browser failures were corrected and rerun in focused groups. |
| Finance | API and browser reviews, concurrent review and replay checks | Verified one audited refund and one refund ledger effect, confirmation before direct adjustment posting, independent settlement review, lost payout response recovery, and statements. |
| Backup and restore | [Recovery rehearsal](backend/Recovery.md) | Four local restore scenarios passed with 33 tables compared in each. Staging and version rollback remain outstanding. |
| Visual migration | [Bilingual matrix](frontend/VisualRegression.md) | 436 checks passed with zero skipped, unexpected or flaky results. A separate deliberate CSS regression failed locally as expected. Publishing a deliberate failure artifact in GitHub Actions remains outstanding. |

## Outstanding gates

- Keep Django fallback and the simulator switch through verified rollout. The hosted visual regression drill (#129) blocks final simulator sign-off (#162) and legacy retirement (#163). See [dashboard recovery](backend/DashboardRollout.md).
- The [release workflow](../.github/workflows/release.yml) still needs a hosted run. Validate separate deployment resources, accessibility with assistive technology, privacy and retention approvals, receiver delivery, full staging practice, signed device upgrades and restore and rollback procedures.
- Keep live electronic payments and external push disabled. Pilot and public release require independent authorization. No code was pushed or deployed during this verification.
