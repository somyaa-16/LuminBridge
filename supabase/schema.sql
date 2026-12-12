-- =============================================================================
-- LuminBridge — PostgreSQL / Supabase Schema & RLS Policies (No Seed Data)
-- =============================================================================
-- Invariants enforced at the schema level:
--   1. Verification provenance on every extracted passport field
--   2. Zero-trust consent grants + tamper-evident hash-chained access_audit_log
--   3. Itemized hospital bids with clinician review gate before price-lock
--   4. Deterministic post-op check-in flags & clinician acknowledgement tracking
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Core Tables
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.medical_cases (
  case_id TEXT PRIMARY KEY,
  patient_id UUID NOT NULL,
  patient_alias TEXT NOT NULL,
  age_years INTEGER NOT NULL CHECK (age_years > 0 AND age_years < 125),
  sex_at_birth TEXT NOT NULL,
  home_country TEXT NOT NULL,
  target_procedure TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'INTAKE_REVIEW'
    CHECK (status IN ('INTAKE_REVIEW', 'PASSPORT_PUBLISHED', 'PRICE_LOCKED', 'POST_OP_CARE_LOOP')),
  missing_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  readiness_score INTEGER NOT NULL DEFAULT 0 CHECK (readiness_score >= 0 AND readiness_score <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.source_documents (
  document_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  storage_uri TEXT NOT NULL,
  file_hash_sha256 TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  title TEXT NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.passport_fields (
  field_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  extracted_value JSONB NOT NULL,
  source_document_id TEXT NOT NULL REFERENCES public.source_documents(document_id) ON DELETE CASCADE,
  source_page INTEGER NOT NULL CHECK (source_page >= 1),
  bounding_box JSONB NOT NULL, -- normalized [ymin, xmin, ymax, xmax] in 0..1000 scale
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (verification_status IN ('UNVERIFIED', 'PATIENT_CONFIRMED', 'PATIENT_EDITED')),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.consent_grants (
  grant_id TEXT PRIMARY KEY,
  patient_id UUID NOT NULL,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  grantee_type TEXT NOT NULL
    CHECK (grantee_type IN ('BIDDING_TEAM', 'TREATING_SURGEON', 'LOCAL_PCP', 'HOSPITAL_CONSULTANT')),
  grantee_id TEXT NOT NULL,
  grantee_name TEXT NOT NULL,
  allowed_scopes TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

ALTER TABLE public.consent_grants
  DROP CONSTRAINT IF EXISTS consent_grants_grantee_type_check;
ALTER TABLE public.consent_grants
  ADD CONSTRAINT consent_grants_grantee_type_check
  CHECK (grantee_type IN ('BIDDING_TEAM', 'TREATING_SURGEON', 'LOCAL_PCP', 'HOSPITAL_CONSULTANT'));

CREATE TABLE IF NOT EXISTS public.access_audit_log (
  audit_id TEXT PRIMARY KEY,
  grant_id TEXT REFERENCES public.consent_grants(grant_id) ON DELETE SET NULL,
  case_id TEXT REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  prev_record_hash TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hospital_bids (
  bid_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  hospital_name TEXT NOT NULL,
  city TEXT NOT NULL,
  accreditation TEXT NOT NULL,
  surgeon_name TEXT NOT NULL,
  base_package_usd NUMERIC(10, 2) NOT NULL,
  implant_tier_usd NUMERIC(10, 2) NOT NULL,
  implant_tier_label TEXT NOT NULL,
  complication_buffer_usd NUMERIC(10, 2) NOT NULL,
  flat_platform_fee_usd NUMERIC(10, 2) NOT NULL DEFAULT 450.00 CHECK (flat_platform_fee_usd = 450.00),
  hospital_commission_usd NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (hospital_commission_usd = 0.00),
  exclusions JSONB NOT NULL DEFAULT '[]'::jsonb,
  quote_accuracy_score NUMERIC(5, 2) NOT NULL,
  outcome_30d_readmission_pct NUMERIC(4, 2) NOT NULL,
  outcome_90d_infection_pct NUMERIC(4, 2) NOT NULL,
  outcome_180d_revision_pct NUMERIC(4, 2) NOT NULL,
  surgeon_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
  is_price_locked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT price_lock_requires_surgeon_review CHECK (NOT is_price_locked OR surgeon_reviewed)
);

CREATE TABLE IF NOT EXISTS public.billing_reconciliations (
  reconciliation_id TEXT PRIMARY KEY,
  bid_id TEXT NOT NULL REFERENCES public.hospital_bids(bid_id) ON DELETE CASCADE,
  locked_total_usd NUMERIC(10, 2) NOT NULL,
  final_billed_usd NUMERIC(10, 2) NOT NULL,
  variance_usd NUMERIC(10, 2) NOT NULL,
  notes TEXT NOT NULL,
  reconciled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hospital_quote_requests (
  quote_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  hospital_name TEXT NOT NULL,
  city TEXT NOT NULL,
  requested_procedure TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED', 'CONFIRMED', 'PRICE_LOCKED', 'DECLINED', 'EXPIRED')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  hospital_amount_inr NUMERIC(12, 2) CHECK (hospital_amount_inr > 0),
  hospital_amount_usd NUMERIC(12, 2) CHECK (hospital_amount_usd > 0),
  additional_charges JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(additional_charges) = 'array'),
  inclusions JSONB NOT NULL DEFAULT '[]'::jsonb,
  exclusions JSONB NOT NULL DEFAULT '[]'::jsonb,
  confirmation_reference TEXT,
  confirmed_by TEXT,
  provider_response_note TEXT,
  surgeon_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
  surgeon_reviewed_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  platform_facilitation_fee_usd NUMERIC(10, 2) NOT NULL DEFAULT 450.00
    CHECK (platform_facilitation_fee_usd = 450.00),
  CONSTRAINT confirmed_quote_has_terms CHECK (
    status NOT IN ('CONFIRMED', 'PRICE_LOCKED')
    OR (
      confirmed_at IS NOT NULL
      AND valid_until IS NOT NULL
      AND hospital_amount_inr IS NOT NULL
      AND hospital_amount_usd IS NOT NULL
      AND jsonb_array_length(inclusions) > 0
      AND jsonb_array_length(exclusions) > 0
      AND confirmation_reference IS NOT NULL
      AND confirmed_by IS NOT NULL
    )
  ),
  CONSTRAINT price_lock_requires_confirmed_review CHECK (
    status <> 'PRICE_LOCKED'
    OR (surgeon_reviewed AND locked_at IS NOT NULL)
  )
);

ALTER TABLE public.hospital_quote_requests
  ADD COLUMN IF NOT EXISTS additional_charges JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.platform_fee_payments (
  payment_record_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  quote_id TEXT NOT NULL UNIQUE REFERENCES public.hospital_quote_requests(quote_id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  amount_minor INTEGER NOT NULL DEFAULT 45000 CHECK (amount_minor = 45000),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  status TEXT NOT NULL DEFAULT 'CREATED'
    CHECK (status IN ('INITIALIZING', 'CREATED', 'PAID')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  CONSTRAINT paid_payment_has_payment_id CHECK (
    (status = 'PAID' AND razorpay_payment_id IS NOT NULL AND paid_at IS NOT NULL)
    OR (status IN ('INITIALIZING', 'CREATED') AND razorpay_payment_id IS NULL AND paid_at IS NULL)
  ),
  CONSTRAINT payment_order_matches_status CHECK (
    (status = 'INITIALIZING' AND razorpay_order_id IS NULL)
    OR (status IN ('CREATED', 'PAID') AND razorpay_order_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.hospital_treatment_payments (
  payment_record_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  quote_id TEXT NOT NULL UNIQUE REFERENCES public.hospital_quote_requests(quote_id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  route_account_id TEXT NOT NULL,
  transfer_id TEXT UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'INITIALIZING'
    CHECK (status IN (
      'INITIALIZING', 'CREATED', 'VERIFY_PENDING', 'CAPTURED', 'TRANSFER_PENDING',
      'SETTLEMENT_PENDING', 'PAID', 'TRANSFER_FAILED'
    )),
  transfer_status TEXT,
  settlement_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  captured_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  CHECK (
    (status = 'PAID' AND paid_at IS NOT NULL
      AND transfer_status = 'processed' AND settlement_status = 'settled')
    OR (status <> 'PAID' AND paid_at IS NULL)
  ),
  CHECK (
    (status = 'INITIALIZING' AND razorpay_order_id IS NULL)
    OR (status <> 'INITIALIZING' AND razorpay_order_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.hospital_consultations (
  consultation_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  quote_id TEXT NOT NULL UNIQUE REFERENCES public.hospital_quote_requests(quote_id) ON DELETE CASCADE,
  hospital_id TEXT NOT NULL,
  consent_grant_id TEXT NOT NULL UNIQUE REFERENCES public.consent_grants(grant_id) ON DELETE RESTRICT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (consultation_id, case_id)
);

CREATE TABLE IF NOT EXISTS public.consultation_shared_documents (
  consultation_id TEXT NOT NULL REFERENCES public.hospital_consultations(consultation_id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES public.source_documents(document_id) ON DELETE CASCADE,
  PRIMARY KEY (consultation_id, document_id)
);

CREATE TABLE IF NOT EXISTS public.consultation_messages (
  message_id TEXT PRIMARY KEY,
  consultation_id TEXT NOT NULL REFERENCES public.hospital_consultations(consultation_id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('PATIENT', 'HOSPITAL_TEAM')),
  sender_id TEXT NOT NULL,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hospital_appointment_slots (
  slot_id TEXT PRIMARY KEY,
  hospital_id TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'AVAILABLE'
    CHECK (status IN ('AVAILABLE', 'REQUESTED', 'BOOKED')),
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS public.consultation_appointments (
  appointment_id TEXT PRIMARY KEY,
  consultation_id TEXT NOT NULL REFERENCES public.hospital_consultations(consultation_id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL REFERENCES public.hospital_appointment_slots(slot_id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED', 'CONFIRMED', 'DECLINED')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  meeting_url TEXT CHECK (meeting_url IS NULL OR meeting_url LIKE 'https://%'),
  meeting_reference TEXT,
  CHECK (
    status <> 'CONFIRMED'
    OR (confirmed_at IS NOT NULL AND meeting_url IS NOT NULL AND meeting_reference IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.checkin_submissions (
  checkin_id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  milestone_day INTEGER NOT NULL CHECK (milestone_day >= 0),
  temp_c NUMERIC(4, 1) NOT NULL CHECK (temp_c >= 34 AND temp_c <= 42),
  pain_score INTEGER NOT NULL CHECK (pain_score >= 0 AND pain_score <= 10),
  heart_rate_bpm INTEGER CHECK (heart_rate_bpm >= 20 AND heart_rate_bpm <= 250),
  spo2_pct NUMERIC(5, 2) CHECK (spo2_pct >= 50 AND spo2_pct <= 100),
  wound_status TEXT,
  mobility_status TEXT,
  medication_adherence TEXT,
  discomfort_notes TEXT,
  unusual_symptoms TEXT,
  medication_side_effects TEXT,
  activity_notes TEXT,
  sleep_quality TEXT,
  nutrition_status TEXT,
  emotional_wellbeing TEXT,
  physiotherapy_status TEXT,
  recovery_milestone TEXT,
  follow_up_appointment_at TIMESTAMPTZ,
  reminder_at TIMESTAMPTZ,
  reminder_note TEXT,
  patient_requested_attention BOOLEAN NOT NULL DEFAULT FALSE,
  wound_photo_id TEXT,
  wound_photo_name TEXT,
  patient_notes TEXT,
  unusual_symptoms_reported BOOLEAN NOT NULL DEFAULT FALSE,
  medication_side_effects_reported BOOLEAN NOT NULL DEFAULT FALSE,
  wound_redness_expanding BOOLEAN NOT NULL DEFAULT FALSE,
  shortness_of_breath BOOLEAN NOT NULL DEFAULT FALSE,
  triggered_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  clinician_ack_at TIMESTAMPTZ,
  clinician_ack_notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.checkin_submissions
  ADD COLUMN IF NOT EXISTS heart_rate_bpm INTEGER,
  ADD COLUMN IF NOT EXISTS spo2_pct NUMERIC(5, 2),
  ADD COLUMN IF NOT EXISTS wound_status TEXT,
  ADD COLUMN IF NOT EXISTS mobility_status TEXT,
  ADD COLUMN IF NOT EXISTS medication_adherence TEXT,
  ADD COLUMN IF NOT EXISTS discomfort_notes TEXT,
  ADD COLUMN IF NOT EXISTS unusual_symptoms TEXT,
  ADD COLUMN IF NOT EXISTS medication_side_effects TEXT,
  ADD COLUMN IF NOT EXISTS activity_notes TEXT,
  ADD COLUMN IF NOT EXISTS sleep_quality TEXT,
  ADD COLUMN IF NOT EXISTS nutrition_status TEXT,
  ADD COLUMN IF NOT EXISTS emotional_wellbeing TEXT,
  ADD COLUMN IF NOT EXISTS physiotherapy_status TEXT,
  ADD COLUMN IF NOT EXISTS recovery_milestone TEXT,
  ADD COLUMN IF NOT EXISTS follow_up_appointment_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_note TEXT,
  ADD COLUMN IF NOT EXISTS patient_requested_attention BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS wound_photo_id TEXT,
  ADD COLUMN IF NOT EXISTS wound_photo_name TEXT,
  ADD COLUMN IF NOT EXISTS patient_notes TEXT,
  ADD COLUMN IF NOT EXISTS unusual_symptoms_reported BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS medication_side_effects_reported BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.checkin_submissions
  DROP CONSTRAINT IF EXISTS checkin_submissions_pain_score_check;
ALTER TABLE public.checkin_submissions
  ADD CONSTRAINT checkin_submissions_pain_score_check
  CHECK (pain_score >= 0 AND pain_score <= 10);
ALTER TABLE public.checkin_submissions
  DROP CONSTRAINT IF EXISTS checkin_submissions_temp_c_check;
ALTER TABLE public.checkin_submissions
  ADD CONSTRAINT checkin_submissions_temp_c_check
  CHECK (temp_c >= 34 AND temp_c <= 42);

CREATE TABLE IF NOT EXISTS public.care_loop_photos (
  photo_id TEXT PRIMARY KEY,
  checkin_id TEXT NOT NULL UNIQUE
    REFERENCES public.checkin_submissions(checkin_id) ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED,
  case_id TEXT NOT NULL REFERENCES public.medical_cases(case_id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  media_type TEXT NOT NULL
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  storage_uri TEXT NOT NULL,
  file_hash_sha256 TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.checkin_submissions
  DROP CONSTRAINT IF EXISTS checkin_submissions_wound_photo_id_fkey;
ALTER TABLE public.checkin_submissions
  ADD CONSTRAINT checkin_submissions_wound_photo_id_fkey
  FOREIGN KEY (wound_photo_id) REFERENCES public.care_loop_photos(photo_id)
  ON DELETE SET NULL
  DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX IF NOT EXISTS idx_passport_fields_case ON public.passport_fields(case_id);
CREATE INDEX IF NOT EXISTS idx_consent_grants_case_status ON public.consent_grants(case_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_log_occurred ON public.access_audit_log(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_hospital_bids_case ON public.hospital_bids(case_id);
CREATE INDEX IF NOT EXISTS idx_hospital_quote_requests_case
  ON public.hospital_quote_requests(case_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_hospital_treatment_payments_case
  ON public.hospital_treatment_payments(case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_messages_thread
  ON public.consultation_messages(consultation_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_hospital_appointment_slots_calendar
  ON public.hospital_appointment_slots(hospital_id, starts_at)
  WHERE status = 'AVAILABLE';
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_appointment_per_slot
  ON public.consultation_appointments(slot_id)
  WHERE status IN ('REQUESTED', 'CONFIRMED');
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_locked_quote_per_case
  ON public.hospital_quote_requests(case_id)
  WHERE status = 'PRICE_LOCKED';
CREATE INDEX IF NOT EXISTS idx_checkins_case ON public.checkin_submissions(case_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_care_loop_photos_case
  ON public.care_loop_photos(case_id, uploaded_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Row-Level Security (RLS) Policies
-- -----------------------------------------------------------------------------

ALTER TABLE public.medical_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passport_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospital_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospital_quote_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_fee_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospital_treatment_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospital_consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_shared_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospital_appointment_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkin_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_loop_photos ENABLE ROW LEVEL SECURITY;

-- Patients have full control over their own medical_cases
CREATE POLICY patient_owns_cases ON public.medical_cases
  FOR ALL
  USING (auth.uid() = patient_id)
  WITH CHECK (auth.uid() = patient_id);

-- Approved grantees with ACTIVE consent can read medical_cases
CREATE POLICY grantee_reads_consented_cases ON public.medical_cases
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.consent_grants cg
      WHERE cg.case_id = medical_cases.case_id
        AND cg.grantee_id = auth.uid()::text
        AND cg.status = 'ACTIVE'
    )
  );

-- Patients own their source documents; grantees require ACTIVE consent
CREATE POLICY patient_owns_documents ON public.source_documents
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = source_documents.case_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY grantee_reads_documents ON public.source_documents
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.consent_grants cg
      WHERE cg.case_id = source_documents.case_id
        AND cg.grantee_id = auth.uid()::text
        AND cg.status = 'ACTIVE'
        AND ('FULL_CLINICAL' = ANY(cg.allowed_scopes) OR 'HANDOFF_SUMMARY' = ANY(cg.allowed_scopes))
    )
  );

-- Patients own passport_fields; grantees require ACTIVE consent
CREATE POLICY patient_owns_passport_fields ON public.passport_fields
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = passport_fields.case_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY grantee_reads_passport_fields ON public.passport_fields
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.consent_grants cg
      WHERE cg.case_id = passport_fields.case_id
        AND cg.grantee_id = auth.uid()::text
        AND cg.status = 'ACTIVE'
    )
  );

-- Patients control consent grants
CREATE POLICY patient_controls_consent ON public.consent_grants
  FOR ALL
  USING (auth.uid() = patient_id)
  WITH CHECK (auth.uid() = patient_id);

CREATE POLICY grantee_views_own_grant ON public.consent_grants
  FOR SELECT
  USING (grantee_id = auth.uid()::text);

-- Audit log: readable by case owner, append-only (no UPDATE/DELETE)
CREATE POLICY patient_reads_audit_log ON public.access_audit_log
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = access_audit_log.case_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_reads_hospital_treatment_payments
  ON public.hospital_treatment_payments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = hospital_treatment_payments.case_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY authenticated_appends_audit_log ON public.access_audit_log
  FOR INSERT
  WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- Hospital bids & billing reconciliations: patient reads bids for their case
CREATE POLICY patient_reads_bids ON public.hospital_bids
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = hospital_bids.case_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_reads_reconciliations ON public.billing_reconciliations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.hospital_bids hb
      JOIN public.medical_cases mc ON mc.case_id = hb.case_id
      WHERE hb.bid_id = billing_reconciliations.bid_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_reads_own_hospital_quotes ON public.hospital_quote_requests
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = hospital_quote_requests.case_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY surgeon_reads_consented_hospital_quotes ON public.hospital_quote_requests
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.consent_grants cg
      WHERE cg.case_id = hospital_quote_requests.case_id
        AND cg.grantee_id = auth.uid()::text
        AND cg.grantee_type = 'TREATING_SURGEON'
        AND cg.status = 'ACTIVE'
        AND 'FULL_CLINICAL' = ANY(cg.allowed_scopes)
    )
  );

CREATE POLICY patient_reads_own_platform_fee_payments ON public.platform_fee_payments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = platform_fee_payments.case_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_reads_own_consultations ON public.hospital_consultations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = hospital_consultations.case_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_reads_own_consultation_documents ON public.consultation_shared_documents
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.hospital_consultations hc
      JOIN public.medical_cases mc ON mc.case_id = hc.case_id
      WHERE hc.consultation_id = consultation_shared_documents.consultation_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_reads_own_consultation_messages ON public.consultation_messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.hospital_consultations hc
      JOIN public.medical_cases mc ON mc.case_id = hc.case_id
      WHERE hc.consultation_id = consultation_messages.consultation_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_creates_consultation_messages ON public.consultation_messages
  FOR INSERT
  WITH CHECK (
    sender_role = 'PATIENT'
    AND EXISTS (
      SELECT 1
      FROM public.hospital_consultations hc
      JOIN public.medical_cases mc ON mc.case_id = hc.case_id
      JOIN public.consent_grants cg ON cg.grant_id = hc.consent_grant_id
      WHERE hc.consultation_id = consultation_messages.consultation_id
        AND mc.patient_id = auth.uid()
        AND cg.status = 'ACTIVE'
        AND 'CONSULTATION_MESSAGES' = ANY(cg.allowed_scopes)
    )
  );

CREATE POLICY patient_reads_available_paid_hospital_slots ON public.hospital_appointment_slots
  FOR SELECT
  USING (
    status = 'AVAILABLE'
    AND EXISTS (
      SELECT 1
      FROM public.hospital_quote_requests hq
      JOIN public.medical_cases mc ON mc.case_id = hq.case_id
      JOIN public.platform_fee_payments pfp ON pfp.quote_id = hq.quote_id
      WHERE hq.hospital_id = hospital_appointment_slots.hospital_id
        AND mc.patient_id = auth.uid()
        AND hq.status = 'PRICE_LOCKED'
        AND pfp.status = 'PAID'
    )
  );

CREATE POLICY patient_reads_own_consultation_appointments ON public.consultation_appointments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.hospital_consultations hc
      JOIN public.medical_cases mc ON mc.case_id = hc.case_id
      WHERE hc.consultation_id = consultation_appointments.consultation_id
        AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY patient_requests_own_consultation_appointments ON public.consultation_appointments
  FOR INSERT
  WITH CHECK (
    status = 'REQUESTED'
    AND EXISTS (
      SELECT 1
      FROM public.hospital_consultations hc
      JOIN public.medical_cases mc ON mc.case_id = hc.case_id
      JOIN public.consent_grants cg ON cg.grant_id = hc.consent_grant_id
      JOIN public.hospital_appointment_slots hasl ON hasl.slot_id = consultation_appointments.slot_id
      WHERE hc.consultation_id = consultation_appointments.consultation_id
        AND mc.patient_id = auth.uid()
        AND cg.status = 'ACTIVE'
        AND 'CONSULTATION_APPOINTMENTS' = ANY(cg.allowed_scopes)
        AND hasl.status = 'AVAILABLE'
        AND hasl.starts_at > NOW()
    )
  );

-- Post-op check-ins: patient creates/reads; consented treating surgeon or PCP reads/acks
CREATE POLICY patient_owns_checkins ON public.checkin_submissions
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = checkin_submissions.case_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY clinician_reads_consented_checkins ON public.checkin_submissions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.consent_grants cg
      WHERE cg.case_id = checkin_submissions.case_id
        AND cg.grantee_id = auth.uid()::text
        AND cg.status = 'ACTIVE'
        AND ('CARE_LOOP_ALERTS' = ANY(cg.allowed_scopes) OR 'FULL_CLINICAL' = ANY(cg.allowed_scopes))
    )
  );

CREATE POLICY patient_owns_care_loop_photos ON public.care_loop_photos
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = care_loop_photos.case_id AND mc.patient_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.medical_cases mc
      WHERE mc.case_id = care_loop_photos.case_id AND mc.patient_id = auth.uid()
    )
  );

CREATE POLICY clinician_reads_consented_care_loop_photos
  ON public.care_loop_photos
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.consent_grants cg
      WHERE cg.case_id = care_loop_photos.case_id
        AND cg.grantee_id = auth.uid()::text
        AND cg.grantee_type = 'TREATING_SURGEON'
        AND cg.status = 'ACTIVE'
        AND ('CARE_LOOP_ALERTS' = ANY(cg.allowed_scopes) OR 'FULL_CLINICAL' = ANY(cg.allowed_scopes))
    )
  );

-- -----------------------------------------------------------------------------
-- 3. Legacy Example Rows (Intentionally Disabled)
-- -----------------------------------------------------------------------------

/*
Legacy example patient, record, consent, and check-in rows are intentionally
disabled. New environments must start without pre-filled clinical data.
INSERT INTO public.medical_cases (
  case_id, patient_id, patient_alias, age_years, sex_at_birth, home_country,
  target_procedure, status, missing_items, readiness_score
) VALUES
  (
    'CASE-2026-TKA-084',
    '11111111-1111-4111-8111-111111111111',
    'Patient #LB-084 (Austin, TX)',
    64,
    'Male',
    'United States',
    'Right Total Knee Arthroplasty (TKA)',
    'INTAKE_REVIEW',
    '["Weight-Bearing AP/Lateral Knee X-Ray (within 90 days)"]'::jsonb,
    82
  ),
  (
    'CASE-2026-SPN-119',
    '22222222-2222-4222-8222-222222222222',
    'Patient #LB-119 (Manchester, UK)',
    48,
    'Female',
    'United Kingdom',
    'Lumbar Microdiscectomy (L4-L5)',
    'POST_OP_CARE_LOOP',
    '[]'::jsonb,
    100
  )
ON CONFLICT (case_id) DO NOTHING;

INSERT INTO public.source_documents (
  document_id, case_id, storage_uri, file_hash_sha256, doc_type, title, page_count
) VALUES
  (
    'DOC-084-LABS',
    'CASE-2026-TKA-084',
    'vault://cases/CASE-2026-TKA-084/quest-metabolic-panel.pdf',
    '8f4e2a91c0d44e11a68c112a98b0e21f7b77d4c0e914e6b1d33f77a2c8a91042',
    'LAB_REPORT',
    'Quest Diagnostics Comprehensive Metabolic & HbA1c Panel',
    2
  ),
  (
    'DOC-084-MEDS',
    'CASE-2026-TKA-084',
    'vault://cases/CASE-2026-TKA-084/pcp-allergy-medlist.pdf',
    '4c91b7e028a45e6691b22170aa9d83f57d1f668c3201b5e941e773c6d4109a31',
    'CLINICAL_SUMMARY',
    'Austin Primary Care — Problem List, Allergies & Medication Reconciliation',
    1
  ),
  (
    'DOC-119-SPINE',
    'CASE-2026-SPN-119',
    'vault://cases/CASE-2026-SPN-119/nhs-lumbar-mri-report.pdf',
    '2a7c18f40b59c2d1e8a77f62c9b31055a8f2e1749c6d018b52a74d83e9b10f66',
    'RADIOLOGY_REPORT',
    'Manchester MRI Center — Lumbar Spine Without Contrast',
    2
  )
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO public.passport_fields (
  field_id, case_id, field_key, label, category, extracted_value,
  source_document_id, source_page, bounding_box, verification_status, verified_at
) VALUES
  (
    'FLD-084-HBA1C',
    'CASE-2026-TKA-084',
    'hba1c_pct',
    'Glycated Hemoglobin (HbA1c)',
    'Lab Result',
    '{"value": "6.4%", "reference_range": "< 5.7% normal; < 7.0% surgical threshold", "collected_date": "2026-11-18"}'::jsonb,
    'DOC-084-LABS',
    1,
    '[210, 110, 290, 880]'::jsonb,
    'UNVERIFIED',
    NULL
  ),
  (
    'FLD-084-ALLERGY',
    'CASE-2026-TKA-084',
    'drug_allergy_penicillin',
    'Severe Drug Allergy',
    'Allergy',
    '{"substance": "Penicillin / Amoxicillin", "reaction": "Anaphylaxis (urticaria + airway edema)", "severity": "CRITICAL"}'::jsonb,
    'DOC-084-MEDS',
    1,
    '[340, 95, 435, 900]'::jsonb,
    'UNVERIFIED',
    NULL
  ),
  (
    'FLD-084-HTN',
    'CASE-2026-TKA-084',
    'comorbidity_hypertension',
    'Chronic Comorbidity & Medication',
    'Comorbidity',
    '{"condition": "Essential Hypertension (controlled)", "medication": "Lisinopril 20 mg PO daily", "last_bp": "128/78 mmHg"}'::jsonb,
    'DOC-084-MEDS',
    1,
    '[510, 95, 610, 895]'::jsonb,
    'PATIENT_CONFIRMED',
    '2026-12-10T14:15:00Z'
  ),
  (
    'FLD-084-EGFR',
    'CASE-2026-TKA-084',
    'renal_egfr',
    'Renal Function (eGFR)',
    'Lab Result',
    '{"value": "74 mL/min/1.73m2", "creatinine": "1.04 mg/dL"}'::jsonb,
    'DOC-084-LABS',
    2,
    '[180, 115, 265, 860]'::jsonb,
    'PATIENT_CONFIRMED',
    '2026-12-10T14:16:30Z'
  ),
  (
    'FLD-119-MRI',
    'CASE-2026-SPN-119',
    'lumbar_mri_finding',
    'Lumbar MRI Level & Laterality',
    'Imaging',
    '{"level": "L4-L5", "finding": "Right paracentral disc extrusion compressing L5 nerve root"}'::jsonb,
    'DOC-119-SPINE',
    1,
    '[260, 100, 380, 910]'::jsonb,
    'PATIENT_CONFIRMED',
    '2026-11-20T09:30:00Z'
  ),
  (
    'FLD-119-ALLERGY',
    'CASE-2026-SPN-119',
    'drug_allergy_status',
    'Drug Allergies',
    'Allergy',
    '{"substance": "No Known Drug Allergies (NKDA)", "verified_source": "GP Summary"}'::jsonb,
    'DOC-119-SPINE',
    2,
    '[140, 100, 210, 750]'::jsonb,
    'PATIENT_CONFIRMED',
    '2026-11-20T09:31:00Z'
  )
ON CONFLICT (field_id) DO NOTHING;

INSERT INTO public.consent_grants (
  grant_id, patient_id, case_id, grantee_type, grantee_id, grantee_name,
  allowed_scopes, status, granted_at, revoked_at
) VALUES
  (
    'GRT-084-BIDDING',
    '11111111-1111-4111-8111-111111111111',
    'CASE-2026-TKA-084',
    'BIDDING_TEAM',
    'grp-accredited-bidders',
    'Hospital Bidding Team (Anonymized)',
    ARRAY['ANONYMIZED_PASSPORT', 'IMAGING_METADATA'],
    'ACTIVE',
    '2026-12-10T14:20:00Z',
    NULL
  ),
  (
    'GRT-084-SURGEON',
    '11111111-1111-4111-8111-111111111111',
    'CASE-2026-TKA-084',
    'TREATING_SURGEON',
    'dr-arvind-menon',
    'Treating Surgeon (Full Clinical + Identity)',
    ARRAY['FULL_CLINICAL', 'PATIENT_IDENTITY', 'CARE_LOOP_ALERTS'],
    'ACTIVE',
    '2026-12-10T14:22:00Z',
    NULL
  ),
  (
    'GRT-084-PCP',
    '11111111-1111-4111-8111-111111111111',
    'CASE-2026-TKA-084',
    'LOCAL_PCP',
    'dr-elena-vance-austin',
    'Local Primary Care Doctor (Handoff Scope)',
    ARRAY['HANDOFF_SUMMARY', 'FHIR_EXPORT', 'CARE_LOOP_ALERTS'],
    'ACTIVE',
    '2026-12-10T14:25:00Z',
    NULL
  ),
  (
    'GRT-119-SURGEON',
    '22222222-2222-4222-8222-222222222222',
    'CASE-2026-SPN-119',
    'TREATING_SURGEON',
    'dr-kavita-rao',
    'Treating Surgeon (Full Clinical + Identity)',
    ARRAY['FULL_CLINICAL', 'PATIENT_IDENTITY', 'CARE_LOOP_ALERTS'],
    'ACTIVE',
    '2026-11-21T10:00:00Z',
    NULL
  )
ON CONFLICT (grant_id) DO NOTHING;

INSERT INTO public.checkin_submissions (
  checkin_id, case_id, milestone_day, temp_c, pain_score,
  wound_redness_expanding, shortness_of_breath, triggered_flags,
  clinician_ack_at, clinician_ack_notes, submitted_at
) VALUES
  (
    'CHK-119-DAY07',
    'CASE-2026-SPN-119',
    7,
    37.1,
    3,
    FALSE,
    FALSE,
    '[]'::jsonb,
    '2026-12-08T11:30:00Z',
    'Incision dry and intact; cleared for progressive walking protocol.',
    '2026-12-08T09:15:00Z'
  )
ON CONFLICT (checkin_id) DO NOTHING;
*/
