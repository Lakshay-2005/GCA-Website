# GCA documentation

Start with the [root README](../README.md), then:

| Guide | Use it for |
|---|---|
| [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) | What is done, simulated, unconfigured or unverified |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, roles and data access, realtime, scaling path |
| [ML_BASELINE.md](ML_BASELINE.md) | Personal baseline: what is live, what is research-only in `ml/`, and the path to deploying the deep-learning detector |
| [ML_OPEN_ITEMS.md](ML_OPEN_ITEMS.md) | What is not done, what waits on the hardware, and known problems of the ML detector |
| [ML_PIPELINE_LIMITS.md](ML_PIPELINE_LIMITS.md) | What is left in the ML pipeline, what cannot be done even in principle, and weaknesses in the evidence |
| [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) | Running everything locally; demo accounts; reseeding |
| [ENVIRONMENT_CONFIGURATION.md](ENVIRONMENT_CONFIGURATION.md) | Every environment variable |
| [THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md) | Channel, keys, device assignment, validation, troubleshooting |
| [SMS_AND_ESCALATION.md](SMS_AND_ESCALATION.md) | Alert state machine, delivery states, Exotel/DLT, SIM900A fallback protocol |
| [FIRMWARE_SETUP.md](FIRMWARE_SETUP.md) | Wiring, building, flashing, the physical acceptance checklist |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | Prototype ↔ website: what is done, what is left, how it works after deployment |
| [DATABASE_AND_MIGRATIONS.md](DATABASE_AND_MIGRATIONS.md) | Schema changes, safe migration procedure, retention |
| [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md) | Threat boundaries, auth, consent, secrets, audit |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel (frontend) and a long-running Node host (backend) from one repository |
| [TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md) | Test results, load test, manual walkthrough |
| [OPERATIONS_AND_TROUBLESHOOTING.md](OPERATIONS_AND_TROUBLESHOOTING.md) | Diagnosing production issues |
| [UI_AND_ROUTES.md](UI_AND_ROUTES.md) | Visual system, every route by role, browser QA scripts |
| [DEMO_ACCOUNTS.md](DEMO_ACCOUNTS.md) | Demo household, local-only passwords, reseeding |
| [CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md) | Rotating ThingSpeak, Wi‑Fi, backend and demo credentials |

## Reference and archive
- `reference/Hardware-Integration-redacted.docx` is the original hardware write-up with its credentials redacted. The unredacted original stays on the owner's machine only.
- `archive/design-specs/` holds the original 19 product and architecture specifications (Notion export). Code comments still cite them as `docs/NN …`. They describe the intended design; where they disagree with the guides above, the guides and the code win.
- `archive/IMPLEMENTATION_STATUS-2026-08.md` is the previous status report, superseded by `IMPLEMENTATION_STATUS.md`.
