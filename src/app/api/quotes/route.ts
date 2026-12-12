import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  appendAuditEntry,
  getAuditIntegritySummary,
  getStore,
  verifyActiveConsent,
} from "@/lib/demo-store";
import { HOSPITAL_DIRECTORY } from "@/lib/hospital-directory";
import type {
  HospitalQuoteAdditionalCharge,
  HospitalQuoteRequest,
} from "@/lib/types";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) =>
        typeof item === "string" &&
        item.trim().length > 0 &&
        item.trim().length <= 500
    )
  );
}

function isValidAmount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 9_999_999_999.99 &&
    Math.round(value * 100) / 100 === value
  );
}

function isAdditionalChargeList(
  value: unknown
): value is HospitalQuoteAdditionalCharge[] {
  return (
    Array.isArray(value) &&
    value.length <= 20 &&
    value.every(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        "label" in item &&
        isNonEmptyString(item.label) &&
        item.label.trim().length <= 150 &&
        "amount_inr" in item &&
        isValidAmount(item.amount_inr) &&
        "amount_usd" in item &&
        isValidAmount(item.amount_usd)
    )
  );
}

function hasValidBearerToken(request: Request, expectedToken: string): boolean {
  if (!expectedToken) return false;

  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return false;

  const provided = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return (
    provided.length === expected.length &&
    timingSafeEqual(provided, expected)
  );
}

function getProviderHospitalId(): string | null {
  const hospitalId = process.env.HOSPITAL_QUOTE_API_HOSPITAL_ID;
  return hospitalId && HOSPITAL_DIRECTORY.some((hospital) => hospital.id === hospitalId)
    ? hospitalId
    : null;
}

function expireIfPast(quote: HospitalQuoteRequest): boolean {
  if (
    quote.status !== "CONFIRMED" ||
    !quote.valid_until ||
    Date.parse(quote.valid_until) > Date.now()
  ) {
    return false;
  }

  quote.status = "EXPIRED";
  appendAuditEntry({
    grant_id: null,
    case_id: quote.case_id,
    actor_id: "system",
    actor_role: "SYSTEM",
    action: "EXPIRE_HOSPITAL_QUOTE",
    resource_id: quote.quote_id,
  });
  return true;
}

