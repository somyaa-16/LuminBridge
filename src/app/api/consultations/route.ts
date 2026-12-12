import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  appendAuditEntry,
  getAuditIntegritySummary,
  getStore,
} from "@/lib/demo-store";
import {
  getConsultationProviderHospitalId,
  hasConsultationProviderToken,
  isConsultationProviderConfiguredFor,
} from "@/lib/consultation-provider";
import { HOSPITAL_DIRECTORY } from "@/lib/hospital-directory";
import { verifyHospitalRouteSettlement } from "@/lib/razorpay-route";
import type {
  ConsultationAppointment,
  ConsultationAppointmentSlot,
  ConsultationMessage,
  ConsultationRequest,
  ConsentGrant,
  HospitalConsultation,
} from "@/lib/types";

const MESSAGE_SCOPE = "CONSULTATION_MESSAGES";
const APPOINTMENT_SCOPE = "CONSULTATION_APPOINTMENTS";
const DOCUMENT_SCOPE = "CONSULTATION_DOCUMENTS";

type PaidConsultationContext =
  | {
      ok: true;
      quote: NonNullable<ReturnType<typeof findLockedQuote>>;
      payment: NonNullable<ReturnType<typeof findPaidPayment>>;
      medicalCase: NonNullable<ReturnType<typeof findMedicalCase>>;
    }
  | { ok: false; error: string; status: 402 | 404 | 409 };

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function findLockedQuote(caseId: string, quoteId: string) {
  const store = getStore();
  return store.hospitalQuotes.find(
    (entry) =>
      entry.case_id === caseId &&
      entry.quote_id === quoteId &&
      entry.status === "PRICE_LOCKED" &&
      entry.surgeon_reviewed &&
      Boolean(entry.locked_at) &&
      Boolean(entry.valid_until) &&
      Date.parse(entry.valid_until!) > Date.now()
  );
}

function findPaidPayment(caseId: string, quoteId: string, hospitalId: string) {
  return getStore().platformPayments.find(
    (entry) =>
      entry.case_id === caseId &&
      entry.quote_id === quoteId &&
      entry.hospital_id === hospitalId &&
      entry.status === "PAID"
  );
}

function findPaidHospitalTreatmentPayment(
  caseId: string,
  quoteId: string,
  hospitalId: string
) {
  return getStore().hospitalTreatmentPayments.find(
    (entry) =>
      entry.case_id === caseId &&
      entry.quote_id === quoteId &&
      entry.hospital_id === hospitalId &&
      entry.status === "PAID" &&
      entry.transfer_status === "processed" &&
      entry.settlement_status === "settled"
  );
}

function findMedicalCase(caseId: string) {
  return getStore().cases.find((entry) => entry.case_id === caseId);
}

function getPaidConsultationContext(
  caseId: string,
  quoteId: string
): PaidConsultationContext {
  const quote = findLockedQuote(caseId, quoteId);
  if (!quote) {
    return {
      ok: false,
      error: "A clinician-approved Price-Locked quote is required.",
      status: 409,
    };
  }

  const payment = findPaidPayment(caseId, quoteId, quote.hospital_id);
  if (!payment) {
    return {
      ok: false,
      error: "A verified captured $450 USD platform payment is required.",
      status: 402,
    };
  }

  const medicalCase = findMedicalCase(caseId);
  if (!medicalCase) {
    return { ok: false, error: "Case not found.", status: 404 };
  }

  return { ok: true, quote, payment, medicalCase };
}

function getConsultation(consultationId: string): HospitalConsultation | null {
  return (
    getStore().consultations.find(
      (entry) => entry.consultation_id === consultationId
    ) ?? null
  );
}

function getActiveConsultationGrant(
  consultation: HospitalConsultation
): ConsentGrant | null {
  const medicalCase = getStore().cases.find(
    (entry) => entry.case_id === consultation.case_id
  );
  const store = getStore();
  return (
    store.consentGrants.find(
      (grant) =>
        grant.grant_id === consultation.consent_grant_id &&
        grant.case_id === consultation.case_id &&
        grant.patient_id === medicalCase?.patient_id &&
        grant.grantee_type === "HOSPITAL_CONSULTANT" &&
        grant.grantee_id === consultation.hospital_id &&
        grant.status === "ACTIVE" &&
        grant.allowed_scopes.includes(MESSAGE_SCOPE) &&
        grant.allowed_scopes.includes(APPOINTMENT_SCOPE) &&
        (consultation.document_ids.length === 0 ||
          grant.allowed_scopes.includes(DOCUMENT_SCOPE))
    ) ?? null
  );
}

function verifyConsultationConsent(
  consultation: HospitalConsultation,
  scope: string,
  actorId: string,
  actorRole: string,
  action: string,
  resourceId: string
): boolean {
  const medicalCase = getStore().cases.find(
    (entry) => entry.case_id === consultation.case_id
  );
  const grant = getStore().consentGrants.find(
    (entry) =>
      entry.grant_id === consultation.consent_grant_id &&
      entry.case_id === consultation.case_id &&
      entry.patient_id === medicalCase?.patient_id &&
      entry.grantee_type === "HOSPITAL_CONSULTANT" &&
      entry.grantee_id === consultation.hospital_id &&
      entry.status === "ACTIVE" &&
      entry.allowed_scopes.includes(scope)
  );
  appendAuditEntry({
    grant_id: grant?.grant_id ?? null,
    case_id: consultation.case_id,
    actor_id: actorId,
    actor_role: actorRole,
    action: grant ? action : `DENIED_${action}`,
    resource_id: resourceId,
  });
  return Boolean(grant);
}

