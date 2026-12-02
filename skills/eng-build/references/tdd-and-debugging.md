# TDD Cycle & Safe Test Repair

Load this reference when implementing behavior test-first or diagnosing failing tests.

## Red-Green-Refactor Loop

1. **Red**: Write the smallest failing test that proves the missing behavior or reproduces the reported bug. Run it and confirm it fails for the expected reason (not a syntax or setup error).
2. **Green**: Write the minimal production change required to make the test pass. Do not build speculative generality.
3. **Refactor**: Clean up duplication and naming only while keeping all tests green. Re-run the affected suite after refactoring.

## Safe Test Repair (Test-Only Tasks)

When asked to fix broken tests without changing product behavior:

1. **Classify the root cause first**:
   - *Production bug*: Do NOT edit tests to match broken behavior. Stop, report the defect with evidence, and fix production code only if authorized.
   - *Stale fixture / contract update*: Verify the intentional contract change from code/diff/specs before updating expectations.
   - *Flakiness / timing / environment leak*: Remove non-determinism (fixed clocks, isolated temp directories, cleaned-up timers/handles, mocked network/I/O).
2. **Preserve assertion strength**: Never delete assertions, broaden matchers to hide regressions, or wrap failures in permissive catches.
3. **Verify repeatability**: Run the repaired test multiple times or alongside neighboring suites to confirm no shared-state pollution.
