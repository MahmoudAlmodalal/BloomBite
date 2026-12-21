# Restaurant statements (#160)

The current restaurant owner or manager enters through the account link or workspace navigation. Django binds every read to the selected grant and restaurant. Kitchen, driver, customer and platform grants cannot read statements, including through the CSV or JSON link. These reads do not write data or require a separate platform MFA step.

| Legacy screen and source | Filters and output | Next.js destination | Verification |
| --- | --- | --- | --- |
| `finance/statements.html` list, linked from account tools | GET `/api/v1/workspace/statements`, active grant, UTC start inclusive, end exclusive, currency and page. Totals, 100-entry pages, unposted held deliveries | `/workspace/statements` | `test_statements_contract.py`, `identity-workspace-statements.spec.ts` |
| Statement order links | Same GET with order_id or reference. Clearance, frozen terms, entries, timeline, attempts, events, refunds and reimbursements | `/workspace/statements?order_id=…`, retaining currency, dates and return page | Detail schema and foreign-order denial tests, existing `test_98.py` |
| List and order downloads | Same endpoint with explicit format=json or format=csv. Full period CSV, exact Django decimals and original filename | Same-origin download links for the selected report | CSV row parity, empty periods, grant isolation and browser reload |
| Shared console chrome and legacy links | HTML fallback with explicit grant_id and format=html until retirement | Workspace shell supplies role, active restaurant, language, theme and switching | Fallback response and restricted account tests |

Only the selected workspace supplies grant_id. The page ignores no scope override silently. A foreign restaurant or grant query is denied before loading the statement. JSON and CSV retain their URLs for native and browser consumers. Unknown filters are rejected. Switching grants remounts the report, aborts reads and discards previous results. No submission or redirect is needed for a statement read.
