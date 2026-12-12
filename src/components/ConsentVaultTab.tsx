"use client";

import type { AuditLogEntry, ConsentGrant, ConsentStatus } from "@/lib/types";

interface ConsentVaultTabProps {
  grants: ConsentGrant[];
  auditLog: AuditLogEntry[];
  auditIntegrity: {
    valid: boolean;
    checked_count: number;
    broken_at_audit_id: string | null;
  };
  busy: boolean;
  onToggleConsent: (grantId: string, nextStatus: ConsentStatus) => Promise<void>;
}

const GRANTEE_LABELS: Record<ConsentGrant["grantee_type"], string> = {
  BIDDING_TEAM: "Hospital quote team",
  TREATING_SURGEON: "Treating surgeon",
  LOCAL_PCP: "Your local doctor",
  HOSPITAL_CONSULTANT: "Hospital care team",
};

const SCOPE_LABELS: Record<string, string> = {
  ANONYMIZED_PASSPORT: "Case details for a quote",
  IMAGING_METADATA: "Report list",
  FULL_CLINICAL: "Medical history",
  PATIENT_IDENTITY: "Your identity",
  CARE_LOOP_ALERTS: "Recovery updates",
  HANDOFF_SUMMARY: "Care summary",
  FHIR_EXPORT: "Care record export",
  CONSULTATION_MESSAGES: "Messages",
  CONSULTATION_APPOINTMENTS: "Appointments",
  CONSULTATION_DOCUMENTS: "Selected reports",
};

const ACTION_LABELS: Record<string, string> = {
  CREATE_CASE_PASSPORT: "Case Passport created",
  REVOKE_CONSENT: "Access turned off",
  GRANT_CONSENT: "Access restored",
  REQUEST_HOSPITAL_QUOTE: "Hospital quote request saved",
  REQUEST_DOCTOR_CONSULTATION: "Doctor consultation requested",
  GRANT_CONSULTATION_APPOINTMENT_CONSENT: "Consultation request sharing enabled",
  DEMO_ACCEPTED_CONSULTATION_REQUEST: "Demo consultation request accepted",
  DEMO_REJECTED_CONSULTATION_REQUEST: "Demo consultation request rejected",
  DEMO_SCHEDULED_CONSULTATION_REQUEST: "Demo consultation scheduled",
  HOSPITAL_ACCEPTED_CONSULTATION_REQUEST: "Hospital accepted consultation request",
  HOSPITAL_REJECTED_CONSULTATION_REQUEST: "Hospital rejected consultation request",
  HOSPITAL_SCHEDULED_CONSULTATION_REQUEST: "Hospital scheduled consultation",
  PATIENT_READ_HOSPITAL_QUOTES: "Hospital quotes viewed",
  POSTOP_CHECKIN_SUBMITTED: "Recovery update saved",
  POSTOP_CHECKIN_ESCALATION_TRIGGERED: "Recovery update flagged",
  UPLOAD_POSTOP_RECOVERY_PHOTO: "Recovery photo added",
  EXPORT_FHIR_HANDOFF: "Care record exported",
};

function actorLabel(role: string) {
  if (role === "PATIENT") return "You";
  if (role === "TREATING_SURGEON") return "Treating surgeon";
  if (role === "LOCAL_PCP") return "Local doctor";
  if (role === "BIDDING_TEAM") return "Hospital quote team";
  if (role === "SYSTEM") return "System";
  if (role === "DEMO_SIMULATION") return "Demo simulation";
  return "Care team";
}

