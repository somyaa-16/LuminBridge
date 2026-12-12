"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  Archive,
  ArrowRight,
  BriefcaseMedical,
  ClipboardCheck,
  HeartPulse,
  ShieldCheck,
} from "lucide-react";
import { CasePassportTab } from "./CasePassportTab";
import { HospitalDiscoveryTab } from "./HospitalDiscoveryTab";
import { CareLoopTab } from "./CareLoopTab";
import { ConsentVaultTab } from "./ConsentVaultTab";
import { SurgeonPortalTab } from "./SurgeonPortalTab";
import { LumiChatbot, type LumiTabId } from "./LumiChatbot";
import { CaseIntakeForm, type CaseIntakePayload } from "./CaseIntakeForm";
import type {
  AuditLogEntry,
  CheckinSubmission,
  ConsentGrant,
  ConsentStatus,
  EscalationEvaluation,
  EmotionalWellbeingOption,
  HospitalBid,
  HospitalConsultation,
  HospitalQuoteRequest,
  ConsultationRequest,
  ConsultationAppointmentSlot,
  MedicalCase,
  PassportField,
  SourceDocument,
  VerificationStatus,
  MedicationAdherenceOption,
  MobilityStatusOption,
  NutritionStatusOption,
  PhysiotherapyStatusOption,
  SleepQualityOption,
  WoundStatusOption,
} from "@/lib/types";
import type { ClinicalHandoffPackage } from "@/lib/fhir-handoff";

type TabId = LumiTabId;

type SavedIntake = CaseIntakePayload & { case_id?: string };

type ConsentResponse = {
  error?: string;
  consentGrants?: ConsentGrant[];
  auditLog?: AuditLogEntry[];
  auditIntegrity?: {
    valid: boolean;
    checked_count: number;
    broken_at_audit_id: string | null;
  };
};

class ApiResponseError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "ApiResponseError";
  }
}

class CasePassportNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CasePassportNotFoundError";
  }
}

function forCase<T extends { case_id: string }>(
  entries: T[] | undefined,
  caseId: string
): T[] {
  return (entries ?? []).filter((entry) => entry.case_id === caseId);
}

async function readConsentResponse(
  response: Response
): Promise<ConsentResponse> {
  const text = await response.text();
  try {
    return JSON.parse(text) as ConsentResponse;
  } catch {
    throw new Error(
      `The consent service returned an unreadable response (${response.status}). Please try again.`
    );
  }
}

const tabs: Array<{
  id: TabId;
  label: string;
  icon: typeof ClipboardCheck;
}> = [
  { id: "passport", label: "Case Passport", icon: ClipboardCheck },
  { id: "bids", label: "Hospital Discovery", icon: BriefcaseMedical },
  { id: "care", label: "Care Loop", icon: HeartPulse },
  { id: "consent", label: "Consent Vault", icon: ShieldCheck },
  { id: "surgeon", label: "Surgeon Portal", icon: Archive },
];

