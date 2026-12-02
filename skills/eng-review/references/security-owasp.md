# Security & OWASP Hardening Checklist

Load this reference when reviewing or hardening auth, user input, APIs, external calls, secrets, or dependencies.

## High-Impact Checks

1. **Zero-Trust Input Validation**:
   - Every external boundary (body, query, path params, headers, webhooks, file uploads) must validate types, lengths, and shapes via strict schema/DTO validation.
2. **Injection Prevention**:
   - **SQL/NoSQL**: Parameterized queries or safe ORM/ODM bindings only — zero raw string interpolation.
   - **Command Injection**: Never pass untrusted input into `eval()`, shell strings, or `spawn(..., { shell: true })`. Use argument arrays (`execFile`/`spawn` with `shell: false`).
   - **XSS & Path Traversal**: Encode/sanitize rendered output; resolve and verify filesystem paths remain inside the allowed root without symlink escape.
3. **Access Control & Tenancy (IDOR)**:
   - Every protected route enforces authentication and authorization (RBAC/ABAC).
   - Resource lookups by ID must scope queries to the authenticated user/tenant — never trust client-supplied IDs alone.
4. **Secrets & PII Hygiene**:
   - Zero hardcoded credentials, API keys, or tokens in source, tests, or logs.
   - Error responses to external callers must not leak stack traces, internal SQL/schema details, or secrets.
   - Passwords hashed with Argon2id or bcrypt (never MD5/SHA-1/plain SHA-256).
5. **Supply Chain**:
   - Lockfile present and consistent (`npm audit` or equivalent run for dependency updates).
   - Include negative test cases (unauthenticated, cross-tenant IDOR, malformed payload).
