# Zero-Downtime Database Migration Checklist

Load this reference when reviewing or authoring schema changes, index changes, constraints, or large data backfills.

## Rules

1. **Expand / Contract (Two-Phase Compatibility)**:
   - Never drop, rename, or change the type of a column still read/written by the currently deployed app version.
   - Sequence: **(1) Expand** (add nullable/default column) -> **(2) Dual-write & deploy code** -> **(3) Chunked backfill** -> **(4) Contract** (remove old reads, then drop old column in a later release).
2. **Lock Avoidance**:
   - Build/drop indexes non-blocking where supported (e.g., PostgreSQL `CREATE INDEX CONCURRENTLY` / `DROP INDEX CONCURRENTLY`).
   - Set short `lock_timeout` and `statement_timeout` on production DDL to avoid queueing live traffic.
   - Add `NOT NULL` constraints on large tables via `NOT VALID` followed by separate `VALIDATE CONSTRAINT`.
3. **Chunked Backfills**:
   - Process large updates in bounded batches (e.g., 500-1,000 rows per transaction) with pacing to avoid WAL bloat and replica lag.
4. **Reversibility & Verification**:
   - Provide a tested `down` script or explicit compensating rollback plan.
   - Test `up` and `down` against an isolated/staging database and verify query plans and index usage after migration.
