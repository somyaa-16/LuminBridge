import { useState } from "react";
import { Lock } from "lucide-react";
import type {
  CheckinSubmission,
  ConsentGrant,
  ConsultationRequest,
  ConsultationAppointmentSlot,
  HospitalBid,
  HospitalConsultation,
  HospitalQuoteRequest,
  MedicalCase,
  PassportField,
} from "@/lib/types";
import { HOSPITAL_DIRECTORY } from "@/lib/hospital-directory";

function meetingCountdown(date: Date, now = new Date()) {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const meetingDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.ceil(
    (meetingDay.getTime() - startOfToday.getTime()) / (24 * 60 * 60 * 1000)
  );
  if (days < 0) return null;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function minimumLocalDateTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function localDateTimeValue(value: string) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function consultationRequestStatus(request: ConsultationRequest) {
  if (request.status === "REQUESTED") return "Awaiting hospital response";
  const status =
    request.status === "CONFIRMED"
      ? "Scheduled"
      : request.status.charAt(0) + request.status.slice(1).toLowerCase();
  return request.response_source === "DEMO"
    ? `Demo ${status}`
    : request.response_source === "HOSPITAL"
      ? `Hospital ${status}`
      : status;
}

function hasActiveRequestConsent(
  request: ConsultationRequest,
  grants: ConsentGrant[]
) {
  return grants.some(
    (grant) =>
      grant.grant_id === request.consent_grant_id &&
      grant.case_id === request.case_id &&
      grant.grantee_type === "HOSPITAL_CONSULTANT" &&
      grant.grantee_id === request.hospital_id &&
      grant.status === "ACTIVE" &&
      grant.allowed_scopes.includes("CONSULTATION_APPOINTMENTS") &&
      grant.allowed_scopes.includes("PATIENT_IDENTITY")
  );
}

interface SurgeonPortalTabProps {
  medicalCase: MedicalCase;
  fields: PassportField[];
  quotes: HospitalQuoteRequest[];
  checkins: CheckinSubmission[];
  grants: ConsentGrant[];
  bids: HospitalBid[];
  consultations: HospitalConsultation[];
  slots: ConsultationAppointmentSlot[];
  consultationRequests: ConsultationRequest[];
  selectedHospitalId: string | null;
  onSelectHospital: (hospitalId: string) => void;
  onScheduleMeeting: (request: {
    hospital_id: string;
    quote_id?: string;
    doctor_name?: string;
    preferred_at: string;
    reason: string;
    consent_to_share_request: true;
  }) => Promise<void>;
  onUpdateConsultationRequest: (
    requestId: string,
    status: "ACCEPTED" | "REJECTED" | "SCHEDULED",
    details?: {
      meeting_at?: string;
      doctor_name?: string;
      meeting_details?: string;
    }
  ) => Promise<void>;
}

export function SurgeonPortalTab({
  medicalCase,
  fields,
  quotes,
  checkins,
  grants,
  bids,
  consultations,
  slots,
  consultationRequests,
  selectedHospitalId,
  onSelectHospital,
  onScheduleMeeting,
  onUpdateConsultationRequest,
}: SurgeonPortalTabProps) {
  const surgeonGrant = grants.find(
    (g) =>
      g.case_id === medicalCase.case_id && g.grantee_type === "TREATING_SURGEON"
  );
  const hasActiveSurgeonConsent = surgeonGrant?.status === "ACTIVE";
  const flaggedCheckins = checkins.filter((c) => c.triggered_flags.length > 0);
  const confirmedQuotes = quotes.filter((quote) =>
    ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status)
  );
  const [showMeetingDetails, setShowMeetingDetails] = useState(false);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [requestHospitalId, setRequestHospitalId] = useState(
    selectedHospitalId ??
      quotes.find((quote) => quote.status === "PRICE_LOCKED")?.hospital_id ??
      quotes.find((quote) => quote.status === "CONFIRMED")?.hospital_id ??
      quotes.find((quote) => quote.status === "REQUESTED")?.hospital_id ??
      HOSPITAL_DIRECTORY[0].id
  );
  const [preferredAt, setPreferredAt] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [consultationReason, setConsultationReason] = useState("");
  const [shareRequestConsent, setShareRequestConsent] = useState(false);
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const [updatingRequestId, setUpdatingRequestId] = useState<string | null>(null);
  const [scheduleRequestId, setScheduleRequestId] = useState<string | null>(null);
  const [scheduleMeetingAt, setScheduleMeetingAt] = useState("");
  const [scheduleMeetingDetails, setScheduleMeetingDetails] = useState("");
  const [requestActionError, setRequestActionError] = useState<string | null>(null);
  const [requestActionNotice, setRequestActionNotice] = useState<string | null>(null);
  const requestHospital = HOSPITAL_DIRECTORY.find(
    (hospital) => hospital.id === requestHospitalId
  ) ?? HOSPITAL_DIRECTORY[0];
  const requestQuote = quotes
    .filter((quote) => quote.hospital_id === requestHospital.id)
    .sort(
      (left, right) =>
        Date.parse(right.requested_at) - Date.parse(left.requested_at)
    )[0];
  const availableDoctor = bids.find(
    (bid) =>
      bid.case_id === medicalCase.case_id &&
      bid.hospital_name === requestHospital.name
  )?.surgeon_name;

  const respondToRequest = async (
    requestId: string,
    status: "ACCEPTED" | "REJECTED" | "SCHEDULED",
    details?: {
      meeting_at?: string;
      doctor_name?: string;
      meeting_details?: string;
    }
  ) => {
    setUpdatingRequestId(requestId);
    setRequestActionError(null);
    setRequestActionNotice(null);
    try {
      await onUpdateConsultationRequest(requestId, status, details);
      setRequestActionNotice(
        `Demo action saved: consultation request ${status.toLowerCase()}.`
      );
      setScheduleRequestId(null);
    } catch (reason) {
      setRequestActionError(
        reason instanceof Error
          ? reason.message
          : "Consultation request status could not be updated."
      );
    } finally {
      setUpdatingRequestId(null);
    }
  };

  const confirmedAppointments = consultations.flatMap((consultation) =>
    consultation.appointments
      .filter((appointment) => appointment.status === "CONFIRMED")
      .map((appointment) => ({
        consultation,
        appointment,
        slot: slots.find((slot) => slot.slot_id === appointment.slot_id),
      }))
  );

  const nextConfirmedMeeting = confirmedAppointments
    .filter(({ slot }) => slot && meetingCountdown(new Date(slot.starts_at)))
    .sort(
      (left, right) =>
        new Date(left.slot!.starts_at).getTime() -
        new Date(right.slot!.starts_at).getTime()
    )[0] ?? null;

  const nextConsultationRequestMeeting = consultationRequests
    .filter(
      (request) =>
        (request.status === "SCHEDULED" || request.status === "CONFIRMED") &&
        request.meeting_at &&
        meetingCountdown(new Date(request.meeting_at))
    )
    .sort(
      (left, right) =>
        new Date(left.meeting_at!).getTime() -
        new Date(right.meeting_at!).getTime()
    )[0] ?? null;

  const followUpCheckins = checkins
    .filter(
      (checkin) =>
        checkin.follow_up_appointment_at &&
        meetingCountdown(new Date(checkin.follow_up_appointment_at))
    )
    .sort(
      (left, right) =>
        new Date(left.follow_up_appointment_at!).getTime() -
        new Date(right.follow_up_appointment_at!).getTime()
    );

  const followUpMeeting =
    !nextConfirmedMeeting && followUpCheckins.length > 0
      ? followUpCheckins[0]
      : null;

  const meetingDate =
    nextConfirmedMeeting?.slot?.starts_at ??
    nextConsultationRequestMeeting?.meeting_at ??
    followUpMeeting?.follow_up_appointment_at ??
    null;
  const meetingQuote =
    nextConfirmedMeeting
      ? quotes.find(
          (quote) =>
            quote.quote_id === nextConfirmedMeeting.consultation.quote_id
        ) ?? null
      : nextConsultationRequestMeeting
        ? quotes.find(
            (quote) =>
              quote.quote_id === nextConsultationRequestMeeting.quote_id
          ) ?? null
        : confirmedQuotes[0] ?? null;
  const meetingBid = meetingQuote
    ? bids.find(
        (bid) =>
          bid.hospital_name === meetingQuote.hospital_name ||
          bid.case_id === meetingQuote.case_id
      ) ?? null
    : null;
  const meetingDoctor =
    nextConsultationRequestMeeting?.doctor_name ||
    meetingBid?.surgeon_name ||
    (meetingQuote ? "Treating Surgeon" : "Treating Surgeon");
  const meetingHospital =
    nextConsultationRequestMeeting?.hospital_name ??
    meetingQuote?.hospital_name ??
    (meetingBid?.hospital_name || "Hospital to confirm");

  return (
    <div className="space-y-8">
      {/* Editorial Header */}
      <div className="grid gap-6 border-b border-[#dfe4dc] pb-7 md:grid-cols-[1fr_320px] md:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#667169]">
            05 / Clinician workspace
          </p>
          <h1 className="mt-3 max-w-3xl font-serif text-5xl leading-[0.94] font-medium tracking-tight text-[#102019] md:text-6xl">
            Clinical context,
            <span className="block italic text-[#173e32]">clearly delivered.</span>
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#525855]">
            Review patient-verified Case Passports before activating Price-Lock,
            and acknowledge deterministic post-op escalations routed from the
            Care Loop.
          </p>
        </div>

        <div className="flex items-center gap-2.5 rounded-xl border border-[#E4E4DF] bg-white px-4 py-3 text-xs shrink-0">
          <span
            className={`h-2 w-2 rounded-full ${
              hasActiveSurgeonConsent
                ? "bg-[#11382F]"
                : "border border-[#525855] bg-transparent"
            }`}
          />
          <span className="font-semibold text-[#141715]">
            {hasActiveSurgeonConsent
              ? "Treating Surgeon Consent Active"
              : "Consent Revoked (403 Locked)"}
          </span>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
        <div className="border-b border-[#E4E4DF] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#141715]">
            Next Doctor Meeting
          </h2>
        </div>
        {meetingDate ? (
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5">
            <div>
              <p className="text-base font-semibold text-[#141715]">
                {meetingDoctor}
              </p>
              <p className="mt-1 text-xs text-[#525855]">{meetingHospital}</p>
              <p className="mt-2 text-xs text-[#525855]">
                {new Date(meetingDate).toLocaleDateString(undefined, {
                  weekday: "short",
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}{" "}
                ·{" "}
                {new Date(meetingDate).toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </p>
              <p className="mt-2 text-xs font-semibold text-[#173e32]">
                {meetingCountdown(new Date(meetingDate))}
              </p>
              {nextConsultationRequestMeeting?.response_source === "DEMO" && (
                <p className="mt-2 text-xs font-semibold text-[#9A5B00]">
                  Demo schedule · not a hospital confirmation
                </p>
              )}
              {nextConsultationRequestMeeting?.response_source === "HOSPITAL" && (
                <p className="mt-2 text-xs font-semibold text-[#173e32]">
                  Hospital confirmed
                </p>
              )}
            </div>
            <button
              type="button"
              className="rounded-lg border border-[#173e32] px-4 py-2.5 text-xs font-semibold text-[#173e32]"
              onClick={() => setShowMeetingDetails((visible) => !visible)}
              aria-expanded={showMeetingDetails}
            >
              {showMeetingDetails ? "Hide Meeting Details" : "View Meeting Details"}
            </button>
            {showMeetingDetails && (
              <div className="w-full rounded-lg bg-[#f5f7f2] px-4 py-3 text-xs text-[#525855]">
                <p>
                  {meetingDoctor} · {meetingHospital}
                </p>
                {nextConfirmedMeeting?.appointment.meeting_reference && (
                  <p className="mt-1">
                    Reference:{" "}
                    {nextConfirmedMeeting.appointment.meeting_reference}
                  </p>
                )}
                {nextConsultationRequestMeeting?.meeting_details && (
                  <p className="mt-1">
                    {nextConsultationRequestMeeting.meeting_details}
                  </p>
                )}
                {nextConsultationRequestMeeting?.response_note && (
                  <p className="mt-1">
                    Response: {nextConsultationRequestMeeting.response_note}
                  </p>
                )}
                {nextConsultationRequestMeeting?.meeting_url && (
                  <a
                    className="mt-2 inline-block font-semibold text-[#173e32] underline"
                    href={nextConsultationRequestMeeting.meeting_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open meeting link
                  </a>
                )}
                {nextConfirmedMeeting?.appointment.meeting_url && (
                  <a
                    className="mt-2 inline-block font-semibold text-[#173e32] underline"
                    href={nextConfirmedMeeting.appointment.meeting_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open meeting link
                  </a>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5">
            <div>
              <p className="text-sm font-semibold text-[#141715]">
                No Upcoming Consultation
              </p>
              <p className="mt-1 text-xs text-[#525855]">
                Schedule a meeting with a confirmed hospital team.
              </p>
            </div>
            <button
              type="button"
              className="rounded-lg bg-[#173e32] px-4 py-2.5 text-xs font-semibold text-white"
              onClick={() => {
                const hospitalId = selectedHospitalId ?? requestHospitalId;
                const hospital = HOSPITAL_DIRECTORY.find(
                  (entry) => entry.id === hospitalId
                );
                setRequestHospitalId(hospitalId);
                setDoctorName(
                  bids.find(
                    (bid) =>
                      bid.case_id === medicalCase.case_id &&
                      bid.hospital_name === hospital?.name
                  )?.surgeon_name ?? ""
                );
                setRequestError(null);
                setRequestNotice(null);
                setShowScheduleForm(true);
              }}
            >
              Schedule a Consultation
            </button>
          </div>
        )}
      </section>

      {showScheduleForm && (
        <section className="overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
          <div className="border-b border-[#E4E4DF] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#141715]">
              Consultation Request
            </h2>
            <p className="mt-1 text-xs text-[#525855]">
              Treatment: {medicalCase.target_procedure}
              {requestQuote
                ? ` · ${
                    requestQuote.status === "REQUESTED"
                      ? "Hospital request saved · quote pending"
                      : `Quote ${requestQuote.status.toLowerCase()}`
                  }`
                : ""}
            </p>
          </div>
          <form
            className="grid gap-4 p-5 md:grid-cols-2"
            onSubmit={async (event) => {
              event.preventDefault();
              setRequestSubmitting(true);
              setRequestError(null);
              setRequestNotice(null);
              try {
                await onScheduleMeeting({
                  hospital_id: requestHospital.id,
                  quote_id: requestQuote?.quote_id,
                  doctor_name: doctorName.trim() || availableDoctor,
                  preferred_at: new Date(preferredAt).toISOString(),
                  reason: consultationReason.trim(),
                  consent_to_share_request: true,
                });
                setRequestNotice(
                  "Consultation request submitted. Status: Awaiting Hospital Response."
                );
                setConsultationReason("");
                setShareRequestConsent(false);
                setShowScheduleForm(false);
              } catch (reason) {
                setRequestError(
                  reason instanceof Error
                    ? reason.message
                    : "Consultation request could not be submitted."
                );
              } finally {
                setRequestSubmitting(false);
              }
            }}
          >
            <label className="grid gap-1.5 text-xs font-semibold text-[#141715]">
              Hospital
              <select
                required
                value={requestHospital.id}
                onChange={(event) => {
                  const hospitalId = event.target.value;
                  const hospital = HOSPITAL_DIRECTORY.find(
                    (entry) => entry.id === hospitalId
                  );
                  setRequestHospitalId(hospitalId);
                  onSelectHospital(hospitalId);
                  setDoctorName(
                    bids.find(
                      (bid) =>
                        bid.case_id === medicalCase.case_id &&
                        bid.hospital_name === hospital?.name
                    )?.surgeon_name ?? ""
                  );
                }}
                className="min-h-11 rounded-lg border border-[#dfe4dc] bg-white px-3 text-sm font-normal"
              >
                {HOSPITAL_DIRECTORY.map((hospital) => (
                  <option key={hospital.id} value={hospital.id}>
                    {hospital.name} · {hospital.city}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-[#141715]">
              Doctor
              <input
                value={doctorName}
                onChange={(event) => setDoctorName(event.target.value)}
                placeholder={availableDoctor || "Doctor name (if known)"}
                maxLength={150}
                className="min-h-11 rounded-lg border border-[#dfe4dc] bg-white px-3 text-sm font-normal"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-[#141715]">
              Preferred date and time
              <input
                type="datetime-local"
                required
                min={minimumLocalDateTime()}
                value={preferredAt}
                onChange={(event) => setPreferredAt(event.target.value)}
                className="min-h-11 rounded-lg border border-[#dfe4dc] bg-white px-3 text-sm font-normal"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-[#141715] md:col-span-2">
              Reason for consultation
              <textarea
                required
                minLength={3}
                maxLength={1000}
                rows={3}
                value={consultationReason}
                onChange={(event) => setConsultationReason(event.target.value)}
                placeholder="Briefly describe what you would like to discuss."
                className="rounded-lg border border-[#dfe4dc] bg-white px-3 py-2.5 text-sm font-normal"
              />
            </label>
            <label className="flex items-start gap-2 text-xs leading-relaxed text-[#525855] md:col-span-2">
              <input
                type="checkbox"
                required
                checked={shareRequestConsent}
                onChange={(event) =>
                  setShareRequestConsent(event.target.checked)
                }
                className="mt-0.5"
              />
              I agree to share this consultation request and its reason with the
              selected hospital. This includes my name, age, case reference, and
              treatment.
            </label>
            {requestError && (
              <p className="text-sm text-[#9f3026] md:col-span-2" role="alert">
                {requestError}
              </p>
            )}
            <div className="flex flex-wrap gap-3 md:col-span-2">
              <button
                type="submit"
                disabled={requestSubmitting || !shareRequestConsent}
                className="min-h-11 rounded-lg bg-[#173e32] px-5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {requestSubmitting ? "Submitting..." : "Submit Request"}
              </button>
              <button
                type="button"
                onClick={() => setShowScheduleForm(false)}
                className="min-h-11 rounded-lg border border-[#dfe4dc] px-5 text-sm font-semibold text-[#173e32]"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}
      {requestNotice && (
        <p
          className="rounded-lg border border-[#b9ccc3] bg-[#edf4f1] p-3 text-sm font-semibold text-[#11382f]"
          role="status"
        >
          {requestNotice}
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
        <div className="border-b border-[#E4E4DF] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#141715]">
            Consultation Requests ({consultationRequests.length})
          </h2>
          <p className="mt-1 text-xs text-[#525855]">
            Portal accept, reject, and schedule controls are demo simulations.
            Only an authenticated hospital response is a real confirmation.
          </p>
        </div>
        {consultationRequests.length === 0 ? (
          <p className="px-5 py-5 text-xs text-[#525855]">
            No consultation requests yet.
          </p>
        ) : (
          <div className="divide-y divide-[#E4E4DF]">
            {consultationRequests.map((request) => (
              <article
                key={request.request_id}
                className="grid gap-4 px-5 py-4 text-xs lg:grid-cols-[minmax(0,1fr)_auto]"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#141715]">
                    {request.patient_alias} · {request.patient_age_years} years ·{" "}
                    {request.case_id}
                  </p>
                  <p className="mt-1 text-[#525855]">
                    {request.hospital_name} · {request.requested_procedure}
                  </p>
                  <p className="mt-1 text-[#525855]">
                    {request.doctor_name || "Doctor not specified"} · Preferred time{" "}
                    {new Date(request.preferred_at).toLocaleString()}
                  </p>
                  <p className="mt-1 text-[#525855]">{request.reason}</p>
                  {request.meeting_at && (
                    <p className="mt-1 font-semibold text-[#173e32]">
                      Meeting: {new Date(request.meeting_at).toLocaleString()}
                    </p>
                  )}
                  {request.meeting_details && (
                    <p className="mt-1 text-[#525855]">
                      Meeting details: {request.meeting_details}
                    </p>
                  )}
                  {request.meeting_url && (
                    <a
                      className="mt-1 inline-block font-semibold text-[#173e32] underline"
                      href={request.meeting_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open meeting link
                    </a>
                  )}
                  {request.response_note && (
                    <p className="mt-1 text-[#525855]">
                      Response: {request.response_note}
                    </p>
                  )}
                  {request.response_source === "DEMO" && (
                    <p className="mt-2 font-semibold text-[#9A5B00]">
                      Demo simulation · Not a hospital confirmation
                    </p>
                  )}
                  {request.response_source === "HOSPITAL" && (
                    <p className="mt-2 font-semibold text-[#173e32]">
                      Confirmed by authenticated hospital integration
                    </p>
                  )}
                  {!hasActiveRequestConsent(request, grants) &&
                    request.status !== "REJECTED" &&
                    request.status !== "DECLINED" && (
                      <p className="mt-2 text-[#9f3026]" role="status">
                        Request actions are locked because consultation consent is inactive.
                      </p>
                    )}
                  {requestActionError && updatingRequestId === null && (
                    <p className="mt-2 text-[#9f3026]" role="alert">
                      {requestActionError}
                    </p>
                  )}
                  {requestActionNotice && (
                    <p className="mt-2 text-[#173e32]" role="status">
                      {requestActionNotice}
                    </p>
                  )}
                  {scheduleRequestId === request.request_id && (
                    <form
                      className="mt-4 grid gap-3 rounded-lg bg-[#f5f7f2] p-4 sm:grid-cols-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void respondToRequest(request.request_id, "SCHEDULED", {
                          meeting_at: new Date(scheduleMeetingAt).toISOString(),
                          doctor_name: request.doctor_name ?? undefined,
                          meeting_details: scheduleMeetingDetails.trim() || undefined,
                        });
                      }}
                    >
                      <p className="text-xs font-semibold text-[#9A5B00] sm:col-span-2">
                        Demo scheduling only. The hospital has not confirmed this meeting.
                      </p>
                      <label className="grid gap-1 text-xs font-semibold text-[#141715]">
                        Meeting date and time
                        <input
                          type="datetime-local"
                          required
                          min={minimumLocalDateTime()}
                          value={scheduleMeetingAt}
                          onChange={(event) =>
                            setScheduleMeetingAt(event.target.value)
                          }
                          className="min-h-10 rounded-lg border border-[#dfe4dc] bg-white px-3 text-sm font-normal"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-semibold text-[#141715]">
                        Doctor
                        <input
                          value={request.doctor_name ?? ""}
                          readOnly
                          placeholder="Not provided"
                          className="min-h-10 rounded-lg border border-[#dfe4dc] bg-white px-3 text-sm font-normal"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-semibold text-[#141715] sm:col-span-2">
                        Meeting details
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={scheduleMeetingDetails}
                          onChange={(event) =>
                            setScheduleMeetingDetails(event.target.value)
                          }
                          placeholder="Add any demo meeting notes."
                          className="rounded-lg border border-[#dfe4dc] bg-white px-3 py-2 text-sm font-normal"
                        />
                      </label>
                      <div className="flex gap-2 sm:col-span-2">
                        <button
                          type="submit"
                          disabled={
                            updatingRequestId === request.request_id ||
                            !hasActiveRequestConsent(request, grants)
                          }
                          className="min-h-10 rounded-lg bg-[#173e32] px-4 font-semibold text-white disabled:opacity-50"
                        >
                          {updatingRequestId === request.request_id
                            ? "Saving..."
                            : "Save Demo Meeting"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduleRequestId(null)}
                          className="min-h-10 rounded-lg border border-[#dfe4dc] px-4 font-semibold text-[#173e32]"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
                <div className="flex flex-col items-start gap-3 lg:items-end">
                  <span
                    className={`rounded-full px-3 py-1 font-semibold ${
                      request.response_source === "DEMO"
                        ? "bg-[#fff8e6] text-[#9A5B00]"
                        : "bg-[#f5f7f2] text-[#173e32]"
                    }`}
                  >
                    {consultationRequestStatus(request)}
                  </span>
                  {request.status === "REQUESTED" && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          updatingRequestId === request.request_id ||
                          !hasActiveRequestConsent(request, grants)
                        }
                        onClick={() =>
                          void respondToRequest(request.request_id, "ACCEPTED")
                        }
                        className="min-h-9 rounded-lg border border-[#b9ccc3] px-3 font-semibold text-[#173e32] disabled:opacity-50"
                      >
                        Accept (Demo)
                      </button>
                      <button
                        type="button"
                        disabled={
                          updatingRequestId === request.request_id ||
                          !hasActiveRequestConsent(request, grants)
                        }
                        onClick={() =>
                          void respondToRequest(request.request_id, "REJECTED")
                        }
                        className="min-h-9 rounded-lg border border-[#d9aaa5] px-3 font-semibold text-[#9f3026] disabled:opacity-50"
                      >
                        Reject (Demo)
                      </button>
                      <button
                        type="button"
                        disabled={
                          updatingRequestId === request.request_id ||
                          !hasActiveRequestConsent(request, grants)
                        }
                        onClick={() => {
                          setScheduleMeetingAt(
                            localDateTimeValue(request.preferred_at)
                          );
                          setScheduleMeetingDetails("");
                          setScheduleRequestId(request.request_id);
                          setRequestActionError(null);
                          setRequestActionNotice(null);
                        }}
                        className="min-h-9 rounded-lg bg-[#173e32] px-3 font-semibold text-white disabled:opacity-50"
                      >
                        Schedule (Demo)
                      </button>
                    </div>
                  )}
                  {request.status === "ACCEPTED" && (
                    <button
                      type="button"
                      disabled={
                        updatingRequestId === request.request_id ||
                        !hasActiveRequestConsent(request, grants)
                      }
                      onClick={() => {
                        setScheduleMeetingAt(
                          localDateTimeValue(request.preferred_at)
                        );
                        setScheduleMeetingDetails("");
                        setScheduleRequestId(request.request_id);
                        setRequestActionError(null);
                        setRequestActionNotice(null);
                      }}
                      className="min-h-9 rounded-lg bg-[#173e32] px-3 font-semibold text-white disabled:opacity-50"
                    >
                      Schedule (Demo)
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Zero-Trust Locked State */}
      {!hasActiveSurgeonConsent ? (
        <div className="rounded-xl border border-[#E4E4DF] bg-white p-10 text-center">
          <Lock className="mx-auto h-7 w-7 text-[#525855]" />
          <h2 className="mt-3 font-serif text-xl font-medium text-[#141715]">
            Clinical Records Redacted — Consent Revoked
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-[#525855]">
            The patient revoked{" "}
            <strong>Treating Surgeon (Full Clinical + Identity)</strong> in the
            Consent Vault. Under LuminBridge&apos;s Zero-Trust Consent
            invariant, Case Passport records, quotation review, and alert
            acknowledgement are immediately blocked until the grant is restored.
          </p>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left 6: Case Passport Summary + Clinician Quote Review */}
          <div className="space-y-6 lg:col-span-6">
            <div className="overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
              <div className="flex items-center justify-between border-b border-[#E4E4DF] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#141715]">
                  Verified Case Passport ({medicalCase.case_id})
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#525855]">
                  Readiness {medicalCase.readiness_score}%
                </span>
              </div>

              <div className="divide-y divide-[#E4E4DF]">
                {fields.map((field) => {
                  const confirmed = field.verification_status !== "UNVERIFIED";
                  return (
                    <div
                      key={field.field_id}
                      className="flex items-start justify-between gap-4 px-5 py-3.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#141715]">
                          {field.label}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#525855]">
                          {Object.entries(field.extracted_value)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(" • ")}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#525855] shrink-0">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            confirmed
                              ? "bg-[#11382F]"
                              : "border border-[#525855]"
                          }`}
                        />
                        {confirmed ? "Verified" : "Unverified"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Confirmed provider quotations require authenticated clinician sign-off */}
            <div className="overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
              <div className="border-b border-[#E4E4DF] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#141715]">
                  Confirmed Quote Review
                </h2>
                <p className="text-xs text-[#525855]">
                  Price Lock requires an authenticated treating-clinician review.
                </p>
              </div>
              {confirmedQuotes.length === 0 ? (
                <p className="px-5 py-6 text-xs text-[#525855]">
                  No hospital-confirmed quotations are available for this case.
                </p>
              ) : (
                <div className="divide-y divide-[#E4E4DF]">
                  {confirmedQuotes.map((quote) => (
                    <div
                      key={quote.quote_id}
                      className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#141715]">
                          {quote.hospital_name} ({quote.city})
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#525855]">
                          {quote.requested_procedure} · Ref{" "}
                          {quote.confirmation_reference}
                        </p>
                        <p className="mt-2 text-[11px] text-[#525855]">
                          INR{" "}
                          {quote.hospital_amount_inr?.toLocaleString("en-IN")} ·
                          USD $
                          {quote.hospital_amount_usd?.toLocaleString("en-US")} ·
                          Valid until{" "}
                          {quote.valid_until
                            ? new Date(quote.valid_until).toLocaleString()
                            : "not supplied"}
                        </p>
                        <p className="mt-1 text-[11px] text-[#525855]">
                          Additional charges:{" "}
                          {quote.additional_charges?.length
                            ? quote.additional_charges
                                .map(
                                  (charge) =>
                                    `${charge.label} (₹${charge.amount_inr.toLocaleString("en-IN")} · $${charge.amount_usd.toLocaleString("en-US")})`
                                )
                                .join("; ")
                            : "Not itemized"}
                        </p>
                        <p className="mt-2 text-[11px] text-[#525855]">
                          Includes: {quote.inclusions.join("; ")}
                        </p>
                        <p className="mt-1 text-[11px] text-[#525855]">
                          Excludes: {quote.exclusions.join("; ")}
                        </p>
                      </div>

                      {quote.surgeon_reviewed ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#11382F]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#11382F]" />
                          Clinician sign-off recorded
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#B45309]">
                          Authenticated review required
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right 6: Post-Op Escalation Queue */}
          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-xl border border-[#E4E4DF] bg-white">
              <div className="flex items-center justify-between border-b border-[#E4E4DF] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#141715]">
                  Post-Op Escalation Queue ({flaggedCheckins.length})
                </h2>
                <span className="text-xs text-[#525855]">
                  Deterministic Care Loop triggers
                </span>
              </div>

              {flaggedCheckins.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-xs font-semibold text-[#141715]">
                    No active post-op escalations for {medicalCase.case_id}.
                  </p>
                  <p className="mt-1 text-xs text-[#525855]">
                    Patient-submitted check-ins will appear here when their
                    deterministic thresholds trigger a review flag.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#E4E4DF]">
                  {flaggedCheckins.map((item) => {
                    const hasCritical = item.triggered_flags.some(
                      (f) => f.severity === "CRITICAL"
                    );

                    return (
                      <div key={item.checkin_id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold tabular-nums text-[#141715]">
                            {item.checkin_id} • Day {item.milestone_day} (
                            {item.temp_c.toFixed(1)}°C, Pain {item.pain_score}
                            /10)
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                              item.clinician_ack_at
                                ? "text-[#11382F]"
                                : hasCritical
                                ? "text-[#B91C1C]"
                                : "text-[#B45309]"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                item.clinician_ack_at
                                  ? "bg-[#11382F]"
                                  : hasCritical
                                  ? "bg-[#B91C1C]"
                                  : "bg-[#B45309]"
                              }`}
                            />
                            {item.clinician_ack_at
                              ? "Acknowledged"
                              : "Action Required"}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {item.triggered_flags.map((flag) => (
                            <span
                              key={flag.code}
                              className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                flag.severity === "CRITICAL"
                                  ? "bg-[#FEF2F2] text-[#B91C1C]"
                                  : "bg-[#FFFBEB] text-[#B45309]"
                              }`}
                            >
                              {flag.code}
                            </span>
                          ))}
                        </div>

                        {item.clinician_ack_at ? (
                          <div className="rounded-lg border border-[#E4E4DF] bg-[#EDF4F1] p-3 text-xs text-[#11382F]">
                            <p className="font-mono text-[11px] font-semibold tabular-nums">
                              Acknowledged:{" "}
                              {new Date(item.clinician_ack_at).toLocaleString()}
                            </p>
                            <p className="mt-1">{item.clinician_ack_notes}</p>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-[#E4E4DF] bg-[#FAF9F6] p-3 text-xs text-[#525855]">
                            Awaiting acknowledgement from the authenticated
                            treating-team integration.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