export function LuminBridgeApp() {
  const [activeTab, setActiveTab] = useState<TabId>("passport");
  const [medicalCase, setMedicalCase] = useState<MedicalCase | null>(null);
  const [documents, setDocuments] = useState<SourceDocument[]>([]);
  const [fields, setFields] = useState<PassportField[]>([]);
  const [consentGrants, setConsentGrants] = useState<ConsentGrant[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [auditIntegrity, setAuditIntegrity] = useState({
    valid: true,
    checked_count: 0,
    broken_at_audit_id: null as string | null,
  });
  const [hospitalQuotes, setHospitalQuotes] = useState<HospitalQuoteRequest[]>([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(null);
  const [consultationRequests, setConsultationRequests] =
    useState<ConsultationRequest[]>([]);
  const [hospitalBids, setHospitalBids] = useState<HospitalBid[]>([]);
  const [consultations, setConsultations] =
    useState<HospitalConsultation[]>([]);
  const [consultationSlots, setConsultationSlots] =
    useState<ConsultationAppointmentSlot[]>([]);
  const [checkins, setCheckins] = useState<CheckinSubmission[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let savedIntake: SavedIntake | null = null;
    const saved = window.localStorage.getItem("luminbridge-intake");
    if (saved) {
      try {
        savedIntake = JSON.parse(saved) as SavedIntake;
      } catch {
        window.localStorage.removeItem("luminbridge-intake");
      }
    }

    fetch("/api/state", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load LuminBridge state");
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const matchedCase = savedIntake
          ? data.cases?.find(
              (entry: MedicalCase) =>
                (savedIntake?.case_id &&
                  entry.case_id === savedIntake.case_id) ||
                (entry.patient_alias ===
                  `${savedIntake?.patient_name} (${savedIntake?.home_country})` &&
                  entry.target_procedure === savedIntake?.target_procedure &&
                  entry.age_years === savedIntake?.age_years &&
                  entry.sex_at_birth === savedIntake?.sex_at_birth)
            ) ?? null
          : null;

        if (matchedCase) {
          setMedicalCase(matchedCase);
          setDocuments(forCase(data.documents, matchedCase.case_id));
          setFields(forCase(data.fields, matchedCase.case_id));
          setConsentGrants(forCase(data.consentGrants, matchedCase.case_id));
          setAuditLog(forCase(data.auditLog, matchedCase.case_id));
          if (savedIntake && !savedIntake.case_id) {
            window.localStorage.setItem(
              "luminbridge-intake",
              JSON.stringify({ ...savedIntake, case_id: matchedCase.case_id })
            );
          }
        } else {
          setMedicalCase(null);
          setDocuments([]);
          setFields([]);
          setConsentGrants([]);
          setAuditLog([]);
        }
        setHospitalBids(data.bids ?? []);
        setCheckins(
          matchedCase
            ? forCase(data.checkins as CheckinSubmission[] | undefined, matchedCase.case_id)
            : []
        );
        setAuditIntegrity(
          data.auditIntegrity ?? {
            valid: true,
            checked_count: 0,
            broken_at_audit_id: null,
          }
        );
        if (savedIntake && !matchedCase) {
          fetch("/api/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "create_case",
              case_id: savedIntake.case_id,
              patient_name: savedIntake.patient_name,
              age_years: savedIntake.age_years,
              sex_at_birth: savedIntake.sex_at_birth,
              home_country: savedIntake.home_country,
              target_procedure: savedIntake.target_procedure,
              medical_condition: savedIntake.medical_condition,
              comorbidities: savedIntake.medical_history,
              medications: savedIntake.medications,
              allergies: savedIntake.allergies,
              clinical_notes: savedIntake.clinical_notes,
            }),
          })
            .then(async (response) => {
              const restored = await response.json();
              if (!response.ok) {
                throw new Error(
                  restored.error || "Unable to restore the saved Case Passport."
                );
              }
              return restored;
            })
            .then((restored) => {
              if (!cancelled && restored?.medicalCase) {
                const caseId = restored.medicalCase.case_id;
                setMedicalCase(restored.medicalCase);
                setDocuments(forCase(restored.documents, caseId));
                setFields(forCase(restored.fields, caseId));
                setConsentGrants(forCase(restored.consentGrants, caseId));
                setAuditLog(forCase(restored.auditLog, caseId));
                window.localStorage.setItem(
                  "luminbridge-intake",
                  JSON.stringify({ ...savedIntake, case_id: caseId })
                );
              }
            })
            .catch((reason) => {
              if (!cancelled) {
                setError(
                  reason instanceof Error
                    ? reason.message
                    : "Unable to restore this case."
                );
              }
            });
        }
      })
      .catch((reason) => {
        if (cancelled) return;
        setError(
          reason instanceof Error ? reason.message : "Unable to load app"
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const caseId = medicalCase?.case_id;
    if (!caseId) return;

    let cancelled = false;
    fetch(`/api/quotes?case_id=${encodeURIComponent(caseId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load quotes");
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        const loadedQuotes = data.quotes ?? [];
        setHospitalQuotes(loadedQuotes);
        setSelectedHospitalId(
          (current) =>
            current ??
            loadedQuotes.find(
              (quote: HospitalQuoteRequest) => quote.status === "PRICE_LOCKED"
            )?.hospital_id ??
            loadedQuotes.find(
              (quote: HospitalQuoteRequest) => quote.status === "CONFIRMED"
            )?.hospital_id ??
            loadedQuotes.find(
              (quote: HospitalQuoteRequest) => quote.status === "REQUESTED"
            )?.hospital_id ??
            null
        );
        if (data.auditLog) setAuditLog(data.auditLog);
        if (data.auditIntegrity) setAuditIntegrity(data.auditIntegrity);
      })
      .catch((reason) => {
        if (cancelled) return;
        setError(
          reason instanceof Error ? reason.message : "Unable to load quotes"
        );
      });

    return () => {
      cancelled = true;
    };
  }, [medicalCase?.case_id]);

  useEffect(() => {
    const caseId = medicalCase?.case_id;
    if (!caseId) return;

    let cancelled = false;
    fetch(`/api/consultations?case_id=${encodeURIComponent(caseId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Unable to load consultation requests.");
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setConsultationRequests(data.requests ?? []);
        if (data.auditLog) setAuditLog(forCase(data.auditLog, caseId));
        if (data.auditIntegrity) setAuditIntegrity(data.auditIntegrity);
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to load consultation requests."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [medicalCase?.case_id]);

  useEffect(() => {
    const caseId = medicalCase?.case_id;
    if (!caseId) {
      return;
    }

    let cancelled = false;
    const relevantQuotes = hospitalQuotes.filter(
      (quote) => quote.status === "CONFIRMED" || quote.status === "PRICE_LOCKED"
    );

    if (relevantQuotes.length === 0) {
      void Promise.resolve().then(() => {
        if (!cancelled) {
          setConsultations([]);
          setConsultationSlots([]);
        }
      });
      return;
    }

    Promise.all(
      relevantQuotes.map(async (quote) => {
        const response = await fetch(
          `/api/consultations?case_id=${encodeURIComponent(caseId)}&quote_id=${encodeURIComponent(quote.quote_id)}`,
          { cache: "no-store" }
        );
        const data = await response.json();
        return response.ok
          ? {
              consultation: data.consultation as HospitalConsultation | null,
              slots: (data.slots ?? []) as ConsultationAppointmentSlot[],
            }
          : { consultation: null, slots: [] };
      })
    )
      .then((results) => {
        if (cancelled) return;
        setConsultations(
          results.flatMap((result) =>
            result.consultation ? [result.consultation] : []
          )
        );
        setConsultationSlots(
          results.flatMap((result) => result.slots)
        );
      })
      .catch(() => {
        if (cancelled) return;
        setConsultations([]);
        setConsultationSlots([]);
      });

    return () => {
      cancelled = true;
    };
  }, [medicalCase?.case_id, hospitalQuotes]);

  useEffect(() => {
    if (!medicalCase) return;
    fetch(
      `/api/care-loop?case_id=${encodeURIComponent(medicalCase.case_id)}`,
      { cache: "no-store" }
    )
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data?.checkins) setCheckins(data.checkins);
      })
      .catch(() => setCheckins([]));
  }, [medicalCase]);

  const runAction = async (url: string, body: object) => {
    setBusy(true);
    setError(null);
    try {
      const request: RequestInit = {
        method: "POST",
      };
      if (body instanceof FormData) {
        request.body = body;
      } else {
        request.headers = { "Content-Type": "application/json" };
        request.body = JSON.stringify(body);
      }
      const response = await fetch(url, request);
      const data = await response.json();
      if (!response.ok) {
        throw new ApiResponseError(
          data.error || "Action could not be completed",
          response.status
        );
      }
      if (data.medicalCase) setMedicalCase(data.medicalCase);
      if (data.case) setMedicalCase(data.case);
      const activeCaseId =
        data.medicalCase?.case_id ?? data.case?.case_id ?? medicalCase?.case_id;
      if (data.documents && activeCaseId) {
        setDocuments(forCase(data.documents, activeCaseId));
      }
      if (data.fields && activeCaseId) {
        setFields(forCase(data.fields, activeCaseId));
      }
      if (data.field) {
        setFields((previous) =>
          previous.map((field) =>
            field.field_id === data.field.field_id ? data.field : field
          )
        );
      }
      if (data.consentGrants && activeCaseId) {
        setConsentGrants(forCase(data.consentGrants, activeCaseId));
      }
      if (data.auditLog && activeCaseId) {
        setAuditLog(forCase(data.auditLog, activeCaseId));
      }
      if (data.auditIntegrity) setAuditIntegrity(data.auditIntegrity);
      if (data.quotes) setHospitalQuotes(data.quotes);
      if (data.requests) setConsultationRequests(data.requests);
      if (data.request) {
        setConsultationRequests((current) => [
          data.request,
          ...current.filter(
            (request) => request.request_id !== data.request.request_id
          ),
        ]);
      }
      if (data.checkins) setCheckins(data.checkins);
      return data;
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyField = async (
    fieldId: string,
    status: VerificationStatus,
    editedValue?: Record<string, string>
  ) => {
    await runAction("/api/state", {
      action: "verify_field",
      field_id: fieldId,
      verification_status: status,
      edited_value: editedValue,
    }).catch((reason) =>
      setError(reason instanceof Error ? reason.message : "Verification failed")
    );
  };

  const handleExtractRecord = async (payload: {
    case_id: string;
    document_title: string;
    doc_type: string;
    document_text: string;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Extraction failed");
      setDocuments(
        data.documents && medicalCase
          ? forCase(data.documents, medicalCase.case_id)
          : documents
      );
      setFields(
        data.fields && medicalCase
          ? forCase(data.fields, medicalCase.case_id)
          : fields
      );
      setAuditLog(
        data.auditLog && medicalCase
          ? forCase(data.auditLog, medicalCase.case_id)
          : auditLog
      );
      setAuditIntegrity(data.auditIntegrity ?? auditIntegrity);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Extraction failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCase = async (payload: CaseIntakePayload) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_case",
          patient_name: payload.patient_name,
          age_years: payload.age_years,
          sex_at_birth: payload.sex_at_birth,
          home_country: payload.home_country,
          target_procedure: payload.target_procedure,
          medical_condition: payload.medical_condition,
          comorbidities: payload.medical_history,
          medications: payload.medications,
          allergies: payload.allergies,
          clinical_notes: payload.clinical_notes,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create case");

      window.localStorage.setItem(
        "luminbridge-intake",
        JSON.stringify({ ...payload, case_id: data.medicalCase.case_id })
      );
      setMedicalCase(data.medicalCase);
      setDocuments(forCase(data.documents, data.medicalCase.case_id));
      setFields(forCase(data.fields, data.medicalCase.case_id));
      setConsentGrants(
        forCase(data.consentGrants, data.medicalCase.case_id)
      );
      setHospitalQuotes([]);
      setSelectedHospitalId(null);
      setConsultationRequests([]);
      setAuditLog(forCase(data.auditLog, data.medicalCase.case_id));
      setAuditIntegrity(data.auditIntegrity ?? auditIntegrity);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create case");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleConsent = async (
    grantId: string,
    nextStatus: ConsentStatus
  ) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_id: grantId, status: nextStatus }),
      });
      const data = await readConsentResponse(response);
      if (!response.ok) throw new Error(data.error || "Consent update failed");
      const activeCaseId = medicalCase?.case_id;
      if (activeCaseId && data.consentGrants) {
        setConsentGrants(forCase(data.consentGrants, activeCaseId));
      }
      if (activeCaseId && data.auditLog) {
        setAuditLog(forCase(data.auditLog, activeCaseId));
      }
      setAuditIntegrity(data.auditIntegrity ?? auditIntegrity);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Consent update failed");
    } finally {
      setBusy(false);
    }
  };

  const restoreSavedCase = async (caseId: string): Promise<boolean> => {
    const saved = window.localStorage.getItem("luminbridge-intake");
    if (!saved) return false;

    let savedIntake: SavedIntake;
    try {
      savedIntake = JSON.parse(saved) as SavedIntake;
    } catch {
      return false;
    }

    if (
      !savedIntake.patient_name?.trim() ||
      !Number.isInteger(savedIntake.age_years) ||
      !savedIntake.sex_at_birth?.trim() ||
      !savedIntake.home_country?.trim() ||
      !savedIntake.target_procedure?.trim() ||
      !savedIntake.medical_condition?.trim()
    ) {
      return false;
    }

    const matchesCurrentCase =
      savedIntake.case_id === caseId ||
      (!savedIntake.case_id &&
        `${savedIntake.patient_name} (${savedIntake.home_country})` ===
          medicalCase?.patient_alias &&
        savedIntake.target_procedure === medicalCase?.target_procedure &&
        savedIntake.age_years === medicalCase?.age_years &&
        savedIntake.sex_at_birth === medicalCase?.sex_at_birth);
    if (!matchesCurrentCase) {
      return false;
    }

    const response = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_case",
        case_id: caseId,
        patient_name: savedIntake.patient_name,
        age_years: savedIntake.age_years,
        sex_at_birth: savedIntake.sex_at_birth,
        home_country: savedIntake.home_country,
        target_procedure: savedIntake.target_procedure,
        medical_condition: savedIntake.medical_condition,
        comorbidities: savedIntake.medical_history,
        medications: savedIntake.medications,
        allergies: savedIntake.allergies,
        clinical_notes: savedIntake.clinical_notes,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Unable to restore the Case Passport.");
    }
    if (data.medicalCase?.case_id !== caseId) {
      throw new Error("The restored Case Passport did not match this request.");
    }

    setMedicalCase(data.medicalCase);
    setDocuments(forCase(data.documents, caseId));
    setFields(forCase(data.fields, caseId));
    setConsentGrants(forCase(data.consentGrants, caseId));
    setAuditLog(forCase(data.auditLog, caseId));
    setAuditIntegrity(data.auditIntegrity ?? auditIntegrity);
    window.localStorage.setItem(
      "luminbridge-intake",
      JSON.stringify({ ...savedIntake, case_id: caseId })
    );
    return true;
  };

  const handleQuoteRequest = async (hospitalId: string) => {
    if (!medicalCase) {
      throw new CasePassportNotFoundError(
        "Create a Case Passport before requesting a hospital quote."
      );
    }

    setSelectedHospitalId(hospitalId);
    const requestQuote = () =>
      runAction("/api/quotes", {
        action: "request_quote",
        case_id: medicalCase.case_id,
        hospital_id: hospitalId,
      });

    try {
      await requestQuote();
    } catch (reason) {
      if (
        !(reason instanceof ApiResponseError) ||
        reason.status !== 404 ||
        !/case passport|case not found/i.test(reason.message)
      ) {
        throw reason;
      }

      try {
        if (await restoreSavedCase(medicalCase.case_id)) {
          await requestQuote();
          return;
        }
      } catch (restoreError) {
        throw new CasePassportNotFoundError(
          restoreError instanceof Error
            ? restoreError.message
            : "Your Case Passport could not be restored."
        );
      }

      throw new CasePassportNotFoundError(
        "Your Case Passport could not be found. Create a new Case Passport before requesting a quote."
      );
    }
  };

  const handleStartNewCase = () => {
    setMedicalCase(null);
    setDocuments([]);
    setFields([]);
    setConsentGrants([]);
    setAuditLog([]);
    setHospitalQuotes([]);
    setSelectedHospitalId(null);
    setConsultationRequests([]);
    setConsultations([]);
    setConsultationSlots([]);
    setActiveTab("passport");
    setError(null);
  };

  const handleQuoteLock = async (quoteId: string) => {
    if (!medicalCase) {
      throw new CasePassportNotFoundError(
        "Create a Case Passport before locking a hospital quote."
      );
    }
    const quote = hospitalQuotes.find((entry) => entry.quote_id === quoteId);
    if (!quote || quote.case_id !== medicalCase.case_id) {
      throw new Error("The selected quote is not linked to this Case Passport.");
    }
    setSelectedHospitalId(quote.hospital_id);
    await runAction("/api/quotes", {
      action: "lock_quote",
      case_id: medicalCase.case_id,
      quote_id: quoteId,
    });
  };

  const handleConsultationRequest = async (payload: {
    hospital_id: string;
    quote_id?: string;
    doctor_name?: string;
    preferred_at: string;
    reason: string;
    consent_to_share_request: true;
  }) => {
    if (!medicalCase) throw new Error("Create a case before requesting a consultation.");
    setSelectedHospitalId(payload.hospital_id);
    await runAction("/api/consultations", {
      action: "request_consultation",
      case_id: medicalCase.case_id,
      ...payload,
    });
  };

  const handleUpdateConsultationRequest = async (
    requestId: string,
    status: "ACCEPTED" | "REJECTED" | "SCHEDULED",
    details?: {
      meeting_at?: string;
      doctor_name?: string;
      meeting_details?: string;
    }
  ) => {
    await runAction("/api/consultations", {
      action: "demo_update_consultation_request",
      request_id: requestId,
      status,
      ...details,
    });
  };

  const handleSubmitCheckin = async (payload: {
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
    wound_photo?: File | null;
    wound_photo_name?: string | null;
    patient_notes?: string;
    wound_redness_expanding: boolean;
    shortness_of_breath: boolean;
    unusual_symptoms_reported: boolean;
    medication_side_effects_reported: boolean;
  }): Promise<EscalationEvaluation | null> => {
    try {
      const { wound_photo, ...checkinPayload } = payload;
      let requestBody: object = {
        action: "submit_checkin",
        ...checkinPayload,
      };
      if (wound_photo) {
        const formData = new FormData();
        formData.set("action", "submit_checkin");
        Object.entries(checkinPayload).forEach(([key, value]) => {
          if (value !== undefined && value !== null) {
            formData.set(key, String(value));
          }
        });
        formData.set("wound_photo", wound_photo);
        requestBody = formData;
      }
      const data = await runAction("/api/care-loop", requestBody);
      return data.evaluation ?? null;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Check-in failed");
      return null;
    }
  };

  const handleGenerateHandoff = async (
    caseId: string
  ): Promise<ClinicalHandoffPackage | null> => {
    try {
      const data = await runAction("/api/care-loop", {
        action: "generate_handoff",
        case_id: caseId,
      });
      return data.handoff ?? null;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Handoff blocked");
      return null;
    }
  };

  if (!medicalCase) {
    return (
      <main className="lb-shell lb-intake-shell">
        <aside className="lb-rail">
          <div className="lb-brand" aria-label="LuminBridge">
            <Image
              src="/luminbridge-logo.png"
              alt=""
              width={673}
              height={568}
              className="lb-brand-logo"
            />
            <div>
              <p>LuminBridge</p>
              <span>International care</span>
            </div>
          </div>
          <div className="lb-intake-sidecopy">
            <p>Start with your story</p>
            <strong>One record.<br />Every step.</strong>
          </div>
        </aside>
        <section className="lb-content">
          <div className="lb-page">
            <CaseIntakeForm
              busy={busy}
              onSubmit={handleCreateCase}
              error={error}
            />
          </div>
        </section>
        <LumiChatbot
          hasCase={false}
          onNavigate={setActiveTab}
        />
      </main>
    );
  }

  const activeTabIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === activeTab)
  );
  const currentTab = tabs[activeTabIndex];
  const nextTab = tabs[(activeTabIndex + 1) % tabs.length];
  const isLastTab = activeTabIndex === tabs.length - 1;
  const nextStepLabel =
    activeTab === "passport" ? "Compare Hospitals" : nextTab.label;

  return (
    <main className="lb-shell">
      <aside className="lb-rail">
        <div className="lb-brand" aria-label="LuminBridge">
          <Image
            src="/luminbridge-logo.png"
            alt=""
            width={673}
            height={568}
            className="lb-brand-logo"
          />
          <div>
            <p>LuminBridge</p>
            <span>International care</span>
          </div>
        </div>

        <nav className="lb-nav" aria-label="Primary">
          {tabs.map((tab, index) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`lb-nav-item ${activeTab === tab.id ? "is-active" : ""}`}
                aria-current={activeTab === tab.id ? "page" : undefined}
              >
                <span className="lb-nav-index">{String(index + 1).padStart(2, "0")}</span>
                <Icon className="lb-nav-icon" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="lb-patient">
          <div className="lb-patient-avatar">
            {medicalCase.patient_alias.charAt(0)}
          </div>
          <div>
            <p>{medicalCase.patient_alias.split(" (")[0]}</p>
            <span>{medicalCase.case_id}</span>
          </div>
          <ShieldCheck className="lb-patient-shield" />
        </div>
      </aside>

      <section className="lb-content">
        {error && (
          <div role="alert" className="lb-error">
            {error}
          </div>
        )}

        <div className="lb-page">
          <nav className="lb-step-nav" aria-label="Journey navigation">
            <div className="lb-step-nav-content">
              <div className="lb-step-nav-copy">
                <span>
                  Step {activeTabIndex + 1} of {tabs.length}
                </span>
                <strong>{currentTab.label}</strong>
                <p>
                  {isLastTab
                    ? "Review your case or return to the start."
                    : `Next: ${nextStepLabel}`}
                </p>
              </div>
              <div
                className="lb-step-nav-progress"
                role="progressbar"
                aria-label="Journey progress"
                aria-valuemin={1}
                aria-valuemax={tabs.length}
                aria-valuenow={activeTabIndex + 1}
              >
                {tabs.map((tab, index) => (
                  <span
                    key={tab.id}
                    className={index <= activeTabIndex ? "is-complete" : ""}
                  />
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab(nextTab.id)}
              aria-label={
                isLastTab
                  ? "Back to Case Passport"
                  : `Next: ${nextStepLabel}`
              }
            >
              {isLastTab
                ? "Back to Case Passport"
                : `Next: ${nextStepLabel}`}
              <ArrowRight aria-hidden="true" />
            </button>
          </nav>

          {activeTab === "passport" && (
            <CasePassportTab
              medicalCase={medicalCase}
              documents={documents}
              fields={fields}
              busy={busy}
              onVerifyField={handleVerifyField}
              onExtractRecord={handleExtractRecord}
            />
          )}
          {activeTab === "bids" && (
            <HospitalDiscoveryTab
              medicalCase={medicalCase}
              fields={fields}
              documents={documents}
              quotes={hospitalQuotes}
              consultationRequests={consultationRequests}
              consultations={consultations}
              selectedHospitalId={selectedHospitalId}
              onSelectHospital={setSelectedHospitalId}
              busy={busy}
              onRequestQuote={handleQuoteRequest}
              onLockQuote={handleQuoteLock}
              onCreateCase={handleStartNewCase}
            />
          )}
          {activeTab === "care" && (
            <CareLoopTab
              medicalCase={medicalCase}
              checkins={checkins}
              busy={busy}
              onSubmitCheckin={handleSubmitCheckin}
              onGenerateHandoff={handleGenerateHandoff}
            />
          )}
          {activeTab === "consent" && (
            <ConsentVaultTab
              grants={consentGrants}
              auditLog={auditLog}
              auditIntegrity={auditIntegrity}
              busy={busy}
              onToggleConsent={handleToggleConsent}
            />
          )}
          {activeTab === "surgeon" && (
            <SurgeonPortalTab
              medicalCase={medicalCase}
              fields={fields}
              quotes={hospitalQuotes}
              checkins={checkins}
              grants={consentGrants}
              bids={hospitalBids}
              consultations={consultations}
              slots={consultationSlots}
              consultationRequests={consultationRequests}
              selectedHospitalId={selectedHospitalId}
              onSelectHospital={setSelectedHospitalId}
              onScheduleMeeting={handleConsultationRequest}
              onUpdateConsultationRequest={handleUpdateConsultationRequest}
            />
          )}
        </div>
      </section>
      <LumiChatbot
        hasCase
        onNavigate={setActiveTab}
      />
    </main>
  );
}
