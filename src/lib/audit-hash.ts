import { createHash } from "node:crypto";
import type { AuditLogEntry } from "./types";

export const GENESIS_AUDIT_HASH = "0".repeat(64);

export interface AuditHashPayload {
  prev_record_hash: string;
  actor_id: string;
  action: string;
  resource_id: string;
  timestamp: string;
}

/**
 * Computes a tamper-evident SHA-256 link in the access audit chain:
 * SHA256(prev_record_hash + actor_id + action + resource_id + timestamp)
 */
export function computeAuditRecordHash(payload: AuditHashPayload): string {
  const canonicalInput = `${payload.prev_record_hash}${payload.actor_id}${payload.action}${payload.resource_id}${payload.timestamp}`;
  return createHash("sha256").update(canonicalInput, "utf8").digest("hex");
}

/**
 * Creates a complete AuditLogEntry linked to the previous record's SHA-256 hash.
 */
export function createAuditRecord(params: {
  audit_id: string;
  grant_id: string | null;
  case_id: string;
  actor_id: string;
  actor_role: string;
  action: string;
  resource_id: string;
  prev_record_hash: string;
  occurred_at?: string;
}): AuditLogEntry {
  const occurred_at = params.occurred_at ?? new Date().toISOString();
  const record_hash = computeAuditRecordHash({
    prev_record_hash: params.prev_record_hash,
    actor_id: params.actor_id,
    action: params.action,
    resource_id: params.resource_id,
    timestamp: occurred_at,
  });

  return {
    audit_id: params.audit_id,
    grant_id: params.grant_id,
    case_id: params.case_id,
    actor_id: params.actor_id,
    actor_role: params.actor_role,
    action: params.action,
    resource_id: params.resource_id,
    prev_record_hash: params.prev_record_hash,
    record_hash,
    occurred_at,
  };
}

/**
 * Verifies every link in an ordered (oldest-to-newest) audit chain.
 */
export function verifyAuditChain(entriesOldestFirst: AuditLogEntry[]): {
  valid: boolean;
  checked_count: number;
  broken_at_audit_id: string | null;
} {
  let expectedPrevHash = GENESIS_AUDIT_HASH;

  for (const entry of entriesOldestFirst) {
    if (entry.prev_record_hash !== expectedPrevHash) {
      return {
        valid: false,
        checked_count: entriesOldestFirst.length,
        broken_at_audit_id: entry.audit_id,
      };
    }

    const expectedHash = computeAuditRecordHash({
      prev_record_hash: entry.prev_record_hash,
      actor_id: entry.actor_id,
      action: entry.action,
      resource_id: entry.resource_id,
      timestamp: entry.occurred_at,
    });

    if (entry.record_hash !== expectedHash) {
      return {
        valid: false,
        checked_count: entriesOldestFirst.length,
        broken_at_audit_id: entry.audit_id,
      };
    }

    expectedPrevHash = entry.record_hash;
  }

  return {
    valid: true,
    checked_count: entriesOldestFirst.length,
    broken_at_audit_id: null,
  };
}
