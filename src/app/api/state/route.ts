import { NextResponse } from "next/server";
import {
  createUserCaseFromIntake,
  fulfillMissingItemAndPublish,
  getAuditIntegritySummary,
  getStore,
  updatePassportFieldVerification,
} from "@/lib/demo-store";
import { isGeminiConfigured, isSupabaseConfigured } from "@/lib/supabase-admin";
import type { VerificationStatus } from "@/lib/types";

export async function GET() {
  const store = getStore();
  return NextResponse.json({
    cases: store.cases,
    documents: store.documents,
    fields: store.fields,
    consentGrants: store.consentGrants,
    auditLog: store.auditLog,
    bids: store.bids,
    reconciliations: store.reconciliations,
    checkins: store.checkins,
    auditIntegrity: getAuditIntegritySummary(),
    environment: {
      supabaseConfigured: isSupabaseConfigured(),
      geminiConfigured: isGeminiConfigured(),
      mode:
        isSupabaseConfigured() && isGeminiConfigured()
          ? "LIVE_CONNECTED"
          : "DEMO_FALLBACK_ACTIVE",
    },
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action: string;
      case_id?: string;
      field_id?: string;
      verification_status?: VerificationStatus;
      edited_value?: Record<string, string>;
      patient_name?: string;
      age_years?: number;
      sex_at_birth?: string;
      home_country?: string;
      target_procedure?: string;
      medical_condition?: string;
      allergies?: string;
      comorbidities?: string;
      medications?: string;
      report_filename?: string;
      clinical_notes?: string;
    };

    const store = getStore();

    if (body.action === "create_case") {
      if (
        !body.patient_name?.trim() ||
        !body.age_years ||
        !body.sex_at_birth?.trim() ||
        !body.home_country?.trim() ||
        !body.target_procedure?.trim() ||
        !body.medical_condition?.trim()
      ) {
        return NextResponse.json(
          { error: "Patient details, country, condition, and surgery are required" },
          { status: 400 }
        );
      }

      if (body.age_years < 1 || body.age_years > 120) {
        return NextResponse.json(
          { error: "Age must be between 1 and 120" },
          { status: 400 }
        );
      }

      const requestedCaseId = body.case_id?.trim();
      const existingCase = requestedCaseId
        ? store.cases.find((entry) => entry.case_id === requestedCaseId)
        : null;
      if (existingCase) {
        const samePatientAndTreatment =
          existingCase.patient_alias ===
            `${body.patient_name.trim()} (${body.home_country.trim()})` &&
          existingCase.age_years === body.age_years &&
          existingCase.sex_at_birth === body.sex_at_birth.trim() &&
          existingCase.home_country === body.home_country.trim() &&
          existingCase.target_procedure === body.target_procedure.trim();
        if (!samePatientAndTreatment) {
          return NextResponse.json(
            {
              error:
                "This Case Passport ID is already linked to different patient or treatment details. Create a new Case Passport instead.",
            },
            { status: 409 }
          );
        }

        return NextResponse.json({
          medicalCase: existingCase,
          cases: store.cases,
          documents: store.documents,
          fields: store.fields,
          consentGrants: store.consentGrants,
          auditLog: store.auditLog,
          auditIntegrity: getAuditIntegritySummary(),
        });
      }

      const medicalCase = createUserCaseFromIntake({
        case_id: requestedCaseId,
        patient_name: body.patient_name,
        age_years: body.age_years,
        sex_at_birth: body.sex_at_birth,
        home_country: body.home_country,
        target_procedure: body.target_procedure,
        medical_condition: body.medical_condition,
        allergies: body.allergies ?? "",
        comorbidities: body.comorbidities ?? body.medical_condition,
        medications: body.medications ?? "",
        report_filename: body.report_filename,
        clinical_notes: body.clinical_notes,
      });

      return NextResponse.json({
        medicalCase,
        cases: store.cases,
        documents: store.documents,
        fields: store.fields,
        consentGrants: store.consentGrants,
        auditLog: store.auditLog,
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "verify_field") {
      if (!body.field_id || !body.verification_status) {
        return NextResponse.json(
          { error: "field_id and verification_status are required" },
          { status: 400 }
        );
      }
      const updated = updatePassportFieldVerification({
        field_id: body.field_id,
        verification_status: body.verification_status,
        edited_value: body.edited_value,
      });
      if (!updated) {
        return NextResponse.json({ error: "Field not found" }, { status: 404 });
      }
      return NextResponse.json({
        field: updated,
        cases: store.cases,
        auditLog: store.auditLog,
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "fulfill_missing_and_publish") {
      if (!body.case_id) {
        return NextResponse.json(
          { error: "case_id is required" },
          { status: 400 }
        );
      }
      const updatedCase = fulfillMissingItemAndPublish(body.case_id);
      if (!updatedCase) {
        return NextResponse.json({ error: "Case not found" }, { status: 404 });
      }
      return NextResponse.json({
        medicalCase: updatedCase,
        documents: store.documents,
        fields: store.fields,
        auditLog: store.auditLog,
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    console.error("API /api/state error:", error);
    return NextResponse.json(
      { error: "Invalid request payload" },
      { status: 400 }
    );
  }
}
