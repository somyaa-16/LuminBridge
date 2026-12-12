import { createHash, randomUUID } from "node:crypto";
import { createAuditRecord, GENESIS_AUDIT_HASH, verifyAuditChain } from "./audit-hash";
import { evaluatePostOpCheckin } from "./escalation-rules";
import { getSupabaseAdmin } from "./supabase-admin";
import type {
  AuditLogEntry,
  BillingReconciliation,
  CareLoopPhoto,
  CheckinSubmission,
  ConsultationRequest,
  ConsultationAppointmentSlot,
  ConsentGrant,
  ConsentGranteeType,
  HospitalBid,
  HospitalConsultation,
  HospitalQuoteRequest,
  HospitalTreatmentPayment,
  MedicalCase,
  MobilityStatusOption,
  MedicationAdherenceOption,
  PassportField,
  PlatformFeePayment,
  SourceDocument,
  VerificationStatus,
  WoundStatusOption,
} from "./types";

export interface LuminBridgeStore {
  cases: MedicalCase[];
  documents: SourceDocument[];
  fields: PassportField[];
  consentGrants: ConsentGrant[];
  auditLog: AuditLogEntry[];
  bids: HospitalBid[];
  hospitalQuotes: HospitalQuoteRequest[];
  platformPayments: PlatformFeePayment[];
  hospitalTreatmentPayments: HospitalTreatmentPayment[];
  consultations: HospitalConsultation[];
  consultationRequests: ConsultationRequest[];
  consultationSlots: ConsultationAppointmentSlot[];
  reconciliations: BillingReconciliation[];
  checkins: CheckinSubmission[];
  careLoopPhotos: CareLoopPhoto[];
}

function createInitialStore(): LuminBridgeStore {
  return {
    cases: [],
    documents: [],
    fields: [],
    consentGrants: [],
    auditLog: [],
    bids: [],
    hospitalQuotes: [],
    platformPayments: [],
    hospitalTreatmentPayments: [],
    consultations: [],
    consultationRequests: [],
    consultationSlots: [],
    reconciliations: [],
    checkins: [],
    careLoopPhotos: [],
  };
}

declare global {
  var __luminBridgeStore: LuminBridgeStore | undefined;
  var __luminBridgeSeeding: boolean | undefined;
}

export function getStore(): LuminBridgeStore {
  if (!globalThis.__luminBridgeStore) {
    globalThis.__luminBridgeStore = createInitialStore();
  }
  globalThis.__luminBridgeStore.platformPayments ??= [];
  globalThis.__luminBridgeStore.hospitalTreatmentPayments ??= [];
  globalThis.__luminBridgeStore.consultations ??= [];
  globalThis.__luminBridgeStore.consultationRequests ??= [];
  globalThis.__luminBridgeStore.consultationSlots ??= [];
  globalThis.__luminBridgeStore.careLoopPhotos ??= [];
  globalThis.__luminBridgeStore.hospitalQuotes.forEach((quote) => {
    quote.additional_charges ??= [];
  });
  return globalThis.__luminBridgeStore;
}

