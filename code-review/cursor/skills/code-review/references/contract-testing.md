# Contract testing lens (Pact and schema contracts)

Read when `meta.surfaces` contains **`contract-tests`** or `api-contract` (OpenAPI / GraphQL / protobuf changed), or the scan detects Pact.

| Id     | Gate        | Check                       | Flag when                                                                                                                                        |
| ------ | ----------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| CON-1a | Mandatory   | Matchers, not exact values  | Consumer tests pin ids, timestamps or full bodies instead of type / regex / `eachLike` matchers; the contract breaks on harmless data changes.   |
| CON-1b | Mandatory   | Provider verification runs  | Contracts are published but the provider build does not verify them, or verification failures do not fail CI.                                    |
| CON-1c | Mandatory   | Deploy gate                 | No `can-i-deploy` (or equivalent) step before deploying a consumer or provider.                                                                  |
| CON-1d | Recommended | Provider states             | Provider states missing or doing real external calls; state setup that leaks between interactions.                                               |
| CON-1e | Recommended | Only what the consumer uses | The contract asserts fields the consumer never reads (over-specified).                                                                           |
| CON-1f | Mandatory   | Schema change is compatible | OpenAPI / GraphQL / proto change removes or retypes a field, makes an optional field required, or renumbers a proto field, with no version bump. |
| CON-1g | Recommended | Schema and tests agree      | Endpoint behaviour changed in code but the OpenAPI file (or the API test schema) was not updated in the same PR.                                 |
| CON-1h | Recommended | Versioned contracts         | Contracts not tagged with branch / version; pending / WIP pacts never enabled.                                                                   |

## Do not invent

- Pact findings in a repo that does not use Pact — use CON-1f / CON-1g for plain schema changes.
