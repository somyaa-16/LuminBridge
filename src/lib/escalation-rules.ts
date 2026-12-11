import type {
  EscalationEvaluation,
  EscalationFlag,
  EscalationSeverity,
  MedicationAdherenceOption,
  WoundStatusOption,
} from "./types";

export interface PostOpCheckinInput {
  temp_c: number;
  pain_score: number;
  heart_rate_bpm?: number;
  spo2_pct?: number;
  wound_status?: WoundStatusOption;
  medication_adherence?: MedicationAdherenceOption;
  wound_redness_expanding: boolean;
  shortness_of_breath: boolean;
  patient_requested_attention?: boolean;
  unusual_symptoms_reported?: boolean;
  medication_side_effects_reported?: boolean;
}

const SEVERITY_RANK: Record<EscalationSeverity, number> = {
  NONE: 0,
  MODERATE: 1,
  HIGH: 2,
  CRITICAL: 3,
};

/**
 * Pure, deterministic clinician-authored post-op escalation rules.
 * INVARIANT: Never calls an LLM and never diagnoses or prescribes.
 */
export function evaluatePostOpCheckin(
  input: PostOpCheckinInput
): EscalationEvaluation {
  const triggered_flags: EscalationFlag[] = [];

  const lowSpo2 = typeof input.spo2_pct === "number" && input.spo2_pct < 94;
  if (input.shortness_of_breath === true || lowSpo2) {
    triggered_flags.push({
      code: "EMERGENCY_REDIRECT",
      severity: "CRITICAL",
      title: lowSpo2
        ? `Low Blood Oxygen (${input.spo2_pct}% SpO2)`
        : "Acute Respiratory Symptom Reported",
      threshold_rule: lowSpo2
        ? `spo2_pct (${input.spo2_pct}%) < 94%`
        : "shortness_of_breath === true",
      patient_instruction:
        "Call your local emergency services (911 / 999 / 112) or go to the nearest emergency department immediately. Do not wait for a platform or surgical callback.",
      clinician_sla: "Immediate emergency redirect + concurrent surgical notification",
    });
  }

  if (input.temp_c >= 38.2) {
    triggered_flags.push({
      code: "URGENT_SURGEON_REVIEW",
      severity: "HIGH",
      title: "Post-Op Fever Threshold Exceeded",
      threshold_rule: `temp_c (${input.temp_c.toFixed(1)}°C) >= 38.2°C`,
      patient_instruction:
        "Your reported temperature met a configured review threshold and was flagged for your treating team. This platform cannot assess the cause or urgency. If you believe this is an emergency, call local emergency services now.",
      clinician_sla: "Surgeon review required within 2 hours",
    });
  }

  const woundFlagged =
    input.wound_redness_expanding === true ||
    input.wound_status === "Expanding Redness / Warmth" ||
    input.wound_status === "Fluid / Pus Drainage";

  if (woundFlagged) {
    triggered_flags.push({
      code: "WOUND_INFECTION_ALERT",
      severity: "HIGH",
      title: "Incision Erythema / Drainage Reported",
      threshold_rule: input.wound_status
        ? `wound_status === "${input.wound_status}"`
        : "wound_redness_expanding === true",
      patient_instruction:
        "Your reported wound change met a configured review threshold and was flagged for your treating team. This platform cannot assess the cause or recommend treatment. If you believe this is an emergency, call local emergency services now.",
      clinician_sla: "Surgical wound review required within 2 hours",
    });
  }

  if (input.wound_status === "Increasing Swelling") {
    triggered_flags.push({
      code: "WOUND_SWELLING_REPORTED",
      severity: "MODERATE",
      title: "Increasing Wound-Area Swelling Reported",
      threshold_rule: 'wound_status === "Increasing Swelling"',
      patient_instruction:
        "Your report has been flagged for your treating team to review. This platform does not determine its cause or recommend treatment.",
      clinician_sla: "Review patient-reported swelling",
    });
  }

  if (input.medication_side_effects_reported === true ||
      input.medication_adherence === "Experiencing side effects") {
    triggered_flags.push({
      code: "MEDICATION_SIDE_EFFECT_REPORTED",
      severity: "MODERATE",
      title: "Medication Side Effect Reported",
      threshold_rule:
        'medication_side_effects_reported === true OR medication_adherence === "Experiencing side effects"',
      patient_instruction:
        "Your report has been flagged for your treating team to review. This platform does not provide medication advice.",
      clinician_sla: "Review patient-reported medication concern",
    });
  }

  if (input.unusual_symptoms_reported === true) {
    triggered_flags.push({
      code: "UNUSUAL_SYMPTOMS_REPORTED",
      severity: "MODERATE",
      title: "Patient-Reported Unusual Symptoms",
      threshold_rule: "unusual_symptoms_reported === true",
      patient_instruction:
        "Your report has been flagged for your treating team to review. If you feel you need urgent help, contact local emergency services directly.",
      clinician_sla: "Review patient-reported symptoms",
    });
  }

  if (input.patient_requested_attention === true) {
    triggered_flags.push({
      code: "PATIENT_REQUESTED_REVIEW",
      severity: "MODERATE",
      title: "Patient Requested Medical Attention",
      threshold_rule: "patient_requested_attention === true",
      patient_instruction:
        "Your request has been flagged for your treating team. This platform does not assess urgency; for emergencies, contact local emergency services immediately.",
      clinician_sla: "Respond to patient request for medical attention",
    });
  }

  if (typeof input.heart_rate_bpm === "number" && input.heart_rate_bpm > 110) {
    triggered_flags.push({
      code: "TACHYCARDIA_ALERT",
      severity: "HIGH",
      title: "Elevated Resting Heart Rate",
      threshold_rule: `heart_rate_bpm (${input.heart_rate_bpm} bpm) > 110 bpm`,
      patient_instruction:
        "Your reported pulse met a configured review threshold and was flagged for your treating team. This platform cannot assess the cause or urgency. If you believe this is an emergency, call local emergency services now.",
      clinician_sla: "Clinician review within 2 hours",
    });
  }

  if (input.pain_score >= 8) {
    triggered_flags.push({
      code: "ACUTE_PAIN_REVIEW",
      severity: "MODERATE",
      title: "Severe Post-Op Pain Score",
      threshold_rule: `pain_score (${input.pain_score}) >= 8 / 10`,
      patient_instruction:
        "Your reported pain score met a configured review threshold and was flagged for your treating team. This platform cannot assess the cause or urgency. If you believe this is an emergency, call local emergency services now.",
      clinician_sla: "Clinician follow-up within 4 hours",
    });
  }

  let highest_severity: EscalationSeverity = "NONE";
  for (const flag of triggered_flags) {
    if (SEVERITY_RANK[flag.severity] > SEVERITY_RANK[highest_severity]) {
      highest_severity = flag.severity;
    }
  }

  return {
    highest_severity,
    requires_emergency_services: triggered_flags.some(
      (flag) => flag.code === "EMERGENCY_REDIRECT"
    ),
    triggered_flags,
    evaluated_by: "DETERMINISTIC_RULES_V1",
    evaluated_at: new Date().toISOString(),
  };
}