export function createUserCaseFromIntake(params: {
  case_id?: string;
  patient_id?: string;
  patient_name: string;
  age_years: number;
  sex_at_birth: string;
  home_country: string;
  target_procedure: string;
  medical_condition?: string;
  allergies: string;
  comorbidities: string;
  medications: string;
  report_filename?: string;
  clinical_notes?: string;
}): MedicalCase {
  const store = getStore();
  const recordId = randomUUID().toUpperCase();
  const caseId =
    params.case_id ??
    `CASE-${new Date().getFullYear()}-${recordId}`;
  const patientId = params.patient_id ?? randomUUID();

  const newCase: MedicalCase = {
    case_id: caseId,
    patient_id: patientId,
    patient_alias: `${params.patient_name.trim()} (${params.home_country})`,
    age_years: params.age_years,
    sex_at_birth: params.sex_at_birth,
    home_country: params.home_country,
    target_procedure: params.target_procedure,
    us_baseline_usd: null,
    status: "INTAKE_REVIEW",
    missing_items: [],
    readiness_score: 0,
    updated_at: new Date().toISOString(),
  };

  store.cases.unshift(newCase);

  const docId = `DOC-${recordId}-INTAKE`;
  const reportTitle = "Patient-provided case details";
  const reportedAllergies = params.allergies.trim() || "Not provided";
  const reportedHistory = params.comorbidities.trim() || "Not provided";
  const reportedMedications = params.medications.trim() || "Not provided";

  const lines = [
    {
      text: `Patient: ${params.patient_name} | Age/Sex: ${params.age_years}Y ${params.sex_at_birth} | Country: ${params.home_country}`,
      box_2d: [90, 90, 160, 900] as [number, number, number, number],
      highlight_key: `FLD-${recordId}-PROC`,
    },
    {
      text: `Target Procedure: ${params.target_procedure}`,
      box_2d: [200, 90, 275, 900] as [number, number, number, number],
      highlight_key: `FLD-${recordId}-PROC`,
    },
    {
      text: `Condition as entered: ${params.medical_condition || "Not provided"}`,
      box_2d: [290, 90, 365, 900] as [number, number, number, number],
      highlight_key: `FLD-${recordId}-CONDITION`,
    },
    {
      text: `Allergies as entered: ${reportedAllergies}`,
      box_2d: [320, 90, 405, 900] as [number, number, number, number],
      highlight_key: `FLD-${recordId}-ALLERGY`,
    },
    {
      text: `Medical history as entered: ${reportedHistory}`,
      box_2d: [445, 90, 530, 900] as [number, number, number, number],
      highlight_key: `FLD-${recordId}-COND`,
    },
    {
      text: `Medications as entered: ${reportedMedications}`,
      box_2d: [570, 90, 650, 900] as [number, number, number, number],
      highlight_key: `FLD-${recordId}-MEDS`,
    },
  ];

  if (params.clinical_notes?.trim()) {
    lines.push({
      text: `Report details as entered: ${params.clinical_notes.trim().slice(0, 180)}`,
      box_2d: [690, 90, 790, 900],
      highlight_key: `FLD-${recordId}-NOTES`,
    });
  }

  store.documents.push({
    document_id: docId,
    case_id: caseId,
    storage_uri: `memory://cases/${caseId}/intake`,
    file_hash_sha256: createHash("sha256")
      .update(lines.map((line) => line.text).join("\n"))
      .digest("hex"),
    doc_type: "PATIENT_INTAKE",
    title: reportTitle,
    page_count: 1,
    uploaded_at: new Date().toISOString(),
    pages: [
      {
        page: 1,
        header: "PATIENT-PROVIDED CASE DETAILS",
        lines,
      },
    ],
  });

  const now = new Date().toISOString();
  const createdFields: PassportField[] = [
    {
      field_id: `FLD-${recordId}-PROC`,
      case_id: caseId,
      field_key: "target_procedure",
      label: "Requested Procedure & Demographics",
      category: "Procedure",
      extracted_value: {
        procedure: params.target_procedure,
        patient: `${params.age_years}Y ${params.sex_at_birth} (${params.home_country})`,
      },
      source_document_id: docId,
      source_page: 1,
      bounding_box: [200, 90, 275, 900],
      verification_status: "PATIENT_CONFIRMED",
      verified_at: now,
    },
    {
      field_id: `FLD-${recordId}-CONDITION`,
      case_id: caseId,
      field_key: "medical_condition",
      label: "Medical Condition",
      category: "Condition",
      extracted_value: {
        condition: params.medical_condition || "Not provided",
      },
      source_document_id: docId,
      source_page: 1,
      bounding_box: [290, 90, 365, 900],
      verification_status: "UNVERIFIED",
      verified_at: null,
    },
    {
      field_id: `FLD-${recordId}-ALLERGY`,
      case_id: caseId,
      field_key: "allergies",
      label: "Reported Allergies",
      category: "Allergy",
      extracted_value: {
        allergies: reportedAllergies,
      },
      source_document_id: docId,
      source_page: 1,
      bounding_box: [320, 90, 405, 900],
      verification_status: "UNVERIFIED",
      verified_at: null,
    },
    {
      field_id: `FLD-${recordId}-COND`,
      case_id: caseId,
      field_key: "comorbidities",
      label: "Pre-Existing Medical Conditions",
      category: "Comorbidity",
      extracted_value: {
        conditions: reportedHistory,
      },
      source_document_id: docId,
      source_page: 1,
      bounding_box: [445, 90, 530, 900],
      verification_status: "UNVERIFIED",
      verified_at: null,
    },
    {
      field_id: `FLD-${recordId}-MEDS`,
      case_id: caseId,
      field_key: "medications",
      label: "Active Medications",
      category: "Medication",
      extracted_value: {
        medications: reportedMedications,
      },
      source_document_id: docId,
      source_page: 1,
      bounding_box: [570, 90, 650, 900],
      verification_status: "UNVERIFIED",
      verified_at: null,
    },
  ];

  if (params.clinical_notes?.trim()) {
    createdFields.push({
      field_id: `FLD-${recordId}-NOTES`,
      case_id: caseId,
      field_key: "uploaded_clinical_note",
      label: "Patient-entered report details",
      category: "Patient-provided",
      extracted_value: {
        summary: params.clinical_notes.trim().slice(0, 220),
      },
      source_document_id: docId,
      source_page: 1,
      bounding_box: [690, 90, 790, 900],
      verification_status: "UNVERIFIED",
      verified_at: null,
    });
  }

  store.fields.push(...createdFields);

  // Create default granular consent grants for this user's case
  store.consentGrants.push(
    {
      grant_id: `GRT-${recordId}-BIDDING`,
      patient_id: patientId,
      case_id: caseId,
      grantee_type: "BIDDING_TEAM",
      grantee_id: "grp-accredited-bidders",
      grantee_name: "Accredited Indian Hospitals (Anonymized Quote Scope)",
      allowed_scopes: ["ANONYMIZED_PASSPORT", "IMAGING_METADATA"],
      status: "ACTIVE",
      granted_at: now,
      revoked_at: null,
    },
    {
      grant_id: `GRT-${recordId}-SURGEON`,
      patient_id: patientId,
      case_id: caseId,
      grantee_type: "TREATING_SURGEON",
      grantee_id: "treating-surgeon-team",
      grantee_name: "Selected Treating Surgeon (Full Clinical + Direct Consult)",
      allowed_scopes: ["FULL_CLINICAL", "PATIENT_IDENTITY", "CARE_LOOP_ALERTS"],
      status: "ACTIVE",
      granted_at: now,
      revoked_at: null,
    },
    {
      grant_id: `GRT-${recordId}-PCP`,
      patient_id: patientId,
      case_id: caseId,
      grantee_type: "LOCAL_PCP",
      grantee_id: "local-home-pcp",
      grantee_name: "Home Country Primary Care Doctor (Return-Home Handoff)",
      allowed_scopes: ["HANDOFF_SUMMARY", "FHIR_EXPORT", "CARE_LOOP_ALERTS"],
      status: "ACTIVE",
      granted_at: now,
      revoked_at: null,
    }
  );

  // Generate quotes from top Indian hospitals for the requested procedure
  appendAuditEntry({
    grant_id: `GRT-${recordId}-BIDDING`,
    case_id: caseId,
    actor_id: patientId,
    actor_role: "PATIENT",
    action: "CREATE_CASE_PASSPORT",
    resource_id: caseId,
  });

  return newCase;
}

