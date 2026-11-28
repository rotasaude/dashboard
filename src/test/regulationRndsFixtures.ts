import type {
  IntegrationCredential, RegulationRndsCounts, RegulationRndsSettings, RegulationRndsStatus, RegulationRndsSync, SessionUser
} from "../lib/api";
import { sessionWith } from "./campaignFixtures";

// "Agora" das telas do módulo 26c (TZ=America/Sao_Paulo).
export const NOW26C = new Date("2026-11-27T10:00:00-03:00");
export const RNDS_FEATURES = [ "care_regulation", "clinical_record", "rnds_regulation" ];

export function rndsUser(roles: string[] = [ "care_regulator" ], features: string[] = RNDS_FEATURES): SessionUser {
  return sessionWith(roles, { features });
}

const COUNTS: RegulationRndsCounts = { queued: 0, blocked: 0, rejected: 0, failed: 0, late: 0, accepted: 40 };

export function rndsStatus(o: Partial<RegulationRndsStatus> = {}): RegulationRndsStatus {
  return { usable: true, missing: [], counts: { ...COUNTS }, late_banner: false, initial_load_pending: 0, ...o };
}
export function lateStatus(o: Partial<RegulationRndsStatus> = {}): RegulationRndsStatus {
  return rndsStatus({ counts: { ...COUNTS, late: 3, blocked: 2, rejected: 1 }, late_banner: true, ...o });
}
export function pausedStatus(o: Partial<RegulationRndsStatus> = {}): RegulationRndsStatus {
  return rndsStatus({ usable: false, missing: [ "credential_unauthorized:rnds_regulation" ], ...o });
}

export function rndsSync(o: Partial<RegulationRndsSync> = {}): RegulationRndsSync {
  return {
    id: "rs1", regulation_request_id: "rr1", request_ref: "4F9A1C2E", status: "idle", desired_status: "pending", sent_status: "pending",
    blocked_reasons: [], last_error_codes: [], attempts: 0, enqueued_at: "2026-11-26T09:00:00-03:00", last_accepted_at: null,
    next_attempt_at: null, late: false, fix: { offer_id: null, provider_id: null, unit_id: null, offer_month: null, settings: false }, ...o
  };
}
export function blockedSync(reasons: string[], o: Partial<RegulationRndsSync> = {}): RegulationRndsSync {
  return rndsSync({ status: "blocked", blocked_reasons: reasons, sent_status: null, ...o });
}
export function rejectedSync(codes: string[], o: Partial<RegulationRndsSync> = {}): RegulationRndsSync {
  return rndsSync({ status: "rejected", last_error_codes: codes, attempts: 2, ...o });
}
export function failedSync(o: Partial<RegulationRndsSync> = {}): RegulationRndsSync {
  return rndsSync({ status: "failed", attempts: 30, ...o });
}

export function rndsSettings(o: Partial<RegulationRndsSettings> = {}): RegulationRndsSettings {
  return {
    priority_by_color: { red: "urgent", yellow: "routine", green: "routine", blue: "routine" },
    specialty_sigtap: { "225120": "0301010072" }, default_sigtap: "0301010072", send_external: false, version: 1, ...o
  };
}

export function rndsRegulationCredential(o: Partial<IntegrationCredential> = {}): IntegrationCredential {
  return { kind: "rnds_regulation", environment: "production", set: false, set_at: null, set_by: null,
    last_check_at: null, last_check_status: null, last_check_message: null, ...o };
}
