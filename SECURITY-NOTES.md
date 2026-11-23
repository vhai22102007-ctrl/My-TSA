# Security changes: 2026-11-05

## Completed in this phase

- All R2 gateway uploads now require server verification of a teacher session. The image-header authentication bypass was removed.
- Upload and AI body limits are measured while reading the actual stream, including requests with missing or misleading Content-Length.
- Question, passage, explanation and comment rendering now escapes data in editor controls and sanitizes rich content. Missing sanitization displays text. User-controlled names and passage IDs are no longer embedded in JavaScript handlers.
- DOMPurify 3.4.17 and SheetJS 0.20.3 are pinned local assets with upstream license notices and source hashes in js/vendor/README.md.
- AI uses the authenticated gateway. The direct-browser API-key field and request path were removed; old stored browser keys are removed when the updated AI service loads.
- The teacher portal fails closed when verification is unavailable. Exam messages must come from the expected same-origin iframe.
- Static hosting is restricted to deploy-web. Browser headers and D1 schema migrations are no longer excluded from version control.

Run the regression suite as described in tests/README.md. It uses synthetic data and mocked storage/authentication; it does not sign in as a real teacher or upload test objects to production.

## Outstanding security work

This phase does **not** resolve the publicly readable Supabase student profiles/password hashes, results, enrollments or lesson links reported in the audit. Fixing those requires the owner's Supabase administration access and inspection of the deployed policies and RPC definitions. Frontend changes and rotating a publishable key do not close those database permissions.

The existing student password-hash authentication design and phone-only candidate check-in/result lookup remain unchanged. Existing potentially exposed credentials require an owner-managed incident review and, where appropriate, revocation/rotation.

The mock API's shared per-IP cache rate limiter, retry/idempotency behavior, exam deadlines and load capacity are separate outstanding work. This security phase is not certification for 1,000 simultaneous candidates.

Keep source/database backups outside the published directory. The source backup for this phase is stored under the owner's .codex/backups directory; it is not a backup of the remote database or R2 bucket.