export function appendAuditEntry(params: {
  grant_id: string | null;
  case_id: string;
  actor_id: string;
  actor_role: string;
  action: string;
  resource_id: string;
}): AuditLogEntry {
  const store = getStore();
  const prevHash =
    store.auditLog.length > 0
      ? store.auditLog[store.auditLog.length - 1].record_hash
      : GENESIS_AUDIT_HASH;

  const entry = createAuditRecord({
    audit_id: `AUD-${String(store.auditLog.length + 1).padStart(4, "0")}`,
    grant_id: params.grant_id,
    case_id: params.case_id,
    actor_id: params.actor_id,
    actor_role: params.actor_role,
    action: params.action,
    resource_id: params.resource_id,
    prev_record_hash: prevHash,
  });

  store.auditLog.push(entry);

  const supabase = getSupabaseAdmin();
  if (supabase) {
    void supabase.from("access_audit_log").insert({
      audit_id: entry.audit_id,
      grant_id: entry.grant_id,
      case_id: entry.case_id,
      actor_id: entry.actor_id,
      actor_role: entry.actor_role,
      action: entry.action,
      resource_id: entry.resource_id,
      prev_record_hash: entry.prev_record_hash,
      record_hash: entry.record_hash,
      occurred_at: entry.occurred_at,
    });
  }

  return entry;
}

