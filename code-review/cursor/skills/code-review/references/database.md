# Database lens (migrations, SQL, ORM changes)

Read when `meta.surfaces` contains **`migrations`** (migration folders, `.sql`, Alembic, Flyway, Liquibase, Laravel / Rails / Django / Prisma migrations). Also apply the query rules to ORM code the diff changes in a backend repo.

| Id    | Gate        | Check               | Flag when                                                                                                                                                     |
| ----- | ----------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DB-1a | Mandatory   | Backward compatible | A column / table is dropped or renamed while the running version still reads it. Use expand → migrate → contract across releases.                             |
| DB-1b | Mandatory   | Reversible          | No `down` / rollback, or a rollback that cannot restore data, for a change the team may need to undo.                                                         |
| DB-1c | Mandatory   | Data safety         | `UPDATE` / `DELETE` without `WHERE`, a backfill with no batch size, a destructive change on production data without a backup or flag.                         |
| DB-1d | Mandatory   | Parameterised SQL   | Raw SQL with string concatenation or interpolation (scan: `sql-string-concat`).                                                                               |
| DB-1e | Recommended | Locks on big tables | Adding a non-null column with default, an index without `CONCURRENTLY` (Postgres) / online DDL (MySQL), or a type change on a large table in one transaction. |
| DB-1f | Recommended | Indexes             | A new foreign key, filter or sort column used by a query in this PR has no index; a duplicate index added.                                                    |
| DB-1g | Recommended | Constraints         | Uniqueness / not-null / foreign key enforced only in code; enum values only in code.                                                                          |
| DB-1h | Recommended | Transactions        | Multi-step writes without a transaction; a transaction held open across an external HTTP call.                                                                |
| DB-1i | Recommended | Query shape         | `SELECT *` on wide tables in hot paths, N+1 through lazy relations, missing `LIMIT` on user-driven lists.                                                     |
| DB-1j | Optional    | Naming and ordering | Migration file name / timestamp out of order, or two migrations that conflict with another open branch.                                                       |

## Do not invent

- Lock-time findings without a sign the table is large (ask if unsure).
- ORM-specific advice for an ORM the repo does not use.