function jsonFailure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const hospitalId = searchParams.get("hospital_id");
  const store = getStore();

  if (hospitalId) {
    const configuredHospitalId = getProviderHospitalId();
    const providerToken = process.env.HOSPITAL_QUOTE_API_TOKEN;
    if (!configuredHospitalId || !providerToken) {
      return jsonFailure(
        "Hospital quote access is unavailable until provider authentication is configured.",
        503
      );
    }
    if (!hasValidBearerToken(request, providerToken)) {
      return jsonFailure("Hospital provider authentication failed.", 401);
    }
    if (hospitalId !== configuredHospitalId) {
      return jsonFailure(
        "This provider credential is not authorized for the requested hospital.",
        403
      );
    }

    const pendingQuotes = store.hospitalQuotes
      .filter(
        (quote) =>
          quote.hospital_id === hospitalId && quote.status === "REQUESTED"
      )
      .flatMap((quote) => {
        const consent = verifyActiveConsent({
          case_id: quote.case_id,
          grantee_type: "BIDDING_TEAM",
          required_scope: "ANONYMIZED_PASSPORT",
          actor_id: configuredHospitalId,
          action: "PROVIDER_READ_HOSPITAL_QUOTE_REQUEST",
          resource_id: quote.quote_id,
        });
        if (!consent.allowed) return [];

        return [
          {
            quote_id: quote.quote_id,
            hospital_id: quote.hospital_id,
            hospital_name: quote.hospital_name,
            city: quote.city,
            requested_procedure: quote.requested_procedure,
            requested_at: quote.requested_at,
          },
        ];
      });

    return NextResponse.json({ requests: pendingQuotes });
  }

  const caseId = searchParams.get("case_id");
  if (!caseId) return jsonFailure("case_id is required", 400);

  const medicalCase = store.cases.find((entry) => entry.case_id === caseId);
  if (!medicalCase) {
    return jsonFailure(
      "Your Case Passport could not be found. Return to Case Passport to restore or create it before viewing quotes.",
      404
    );
  }

  const quotes = store.hospitalQuotes.filter((quote) => quote.case_id === caseId);
  quotes.forEach(expireIfPast);
  appendAuditEntry({
    grant_id: null,
    case_id: caseId,
    actor_id: medicalCase.patient_id,
    actor_role: "PATIENT",
    action: "PATIENT_READ_HOSPITAL_QUOTES",
    resource_id: caseId,
  });

  return NextResponse.json({
    quotes,
    auditLog: store.auditLog.filter((entry) => entry.case_id === caseId),
    auditIntegrity: getAuditIntegritySummary(),
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const store = getStore();

    if (body.action === "request_quote") {
      if (!isNonEmptyString(body.case_id) || !isNonEmptyString(body.hospital_id)) {
        return jsonFailure("case_id and hospital_id are required", 400);
      }

      const caseId = body.case_id.trim();
      const hospitalId = body.hospital_id.trim();
      const medicalCase = store.cases.find(
        (entry) => entry.case_id === caseId
      );
      if (!medicalCase) {
        return jsonFailure(
          "Your Case Passport could not be found. Restore or create it before requesting a quote.",
          404
        );
      }

      const hospital = HOSPITAL_DIRECTORY.find(
        (entry) => entry.id === hospitalId
      );
      if (!hospital) return jsonFailure("Hospital not found", 404);

      const consent = verifyActiveConsent({
        case_id: medicalCase.case_id,
        grantee_type: "BIDDING_TEAM",
        required_scope: "ANONYMIZED_PASSPORT",
        actor_id: medicalCase.patient_id,
        action: "REQUEST_HOSPITAL_QUOTE",
        resource_id: hospital.id,
      });
      if (!consent.allowed) {
        return jsonFailure(
          "Hospital request blocked: active anonymized bidding consent is required.",
          403
        );
      }

      store.hospitalQuotes
        .filter(
          (quote) =>
            quote.case_id === medicalCase.case_id &&
            quote.hospital_id === hospital.id
        )
        .forEach(expireIfPast);

      const currentRequest = store.hospitalQuotes.find(
        (quote) =>
          quote.case_id === medicalCase.case_id &&
          quote.hospital_id === hospital.id &&
          ["REQUESTED", "CONFIRMED", "PRICE_LOCKED"].includes(quote.status)
      );
      if (currentRequest) {
        return NextResponse.json({
          quote: currentRequest,
          quotes: store.hospitalQuotes.filter(
            (entry) => entry.case_id === medicalCase.case_id
          ),
          already_requested: true,
          auditLog: store.auditLog.filter(
            (entry) => entry.case_id === medicalCase.case_id
          ),
          auditIntegrity: getAuditIntegritySummary(),
        });
      }

      const quote: HospitalQuoteRequest = {
        quote_id: `QTE-${randomUUID()}`,
        case_id: medicalCase.case_id,
        hospital_id: hospital.id,
        hospital_name: hospital.name,
        city: hospital.city,
        requested_procedure: medicalCase.target_procedure,
        status: "REQUESTED",
        requested_at: new Date().toISOString(),
        confirmed_at: null,
        valid_until: null,
        hospital_amount_inr: null,
        hospital_amount_usd: null,
        additional_charges: [],
        inclusions: [],
        exclusions: [],
        confirmation_reference: null,
        confirmed_by: null,
        provider_response_note: null,
        surgeon_reviewed: false,
        surgeon_reviewed_at: null,
        locked_at: null,
        platform_facilitation_fee_usd: 450,
      };
      store.hospitalQuotes.unshift(quote);
      appendAuditEntry({
        grant_id: consent.grant?.grant_id ?? null,
        case_id: medicalCase.case_id,
        actor_id: medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "CREATE_HOSPITAL_QUOTE_REQUEST",
        resource_id: quote.quote_id,
      });
      return NextResponse.json({
        quote,
        quotes: store.hospitalQuotes.filter(
          (entry) => entry.case_id === medicalCase.case_id
        ),
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === medicalCase.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "confirm_quote" || body.action === "decline_quote") {
      const providerHospitalId = getProviderHospitalId();
      if (!process.env.HOSPITAL_QUOTE_API_TOKEN || !providerHospitalId) {
        return jsonFailure(
          "Hospital quote confirmation is unavailable until provider authentication is configured.",
          503
        );
      }
      if (!hasValidBearerToken(request, process.env.HOSPITAL_QUOTE_API_TOKEN)) {
        return jsonFailure("Hospital provider authentication failed.", 401);
      }
      if (!isNonEmptyString(body.quote_id) || !isNonEmptyString(body.hospital_id)) {
        return jsonFailure("quote_id and hospital_id are required", 400);
      }
      if (body.hospital_id !== providerHospitalId) {
        return jsonFailure(
          "This provider credential is not authorized for the requested hospital.",
          403
        );
      }

      const quote = store.hospitalQuotes.find(
        (entry) =>
          entry.quote_id === body.quote_id &&
          entry.hospital_id === body.hospital_id
      );
      if (!quote) return jsonFailure("Quote request not found", 404);
      if (quote.status !== "REQUESTED") {
        return jsonFailure("Only a pending quote request can receive a response.", 409);
      }

      const medicalCase = store.cases.find(
        (entry) => entry.case_id === quote.case_id
      );
      if (!medicalCase) {
        return jsonFailure(
          "The Case Passport linked to this quote is no longer available.",
          404
        );
      }

      const consent = verifyActiveConsent({
        case_id: quote.case_id,
        grantee_type: "BIDDING_TEAM",
        required_scope: "ANONYMIZED_PASSPORT",
        actor_id: providerHospitalId,
        action: "PROVIDER_RESPOND_TO_HOSPITAL_QUOTE",
        resource_id: quote.quote_id,
      });
      if (!consent.allowed) {
        return jsonFailure(
          "Provider response blocked: active anonymized bidding consent is required.",
          403
        );
      }

      if (body.action === "decline_quote") {
        if (
          !isNonEmptyString(body.confirmation_reference) ||
          !isNonEmptyString(body.response_note)
        ) {
          return jsonFailure(
            "confirmation_reference and response_note are required.",
            400
          );
        }
        quote.status = "DECLINED";
        quote.confirmed_by = providerHospitalId;
        quote.confirmation_reference = body.confirmation_reference.trim();
        quote.provider_response_note = body.response_note.trim();
      } else {
        if (
          !isValidAmount(body.hospital_amount_inr) ||
          !isValidAmount(body.hospital_amount_usd) ||
          !isNonEmptyString(body.valid_until) ||
          !isStringList(body.inclusions) ||
          !isStringList(body.exclusions) ||
          (body.additional_charges !== undefined &&
            !isAdditionalChargeList(body.additional_charges)) ||
          !isNonEmptyString(body.confirmation_reference)
        ) {
          return jsonFailure(
            "A confirmed quote requires positive INR/USD amounts, a future validity date, inclusions, exclusions, a confirmation reference, and valid itemized additional charges when applicable.",
            400
          );
        }
        const validUntil = Date.parse(body.valid_until);
        if (!Number.isFinite(validUntil) || validUntil <= Date.now()) {
          return jsonFailure("valid_until must be a future date.", 400);
        }

        quote.status = "CONFIRMED";
        quote.confirmed_at = new Date().toISOString();
        quote.valid_until = new Date(validUntil).toISOString();
        quote.hospital_amount_inr = body.hospital_amount_inr;
        quote.hospital_amount_usd = body.hospital_amount_usd;
        quote.additional_charges = isAdditionalChargeList(body.additional_charges)
          ? body.additional_charges.map((charge) => ({
              label: charge.label.trim(),
              amount_inr: charge.amount_inr,
              amount_usd: charge.amount_usd,
            }))
          : [];
        quote.inclusions = body.inclusions.map((item) => item.trim());
        quote.exclusions = body.exclusions.map((item) => item.trim());
        quote.confirmation_reference = body.confirmation_reference.trim();
        quote.confirmed_by = providerHospitalId;
        quote.provider_response_note = null;
      }

      appendAuditEntry({
        grant_id: consent.grant?.grant_id ?? null,
        case_id: quote.case_id,
        actor_id: providerHospitalId,
        actor_role: "HOSPITAL_PROVIDER",
        action:
          body.action === "confirm_quote"
            ? "CONFIRM_HOSPITAL_QUOTE"
            : "DECLINE_HOSPITAL_QUOTE",
        resource_id: quote.quote_id,
      });
      return NextResponse.json({
        quote,
        quotes: store.hospitalQuotes.filter(
          (entry) => entry.case_id === quote.case_id
        ),
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === quote.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "surgeon_signoff") {
      if (!isNonEmptyString(body.quote_id)) {
        return jsonFailure("quote_id is required", 400);
      }
      const reviewerId = process.env.SURGEON_REVIEWER_ID;
      const reviewerToken = process.env.SURGEON_REVIEW_API_TOKEN;
      if (!reviewerId || !reviewerToken) {
        return jsonFailure(
          "Clinician quote review is unavailable until authenticated reviewer credentials are configured.",
          503
        );
      }
      if (!hasValidBearerToken(request, reviewerToken)) {
        return jsonFailure("Clinician authentication failed.", 401);
      }
      const quote = store.hospitalQuotes.find(
        (entry) => entry.quote_id === body.quote_id
      );
      if (!quote) return jsonFailure("Quote request not found", 404);
      expireIfPast(quote);
      if (quote.status !== "CONFIRMED") {
        return jsonFailure("Only a current hospital-confirmed quote can be reviewed.", 409);
      }

      const consent = verifyActiveConsent({
        case_id: quote.case_id,
        grantee_type: "TREATING_SURGEON",
        required_scope: "FULL_CLINICAL",
        actor_id: reviewerId,
        action: "SURGEON_REVIEW_HOSPITAL_QUOTE",
        resource_id: quote.quote_id,
      });
      if (!consent.allowed || consent.grant?.grantee_id !== reviewerId) {
        return jsonFailure(
          "Clinician review blocked: active treating-surgeon consent is required.",
          403
        );
      }

      quote.surgeon_reviewed = true;
      quote.surgeon_reviewed_at = new Date().toISOString();
      appendAuditEntry({
        grant_id: consent.grant.grant_id,
        case_id: quote.case_id,
        actor_id: reviewerId,
        actor_role: "TREATING_SURGEON",
        action: "SURGEON_SIGNOFF_HOSPITAL_QUOTE",
        resource_id: quote.quote_id,
      });
      return NextResponse.json({
        quote,
        quotes: store.hospitalQuotes.filter(
          (entry) => entry.case_id === quote.case_id
        ),
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === quote.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "lock_quote") {
      if (!isNonEmptyString(body.case_id) || !isNonEmptyString(body.quote_id)) {
        return jsonFailure("case_id and quote_id are required", 400);
      }
      const caseId = body.case_id.trim();
      const quoteId = body.quote_id.trim();
      if (!store.cases.some((entry) => entry.case_id === caseId)) {
        return jsonFailure(
          "The Case Passport linked to this Price Lock is no longer available.",
          404
        );
      }
      const quote = store.hospitalQuotes.find(
        (entry) => entry.quote_id === quoteId && entry.case_id === caseId
      );
      if (!quote) {
        return jsonFailure(
          "This quote does not belong to the selected Case Passport.",
          404
        );
      }
      expireIfPast(quote);
      if (quote.status !== "CONFIRMED" || !quote.valid_until) {
        return jsonFailure("Only a current hospital-confirmed quote can be Price-Locked.", 409);
      }
      if (Date.parse(quote.valid_until) <= Date.now()) {
        expireIfPast(quote);
        return jsonFailure("This hospital quotation has expired.", 409);
      }
      if (!quote.surgeon_reviewed) {
        return jsonFailure(
          "Price Lock requires treating-clinician sign-off on the confirmed quotation.",
          409
        );
      }
      if (
        store.hospitalQuotes.some(
          (entry) =>
            entry.case_id === quote.case_id && entry.status === "PRICE_LOCKED"
        )
      ) {
        return jsonFailure("A quotation is already Price-Locked for this case.", 409);
      }

      const medicalCase = store.cases.find(
        (entry) => entry.case_id === quote.case_id
      );
      if (!medicalCase) return jsonFailure("Case not found", 404);
      const consent = verifyActiveConsent({
        case_id: quote.case_id,
        grantee_type: "BIDDING_TEAM",
        required_scope: "ANONYMIZED_PASSPORT",
        actor_id: medicalCase.patient_id,
        action: "PRICE_LOCK_HOSPITAL_QUOTE",
        resource_id: quote.quote_id,
      });
      if (!consent.allowed) {
        return jsonFailure(
          "Price Lock blocked: active anonymized bidding consent is required.",
          403
        );
      }

      quote.status = "PRICE_LOCKED";
      quote.locked_at = new Date().toISOString();
      medicalCase.status = "PRICE_LOCKED";
      medicalCase.updated_at = quote.locked_at;
      appendAuditEntry({
        grant_id: consent.grant?.grant_id ?? null,
        case_id: quote.case_id,
        actor_id: medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "ACTIVATE_HOSPITAL_QUOTE_PRICE_LOCK",
        resource_id: quote.quote_id,
      });
      return NextResponse.json({
        quote,
        quotes: store.hospitalQuotes.filter(
          (entry) => entry.case_id === quote.case_id
        ),
        medicalCase,
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === quote.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    return jsonFailure("Unsupported quote action.", 400);
  } catch (error) {
    console.error("API /api/quotes error:", error);
    return jsonFailure("Unable to process the quote request.", 500);
  }
}
