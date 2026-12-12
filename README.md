# LuminBridge

**A neutral, patient-first infrastructure platform for medical tourism to India.**  
LuminBridge turns patient-provided medical records into a reviewed **Case Passport**, supports hospital discovery and authenticated quote requests, keeps its facilitation fee separate from hospital charges, enforces consent checks with a tamper-evident SHA-256 audit chain, and supports a **Return-Home Care Loop** after treatment.

---

## Problem Statement

International patients seeking major elective procedures (orthopedic, spine, cardiac) in India face four systemic trust failures:

1. **Fragmented Intake & Clinical Risk:** Scattered PDFs, missing imaging, and unverified allergies delay surgeon review or cause last-minute cancellations after flying across the world.
2. **Broker Opacity & Surprise Billing:** Traditional medical tourism brokers charge hidden 15–30% hospital commissions, steering patients toward highest-payout facilities and leaving them exposed to discharge bill shock.
3. **Unverified Quality Claims:** Patients have no standardized way to compare 30-day readmission, 90-day infection, or 180-day revision rates—or whether a hospital's quotes match final bills.
4. **Post-Op Abandonment:** Once the patient flies home, surgical teams lose visibility into early warning signs while local primary care doctors lack structured surgical records.

---

## LuminBridge's 5 Promises

1. **Patient-Verified Case Passport (Zero AI Diagnosis):** `@google/genai` (`gemini-2.5-flash`) is strictly restricted to structured field extraction with source page numbers and normalized `box_2d` coordinates. Every field starts `UNVERIFIED` until the patient explicitly taps **Confirm** or **Edit**.
2. **Quote, Price-Lock & Consultation:** Patients request a quote from a selected hospital. Only an authenticated hospital provider can supply INR/USD amounts, validity, inclusions, and exclusions. Price Lock requires a current confirmed quote and treating-clinician sign-off. Afterward, the patient can pay the flat **$450 USD** facilitation fee through verified Razorpay checkout to unlock a consented hospital consultation; hospital commission is **$0**.
3. **Truthful pricing:** Hospital rows show only provider-confirmed prices and availability. Procedure-level India/US figures are explicitly marked as illustrative demo ranges; they are not sourced, hospital-specific, or quotations and must be replaced with verified benchmarks before production.
4. **Zero-Trust Consent & Tamper-Evident Audit Chain:** Every clinical read/write verifies an `ACTIVE` grant in `consent_grants`. Revocations take effect immediately and append a SHA-256 hash-chained row (`SHA256(prev_record_hash + actor_id + action + resource_id + timestamp)`) to `access_audit_log`.
5. **Deterministic Return-Home Care Loop:** Patient-entered recovery check-ins and photos are evaluated only by pure TypeScript thresholds in [`src/lib/escalation-rules.ts`](src/lib/escalation-rules.ts) (never an LLM), paired with a persistent emergency-services banner and a **FHIR R4 Bundle + 1-Page Clinical Handoff** export for the patient's local PCP.

---

## Architecture Overview

```text
+-----------------------------------------------------------------------------+
|                        LuminBridge Next.js App Router                       |
| [1. Case Passport] [2. Hospital Quotes] [3. Care Loop] [4. Vault] [5. MD] |
+--------------------------------------+--------------------------------------+
                                       |
         +-----------------------------+-----------------------------+
         |                             |                             |
         v                             v                             v
+-------------------+      +------------------------+     +-------------------+
| /api/extract      |      | /api/consent & /quotes|     | /api/care-loop    |
| @google/genai     |      | Zero-Trust Gate +      |     | Deterministic     |
| gemini-2.5-flash  |      | SHA-256 Hash Chain     |     | Escalation Rules  |
| JSON + box_2d     |      | (src/lib/audit-hash.ts)|     | + FHIR R4 Handoff |
| (NO DIAGNOSIS)    |      +-----------+------------+     +---------+---------+
+--------+----------+                  |                            |
         |                             v                            |
         |                 +------------------------+               |
         +---------------->| PostgreSQL / Supabase  |<--------------+
                           | + RLS Policies         |
                           | (Graceful In-Memory    |
                           |  Demo Fallback Ready)  |
                           +------------------------+
```

---

## Key Files & Invariants