export function verifyActiveConsent(params: {
  case_id: string;
  grantee_type: ConsentGranteeType;
  grantee_id?: string;
  required_scope: string;
  actor_id: string;
  action: string;
  resource_id: string;
}): { allowed: boolean; grant: ConsentGrant | null; auditEntry: AuditLogEntry } {
  const store = getStore();
  const grant =
    store.consentGrants.find(
      (g) =>
        g.case_id === params.case_id &&
        g.grantee_type === params.grantee_type &&
        (!params.grantee_id || g.grantee_id === params.grantee_id) &&
        g.status === "ACTIVE" &&
        g.allowed_scopes.includes(params.required_scope)
    ) ?? null;

  if (!grant) {
    const auditEntry = appendAuditEntry({
      grant_id: null,
      case_id: params.case_id,
      actor_id: params.actor_id,
      actor_role: params.grantee_type,
      action: `DENIED_${params.action}`,
      resource_id: params.resource_id,
    });
    return { allowed: false, grant: null, auditEntry };
  }

  const auditEntry = appendAuditEntry({
    grant_id: grant.grant_id,
    case_id: params.case_id,
    actor_id: params.actor_id,
    actor_role: params.grantee_type,
    action: params.action,
    resource_id: params.resource_id,
  });

  return { allowed: true, grant, auditEntry };
}

export function getAuditIntegritySummary() {
  const store = getStore();
  return verifyAuditChain(store.auditLog);
}

export function updatePassportFieldVerification(params: {
  field_id: string;
  verification_status: VerificationStatus;
  edited_value?: Record<string, string>;
}): PassportField | null {
  const store = getStore();
  const field = store.fields.find((f) => f.field_id === params.field_id);
  if (!field) return null;

  field.verification_status = params.verification_status;
  field.verified_at = new Date().toISOString();
  if (params.edited_value) {
    field.extracted_value = params.edited_value;
  }

  const medicalCase = store.cases.find((c) => c.case_id === field.case_id);
  if (medicalCase) {
    medicalCase.updated_at = new Date().toISOString();
    const caseFields = store.fields.filter((f) => f.case_id === medicalCase.case_id);
    const verifiedCount = caseFields.filter(
      (f) => f.verification_status !== "UNVERIFIED"
    ).length;
    medicalCase.readiness_score =
      caseFields.length > 0
        ? Math.max(85, Math.round((verifiedCount / caseFields.length) * 100))
        : 100;
  }

  appendAuditEntry({
    grant_id: null,
    case_id: field.case_id,
    actor_id: medicalCase?.patient_id ?? "patient",
    actor_role: "PATIENT",
    action:
      params.verification_status === "PATIENT_EDITED"
        ? "PATIENT_EDIT_FIELD"
        : "PATIENT_CONFIRM_FIELD",
    resource_id: field.field_id,
  });

  return field;
}

export function fulfillMissingItemAndPublish(caseId: string): MedicalCase | null {
  const store = getStore();
  const medicalCase = store.cases.find((c) => c.case_id === caseId);
  if (!medicalCase) return null;

  medicalCase.missing_items = [];
  medicalCase.readiness_score = 100;
  if (medicalCase.status === "INTAKE_REVIEW") {
    medicalCase.status = "PASSPORT_PUBLISHED";
  }
  medicalCase.updated_at = new Date().toISOString();

  appendAuditEntry({
    grant_id: null,
    case_id: medicalCase.case_id,
    actor_id: medicalCase.patient_id,
    actor_role: "PATIENT",
    action: "PUBLISH_ANONYMIZED_PASSPORT",
    resource_id: medicalCase.case_id,
  });

  return medicalCase;
}

