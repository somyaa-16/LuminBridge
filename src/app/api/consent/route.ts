import { NextResponse } from "next/server";
import {
  appendAuditEntry,
  getAuditIntegritySummary,
  getStore,
} from "@/lib/demo-store";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { ConsentStatus } from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const caseId = searchParams.get("case_id");
  if (!caseId) {
    return NextResponse.json({ error: "case_id is required" }, { status: 400 });
  }
  const store = getStore();

  const consentGrants = store.consentGrants.filter(
    (grant) => grant.case_id === caseId
  );
  const auditLog = store.auditLog.filter(
    (entry) => entry.case_id === caseId
  );

  return NextResponse.json({
    consentGrants,
    auditLog,
    auditIntegrity: getAuditIntegritySummary(),
  });
}

export async function POST(request: Request) {
  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }
  if (
    typeof parsedBody !== "object" ||
    parsedBody === null ||
    Array.isArray(parsedBody)
  ) {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  const body = parsedBody as {
    grant_id?: string;
    status?: ConsentStatus;
  };
  if (
    typeof body.grant_id !== "string" ||
    !body.grant_id.trim() ||
    (body.status !== "ACTIVE" && body.status !== "REVOKED")
  ) {
    return NextResponse.json(
      { error: "grant_id and status ('ACTIVE' | 'REVOKED') are required" },
      { status: 400 }
    );
  }

  const store = getStore();
  const grant = store.consentGrants.find(
    (entry) => entry.grant_id === body.grant_id
  );
  if (!grant) {
    return NextResponse.json(
      { error: "Consent grant not found" },
      { status: 404 }
    );
  }

  const now = new Date().toISOString();
  grant.status = body.status;
  if (body.status === "REVOKED") {
    grant.revoked_at = now;
  } else {
    grant.granted_at = now;
    grant.revoked_at = null;
  }

  const supabase = getSupabaseAdmin();
  if (supabase) {
    void supabase
      .from("consent_grants")
      .update({
        status: grant.status,
        granted_at: grant.granted_at,
        revoked_at: grant.revoked_at,
      })
      .eq("grant_id", grant.grant_id);
  }

  const auditEntry = appendAuditEntry({
    grant_id: grant.grant_id,
    case_id: grant.case_id,
    actor_id: grant.patient_id,
    actor_role: "PATIENT",
    action: body.status === "REVOKED" ? "REVOKE_CONSENT" : "GRANT_CONSENT",
    resource_id: `${grant.grant_id}:${grant.allowed_scopes.join(",")}`,
  });

  return NextResponse.json({
    grant,
    auditEntry,
    consentGrants: store.consentGrants.filter(
      (entry) => entry.case_id === grant.case_id
    ),
    auditLog: store.auditLog.filter((entry) => entry.case_id === grant.case_id),
    auditIntegrity: getAuditIntegritySummary(),
  });
}