- [`AGENTS.md`](AGENTS.md) — Strict non-negotiable engineering & clinical safety invariants.
- [`supabase/schema.sql`](supabase/schema.sql) — PostgreSQL schema and Row-Level Security (RLS) policies; no sample patient or quotation rows are seeded.
- [`src/lib/audit-hash.ts`](src/lib/audit-hash.ts) — SHA-256 hash-chain computation & integrity verification.
- [`src/lib/escalation-rules.ts`](src/lib/escalation-rules.ts) — Pure deterministic post-op threshold rules (`temp_c >= 38.2`, `wound_redness_expanding === true`, `pain_score >= 8`, `shortness_of_breath === true`).
- [`src/lib/fhir-handoff.ts`](src/lib/fhir-handoff.ts) — FHIR R4 `Bundle` generator & 1-page local PCP clinical handoff summary.
- [`src/app/api/extract/route.ts`](src/app/api/extract/route.ts) — Gemini 2.5 Flash structured extraction with `responseSchema` & deterministic demo fallback.
- [`src/app/api/consent/route.ts`](src/app/api/consent/route.ts) — Instant grant/revoke consent updates with hash-chained audit logging.
- [`src/app/api/quotes/route.ts`](src/app/api/quotes/route.ts) — Consent-gated quote requests, authenticated provider responses, clinician review, expiry, and Price Lock.
- [`src/app/api/payments/route.ts`](src/app/api/payments/route.ts) — Fixed-fee Razorpay order creation, Checkout HMAC verification, and captured-payment confirmation against Razorpay.
- [`src/app/api/consultations/route.ts`](src/app/api/consultations/route.ts) — Consent-gated provider messaging, selected-document access, live provider calendar slots, and confirmed meeting links.
- [`src/app/api/care-loop/route.ts`](src/app/api/care-loop/route.ts) — Deterministic check-in evaluation, Zero-Trust surgeon acknowledgement, and FHIR R4 export.

---

## Local Setup

