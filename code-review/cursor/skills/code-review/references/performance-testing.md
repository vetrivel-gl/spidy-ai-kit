# Performance / load testing lens (k6, JMeter, Gatling, Locust, Artillery)

Read when `meta.primaryKind` is **`performance-testing`** or `meta.surfaces` contains **`performance-tests`**.

| Id       | Gate        | Check                        | Flag when                                                                                                                                               | Scan                    |
| -------- | ----------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| PERF-T1  | Mandatory   | Never production by accident | Target URL hardcoded, or defaults to a production host. Read it from env with a non-production default and a guard.                                     | `perf-test-prod-target` |
| PERF-T2  | Mandatory   | Pass / fail thresholds       | No thresholds / assertions (k6 `thresholds`, JMeter assertions + duration assertions, Gatling `assertions`, Locust fail ratio), so the run never fails. | —                       |
| PERF-T3  | Mandatory   | Response checks              | Requests not checked for status / body, so errors count as fast successes.                                                                              | —                       |
| PERF-T4  | Mandatory   | No secrets                   | Tokens / passwords in scripts, `.jmx`, CSV data files or `options`.                                                                                     | `hardcoded-credential`  |
| PERF-T5  | Recommended | Realistic profile            | No ramp-up / ramp-down, no think time, constant hammering that no user produces; load shape not documented.                                             | —                       |
| PERF-T6  | Recommended | Unique data per virtual user | All VUs use the same account / record (measures locks, not the system); data files without enough rows.                                                 | —                       |
| PERF-T7  | Recommended | Correlation                  | Session ids, CSRF tokens or ids hardcoded from a recording instead of extracted from the previous response.                                             | —                       |
| PERF-T8  | Recommended | Cleanup                      | Load tests that create data with no cleanup or tagging.                                                                                                 | —                       |
| PERF-T9  | Recommended | Results kept                 | No summary export / HTML report / CI artifact, so runs cannot be compared.                                                                              | —                       |
| PERF-T10 | Recommended | Load generator limits        | One generator machine for a load it cannot produce; JMeter listeners (View Results Tree) left on in non-GUI runs.                                       | —                       |
| PERF-T11 | Optional    | Scenario naming              | Requests / groups without names, so the report shows raw URLs.                                                                                          | —                       |

## Do not invent

- Functional assertions beyond the status / body checks the script claims.
- Thresholds the team has not agreed — ask for the SLO when none is documented.
