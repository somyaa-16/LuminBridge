import { NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import {
  appendAuditEntry,
  getAuditIntegritySummary,
  getStore,
  submitCheckinAndEvaluate,
  verifyActiveConsent,
} from "@/lib/demo-store";
import { buildClinicalHandoffPackage } from "@/lib/fhir-handoff";
import type {
  EmotionalWellbeingOption,
  MedicationAdherenceOption,
  MobilityStatusOption,
  NutritionStatusOption,
  PhysiotherapyStatusOption,
  SleepQualityOption,
  WoundStatusOption,
} from "@/lib/types";

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function hasValidBearerToken(request: Request, expectedToken: string): boolean {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return false;
  const provided = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return (
    provided.length === expected.length &&
    timingSafeEqual(provided, expected)
  );
}

function parseNumber(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseBoolean(value: unknown): boolean {
  return value === true || value === "true";
}

function isOptionalBoolean(value: unknown): boolean {
  return (
    value === undefined ||
    value === "" ||
    value === true ||
    value === false ||
    value === "true" ||
    value === "false"
  );
}

function optionalText(value: unknown, maxLength: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.trim().length > maxLength) return undefined;
  return value.trim();
}

function isOneOf<T extends string>(
  value: unknown,
  options: readonly T[]
): value is T {
  return typeof value === "string" && options.includes(value as T);
}

function getImageMediaType(bytes: Uint8Array):
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    bytes[8] === 0x00 &&
    bytes[9] === 0x00 &&
    bytes[10] === 0x00 &&
    bytes[11] === 0x0d &&
    new TextDecoder().decode(bytes.slice(12, 16)) === "IHDR"
  ) {
    const header = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength
    );
    if (header.getUint32(16) > 0 && header.getUint32(20) > 0) {
      return "image/png";
    }
  }
  if (
    bytes.length >= 20 &&
    new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      4,
      true
    ) ===
      bytes.length - 8 &&
    new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(
      new TextDecoder().decode(bytes.slice(12, 16))
    )
  ) {
    return "image/webp";
  }
  return null;
}

function normalizeOptionalDate(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const caseId = searchParams.get("case_id");
  const action = searchParams.get("action") ?? "list";
  const store = getStore();

  if (!caseId) return failure("case_id is required.", 400);

  const medicalCase = store.cases.find((entry) => entry.case_id === caseId);
  if (!medicalCase) return failure("Case not found.", 404);

  const photoId = searchParams.get("photo_id");
  if (photoId) {
    const photo = store.careLoopPhotos.find(
      (entry) => entry.photo_id === photoId && entry.case_id === caseId
    );
    if (!photo) return failure("Recovery photo not found.", 404);
    appendAuditEntry({
      grant_id: null,
      case_id: caseId,
      actor_id: medicalCase.patient_id,
      actor_role: "PATIENT",
      action: "READ_POSTOP_RECOVERY_PHOTO",
      resource_id: photo.photo_id,
    });
    return new Response(
      new Uint8Array(Buffer.from(photo.image_base64, "base64")),
      {
        headers: {
          "Content-Type": photo.media_type,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
        },
      }
    );
  }

  if (action === "generate_handoff") {
    const consentCheck = verifyActiveConsent({
      case_id: caseId,
      grantee_type: "LOCAL_PCP",
      required_scope: "FHIR_EXPORT",
      actor_id: "local-pcp-handoff",
      action: "EXPORT_FHIR_HANDOFF",
      resource_id: caseId,
    });

    if (!consentCheck.allowed) {
      return NextResponse.json(
        {
          error:
            "Zero-Trust Consent Gate: Local Primary Care Doctor (Handoff Scope) is REVOKED. Restore consent in Tab 4 to export the FHIR R4 handoff.",
          auditLog: store.auditLog.filter((entry) => entry.case_id === caseId),
          auditIntegrity: getAuditIntegritySummary(),
        },
        { status: 403 }
      );
    }

    const fields = store.fields.filter((f) => f.case_id === caseId);
    const lockedBid =
      store.bids.find((b) => b.case_id === caseId && b.is_price_locked) ??
      store.bids.find((b) => b.case_id === caseId) ??
      null;
    const checkins = store.checkins.filter((c) => c.case_id === caseId);

    const handoff = buildClinicalHandoffPackage({
      medicalCase,
      fields,
      lockedBid,
      checkins,
    });

    return NextResponse.json({
      handoff,
      auditLog: store.auditLog.filter((entry) => entry.case_id === caseId),
      auditIntegrity: getAuditIntegritySummary(),
    });
  }

  appendAuditEntry({
    grant_id: null,
    case_id: caseId,
    actor_id: medicalCase.patient_id,
    actor_role: "PATIENT",
    action: "PATIENT_READ_POSTOP_CHECKINS",
    resource_id: caseId,
  });
  return NextResponse.json({
    checkins: store.checkins.filter((c) => c.case_id === caseId),
    auditLog: store.auditLog.filter((entry) => entry.case_id === caseId),
    auditIntegrity: getAuditIntegritySummary(),
  });
}