LuminBridge works **out of the box** in Demo Resilience Mode without requiring external keys. To connect live Gemini and Supabase:

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables (optional)**
   ```bash
   cp .env.example .env.local
   ```
   Fill in `GEMINI_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` as needed. Hospital confirmation and clinician review also require server-only `HOSPITAL_QUOTE_API_HOSPITAL_ID`, `HOSPITAL_QUOTE_API_TOKEN`, `SURGEON_REVIEWER_ID`, and `SURGEON_REVIEW_API_TOKEN`. Razorpay checkout requires server-only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`; the merchant must be enabled to accept USD/international payments. Hospital treatment payments additionally require `HOSPITAL_TREATMENT_PAYMENTS_ENABLED=true`, Razorpay Route approval, INR payments, an operational linked account, and the matching `HOSPITAL_RAZORPAY_ROUTE_HOSPITAL_ID` and `HOSPITAL_RAZORPAY_ROUTE_LINKED_ACCOUNT_ID`. Keep the flag `false` until authenticated patient sessions, durable transactional payment records, settlement reconciliation, and Razorpay's payer-payee requirements are production-ready. Never expose secrets as `NEXT_PUBLIC_*` variables.

3. **Initialize Supabase schema (if using live Supabase)**
   Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor to create tables and RLS policies. It does not insert sample patient or pricing data.

4. **Run the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Quote and Price-Lock workflow

1. Create a Case Passport and select a hospital in **Hospital Discovery**. The demo records a pending request locally. It contains only the requested procedure and is visible to an authenticated integration for the configured hospital.
2. The hospital integration polls `GET /api/quotes?hospital_id=<hospital-id>` with its server-side bearer token. After confirming with the hospital, it responds through `POST /api/quotes` with `action: "confirm_quote"` and the provider's INR/USD amounts, validity, inclusions, exclusions, quote reference, and optional itemized `additional_charges` (`label`, `amount_inr`, `amount_usd`). Each additional charge is added to the INR Route order and USD bill total. `HOSPITAL_QUOTE_API_HOSPITAL_ID` binds that credential to one directory hospital.
3. An authenticated treating-clinician integration submits `action: "surgeon_signoff"` using its server-side reviewer token and ID. Patients cannot perform this action from the browser.
4. The patient can use **Price Lock** only while the confirmed quotation is valid, clinician-reviewed, and consent remains active. The `$450 USD` fee is displayed separately, not silently added to the hospital's INR amount.
5. After Price Lock, the patient can create a Razorpay order for exactly **45,000 USD minor units ($450 USD)**. Checkout success alone does not unlock access: the server validates Razorpay's HMAC signature and independently confirms the matching payment is captured for the expected amount and currency. No patient identity or clinical data is sent to Razorpay.
6. Only after the platform fee is verified can the patient request hospital treatment payment. When explicitly enabled, Razorpay Route order creation transfers the confirmed package amount plus provider-itemized additional charges in INR to that hospital's configured linked account. Checkout success alone is not enough: the server verifies the signature, captured amount/currency, matching recipient/transfer, and `settlement_status: settled` before marking it paid. Route is unavailable until Razorpay approves the merchant and the selected hospital's linked account is configured. Do not treat illustrative demo ranges as payable prices.
7. Once the hospital payment is settled, the patient can request a slot from actual provider-published availability. The hospital must still confirm the appointment; the app never marks a requested slot as booked by itself. A provider confirmation requires an actual HTTPS meeting URL/reference and a live, verified Route settlement.
8. The verified platform fee unlocks the selected hospital's consultation workspace only when that hospital's authenticated consultation integration is configured. The provider polls `GET /api/consultations?hospital_id=<hospital-id>` with its bearer token, replies using `POST /api/consultations` with `action: "provider_message"`, and confirms or declines appointment requests through the corresponding provider actions. The provider publishes actual future availability with `action: "publish_slots"`; the patient sees no placeholder slots.
9. Patients explicitly consent to message/appointment access and choose each document to share. The provider reads only those document IDs through the authenticated consultation GET endpoint with `include_documents=true`. Revoking the consultation grant in **Consent Vault** immediately blocks subsequent provider reads and writes; all consultation/document access and consent changes append to the audit chain.

The consultation provider API uses `Authorization: Bearer <HOSPITAL_CONSULTATION_API_TOKEN>` and is bound to the single `HOSPITAL_CONSULTATION_API_HOSPITAL_ID`. `publish_slots` accepts `{ "action": "publish_slots", "slots": [{ "starts_at": "<ISO-8601>", "ends_at": "<ISO-8601>" }] }`. Provider messages use `{ "action": "provider_message", "consultation_id": "<id>", "message": "<human-authored reply>" }`. Appointment responses use `provider_confirm_appointment` with `appointment_id`, an HTTPS `meeting_url`, and provider-issued `meeting_reference`, or `provider_decline_appointment` with `appointment_id`. Selected documents are returned only to an authenticated provider for the matching consultation when `include_documents=true` and document consent remains active.

## Return-home Care Loop

Patients can record pain/discomfort, wound changes, fever, optional pulse/oxygen readings, symptoms, medication adherence and side effects, mobility/activity, sleep, nutrition, emotional well-being, physiotherapy progress, recovery milestones, follow-up appointments, and in-app reminders. A patient may explicitly request treating-team review. JPEG, PNG, or WebP recovery photos are limited to 5 MB and checked against their image signatures. Check-in alerts are evaluated by deterministic rules only; they do not diagnose, prescribe, or recommend treatment. Emergency-services guidance remains visible in the Care Loop.

The treating-surgeon acknowledgement endpoint requires `Authorization: Bearer <SURGEON_REVIEW_API_TOKEN>`, an active `CARE_LOOP_ALERTS` consent grant, a check-in ID, and an actual clinician-authored note. The patient-facing workspace cannot impersonate the treating team. Configure `SURGEON_REVIEWER_ID` and `SURGEON_REVIEW_API_TOKEN` on the server before acknowledgements are available. Reminders are shown in the app only; push and email delivery are not configured.

The Supabase schema includes recovery fields and photo metadata, but the current demo route stores check-ins and photo bytes in process memory; it does not persist them to Supabase or object storage. Do not upload real patient records or photos until authenticated patient identity, durable encrypted storage, and production access controls are implemented.

No payment or hospital integration credentials are preconfigured. Hospital treatment payment is explicitly disabled by default. Even with Razorpay and Route credentials, do not set `HOSPITAL_TREATMENT_PAYMENTS_ENABLED=true` until authenticated patient sessions, durable transactional payment records, settlement reconciliation, and Razorpay's payer-payee requirements are production-ready. Treatment payment status is not marked paid until Route reports the transfer settled. The consultation endpoints provide an authenticated provider polling contract, but there is no external hospital messaging/calendar delivery adapter configured by default. This demo has no patient login or durable quote, payment, document-consent, calendar, or message persistence; its runtime state is held in memory and resets when the server restarts. The Supabase schema documents the corresponding tables and RLS policies, but the current demo routes still use the in-memory store. Do not use this demo with real patient data or live payments before adding authenticated patient sessions, durable transactional persistence, webhook/reconciliation operations, and production access controls.

The Case Passport currently accepts typed patient details and pasted report notes; attaching report files is not available. Quote requests are saved in the local demo store and reach a hospital only when its authenticated provider connection is configured and polling for requests. Until then, the interface shows no hospital-confirmed price or treatment availability.

Lumi is a deterministic platform guide, not a generative AI medical chatbot. It uses the curated hospital directory and published workflow rules, sends no chat or clinical data to an LLM, and redirects diagnosis, medication, and symptom questions to a qualified doctor. This follows the project's restriction of generative AI to structured record extraction only.