function isValidFutureSlot(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp > Date.now();
}

function overlaps(
  startsAt: number,
  endsAt: number,
  slot: ConsultationAppointmentSlot
): boolean {
  return (
    startsAt < Date.parse(slot.ends_at) &&
    endsAt > Date.parse(slot.starts_at)
  );
}

function publicConsultation(
  consultation: HospitalConsultation,
  active: boolean
) {
  return {
    consultation_id: consultation.consultation_id,
    hospital_id: consultation.hospital_id,
    document_ids: consultation.document_ids,
    opened_at: consultation.opened_at,
    messages: consultation.messages,
    appointments: consultation.appointments.map((appointment) => ({
      ...appointment,
      meeting_url:
        appointment.status === "CONFIRMED" ? appointment.meeting_url : null,
      meeting_reference:
        appointment.status === "CONFIRMED"
          ? appointment.meeting_reference
          : null,
    })),
    consent_active: active,
  };
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const providerHospitalId = search.get("hospital_id");
  const store = getStore();

  if (providerHospitalId) {
    const configuredHospitalId = getConsultationProviderHospitalId();
    if (!configuredHospitalId || !process.env.HOSPITAL_CONSULTATION_API_TOKEN) {
      return failure(
        "Hospital consultation access is unavailable until provider authentication is configured.",
        503
      );
    }
    if (!hasConsultationProviderToken(request)) {
      return failure("Hospital consultation authentication failed.", 401);
    }
    if (providerHospitalId !== configuredHospitalId) {
      return failure("This provider credential is not authorized for that hospital.", 403);
    }

    const consultationId = search.get("consultation_id");
    const consultations = consultationId
      ? store.consultations.filter(
          (entry) =>
            entry.consultation_id === consultationId &&
            entry.hospital_id === configuredHospitalId
        )
      : store.consultations.filter(
          (entry) => entry.hospital_id === configuredHospitalId
        );
    if (consultationId && consultations.length === 0) {
      return failure("Consultation not found.", 404);
    }

    const accessibleConsultations = consultations.flatMap((consultation) => {
      const context = getPaidConsultationContext(
        consultation.case_id,
        consultation.quote_id
      );
      if (!context.ok) return [];
      const messagesAllowed = verifyConsultationConsent(
        consultation,
        MESSAGE_SCOPE,
        configuredHospitalId,
        "HOSPITAL_PROVIDER",
        "PROVIDER_READ_CONSULTATION_MESSAGES",
        consultation.consultation_id
      );
      const appointmentsAllowed = verifyConsultationConsent(
        consultation,
        APPOINTMENT_SCOPE,
        configuredHospitalId,
        "HOSPITAL_PROVIDER",
        "PROVIDER_READ_CONSULTATION_APPOINTMENTS",
        consultation.consultation_id
      );
      return messagesAllowed && appointmentsAllowed ? [consultation] : [];
    });

    const includeDocuments = search.get("include_documents") === "true";
    const results = accessibleConsultations.flatMap((consultation) => {
      const result: Record<string, unknown> = {
        consultation_id: consultation.consultation_id,
        case_id: consultation.case_id,
        quote_id: consultation.quote_id,
        hospital_id: consultation.hospital_id,
        messages: consultation.messages,
        appointments: consultation.appointments,
      };

      if (includeDocuments) {
        const documentsAllowed = verifyConsultationConsent(
          consultation,
          DOCUMENT_SCOPE,
          configuredHospitalId,
          "HOSPITAL_PROVIDER",
          "PROVIDER_READ_SELECTED_CONSULTATION_DOCUMENTS",
          consultation.consultation_id
        );
        if (!documentsAllowed) return [];

        const documents = consultation.document_ids.flatMap((documentId) => {
          const document = store.documents.find(
            (entry) =>
              entry.document_id === documentId &&
              entry.case_id === consultation.case_id
          );
          if (!document) return [];
          const documentAccessAllowed = verifyConsultationConsent(
            consultation,
            DOCUMENT_SCOPE,
            configuredHospitalId,
            "HOSPITAL_PROVIDER",
            "PROVIDER_READ_CONSULTATION_DOCUMENT",
            document.document_id
          );
          return documentAccessAllowed ? [document] : [];
        });
        result.documents = documents;
      }

      return result;
    });

    if (consultationId && results.length === 0) {
      return failure(
        includeDocuments
          ? "Provider access is blocked because active message, appointment, or document consent is absent or revoked."
          : "Provider access is blocked because active consultation consent is absent or revoked.",
        403
      );
    }
    const accessibleRequests = store.consultationRequests.flatMap((request) => {
      if (request.hospital_id !== configuredHospitalId) return [];
      const grant = store.consentGrants.find(
        (entry) =>
          entry.grant_id === request.consent_grant_id &&
          entry.case_id === request.case_id &&
          entry.grantee_type === "HOSPITAL_CONSULTANT" &&
          entry.grantee_id === configuredHospitalId &&
          entry.status === "ACTIVE" &&
          entry.allowed_scopes.includes(APPOINTMENT_SCOPE) &&
          entry.allowed_scopes.includes("PATIENT_IDENTITY")
      );
      if (!grant) return [];
      appendAuditEntry({
        grant_id: grant.grant_id,
        case_id: request.case_id,
        actor_id: configuredHospitalId,
        actor_role: "HOSPITAL_PROVIDER",
        action: "PROVIDER_READ_CONSULTATION_REQUEST",
        resource_id: request.request_id,
      });
      return [request];
    });

    return NextResponse.json({
      consultations: results,
      consultation_requests: accessibleRequests,
    });
  }

  const caseId = search.get("case_id");
  const quoteId = search.get("quote_id");
  if (caseId && !quoteId) {
    const medicalCase = findMedicalCase(caseId);
    if (!medicalCase) return failure("Case not found.", 404);
    const requests = store.consultationRequests.filter(
      (entry) => entry.case_id === caseId
    );
    if (requests.length === 0) {
      appendAuditEntry({
        grant_id: null,
        case_id: caseId,
        actor_id: medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "PATIENT_READ_CONSULTATION_REQUESTS",
        resource_id: caseId,
      });
    } else {
      requests.forEach((request) => {
        const grant = store.consentGrants.find(
          (entry) =>
            entry.grant_id === request.consent_grant_id &&
            entry.case_id === caseId &&
            entry.patient_id === medicalCase.patient_id &&
            entry.status === "ACTIVE" &&
            entry.allowed_scopes.includes(APPOINTMENT_SCOPE) &&
            entry.allowed_scopes.includes("PATIENT_IDENTITY")
        );
        appendAuditEntry({
          grant_id: grant?.grant_id ?? null,
          case_id: caseId,
          actor_id: medicalCase.patient_id,
          actor_role: "PATIENT",
          action: "PATIENT_READ_CONSULTATION_REQUEST",
          resource_id: request.request_id,
        });
      });
    }
    return NextResponse.json({
      requests,
      auditLog: store.auditLog.filter((entry) => entry.case_id === caseId),
      auditIntegrity: getAuditIntegritySummary(),
    });
  }
  if (!caseId || !quoteId) {
    return failure("case_id and quote_id are required.", 400);
  }
  const context = getPaidConsultationContext(caseId, quoteId);
  if (!context.ok) return failure(context.error, context.status);

  const providerConfigured = isConsultationProviderConfiguredFor(
    context.quote.hospital_id
  );
  const consultation =
    store.consultations.find(
      (entry) => entry.case_id === caseId && entry.quote_id === quoteId
    ) ?? null;

  if (!consultation) {
    return NextResponse.json({
      consultation: null,
      slots: [],
      provider_configured: providerConfigured,
    });
  }

  const activeGrant = getActiveConsultationGrant(consultation);
  appendAuditEntry({
    grant_id: activeGrant?.grant_id ?? null,
    case_id: caseId,
    actor_id: context.medicalCase.patient_id,
    actor_role: "PATIENT",
    action: "PATIENT_READ_CONSULTATION",
    resource_id: consultation.consultation_id,
  });
  return NextResponse.json({
    consultation: publicConsultation(consultation, Boolean(activeGrant)),
    slots: store.consultationSlots.filter(
      (slot) =>
        slot.hospital_id === context.quote.hospital_id &&
        ((Boolean(activeGrant) &&
          slot.status === "AVAILABLE" &&
          Date.parse(slot.starts_at) > Date.now()) ||
          consultation.appointments.some(
            (appointment) => appointment.slot_id === slot.slot_id
          ))
    ),
    provider_configured: providerConfigured,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const store = getStore();

    if (
      body.action === "demo_update_consultation_request" ||
      body.action === "provider_update_consultation_request"
    ) {
      const isDemoAction = body.action === "demo_update_consultation_request";
      let actorId = "demo-simulation";
      let actorRole = "DEMO_SIMULATION";
      if (!isDemoAction) {
        const hospitalId = getConsultationProviderHospitalId();
        if (!hospitalId || !process.env.HOSPITAL_CONSULTATION_API_TOKEN) {
          return failure("Hospital consultation access is not configured.", 503);
        }
        if (!hasConsultationProviderToken(request)) {
          return failure("Hospital consultation authentication failed.", 401);
        }
        if (body.hospital_id !== hospitalId) {
          return failure(
            "This provider credential is not authorized for the requested hospital.",
            403
          );
        }
        actorId = hospitalId;
        actorRole = "HOSPITAL_PROVIDER";
      }

      if (!nonEmptyString(body.request_id)) {
        return failure("request_id is required.", 400);
      }
      if (
        body.status !== "ACCEPTED" &&
        body.status !== "REJECTED" &&
        body.status !== "SCHEDULED"
      ) {
        return failure("Choose an accepted, rejected, or scheduled response.", 400);
      }
      const consultationRequest = store.consultationRequests.find(
        (entry) => entry.request_id === body.request_id
      );
      if (!consultationRequest) {
        return failure("Consultation request not found.", 404);
      }
      if (
        !isDemoAction &&
        consultationRequest.hospital_id !== actorId
      ) {
        return failure(
          "This provider is not authorized for the selected hospital.",
          403
        );
      }
      const mayScheduleAcceptedRequest =
        consultationRequest.status === "ACCEPTED" &&
        body.status === "SCHEDULED";
      if (
        consultationRequest.status !== "REQUESTED" &&
        !mayScheduleAcceptedRequest
      ) {
        return failure(
          "Only pending requests, or accepted requests awaiting a meeting time, can be updated.",
          409
        );
      }

      const grant = store.consentGrants.find(
        (entry) =>
          entry.grant_id === consultationRequest.consent_grant_id &&
          entry.case_id === consultationRequest.case_id &&
          entry.grantee_type === "HOSPITAL_CONSULTANT" &&
          entry.grantee_id === consultationRequest.hospital_id &&
          entry.status === "ACTIVE" &&
          entry.allowed_scopes.includes(APPOINTMENT_SCOPE) &&
          entry.allowed_scopes.includes("PATIENT_IDENTITY")
      );
      if (!grant) {
        appendAuditEntry({
          grant_id: null,
          case_id: consultationRequest.case_id,
          actor_id: actorId,
          actor_role: actorRole,
          action: `DENIED_${isDemoAction ? "DEMO_" : ""}UPDATE_CONSULTATION_REQUEST`,
          resource_id: consultationRequest.request_id,
        });
        return failure(
          "The request cannot be updated because active consultation appointment consent is absent or revoked.",
          403
        );
      }

      const note =
        body.response_note === undefined ? "" : body.response_note;
      if (typeof note !== "string" || note.trim().length > 1000) {
        return failure("Response note must be 1,000 characters or fewer.", 400);
      }
      const meetingDetails =
        body.meeting_details === undefined ? "" : body.meeting_details;
      if (
        typeof meetingDetails !== "string" ||
        meetingDetails.trim().length > 1000
      ) {
        return failure("Meeting details must be 1,000 characters or fewer.", 400);
      }
      const meetingAt =
        body.status === "SCHEDULED" ? body.meeting_at : undefined;
      if (
        body.status === "SCHEDULED" &&
        (!nonEmptyString(meetingAt) ||
          !Number.isFinite(Date.parse(meetingAt)) ||
          Date.parse(meetingAt) <= Date.now())
      ) {
        return failure("A scheduled consultation requires a future meeting date and time.", 400);
      }
      if (body.doctor_name !== undefined && body.doctor_name !== null) {
        if (
          !nonEmptyString(body.doctor_name) ||
          body.doctor_name.trim().length > 150
        ) {
          return failure("Doctor name must be 150 characters or fewer.", 400);
        }
        consultationRequest.doctor_name = body.doctor_name.trim();
      }
      if (body.meeting_url !== undefined && body.meeting_url !== "") {
        if (!nonEmptyString(body.meeting_url)) {
          return failure("Meeting URL must be a valid HTTPS URL.", 400);
        }
        let meetingUrl: URL;
        try {
          meetingUrl = new URL(body.meeting_url);
        } catch {
          return failure("Meeting URL must be a valid HTTPS URL.", 400);
        }
        if (
          meetingUrl.protocol !== "https:" ||
          meetingUrl.username ||
          meetingUrl.password
        ) {
          return failure("Meeting URL must be a valid HTTPS URL.", 400);
        }
        consultationRequest.meeting_url = meetingUrl.toString();
      }

      consultationRequest.status = body.status;
      consultationRequest.response_source = isDemoAction ? "DEMO" : "HOSPITAL";
      consultationRequest.response_note = note.trim() || null;
      consultationRequest.meeting_at =
        typeof meetingAt === "string"
          ? new Date(meetingAt).toISOString()
          : null;
      consultationRequest.meeting_details =
        meetingDetails.trim() || null;
      appendAuditEntry({
        grant_id: grant.grant_id,
        case_id: consultationRequest.case_id,
        actor_id: actorId,
        actor_role: actorRole,
        action: `${isDemoAction ? "DEMO_" : "HOSPITAL_"}${body.status}_CONSULTATION_REQUEST`,
        resource_id: consultationRequest.request_id,
      });
      return NextResponse.json({
        request: consultationRequest,
        requests: store.consultationRequests.filter(
          (entry) => entry.case_id === consultationRequest.case_id
        ),
        consentGrants: store.consentGrants.filter(
          (entry) => entry.case_id === consultationRequest.case_id
        ),
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === consultationRequest.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "request_consultation") {
      if (
        !nonEmptyString(body.case_id) ||
        !nonEmptyString(body.hospital_id) ||
        !nonEmptyString(body.preferred_at) ||
        !nonEmptyString(body.reason) ||
        body.consent_to_share_request !== true
      ) {
        return failure(
          "case_id, hospital_id, a preferred date/time, a reason, and consent to share the request are required.",
          400
        );
      }

      const medicalCase = findMedicalCase(body.case_id.trim());
      if (!medicalCase) return failure("Case not found.", 404);
      const hospital = HOSPITAL_DIRECTORY.find(
        (entry) => entry.id === body.hospital_id
      );
      if (!hospital) return failure("Selected hospital was not found.", 404);

      const preferredAtTimestamp = Date.parse(body.preferred_at);
      if (
        !Number.isFinite(preferredAtTimestamp) ||
        preferredAtTimestamp <= Date.now()
      ) {
        return failure("Preferred consultation time must be in the future.", 400);
      }
      const reason = body.reason.trim();
      if (reason.length < 3 || reason.length > 1000) {
        return failure("Consultation reason must be 3 to 1,000 characters.", 400);
      }
      const doctorName =
        body.doctor_name === undefined || body.doctor_name === ""
          ? null
          : nonEmptyString(body.doctor_name) &&
              body.doctor_name.trim().length <= 150
            ? body.doctor_name.trim()
            : null;
      if (body.doctor_name && !doctorName) {
        return failure("Doctor name must be 150 characters or fewer.", 400);
      }

      let linkedQuoteId: string | null = null;
      if (body.quote_id !== undefined && body.quote_id !== "") {
        if (!nonEmptyString(body.quote_id)) {
          return failure("quote_id must be a non-empty string.", 400);
        }
        const quote = store.hospitalQuotes.find(
          (entry) =>
            entry.quote_id === body.quote_id &&
            entry.case_id === medicalCase.case_id &&
            entry.hospital_id === hospital.id
        );
        if (!quote) {
          return failure(
            "The selected quote must belong to this case and hospital.",
            409
          );
        }
        linkedQuoteId = quote.quote_id;
      }

      const now = new Date().toISOString();
      let grant = store.consentGrants.find(
        (entry) =>
          entry.case_id === medicalCase.case_id &&
          entry.patient_id === medicalCase.patient_id &&
          entry.grantee_type === "HOSPITAL_CONSULTANT" &&
          entry.grantee_id === hospital.id &&
          entry.status === "ACTIVE" &&
          entry.allowed_scopes.includes(APPOINTMENT_SCOPE) &&
          entry.allowed_scopes.includes("PATIENT_IDENTITY")
      );
      if (!grant) {
        grant = {
          grant_id: `GRT-${randomUUID()}`,
          patient_id: medicalCase.patient_id,
          case_id: medicalCase.case_id,
          grantee_type: "HOSPITAL_CONSULTANT",
          grantee_id: hospital.id,
          grantee_name: `${hospital.name} appointment team`,
          allowed_scopes: [APPOINTMENT_SCOPE, "PATIENT_IDENTITY"],
          status: "ACTIVE",
          granted_at: now,
          revoked_at: null,
        };
        store.consentGrants.unshift(grant);
        appendAuditEntry({
          grant_id: grant.grant_id,
          case_id: medicalCase.case_id,
          actor_id: medicalCase.patient_id,
          actor_role: "PATIENT",
          action: "GRANT_CONSULTATION_APPOINTMENT_CONSENT",
          resource_id: `${grant.grant_id}:${APPOINTMENT_SCOPE}`,
        });
      }

      const consultationRequest: ConsultationRequest = {
        request_id: `CREQ-${randomUUID()}`,
        case_id: medicalCase.case_id,
        patient_alias: medicalCase.patient_alias,
        patient_age_years: medicalCase.age_years,
        quote_id: linkedQuoteId,
        hospital_id: hospital.id,
        hospital_name: hospital.name,
        requested_procedure: medicalCase.target_procedure,
        doctor_name: doctorName,
        preferred_at: new Date(preferredAtTimestamp).toISOString(),
        reason,
        status: "REQUESTED",
        requested_at: now,
        response_note: null,
        consent_grant_id: grant.grant_id,
        response_source: null,
        meeting_at: null,
        meeting_details: null,
        meeting_url: null,
      };
      store.consultationRequests.unshift(consultationRequest);
      appendAuditEntry({
        grant_id: grant.grant_id,
        case_id: medicalCase.case_id,
        actor_id: medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "REQUEST_DOCTOR_CONSULTATION",
        resource_id: consultationRequest.request_id,
      });
      return NextResponse.json({
        request: consultationRequest,
        requests: store.consultationRequests.filter(
          (entry) => entry.case_id === medicalCase.case_id
        ),
        consentGrants: store.consentGrants.filter(
          (entry) => entry.case_id === medicalCase.case_id
        ),
        auditLog: store.auditLog.filter(
          (entry) => entry.case_id === medicalCase.case_id
        ),
        auditIntegrity: getAuditIntegritySummary(),
      });
    }

    if (body.action === "publish_slots") {
      const hospitalId = getConsultationProviderHospitalId();
      if (!hospitalId || !process.env.HOSPITAL_CONSULTATION_API_TOKEN) {
        return failure("Hospital calendar access is not configured.", 503);
      }
      if (!hasConsultationProviderToken(request)) {
        return failure("Hospital consultation authentication failed.", 401);
      }
      if (!Array.isArray(body.slots) || body.slots.length < 1 || body.slots.length > 50) {
        return failure("Publish between 1 and 50 live calendar slots.", 400);
      }

      const normalizedSlots: Array<{ starts_at: string; ends_at: string }> = [];
      for (const item of body.slots) {
        if (
          !item ||
          typeof item !== "object" ||
          !("starts_at" in item) ||
          !("ends_at" in item) ||
          !isValidFutureSlot(item.starts_at) ||
          typeof item.ends_at !== "string" ||
          !Number.isFinite(Date.parse(item.ends_at))
        ) {
          return failure("Each slot requires future ISO start and end times.", 400);
        }
        const startsAt = Date.parse(item.starts_at);
        const endsAt = Date.parse(item.ends_at);
        if (
          endsAt - startsAt < 60 * 1000 ||
          endsAt - startsAt > 4 * 60 * 60 * 1000
        ) {
          return failure("A slot must last between 1 minute and 4 hours.", 400);
        }
        if (
          normalizedSlots.some(
            (slot) =>
              startsAt < Date.parse(slot.ends_at) &&
              endsAt > Date.parse(slot.starts_at)
          ) ||
          store.consultationSlots.some(
            (slot) => slot.hospital_id === hospitalId && overlaps(startsAt, endsAt, slot)
          )
        ) {
          return failure("Published slots cannot overlap existing calendar availability.", 409);
        }
        normalizedSlots.push({
          starts_at: new Date(startsAt).toISOString(),
          ends_at: new Date(endsAt).toISOString(),
        });
      }

      const published: ConsultationAppointmentSlot[] = normalizedSlots.map(
        (slot) => ({
          slot_id: `SLOT-${randomUUID()}`,
          hospital_id: hospitalId,
          starts_at: slot.starts_at,
          ends_at: slot.ends_at,
          status: "AVAILABLE",
          published_at: new Date().toISOString(),
          appointment_id: null,
        })
      );
      store.consultationSlots.push(...published);
      return NextResponse.json({ slots: published });
    }

    if (body.action === "open_consultation") {
      if (
        !nonEmptyString(body.case_id) ||
        !nonEmptyString(body.quote_id) ||
        body.consent_to_messages_and_appointments !== true ||
        !Array.isArray(body.document_ids)
      ) {
        return failure(
          "case_id, quote_id, explicit message/appointment consent, and selected document IDs are required.",
          400
        );
      }

      const context = getPaidConsultationContext(
        body.case_id.trim(),
        body.quote_id.trim()
      );
      if (!context.ok) return failure(context.error, context.status);
      if (!isConsultationProviderConfiguredFor(context.quote.hospital_id)) {
        return failure(
          "This hospital's authenticated consultation integration is not configured. No consultation consent was recorded.",
          503
        );
      }
      if (body.document_ids.length > 25) {
        return failure("Select no more than 25 documents.", 400);
      }

      if (
        !body.document_ids.every(
          (documentId): documentId is string =>
            typeof documentId === "string" &&
            store.documents.some(
              (document) =>
                document.document_id === documentId &&
                document.case_id === context.medicalCase.case_id
            )
        )
      ) {
        return failure("Every selected document must belong to this patient case.", 400);
      }
      const documentIds = [...new Set(body.document_ids)];
      if (documentIds.length > 0 && body.consent_to_documents !== true) {
        return failure(
          "Explicit consent is required before sharing selected documents.",
          400
        );
      }

      const existing = store.consultations.find(
        (entry) =>
          entry.case_id === context.medicalCase.case_id &&
          entry.quote_id === context.quote.quote_id
      );
      if (existing) {
        return NextResponse.json({
          consultation: publicConsultation(
            existing,
            Boolean(getActiveConsultationGrant(existing))
          ),
        });
      }

      const hospital = HOSPITAL_DIRECTORY.find(
        (entry) => entry.id === context.quote.hospital_id
      );
      if (!hospital) return failure("Selected hospital is not in the directory.", 404);

      const now = new Date().toISOString();
      const grantId = `GRT-${randomUUID()}`;
      const scopes = [MESSAGE_SCOPE, APPOINTMENT_SCOPE];
      if (documentIds.length > 0) scopes.push(DOCUMENT_SCOPE);
      const grant: ConsentGrant = {
        grant_id: grantId,
        patient_id: context.medicalCase.patient_id,
        case_id: context.medicalCase.case_id,
        grantee_type: "HOSPITAL_CONSULTANT",
        grantee_id: hospital.id,
        grantee_name: `${hospital.name} care team`,
        allowed_scopes: scopes,
        status: "ACTIVE",
        granted_at: now,
        revoked_at: null,
      };
      const consultation: HospitalConsultation = {
        consultation_id: `CONS-${randomUUID()}`,
        case_id: context.medicalCase.case_id,
        quote_id: context.quote.quote_id,
        hospital_id: hospital.id,
        consent_grant_id: grantId,
        document_ids: documentIds,
        opened_at: now,
        messages: [],
        appointments: [],
      };
      store.consentGrants.unshift(grant);
      store.consultations.unshift(consultation);
      appendAuditEntry({
        grant_id: grant.grant_id,
        case_id: grant.case_id,
        actor_id: context.medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "GRANT_CONSULTATION_CONSENT",
        resource_id: `${grant.grant_id}:${scopes.join(",")}:${documentIds.join(",")}`,
      });
      appendAuditEntry({
        grant_id: grant.grant_id,
        case_id: consultation.case_id,
        actor_id: context.medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "OPEN_HOSPITAL_CONSULTATION",
        resource_id: consultation.consultation_id,
      });
      return NextResponse.json({
        consultation: publicConsultation(consultation, true),
        consentGrant: grant,
      });
    }

    if (body.action === "patient_message") {
      if (!nonEmptyString(body.consultation_id) || !nonEmptyString(body.message)) {
        return failure("consultation_id and message are required.", 400);
      }
      const messageText = body.message.trim();
      if (messageText.length > 4000) {
        return failure("Messages must be 4,000 characters or fewer.", 400);
      }
      const consultation = getConsultation(body.consultation_id.trim());
      if (!consultation) return failure("Consultation not found.", 404);
      const context = getPaidConsultationContext(
        consultation.case_id,
        consultation.quote_id
      );
      if (!context.ok) return failure(context.error, context.status);
      const allowed = verifyConsultationConsent(
        consultation,
        MESSAGE_SCOPE,
        context.medicalCase.patient_id,
        "PATIENT",
        "PATIENT_SEND_CONSULTATION_MESSAGE",
        consultation.consultation_id
      );
      if (!allowed) {
        return failure("Message sending is blocked because hospital consultation consent is inactive.", 403);
      }

      const message: ConsultationMessage = {
        message_id: `MSG-${randomUUID()}`,
        consultation_id: consultation.consultation_id,
        sender_role: "PATIENT",
        sender_id: context.medicalCase.patient_id,
        message: messageText,
        sent_at: new Date().toISOString(),
      };
      consultation.messages.push(message);
      appendAuditEntry({
        grant_id: consultation.consent_grant_id,
        case_id: consultation.case_id,
        actor_id: context.medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "WRITE_CONSULTATION_MESSAGE",
        resource_id: message.message_id,
      });
      return NextResponse.json({ message });
    }

    if (
      body.action === "provider_message" ||
      body.action === "provider_confirm_appointment" ||
      body.action === "provider_decline_appointment"
    ) {
      const hospitalId = getConsultationProviderHospitalId();
      if (!hospitalId || !process.env.HOSPITAL_CONSULTATION_API_TOKEN) {
        return failure("Hospital consultation access is not configured.", 503);
      }
      if (!hasConsultationProviderToken(request)) {
        return failure("Hospital consultation authentication failed.", 401);
      }
      if (!nonEmptyString(body.consultation_id)) {
        return failure("consultation_id is required.", 400);
      }
      const consultation = getConsultation(body.consultation_id);
      if (!consultation || consultation.hospital_id !== hospitalId) {
        return failure("Consultation not found for this hospital.", 404);
      }
      const context = getPaidConsultationContext(
        consultation.case_id,
        consultation.quote_id
      );
      if (!context.ok) return failure(context.error, context.status);

      if (body.action === "provider_message") {
        if (!nonEmptyString(body.message)) {
          return failure("message is required.", 400);
        }
        const messageText = body.message.trim();
        if (messageText.length > 4000) {
          return failure("Messages must be 4,000 characters or fewer.", 400);
        }
        const allowed = verifyConsultationConsent(
          consultation,
          MESSAGE_SCOPE,
          hospitalId,
          "HOSPITAL_PROVIDER",
          "PROVIDER_SEND_CONSULTATION_MESSAGE",
          consultation.consultation_id
        );
        if (!allowed) {
          return failure("Message sending is blocked because active consent is absent or revoked.", 403);
        }
        const message: ConsultationMessage = {
          message_id: `MSG-${randomUUID()}`,
          consultation_id: consultation.consultation_id,
          sender_role: "HOSPITAL_TEAM",
          sender_id: hospitalId,
          message: messageText,
          sent_at: new Date().toISOString(),
        };
        consultation.messages.push(message);
        appendAuditEntry({
          grant_id: consultation.consent_grant_id,
          case_id: consultation.case_id,
          actor_id: hospitalId,
          actor_role: "HOSPITAL_PROVIDER",
          action: "WRITE_CONSULTATION_MESSAGE",
          resource_id: message.message_id,
        });
        return NextResponse.json({ message });
      }

      if (!nonEmptyString(body.appointment_id)) {
        return failure("appointment_id is required.", 400);
      }
      const appointment = consultation.appointments.find(
        (entry) => entry.appointment_id === body.appointment_id
      );
      if (!appointment || appointment.status !== "REQUESTED") {
        return failure("A pending appointment request was not found.", 404);
      }
      const allowed = verifyConsultationConsent(
        consultation,
        APPOINTMENT_SCOPE,
        hospitalId,
        "HOSPITAL_PROVIDER",
        "PROVIDER_RESPOND_TO_APPOINTMENT_REQUEST",
        appointment.appointment_id
      );
      if (!allowed) {
        return failure("Appointment access is blocked because active consent is absent or revoked.", 403);
      }
      const slot = store.consultationSlots.find(
        (entry) => entry.slot_id === appointment.slot_id
      );
      if (!slot || slot.hospital_id !== hospitalId) {
        return failure("The requested calendar slot is no longer available.", 409);
      }

      if (body.action === "provider_decline_appointment") {
        appointment.status = "DECLINED";
        slot.status = "AVAILABLE";
        slot.appointment_id = null;
        appendAuditEntry({
          grant_id: consultation.consent_grant_id,
          case_id: consultation.case_id,
          actor_id: hospitalId,
          actor_role: "HOSPITAL_PROVIDER",
          action: "DECLINE_CONSULTATION_APPOINTMENT",
          resource_id: appointment.appointment_id,
        });
        return NextResponse.json({ appointment });
      }

      const hospitalPayment = findPaidHospitalTreatmentPayment(
        consultation.case_id,
        consultation.quote_id,
        consultation.hospital_id
      );
      if (!hospitalPayment) {
        return failure(
          "A captured and settled hospital treatment payment is required before appointment confirmation.",
          402
        );
      }
      try {
        if (!(await verifyHospitalRouteSettlement(hospitalPayment))) {
          return failure(
            "Razorpay Route has not confirmed settlement to the hospital. Appointment confirmation is blocked.",
            402
          );
        }
      } catch (error) {
        console.error("Hospital appointment payment verification failed:", error);
        return failure(
          "Razorpay could not verify hospital settlement. Appointment confirmation is blocked.",
          502
        );
      }

      if (
        !nonEmptyString(body.meeting_url) ||
        !nonEmptyString(body.meeting_reference) ||
        body.meeting_reference.length > 200
      ) {
        return failure(
          "A confirmed appointment requires a provider-issued HTTPS meeting URL and reference.",
          400
        );
      }
      let meetingUrl: URL;
      try {
        meetingUrl = new URL(body.meeting_url);
      } catch {
        return failure("meeting_url must be a valid HTTPS URL.", 400);
      }
      if (
        meetingUrl.protocol !== "https:" ||
        meetingUrl.username ||
        meetingUrl.password
      ) {
        return failure("meeting_url must be a valid HTTPS URL.", 400);
      }
      if (Date.parse(slot.starts_at) <= Date.now()) {
        return failure("The appointment slot has passed and cannot be confirmed.", 409);
      }
      appointment.status = "CONFIRMED";
      appointment.confirmed_at = new Date().toISOString();
      appointment.meeting_url = meetingUrl.toString();
      appointment.meeting_reference = body.meeting_reference.trim();
      slot.status = "BOOKED";
      slot.appointment_id = appointment.appointment_id;
      appendAuditEntry({
        grant_id: consultation.consent_grant_id,
        case_id: consultation.case_id,
        actor_id: hospitalId,
        actor_role: "HOSPITAL_PROVIDER",
        action: "CONFIRM_CONSULTATION_APPOINTMENT",
        resource_id: appointment.appointment_id,
      });
      return NextResponse.json({ appointment });
    }

    if (body.action === "request_appointment") {
      if (
        !nonEmptyString(body.consultation_id) ||
        !nonEmptyString(body.slot_id)
      ) {
        return failure("consultation_id and slot_id are required.", 400);
      }
      const consultation = getConsultation(body.consultation_id);
      if (!consultation) return failure("Consultation not found.", 404);
      const context = getPaidConsultationContext(
        consultation.case_id,
        consultation.quote_id
      );
      if (!context.ok) return failure(context.error, context.status);
      const hospitalPayment = findPaidHospitalTreatmentPayment(
        consultation.case_id,
        consultation.quote_id,
        consultation.hospital_id
      );
      if (!hospitalPayment) {
        return failure(
          "The hospital treatment payment must be captured and settled through Razorpay Route before requesting an appointment.",
          402
        );
      }
      try {
        if (!(await verifyHospitalRouteSettlement(hospitalPayment))) {
          return failure(
            "Razorpay Route has not confirmed settlement to the hospital. Appointment requests are blocked.",
            402
          );
        }
      } catch (error) {
        console.error("Hospital appointment payment verification failed:", error);
        return failure(
          "Razorpay could not verify hospital settlement. Appointment requests are blocked.",
          502
        );
      }
      const allowed = verifyConsultationConsent(
        consultation,
        APPOINTMENT_SCOPE,
        context.medicalCase.patient_id,
        "PATIENT",
        "PATIENT_REQUEST_CONSULTATION_APPOINTMENT",
        body.slot_id
      );
      if (!allowed) {
        return failure("Appointment requests are blocked because hospital consultation consent is inactive.", 403);
      }

      const slot = store.consultationSlots.find(
        (entry) =>
          entry.slot_id === body.slot_id &&
          entry.hospital_id === consultation.hospital_id
      );
      if (
        !slot ||
        slot.status !== "AVAILABLE" ||
        Date.parse(slot.starts_at) <= Date.now()
      ) {
        return failure("That provider-published calendar slot is no longer available.", 409);
      }
      const appointment: ConsultationAppointment = {
        appointment_id: `APT-${randomUUID()}`,
        consultation_id: consultation.consultation_id,
        slot_id: slot.slot_id,
        status: "REQUESTED",
        requested_at: new Date().toISOString(),
        confirmed_at: null,
        meeting_url: null,
        meeting_reference: null,
      };
      slot.status = "REQUESTED";
      slot.appointment_id = appointment.appointment_id;
      consultation.appointments.push(appointment);
      appendAuditEntry({
        grant_id: consultation.consent_grant_id,
        case_id: consultation.case_id,
        actor_id: context.medicalCase.patient_id,
        actor_role: "PATIENT",
        action: "REQUEST_CONSULTATION_APPOINTMENT",
        resource_id: appointment.appointment_id,
      });
      return NextResponse.json({ appointment });
    }

    return failure("Unsupported consultation action.", 400);
  } catch (error) {
    console.error("API /api/consultations error:", error);
    return failure("Consultation request could not be completed.", 500);
  }
}