export async function POST(request: Request) {
  try {
    let body: Record<string, unknown>;
    let photoFile: File | null = null;
    let invalidPhotoField = false;
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      const form = await request.formData();
      body = {};
      const photoValue = form.get("wound_photo");
      if (photoValue instanceof File) photoFile = photoValue;
      else if (photoValue !== null && photoValue !== "") invalidPhotoField = true;
      form.forEach((value, key) => {
        if (key !== "wound_photo") body[key] = value;
      });
    } else {
      let parsedBody: unknown;
      try {
        parsedBody = await request.json();
      } catch {
        return failure("Request body must be valid JSON.", 400);
      }
      if (
        typeof parsedBody !== "object" ||
        parsedBody === null ||
        Array.isArray(parsedBody)
      ) {
        return failure("Request body must be a JSON object.", 400);
      }
      body = parsedBody as Record<string, unknown>;
    }

    const store = getStore();
    const action =
      typeof body.action === "string" ? body.action : "submit_checkin";

    if (action === "submit_checkin") {
      if (invalidPhotoField) {
        return failure("wound_photo must be a JPEG, PNG, or WebP image file.", 400);
      }
      const caseId = body.case_id;
      const milestoneDay = parseNumber(body.milestone_day);
      const tempC = parseNumber(body.temp_c);
      const painScore = parseNumber(body.pain_score);
      const heartRate = parseNumber(body.heart_rate_bpm);
      const spo2 = parseNumber(body.spo2_pct);
      if (typeof caseId !== "string" || !caseId.trim()) {
        return failure("case_id is required.", 400);
      }
      const medicalCase = store.cases.find(
        (entry) => entry.case_id === caseId.trim()
      );
      if (!medicalCase) return failure("Case not found.", 404);
      if (
        !isOptionalBoolean(body.wound_redness_expanding) ||
        !isOptionalBoolean(body.shortness_of_breath) ||
        !isOptionalBoolean(body.patient_requested_attention)
      ) {
        return failure("Check-in flags must be boolean values.", 400);
      }
      if (
        milestoneDay === null ||
        !Number.isInteger(milestoneDay) ||
        milestoneDay < 0 ||
        milestoneDay > 3650
      ) {
        return failure("milestone_day must be a whole number between 0 and 3650.", 400);
      }
      if (tempC === null || tempC < 34 || tempC > 42) {
        return failure("temp_c must be between 34°C and 42°C.", 400);
      }
      if (
        painScore === null ||
        !Number.isInteger(painScore) ||
        painScore < 0 ||
        painScore > 10
      ) {
        return failure("pain_score must be a whole number from 0 to 10.", 400);
      }
      if (
        (body.heart_rate_bpm !== undefined &&
          body.heart_rate_bpm !== "" &&
          (heartRate === null ||
            !Number.isInteger(heartRate) ||
            heartRate < 20 ||
            heartRate > 250)) ||
        (body.spo2_pct !== undefined &&
          body.spo2_pct !== "" &&
          (spo2 === null || spo2 < 50 || spo2 > 100))
      ) {
        return failure("Optional pulse and oxygen values are outside the accepted measurement ranges.", 400);
      }

      const woundStatuses: WoundStatusOption[] = [
        "Clean & Dry",
        "Mild Swelling",
        "Increasing Swelling",
        "Expanding Redness / Warmth",
        "Fluid / Pus Drainage",
      ];
      const mobilityStatuses: MobilityStatusOption[] = [
        "Improving as expected",
        "Stiff / Limited",
        "Unable to bear weight",
      ];
      const medicationStatuses: MedicationAdherenceOption[] = [
        "Taking all prescribed meds",
        "Missed doses",
        "Experiencing side effects",
      ];
      const sleepOptions: SleepQualityOption[] = [
        "Restful",
        "Interrupted",
        "Poor",
        "Prefer not to say",
      ];
      const nutritionOptions: NutritionStatusOption[] = [
        "Eating as usual",
        "Reduced appetite",
        "Difficulty eating",
        "Prefer not to say",
      ];
      const wellbeingOptions: EmotionalWellbeingOption[] = [
        "Doing well",
        "Feeling stressed",
        "Feeling low",
        "Prefer not to say",
      ];
      const physiotherapyOptions: PhysiotherapyStatusOption[] = [
        "Not started",
        "Progressing",
        "Missed a session",
        "Finding exercises difficult",
        "Prefer not to say",
      ];
      const optionalChoices: Array<[unknown, readonly string[], string]> = [
        [body.wound_status, woundStatuses, "wound_status"],
        [body.mobility_status, mobilityStatuses, "mobility_status"],
        [body.medication_adherence, medicationStatuses, "medication_adherence"],
        [body.sleep_quality, sleepOptions, "sleep_quality"],
        [body.nutrition_status, nutritionOptions, "nutrition_status"],
        [body.emotional_wellbeing, wellbeingOptions, "emotional_wellbeing"],
        [body.physiotherapy_status, physiotherapyOptions, "physiotherapy_status"],
      ];
      for (const [value, options, fieldName] of optionalChoices) {
        if (value !== undefined && value !== "" && !isOneOf(value, options)) {
          return failure(`${fieldName} is not a supported option.`, 400);
        }
      }
      const selectedWoundStatus = isOneOf(body.wound_status, woundStatuses)
        ? body.wound_status
        : undefined;
      const selectedMobilityStatus = isOneOf(
        body.mobility_status,
        mobilityStatuses
      )
        ? body.mobility_status
        : undefined;
      const selectedMedicationAdherence = isOneOf(
        body.medication_adherence,
        medicationStatuses
      )
        ? body.medication_adherence
        : undefined;
      const selectedSleepQuality = isOneOf(body.sleep_quality, sleepOptions)
        ? body.sleep_quality
        : undefined;
      const selectedNutrition = isOneOf(
        body.nutrition_status,
        nutritionOptions
      )
        ? body.nutrition_status
        : undefined;
      const selectedWellbeing = isOneOf(
        body.emotional_wellbeing,
        wellbeingOptions
      )
        ? body.emotional_wellbeing
        : undefined;
      const selectedPhysiotherapy = isOneOf(
        body.physiotherapy_status,
        physiotherapyOptions
      )
        ? body.physiotherapy_status
        : undefined;

      const textFields: Array<[unknown, number, string]> = [
        [body.discomfort_notes, 1000, "discomfort_notes"],
        [body.unusual_symptoms, 2000, "unusual_symptoms"],
        [body.medication_side_effects, 1000, "medication_side_effects"],
        [body.activity_notes, 1000, "activity_notes"],
        [body.recovery_milestone, 200, "recovery_milestone"],
        [body.reminder_note, 300, "reminder_note"],
        [body.patient_notes, 2000, "patient_notes"],
      ];
      for (const [value, maxLength, fieldName] of textFields) {
        if (
          value !== undefined &&
          value !== "" &&
          (typeof value !== "string" || value.trim().length > maxLength)
        ) {
          return failure(`${fieldName} must be ${maxLength} characters or fewer.`, 400);
        }
      }

      const followUpAt = normalizeOptionalDate(body.follow_up_appointment_at);
      const reminderAt = normalizeOptionalDate(body.reminder_at);
      if (
        followUpAt === undefined ||
        reminderAt === undefined ||
        (reminderAt && !optionalText(body.reminder_note, 300))
      ) {
        return failure("Follow-up/reminder dates must be valid; a reminder date requires a reminder note.", 400);
      }

      let uploadedPhoto:
        | {
            photo_id: string;
            case_id: string;
            file_name: string;
            media_type: "image/jpeg" | "image/png" | "image/webp";
            image_base64: string;
          }
        | null = null;
      if (photoFile) {
        if (photoFile.size < 1 || photoFile.size > MAX_PHOTO_BYTES) {
          return failure("Recovery photos must be 5 MB or smaller.", 400);
        }
        const bytes = new Uint8Array(await photoFile.arrayBuffer());
        const mediaType = getImageMediaType(bytes);
        if (!mediaType || photoFile.type !== mediaType) {
          return failure("Upload a valid JPEG, PNG, or WebP recovery photo.", 400);
        }
        uploadedPhoto = {
          photo_id: `PHO-${randomUUID()}`,
          case_id: caseId.trim(),
          file_name: photoFile.name.replace(/[\\/\r\n]/g, "_").slice(0, 200),
          media_type: mediaType,
          image_base64: Buffer.from(bytes).toString("base64"),
        };
      }

      const { checkin, evaluation } = submitCheckinAndEvaluate({
        case_id: caseId.trim(),
        milestone_day: milestoneDay,
        temp_c: tempC,
        pain_score: painScore,
        heart_rate_bpm: heartRate ?? undefined,
        spo2_pct: spo2 ?? undefined,
        wound_status: selectedWoundStatus,
        mobility_status: selectedMobilityStatus,
        medication_adherence: selectedMedicationAdherence,
        discomfort_notes: optionalText(body.discomfort_notes, 1000),
        unusual_symptoms: optionalText(body.unusual_symptoms, 2000),
        medication_side_effects: optionalText(
          body.medication_side_effects,
          1000
        ),
        activity_notes: optionalText(body.activity_notes, 1000),
        sleep_quality: selectedSleepQuality,
        nutrition_status: selectedNutrition,
        emotional_wellbeing: selectedWellbeing,
        physiotherapy_status: selectedPhysiotherapy,
        recovery_milestone: optionalText(body.recovery_milestone, 200),
        follow_up_appointment_at: followUpAt,
        reminder_at: reminderAt,
        reminder_note: optionalText(body.reminder_note, 300),
        patient_requested_attention: parseBoolean(
          body.patient_requested_attention
        ),
        unusual_symptoms_reported: Boolean(
          optionalText(body.unusual_symptoms, 2000)
        ),
        medication_side_effects_reported: Boolean(
          optionalText(body.medication_side_effects, 1000)
        ),
        wound_photo: uploadedPhoto,
        wound_photo_name: optionalText(body.wound_photo_name, 200),
        wound_redness_expanding: parseBoolean(body.wound_redness_expanding),
        shortness_of_breath: parseBoolean(body.shortness_of_breath),
      });

      return NextResponse.json({
        checkin,
        evaluation,
        checkins: store.checkins.filter(
          (entry) => entry.case_id === caseId.trim()
        ),
        cases: [medicalCase],
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === caseId.trim()
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (action === "acknowledge_checkin") {
      const reviewerId = process.env.SURGEON_REVIEWER_ID;
      const reviewerToken = process.env.SURGEON_REVIEW_API_TOKEN;
      if (!reviewerId || !reviewerToken) {
        return failure(
          "Clinician acknowledgement is unavailable until the treating-surgeon integration is configured.",
          503
        );
      }
      if (!hasValidBearerToken(request, reviewerToken)) {
        return failure("Treating-surgeon authentication failed.", 401);
      }
      if (typeof body.checkin_id !== "string" || !body.checkin_id.trim()) {
        return failure("checkin_id is required.", 400);
      }
      const acknowledgementNotes = optionalText(
        body.clinician_ack_notes,
        2000
      );
      if (!acknowledgementNotes) {
        return failure(
          "A factual clinician acknowledgement note is required.",
          400
        );
      }
      const checkin = store.checkins.find(
        (c) => c.checkin_id === body.checkin_id
      );
      if (!checkin) {
        return NextResponse.json(
          { error: "Check-in record not found" },
          { status: 404 }
        );
      }

      const consentCheck = verifyActiveConsent({
        case_id: checkin.case_id,
        grantee_type: "TREATING_SURGEON",
        required_scope: "CARE_LOOP_ALERTS",
        actor_id: reviewerId,
        action: "SURGEON_ACK_ESCALATION",
        resource_id: checkin.checkin_id,
      });

      if (!consentCheck.allowed) {
        return NextResponse.json(
          {
            error:
              "Zero-Trust Consent Gate: Treating Surgeon consent is REVOKED. Patient must restore CARE_LOOP_ALERTS consent before clinician acknowledgement.",
            auditLog: store.auditLog.filter(
              (entry) => entry.case_id === checkin.case_id
            ),
            auditIntegrity: getAuditIntegritySummary(),
          },
          { status: 403 }
        );
      }

      checkin.clinician_ack_at = new Date().toISOString();
      checkin.clinician_ack_notes = acknowledgementNotes;

      return NextResponse.json({
        checkin,
        checkins: store.checkins.filter(
          (entry) => entry.case_id === checkin.case_id
        ),
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === checkin.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (action === "generate_handoff") {
      const caseId = body.case_id;
      if (typeof caseId !== "string" || !caseId.trim()) {
        return failure("case_id is required.", 400);
      }
      const normalizedCaseId = caseId.trim();
      const medicalCase = store.cases.find(
        (c) => c.case_id === normalizedCaseId
      );
      if (!medicalCase) {
        return NextResponse.json({ error: "Case not found" }, { status: 404 });
      }

      const consentCheck = verifyActiveConsent({
        case_id: normalizedCaseId,
        grantee_type: "LOCAL_PCP",
        required_scope: "FHIR_EXPORT",
        actor_id: "local-pcp-handoff",
        action: "EXPORT_FHIR_HANDOFF",
        resource_id: normalizedCaseId,
      });

      if (!consentCheck.allowed) {
        return NextResponse.json(
          {
            error:
              "Zero-Trust Consent Gate: Local Primary Care Doctor (Handoff Scope) is REVOKED. Restore consent in Tab 4 to export the FHIR R4 handoff.",
            auditLog: store.auditLog.filter(
              (entry) => entry.case_id === normalizedCaseId
            ),
            auditIntegrity: getAuditIntegritySummary(),
          },
          { status: 403 }
        );
      }

      const fields = store.fields.filter(
        (f) => f.case_id === normalizedCaseId
      );
      const lockedBid =
        store.bids.find(
          (b) => b.case_id === normalizedCaseId && b.is_price_locked
        ) ??
        store.bids.find((b) => b.case_id === normalizedCaseId) ??
        null;
      const checkins = store.checkins.filter(
        (c) => c.case_id === normalizedCaseId
      );

      const handoff = buildClinicalHandoffPackage({
        medicalCase,
        fields,
        lockedBid,
        checkins,
      });

      return NextResponse.json({
        handoff,
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === normalizedCaseId
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    console.error("API /api/care-loop error:", error);
    return NextResponse.json(
      { error: "Failed to process care-loop request" },
      { status: 500 }
    );
  }
}
