# LuminBridge — Project Identity & Engineering Invariants

## Project Identity
- **Project Name:** LuminBridge
- **Mission:** A neutral, patient-first platform for medical tourism to India that turns scattered medical records into a verified Case Passport, locks transparent prices, proves hospital quality with verified outcomes, and stays with the patient after they fly home.

---

## Strict Project Invariants

### 1. Clinical Safety Guardrail (Non-Negotiable)
- **AI NEVER diagnoses, triages, or prescribes.**
- LLMs (`@google/genai`) are strictly restricted to structured field extraction with source page numbers and normalized bounding boxes (`box_2d`) from uploaded medical records.
- Extracted fields are marked `UNVERIFIED` until explicitly reviewed (`PATIENT_CONFIRMED` or `PATIENT_EDITED`) by the patient.
- Prompts, schemas, and API responses must never generate clinical advice, diagnoses, risk predictions, or medication recommendations.

### 2. Deterministic Escalation & Emergency Banner
- **All post-op check-in alerts MUST be evaluated by pure, deterministic TypeScript threshold rules in `src/lib/escalation-rules.ts` (never an LLM).**
- Every patient-facing Care Loop screen and view MUST render a persistent, high-contrast emergency banner instructing the patient when to call local emergency services (e.g., `911` / `999` / `112`) immediately rather than waiting for platform or clinician response.

### 3. Zero-Trust Consent & Tamper-Evident Audit Log
- Every read or write on clinical data MUST verify an `ACTIVE` grant in `consent_grants` matching the actor, case, and required scope (`allowed_scopes`).
- Every consent state change (`GRANT`, `REVOKE`, `EXPIRE`) and clinical data access MUST append a tamper-evident SHA-256 hash-chained record to `access_audit_log` via `src/lib/audit-hash.ts` (`SHA256(prev_record_hash + actor_id + action + resource_id + timestamp)`).
- Revoking a consent grant takes effect immediately across all downstream views and API endpoints.

### 4. Financial Neutrality & Price-Lock Transparency
- LuminBridge operates on a flat, transparent patient platform fee (`$450` USD) with `$0` hospital commission.
- Bids must itemize base package cost, implant tier, capped complication buffer, explicit exclusions, Public Quote Accuracy Score, and standardized 30/90/180-day outcomes.
- A hospital bid can only become **Price-Locked** after clinician sign-off (`surgeon_reviewed === true`).

### 5. Demo Resilience & Fallback
- All backend libraries and API routes must gracefully fall back to realistic in-memory / local demo state if `GEMINI_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, or `SUPABASE_SERVICE_ROLE_KEY` are not configured, ensuring the full 5-tab application works immediately out of the box during live hackathon judging.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
