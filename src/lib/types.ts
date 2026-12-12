export type CaseStatus =
  | "INTAKE_REVIEW"
  | "PASSPORT_PUBLISHED"
  | "PRICE_LOCKED"
  | "POST_OP_CARE_LOOP";

export type VerificationStatus =
  | "UNVERIFIED"
  | "PATIENT_CONFIRMED"
  | "PATIENT_EDITED";

export type ConsentGranteeType =
  | "BIDDING_TEAM"
  | "TREATING_SURGEON"
  | "LOCAL_PCP"
  | "HOSPITAL_CONSULTANT";

export type ConsentStatus = "ACTIVE" | "REVOKED" | "EXPIRED";

export type BoundingBox = [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000

export interface MedicalCase {
  case_id: string;
  patient_id: string;
  patient_alias: string;
  age_years: number;
  sex_at_birth: string;
  home_country: string;
  target_procedure: string;
  us_baseline_usd: number | null;
  status: CaseStatus;
  missing_items: string[];
  readiness_score: number;
  updated_at: string;
}

export interface DocumentLine {
  text: string;
  box_2d: BoundingBox;
  highlight_key?: string;
}

export interface DocumentPage {
  page: number;
  header: string;
  lines: DocumentLine[];
}

export interface SourceDocument {
  document_id: string;
  case_id: string;
  storage_uri: string;
  file_hash_sha256: string;
  doc_type: string;
  title: string;
  page_count: number;
  uploaded_at: string;
  pages: DocumentPage[];
}

export interface PassportField {
  field_id: string;
  case_id: string;
  field_key: string;
  label: string;
  category: string;
  extracted_value: Record<string, string>;
  source_document_id: string;
  source_page: number;
  bounding_box: BoundingBox;
  verification_status: VerificationStatus;
  verified_at: string | null;
}

export interface ConsentGrant {
  grant_id: string;
  patient_id: string;
  case_id: string;
  grantee_type: ConsentGranteeType;
  grantee_id: string;
  grantee_name: string;
  allowed_scopes: string[];
  status: ConsentStatus;
  granted_at: string;
  revoked_at: string | null;
}

export interface AuditLogEntry {
  audit_id: string;
  grant_id: string | null;
  case_id: string;
  actor_id: string;
  actor_role: string;
  action: string;
  resource_id: string;
  prev_record_hash: string;
  record_hash: string;
  occurred_at: string;
}

export interface QuoteAuditSample {
  procedure: string;
  quoted_usd: number;
  final_billed_usd: number;
  variance_usd: number;
  discharged_date: string;
}

export interface HospitalBid {
  bid_id: string;
  case_id: string;
  hospital_name: string;
  city: string;
  accreditation: string;
  surgeon_name: string;
  surgeon_specialty: string;
  base_package_usd: number;
  implant_tier_usd: number;
  implant_tier_label: string;
  complication_buffer_usd: number;
  flat_platform_fee_usd: number;
  hospital_commission_usd: number;
  exclusions: string[];
  quote_accuracy_score: number;
  outcome_30d_readmission_pct: number;
  outcome_90d_infection_pct: number;
  outcome_180d_revision_pct: number;
  surgeon_reviewed: boolean;
  is_price_locked: boolean;
  platform_fee_paid: boolean;
  audit_samples: QuoteAuditSample[];
}

export type HospitalQuoteStatus =
  | "REQUESTED"
  | "CONFIRMED"
  | "PRICE_LOCKED"
  | "DECLINED"
  | "EXPIRED";

export interface HospitalQuoteRequest {
  quote_id: string;
  case_id: string;
  hospital_id: string;
  hospital_name: string;
  city: string;
  requested_procedure: string;
  status: HospitalQuoteStatus;
  requested_at: string;
  confirmed_at: string | null;
  valid_until: string | null;
  hospital_amount_inr: number | null;
  hospital_amount_usd: number | null;
  additional_charges: HospitalQuoteAdditionalCharge[];
  inclusions: string[];
  exclusions: string[];
  confirmation_reference: string | null;
  confirmed_by: string | null;
  provider_response_note: string | null;
  surgeon_reviewed: boolean;
  surgeon_reviewed_at: string | null;
  locked_at: string | null;
  platform_facilitation_fee_usd: 450;
}

export interface HospitalQuoteAdditionalCharge {
  label: string;
  amount_inr: number;
  amount_usd: number;
}

export interface PlatformFeePayment {
  payment_record_id: string;
  case_id: string;
  quote_id: string;
  hospital_id: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  amount_minor: 45000;
  currency: "USD";
  status: "INITIALIZING" | "CREATED" | "PAID";
  created_at: string;
  paid_at: string | null;
}

export interface HospitalTreatmentPayment {
  payment_record_id: string;
  case_id: string;
  quote_id: string;
  hospital_id: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  route_account_id: string;
  transfer_id: string | null;
  amount_minor: number;
  currency: "INR";
  status:
    | "INITIALIZING"
    | "CREATED"
    | "VERIFY_PENDING"
    | "CAPTURED"
    | "TRANSFER_PENDING"
    | "SETTLEMENT_PENDING"
    | "PAID"
    | "TRANSFER_FAILED";
  transfer_status: string | null;
  settlement_status: string | null;
  created_at: string;
  captured_at: string | null;
  paid_at: string | null;
}

export interface ConsultationAppointmentSlot {
  slot_id: string;
  hospital_id: string;
  starts_at: string;
  ends_at: string;
  status: "AVAILABLE" | "REQUESTED" | "BOOKED";
  published_at: string;
  appointment_id: string | null;
}

export interface ConsultationMessage {
  message_id: string;
  consultation_id: string;
  sender_role: "PATIENT" | "HOSPITAL_TEAM";
  sender_id: string;
  message: string;
  sent_at: string;
}

export interface ConsultationAppointment {
  appointment_id: string;
  consultation_id: string;
  slot_id: string;
  status: "REQUESTED" | "CONFIRMED" | "DECLINED";
  requested_at: string;
  confirmed_at: string | null;
  meeting_url: string | null;
  meeting_reference: string | null;
}

export interface HospitalConsultation {
  consultation_id: string;
  case_id: string;
  quote_id: string;
  hospital_id: string;
  consent_grant_id: string;
  document_ids: string[];
  opened_at: string;
  messages: ConsultationMessage[];
  appointments: ConsultationAppointment[];
}

export interface ConsultationRequest {
  request_id: string;
  case_id: string;
  patient_alias: string;
  patient_age_years: number;
  quote_id: string | null;
  hospital_id: string;
  hospital_name: string;
  requested_procedure: string;
  doctor_name: string | null;
  preferred_at: string;
  reason: string;
  status:
    | "REQUESTED"
    | "ACCEPTED"
    | "REJECTED"
    | "SCHEDULED"
    | "CONFIRMED"
    | "DECLINED";
  requested_at: string;
  response_note: string | null;
  consent_grant_id: string;
  response_source?: "DEMO" | "HOSPITAL" | null;
  meeting_at?: string | null;
  meeting_details?: string | null;
  meeting_url?: string | null;
}

export interface BillingReconciliation {
  reconciliation_id: string;
  bid_id: string;
  locked_total_usd: number;
  final_billed_usd: number;
  variance_usd: number;
  notes: string;
}

export type EscalationFlagCode =
  | "EMERGENCY_REDIRECT"
  | "URGENT_SURGEON_REVIEW"
  | "WOUND_INFECTION_ALERT"
  | "ACUTE_PAIN_REVIEW"
  | "TACHYCARDIA_ALERT"
  | "PATIENT_REQUESTED_REVIEW"
  | "UNUSUAL_SYMPTOMS_REPORTED"
  | "MEDICATION_SIDE_EFFECT_REPORTED"
  | "WOUND_SWELLING_REPORTED";

export type EscalationSeverity = "NONE" | "MODERATE" | "HIGH" | "CRITICAL";

export interface EscalationFlag {
  code: EscalationFlagCode;
  severity: Exclude<EscalationSeverity, "NONE">;
  title: string;
  threshold_rule: string;
  patient_instruction: string;
  clinician_sla: string;
}

export interface EscalationEvaluation {
  highest_severity: EscalationSeverity;
  requires_emergency_services: boolean;
  triggered_flags: EscalationFlag[];
  evaluated_by: "DETERMINISTIC_RULES_V1";
  evaluated_at: string;
}

export type WoundStatusOption =
  | "Clean & Dry"
  | "Mild Swelling"
  | "Increasing Swelling"
  | "Expanding Redness / Warmth"
  | "Fluid / Pus Drainage";

export type MobilityStatusOption =
  | "Improving as expected"
  | "Stiff / Limited"
  | "Unable to bear weight";

export type MedicationAdherenceOption =
  | "Taking all prescribed meds"
  | "Missed doses"
  | "Experiencing side effects";

export type SleepQualityOption =
  | "Restful"
  | "Interrupted"
  | "Poor"
  | "Prefer not to say";

export type NutritionStatusOption =
  | "Eating as usual"
  | "Reduced appetite"
  | "Difficulty eating"
  | "Prefer not to say";

export type EmotionalWellbeingOption =
  | "Doing well"
  | "Feeling stressed"
  | "Feeling low"
  | "Prefer not to say";

export type PhysiotherapyStatusOption =
  | "Not started"
  | "Progressing"
  | "Missed a session"
  | "Finding exercises difficult"
  | "Prefer not to say";

export interface CheckinSubmission {
  checkin_id: string;
  case_id: string;
  milestone_day: number;
  temp_c: number;
  pain_score: number;
  heart_rate_bpm?: number;
  spo2_pct?: number;
  wound_status?: WoundStatusOption;
  mobility_status?: MobilityStatusOption;
  medication_adherence?: MedicationAdherenceOption;
  discomfort_notes?: string;
  unusual_symptoms?: string;
  medication_side_effects?: string;
  activity_notes?: string;
  sleep_quality?: SleepQualityOption;
  nutrition_status?: NutritionStatusOption;
  emotional_wellbeing?: EmotionalWellbeingOption;
  physiotherapy_status?: PhysiotherapyStatusOption;
  recovery_milestone?: string;
  follow_up_appointment_at?: string | null;
  reminder_at?: string | null;
  reminder_note?: string;
  patient_requested_attention: boolean;
  wound_photo_id?: string | null;
  wound_photo_name?: string | null;
  patient_notes?: string;
  wound_redness_expanding: boolean;
  shortness_of_breath: boolean;
  unusual_symptoms_reported: boolean;
  medication_side_effects_reported: boolean;
  triggered_flags: EscalationFlag[];
  clinician_ack_at: string | null;
  clinician_ack_notes: string | null;
  submitted_at: string;
}

export interface CareLoopPhoto {
  photo_id: string;
  checkin_id: string;
  case_id: string;
  file_name: string;
  media_type: "image/jpeg" | "image/png" | "image/webp";
  image_base64: string;
  uploaded_at: string;
}