# Production Observability & Readiness Checklist

Load this reference when reviewing or configuring health probes, shutdown lifecycle, structured logging, retries, or error tracking.

## Checks

1. **Separated Health Probes**:
   - **Liveness (`/healthz`)**: Checks only that the process event loop/runtime is alive. Do NOT query external DBs/APIs here (prevents cascading restarts when a dependency blips).
   - **Readiness (`/readyz`)**: Verifies critical dependencies (DB pool, cache, broker) before accepting traffic.
2. **Graceful Shutdown**:
   - Trap `SIGTERM` and `SIGINT`: flip readiness to unready immediately, drain in-flight requests within a bounded timeout (e.g., 15-30s), close DB/broker pools cleanly, then exit `0`.
3. **Structured JSON Logging**:
   - Emit structured JSON logs with ISO-8601 `timestamp`, `level`, `message`, `service`, `environment`, and correlation ID (`request_id` / `trace_id`).
   - Mask/omit PII, passwords, tokens, and payment data across all log fields.
4. **External I/O Resilience**:
   - Every outbound HTTP, DB, cache, or queue call has an explicit timeout.
   - Retries apply only to idempotent/retryable errors using exponential backoff with jitter and a strict max-attempt cap.
5. **Unhandled Failures**:
   - Capture unhandled exceptions/rejections, flush telemetry/error reporting, and terminate cleanly instead of leaving corrupted state running.
