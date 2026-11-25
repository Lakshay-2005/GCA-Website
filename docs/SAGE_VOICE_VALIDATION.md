# Sage voice validation

Source base: `5f955e0112d00b3ab23eaa07f4ab1454bf458a4b`.

Completed:

- Additive Prisma migration applied to a new disposable PostgreSQL database alongside the repository's six existing migrations.
- Backend lint, strict TypeScript check, production build: passed.
- Backend automated suite: **121 tests passed**, including the original tests and new Sage provider-contract, permission, reminder confirmation/replay, unavailable-data, usage-budget, memory, schedule-concurrency and quiet-hour cases.
- Frontend lint, TypeScript check, production build: passed.
- Frontend automated suite: **15 tests passed**, including PCM WAV encoding, action-confirmation UI and visible provider-failure handling.
- Diff whitespace check (respecting the existing schema's CRLF line endings): passed.
- Missing-credentials diagnostic: correctly refuses to make provider requests.

Test execution notes:

- Provider calls were mocked. No personal information or paid provider credentials were used.
- PostgreSQL was started only for disposable test execution. This environment prohibits Unix-domain sockets, so PostgreSQL used TCP and the existing tsx-based seed test was invoked through the equivalent `node --import tsx` path using an external test-runner shim. That shim is not included in application code or dependencies.
- Integration suites run serially because existing tests invoke database-wide workers that can affect another suite when sharing a database.

Still required on the user's staging deployment:

- Run `node scripts/check-sage.mjs` with real keys to verify account/model/voice access and the actual provider response formats.
- Test microphone permissions, audio playback, interruption, pauses and background/locked-screen behaviour on target devices.
- Test elders' accents, speech volume, Hindi-English switching, ambiguous times, negation and conversational emergency language with human review.
- Verify the chosen backend plan stays awake and delivers scheduled in-app reminders at the expected local time.
- Confirm provider billing and retention settings before using personal data.

This is a software integration with automated checks, not validation of clinical outcomes, speech-recognition accuracy, a medical device, or emergency-response reliability.
