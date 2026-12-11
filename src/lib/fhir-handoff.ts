import type {
  CheckinSubmission,
  MedicalCase,
  PassportField,
  HospitalBid,
} from "./types";

export interface FhirBundle {
  resourceType: "Bundle";
  id: string;
  type: "document";
  timestamp: string;
  meta: {
    profile: string[];
    tag: Array<{ system: string; code: string; display: string }>;
  };
  entry: Array<{
    fullUrl: string;
    resource: Record<string, unknown>;
  }>;
}

export interface ClinicalHandoffPackage {
  generated_at: string;
  case_id: string;
  patient_alias: string;
  target_procedure: string;
  treating_hospital: string;
  treating_surgeon: string;
  emergency_guidance: string;
  summary_markdown: string;
  fhir_r4_bundle: FhirBundle;
}

export function buildClinicalHandoffPackage(params: {
  medicalCase: MedicalCase;
  fields: PassportField[];
  lockedBid: HospitalBid | null;
  checkins: CheckinSubmission[];
}): ClinicalHandoffPackage {
  const { medicalCase, fields, lockedBid, checkins } = params;
  const generatedAt = new Date().toISOString();
  const latestCheckin = checkins[0] ?? null;

  const hospitalName = lockedBid
    ? `${lockedBid.hospital_name} (${lockedBid.city})`
    : "Pending Hospital Selection";
  const surgeonName = lockedBid?.surgeon_name ?? "Assigned Treating Surgeon";

  const confirmedFields = fields.filter(
    (f) => f.verification_status !== "UNVERIFIED"
  );
  const checkinDetails = latestCheckin
    ? [
        ["Resting heart rate", latestCheckin.heart_rate_bpm, "bpm"],
        ["Oxygen saturation", latestCheckin.spo2_pct, "%"],
        ["Wound status", latestCheckin.wound_status],
        ["Mobility", latestCheckin.mobility_status],
        ["Medication adherence", latestCheckin.medication_adherence],
        ["Pain / discomfort notes", latestCheckin.discomfort_notes],
        ["Unusual symptoms", latestCheckin.unusual_symptoms],
        ["Medication side effects", latestCheckin.medication_side_effects],
        ["Physical activity notes", latestCheckin.activity_notes],
        ["Sleep quality", latestCheckin.sleep_quality],
        ["Nutrition", latestCheckin.nutrition_status],
        ["Emotional well-being", latestCheckin.emotional_wellbeing],
        ["Physiotherapy progress", latestCheckin.physiotherapy_status],
        ["Recovery milestone", latestCheckin.recovery_milestone],
        ["Follow-up appointment", latestCheckin.follow_up_appointment_at],
        ["Reminder", latestCheckin.reminder_at],
        ["Reminder note", latestCheckin.reminder_note],
        ["Patient notes", latestCheckin.patient_notes],
        [
          "Patient requested treating-team review",
          latestCheckin.patient_requested_attention ? "Yes" : "No",
        ],
      ].filter((detail): detail is [string, string | number, string?] =>
        detail[1] !== undefined && detail[1] !== null && detail[1] !== ""
      )
    : [];
  const reportedCheckinComponents = checkinDetails.map(([label, value, unit]) => ({
    code: { text: label },
    valueString: `${value}${unit ? ` ${unit}` : ""}`,
  }));

  const summaryLines = [
    `LUMINBRIDGE 1-PAGE RETURN-HOME CLINICAL HANDOFF SUMMARY`,
    `Generated: ${generatedAt}`,
    `Case ID: ${medicalCase.case_id} | Patient: ${medicalCase.patient_alias} (${medicalCase.age_years}y ${medicalCase.sex_at_birth})`,
    `Procedure: ${medicalCase.target_procedure}`,
    `Treating Facility: ${hospitalName} | Surgeon: ${surgeonName}`,
    ``,
    `1. VERIFIED CLINICAL BASELINE (Patient-Confirmed Case Passport)`,
    ...confirmedFields.map(
      (f) =>
        `- ${f.label} [${f.verification_status}]: ${Object.entries(
          f.extracted_value
        )
          .map(([k, v]) => `${k}=${v}`)
          .join(", ")}`
    ),
    ``,
    `2. POST-OPERATIVE CARE LOOP STATUS`,
    latestCheckin
      ? `- Latest Milestone Day ${latestCheckin.milestone_day}: Temp ${latestCheckin.temp_c.toFixed(1)}°C | Pain ${latestCheckin.pain_score}/10 | Expanding Redness: ${latestCheckin.wound_redness_expanding ? "YES" : "NO"} | Shortness of Breath: ${latestCheckin.shortness_of_breath ? "YES" : "NO"}`
      : `- No post-operative check-ins recorded yet.`,
    ...checkinDetails.map(([label, value, unit]) =>
      `- Patient-reported ${label}: ${value}${unit ? ` ${unit}` : ""}`
    ),
    latestCheckin && latestCheckin.triggered_flags.length > 0
      ? `- Deterministic Escalation Flags: ${latestCheckin.triggered_flags
          .map((flag) => `${flag.code} (${flag.severity})`)
          .join("; ")}`
      : `- Deterministic Escalation Flags: None triggered`,
    latestCheckin?.clinician_ack_at
      ? `- Treating Surgeon Acknowledgement (${latestCheckin.clinician_ack_at}): ${latestCheckin.clinician_ack_notes ?? "Acknowledged"}`
      : `- Treating Surgeon Acknowledgement: Pending review`,
    ``,
    `3. SAFETY NOTICE & LOCAL PCP ACTION ITEMS`,
    `- AI Disclaimer: Structured fields were extracted from patient-uploaded records and explicitly verified by the patient. No AI diagnosis or prescribing was performed.`,
    `- Emergency Escalation: Patient has been instructed to call local emergency services (911 / 999 / 112) immediately for chest pain, severe shortness of breath, or uncontrolled bleeding.`,
  ];

  const fhirBundle: FhirBundle = {
    resourceType: "Bundle",
    id: `luminbridge-handoff-${medicalCase.case_id.toLowerCase()}`,
    type: "document",
    timestamp: generatedAt,
    meta: {
      profile: ["http://hl7.org/fhir/StructureDefinition/Bundle"],
      tag: [
        {
          system: "https://luminbridge.org/fhir/safety",
          code: "patient-verified-handoff",
          display: "Patient-Verified Return-Home Handoff (Zero AI Diagnosis)",
        },
      ],
    },
    entry: [
      {
        fullUrl: `urn:uuid:patient-${medicalCase.patient_id}`,
        resource: {
          resourceType: "Patient",
          id: medicalCase.patient_id,
          identifier: [
            {
              system: "https://luminbridge.org/case-alias",
              value: medicalCase.patient_alias,
            },
          ],
          gender: medicalCase.sex_at_birth.toLowerCase(),
          address: [{ country: medicalCase.home_country }],
        },
      },
      {
        fullUrl: `urn:uuid:procedure-${medicalCase.case_id}`,
        resource: {
          resourceType: "Procedure",
          id: `proc-${medicalCase.case_id}`,
          status:
            medicalCase.status === "POST_OP_CARE_LOOP"
              ? "completed"
              : "preparation",
          code: { text: medicalCase.target_procedure },
          subject: { reference: `urn:uuid:patient-${medicalCase.patient_id}` },
          performer: [
            {
              actor: { display: `${surgeonName} — ${hospitalName}` },
            },
          ],
        },
      },
      ...fields.map((field) => ({
        fullUrl: `urn:uuid:obs-${field.field_id}`,
        resource: {
          resourceType:
            field.category === "Allergy" ? "AllergyIntolerance" : "Observation",
          id: field.field_id,
          status: "final",
          code: {
            text: `${field.label} (${field.field_key})`,
          },
          note: [
            {
              text: `Verification: ${field.verification_status}; Source: ${field.source_document_id} p.${field.source_page}`,
            },
          ],
          valueString: Object.entries(field.extracted_value)
            .map(([k, v]) => `${k}: ${v}`)
            .join(" | "),
        },
      })),
      ...(latestCheckin
        ? [
            {
              fullUrl: `urn:uuid:checkin-${latestCheckin.checkin_id}`,
              resource: {
                resourceType: "Observation",
                id: latestCheckin.checkin_id,
                status: "final",
                code: {
                  text: `Post-Op Day ${latestCheckin.milestone_day} Deterministic Check-In`,
                },
                effectiveDateTime: latestCheckin.submitted_at,
                component: [
                  {
                    code: { text: "Body temperature" },
                    valueQuantity: {
                      value: latestCheckin.temp_c,
                      unit: "Cel",
                    },
                  },
                  {
                    code: { text: "Patient-reported pain score (0-10)" },
                    valueInteger: latestCheckin.pain_score,
                  },
                  {
                    code: { text: "Expanding wound redness" },
                    valueBoolean: latestCheckin.wound_redness_expanding,
                  },
                  {
                    code: { text: "Shortness of breath" },
                    valueBoolean: latestCheckin.shortness_of_breath,
                  },
                  ...reportedCheckinComponents,
                ],
              },
            },
          ]
        : []),
    ],
  };

  return {
    generated_at: generatedAt,
    case_id: medicalCase.case_id,
    patient_alias: medicalCase.patient_alias,
    target_procedure: medicalCase.target_procedure,
    treating_hospital: hospitalName,
    treating_surgeon: surgeonName,
    emergency_guidance:
      "Call local emergency services (911 / 999 / 112) immediately for chest pain, severe shortness of breath, or uncontrolled bleeding.",
    summary_markdown: summaryLines.join("\n"),
    fhir_r4_bundle: fhirBundle,
  };
}