export function ConsentVaultTab({
  grants,
  auditLog,
  auditIntegrity,
  busy,
  onToggleConsent,
}: ConsentVaultTabProps) {
  const recentEvents = [...auditLog].reverse();

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-[#dfe4dc] pb-7">
        <div>
          <p className="text-sm font-semibold text-[#667169]">Your privacy</p>
          <h1 className="mt-2 max-w-3xl font-serif text-4xl leading-tight font-medium tracking-tight text-[#102019] md:text-5xl">
            You choose who can see your information.
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#525855]">
            Turn access off at any time. Changes take effect immediately.
          </p>
        </div>
        <div
          className={`rounded-full px-4 py-2 text-sm font-semibold ${
            auditIntegrity.valid
              ? "bg-[#e9f1e7] text-[#173e32]"
              : "bg-[#fff1ef] text-[#9f3026]"
          }`}
          role="status"
        >
          {auditIntegrity.valid
            ? "History integrity verified"
            : "History integrity needs attention"}
        </div>
      </header>

      <section aria-labelledby="consent-heading" className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2
            id="consent-heading"
            className="font-serif text-2xl font-medium text-[#102019]"
          >
            Who can access your record?
          </h2>
          <span className="text-sm text-[#667169]">
            {grants.length} {grants.length === 1 ? "connection" : "connections"}
          </span>
        </div>
        {grants.length === 0 ? (
          <p className="rounded-xl border border-[#dfe4dc] bg-white p-5 text-base text-[#525855]">
            No one has access to this case yet.
          </p>
        ) : (
          <div className="divide-y divide-[#e4e4df] overflow-hidden rounded-xl border border-[#dfe4dc] bg-white">
            {grants.map((grant) => {
              const isActive = grant.status === "ACTIVE";
              const nextStatus: ConsentStatus = isActive ? "REVOKED" : "ACTIVE";
              const scopes = grant.allowed_scopes
                .map((scope) => SCOPE_LABELS[scope] ?? "Case information")
                .filter((scope, index, list) => list.indexOf(scope) === index);

              return (
                <article
                  key={grant.grant_id}
                  className="flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6"
                >
                  <div className="min-w-[220px] flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-lg font-semibold text-[#102019]">
                        {GRANTEE_LABELS[grant.grantee_type]}
                      </h3>
                      <span
                        className={`rounded-full px-3 py-1 text-sm font-semibold ${
                          isActive
                            ? "bg-[#e9f1e7] text-[#173e32]"
                            : "bg-[#f0f0ec] text-[#667169]"
                        }`}
                      >
                        {isActive ? "Access on" : "Access off"}
                      </span>
                    </div>
                    <p className="mt-2 text-base leading-relaxed text-[#525855]">
                      {scopes.join(" · ")}
                    </p>
                    <p className="mt-1 text-sm text-[#667169]">
                      Updated{" "}
                      {new Date(
                        isActive ? grant.granted_at : grant.revoked_at ?? grant.granted_at
                      ).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void onToggleConsent(grant.grant_id, nextStatus)
                    }
                    className={`min-h-11 rounded-lg px-5 py-2.5 text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isActive
                        ? "border border-[#b8c2b9] bg-white text-[#173e32] hover:bg-[#f5f7f2]"
                        : "bg-[#173e32] text-white hover:bg-[#10291f]"
                    }`}
                  >
                    {isActive ? "Turn off access" : "Restore access"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="history-heading" className="space-y-3">
        <div>
          <h2
            id="history-heading"
            className="font-serif text-2xl font-medium text-[#102019]"
          >
            Access history
          </h2>
          <p className="mt-1 text-base text-[#525855]">
            A record of who accessed information or changed permission.
          </p>
        </div>
        {recentEvents.length === 0 ? (
          <p className="rounded-xl border border-[#dfe4dc] bg-white p-5 text-base text-[#525855]">
            No access history yet.
          </p>
        ) : (
          <div className="divide-y divide-[#e4e4df] overflow-hidden rounded-xl border border-[#dfe4dc] bg-white">
            {recentEvents.slice(0, 10).map((entry) => (
              <details key={entry.audit_id} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 text-base">
                  <span className="font-semibold text-[#102019]">
                    {ACTION_LABELS[entry.action] ?? "Record access or update"}
                  </span>
                  <span className="text-[#525855]">
                    {actorLabel(entry.actor_role)} ·{" "}
                    {new Date(entry.occurred_at).toLocaleString()}
                  </span>
                </summary>
                <div className="mt-4 rounded-lg bg-[#f7f8f4] p-4 text-sm text-[#525855]">
                  <p>Technical integrity details</p>
                  <p className="mt-2 break-all font-mono">
                    Previous record: {entry.prev_record_hash}
                  </p>
                  <p className="mt-1 break-all font-mono">
                    This record: {entry.record_hash}
                  </p>
                </div>
              </details>
            ))}
            {recentEvents.length > 10 && (
              <p className="px-5 py-3 text-sm text-[#667169]">
                Showing the 10 most recent changes.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