export function submitCheckinAndEvaluate(params: {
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
  sleep_quality?: CheckinSubmission["sleep_quality"];
  nutrition_status?: CheckinSubmission["nutrition_status"];
  emotional_wellbeing?: CheckinSubmission["emotional_wellbeing"];
  physiotherapy_status?: CheckinSubmission["physiotherapy_status"];
  recovery_milestone?: string;
  follow_up_appointment_at?: string | null;
  reminder_at?: string | null;
  reminder_note?: string;
  patient_requested_attention: boolean;
  unusual_symptoms_reported: boolean;
  medication_side_effects_reported: boolean;
  wound_photo?: Omit<CareLoopPhoto, "checkin_id" | "uploaded_at"> | null;
  wound_photo_name?: string | null;
  patient_notes?: string;
  wound_redness_expanding: boolean;
  shortness_of_breath: boolean;
}) {
  const store = getStore();
  const evaluation = evaluatePostOpCheckin({
    temp_c: params.temp_c,
    pain_score: params.pain_score,
    heart_rate_bpm: params.heart_rate_bpm,
    spo2_pct: params.spo2_pct,
    wound_status: params.wound_status,
    medication_adherence: params.medication_adherence,
    wound_redness_expanding: params.wound_redness_expanding,
    shortness_of_breath: params.shortness_of_breath,
    patient_requested_attention: params.patient_requested_attention,
    unusual_symptoms_reported: params.unusual_symptoms_reported,
    medication_side_effects_reported: params.medication_side_effects_reported,
  });

  const checkinId = `CHK-${randomUUID()}`;
  const uploadedPhoto: CareLoopPhoto | null = params.wound_photo
    ? {
        ...params.wound_photo,
        checkin_id: checkinId,
        uploaded_at: new Date().toISOString(),
      }
    : null;
  const checkin: CheckinSubmission = {
    checkin_id: checkinId,
    case_id: params.case_id,
    milestone_day: params.milestone_day,
    temp_c: params.temp_c,
    pain_score: params.pain_score,
    heart_rate_bpm: params.heart_rate_bpm,
    spo2_pct: params.spo2_pct,
    wound_status: params.wound_status,
    mobility_status: params.mobility_status,
    medication_adherence: params.medication_adherence,
    discomfort_notes: params.discomfort_notes,
    unusual_symptoms: params.unusual_symptoms,
    medication_side_effects: params.medication_side_effects,
    activity_notes: params.activity_notes,
    sleep_quality: params.sleep_quality,
    nutrition_status: params.nutrition_status,
    emotional_wellbeing: params.emotional_wellbeing,
    physiotherapy_status: params.physiotherapy_status,
    recovery_milestone: params.recovery_milestone,
    follow_up_appointment_at: params.follow_up_appointment_at ?? null,
    reminder_at: params.reminder_at ?? null,
    reminder_note: params.reminder_note,
    patient_requested_attention: params.patient_requested_attention,
    wound_photo_id: uploadedPhoto?.photo_id ?? null,
    wound_photo_name: uploadedPhoto?.file_name ?? params.wound_photo_name ?? null,
    patient_notes: params.patient_notes,
    wound_redness_expanding: params.wound_redness_expanding,
    shortness_of_breath: params.shortness_of_breath,
    unusual_symptoms_reported: params.unusual_symptoms_reported,
    medication_side_effects_reported: params.medication_side_effects_reported,
    triggered_flags: evaluation.triggered_flags,
    clinician_ack_at: null,
    clinician_ack_notes: null,
    submitted_at: new Date().toISOString(),
  };

  store.checkins.unshift(checkin);
  if (uploadedPhoto) {
    store.careLoopPhotos.unshift(uploadedPhoto);
    appendAuditEntry({
      grant_id: null,
      case_id: params.case_id,
      actor_id:
        store.cases.find((entry) => entry.case_id === params.case_id)
          ?.patient_id ?? "patient",
      actor_role: "PATIENT",
      action: "UPLOAD_POSTOP_RECOVERY_PHOTO",
      resource_id: uploadedPhoto.photo_id,
    });
  }

  const medicalCase = store.cases.find((c) => c.case_id === params.case_id);
  if (medicalCase) {
    medicalCase.status = "POST_OP_CARE_LOOP";
    medicalCase.updated_at = new Date().toISOString();
  }

  appendAuditEntry({
    grant_id: null,
    case_id: params.case_id,
    actor_id: medicalCase?.patient_id ?? "patient",
    actor_role: "PATIENT",
    action:
      evaluation.triggered_flags.length > 0
        ? "POSTOP_CHECKIN_ESCALATION_TRIGGERED"
        : "POSTOP_CHECKIN_SUBMITTED",
    resource_id: checkin.checkin_id,
  });

  return { checkin, evaluation };
}