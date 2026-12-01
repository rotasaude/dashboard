import type {
  ApacExport, ApacOptions, ApacSettings, AuthorizationPreview, FpoImportDetail, FpoImportRow, FpoLine, NumberRange, OciItem, OciQueueExport,
  RegulationLaudo, RegulationRequest, RegulationTarget, RequestedProcedure, ReviewItem, SessionUser
} from "../lib/api";
import { ECO, regRequest } from "./regulationFixtures";
import { sessionWith } from "./campaignFixtures";

export const TODAY26B = "2026-12-01";
export const APAC_FEATURES = [ "care_regulation", "clinical_record", "care_regulation_apac" ];
export function apacUser(roles: string[] = [ "care_regulator" ], features: string[] = APAC_FEATURES): SessionUser {
  return sessionWith(roles, { features });
}

export const CATARATA: RegulationTarget = { type: "procedure", code: "0405050372", name: "Facoemulsificação com implante de lente intra-ocular dobrável", group: null, nurse_allowed: false, authorization_kind: "apac" };
export const OCI_CARDIO: RegulationTarget = { type: "procedure", code: "0901010014", name: "OCI avaliação diagnóstica de cardiopatia", group: null, nurse_allowed: false, authorization_kind: "oci" };
// Q6: só o instrumento `03`.
export const COLECISTO: RegulationTarget = { type: "procedure", code: "0407030026", name: "Colecistectomia", group: null, nurse_allowed: false, authorization_kind: "aih" };
// O `ECO` do 26a, sem `authorization_kind`.
export const ECO_BPA: RegulationTarget = ECO;

export function laudo(over: Partial<RegulationLaudo> = {}): RegulationLaudo {
  return { clinical_summary: "Opacidade do cristalino com baixa de acuidade.", cid_secondary: null, findings: null, character: null, clinic: null, version: 1, ...over };
}
export function aihLaudo(over: Partial<RegulationLaudo> = {}): RegulationLaudo {
  return laudo({ character: "elective", clinic: "01", ...over });
}
export function procedures(over: Partial<RequestedProcedure>[] = []): RequestedProcedure[] {
  const base: RequestedProcedure[] = [
    { id: "rp1", sigtap_code: "0901010014", name: "OCI avaliação diagnóstica de cardiopatia", role: "principal", quantity: 1, performed_at: null, performed_source: null },
    { id: "rp2", sigtap_code: "0301010072", name: "Consulta médica em atenção especializada", role: "secondary", quantity: 1, performed_at: null, performed_source: null },
    { id: "rp3", sigtap_code: "0211020036", name: "Eletrocardiograma", role: "secondary", quantity: 1, performed_at: null, performed_source: null }
  ];
  return base.map((p, i) => ({ ...p, ...(over[i] ?? {}) }));
}

export function apacRequest(over: Partial<RegulationRequest> = {}): RegulationRequest {
  return regRequest({
    type: "procedure", target: { code: CATARATA.code, name: CATARATA.name }, cid10: "H251", authorization_kind: "apac", laudo: laudo(),
    procedures: [ { ...procedures()[0], sigtap_code: CATARATA.code, name: CATARATA.name } ], ...over
  });
}
export function ociRequest(over: Partial<RegulationRequest> = {}): RegulationRequest {
  return regRequest({
    type: "procedure", target: { code: OCI_CARDIO.code, name: OCI_CARDIO.name }, cid10: "I209", authorization_kind: "oci", laudo: laudo(),
    procedures: procedures(), oci: null, ...over
  });
}
export function aihRequest(over: Partial<RegulationRequest> = {}): RegulationRequest {
  return regRequest({
    type: "procedure", target: { code: COLECISTO.code, name: COLECISTO.name }, cid10: "K802", authorization_kind: "aih", laudo: aihLaudo(),
    procedures: [ { ...procedures()[0], sigtap_code: COLECISTO.code, name: COLECISTO.name } ], ...over
  });
}

type Auth = NonNullable<RegulationRequest["authorization"]>;
export function issuedAuthorization(over: Partial<Auth> = {}): Auth {
  return {
    offer_id: "of1", provider: { id: "pr1", name: "Ambulatório de Especialidades", kind: "own" }, month: "2026-12", skip_reason: null,
    at: "2026-12-01T09:00:00-03:00", by: { name: "Dr. Caio Regulador" },
    id: "au1", number: "4126200000015", authorization_kind: "apac", stage: "issued", financing: "mac", faec_program: null, budget_source: null,
    reserved_cents: 77_134, fpo_line: { id: "fl1", level: "procedure", code: "0405050372", amount_cents: 1_000_000, balance_cents: 922_866 },
    valid_from_competence: "202612", valid_until_competence: "202701", ceiling_overridden: false, ...over
  };
}

// Forma do api (Valor 11 + A-n3); o saldo e o teto vêm calculados.
export function preview(over: Partial<AuthorizationPreview> = {}): AuthorizationPreview {
  return {
    financing: "mac", financing_default: "mac", faec_program: null,
    fpo_line: { id: "fl1", level: "procedure", code: "0405050372", amount_cents: 1_000_000, complement_cents_per_unit: 0 },
    balance_cents: 1_000_000, reserved_cents: 77_134, ceiling_applies: true, ceiling_ok: true, numbered: true, fifth_digit: "2", ...over
  };
}
export function exhaustedPreview(over: Partial<AuthorizationPreview> = {}): AuthorizationPreview {
  return preview({ balance_cents: 30_000, ceiling_ok: false, ...over });
}

export function numberRange(over: Partial<NumberRange> = {}): NumberRange {
  return {
    id: "nr1", kind: "apac", fifth_digit: "2", year: 2026, first_number: 1, last_number: 9_000, next_number: 16, remaining: 8_985, active: true,
    first_authorization_number: "4126200000015", last_authorization_number: "4126200090009", next_authorization_number: "4126200000160", ...over
  };
}
export function apacSettings(over: Partial<ApacSettings> = {}): ApacSettings {
  return { authorization_moment: "before", version: 1, ...over };
}
export function fpoLine(over: Partial<FpoLine> = {}): FpoLine {
  return {
    id: "fl1", competence: "202612", care_provider: { id: "pr1", name: "Ambulatório de Especialidades", kind: "own" }, level: "procedure",
    code: "0405050372", name: CATARATA.name, financing: "mac", faec_program: null, quantity: 100, amount_cents: 1_000_000,
    complement_cents_per_unit: 0, reserved_cents: 77_134, balance_cents: 922_866, version: 1, ...over
  };
}
export function fpoImport(over: Partial<FpoImportDetail> = {}): FpoImportDetail {
  return {
    id: "fi1", status: "validated", version: 1, created_at: "2026-12-01T08:00:00-03:00", applied_at: null,
    report: { rows_valid: 2, rows_error: 1, errors_by_code: { invalid_faec_program: 1 },
      totals_by_provider: [ { care_provider_id: "pr1", lines: 2, amount_cents: 1_500_000 } ] }, ...over
  };
}
// Onda final do api (3): as linhas vêm da listagem paginada (`listFpoImportRows`), não da importação.
export function fpoImportRows(): FpoImportRow[] {
  return [
    { line: 2, status: "valid", error_codes: [], competence: "202612", cnes: "2384310", care_provider_id: "pr1", level: "procedure", code: "0405050372", financing: "mac",
      faec_program: null, quantity: 100, amount_cents: 1_000_000, complement_cents_per_unit: 0 },
    { line: 3, status: "valid", error_codes: [], competence: "202612", cnes: "2384310", care_provider_id: "pr1", level: "procedure", code: "0901010014", financing: "mac",
      faec_program: null, quantity: 50, amount_cents: 500_000, complement_cents_per_unit: 0 },
    { line: 4, status: "error", error_codes: [ "invalid_faec_program" ], competence: "202612", cnes: "2384310", care_provider_id: "pr1", level: "procedure",
      code: "0405050372", financing: "faec", faec_program: "999999", quantity: 10, amount_cents: 90_000, complement_cents_per_unit: 0 }
  ];
}
export function ociItem(over: Partial<OciItem> = {}): OciItem {
  return {
    id: "rr1", request_ref: "a1b2c3d4", target_name: OCI_CARDIO.name, care_provider: { id: "pr1", name: "Ambulatório de Especialidades" },
    authorization_number: "4126200000023", valid_until_competence: "202702",
    secondaries: [ { id: "rp2", sigtap_code: "0301010072", name: "Consulta médica em atenção especializada", performed_at: null },
      { id: "rp3", sigtap_code: "0211020036", name: "Eletrocardiograma", performed_at: null } ],
    days_open: 12, oncology_alert: false, expired: false, version: 3, ...over
  };
}
export function reviewItem(over: Partial<ReviewItem> = {}): ReviewItem {
  return {
    id: "au1", regulation_request_id: "rr1", request_ref: "a1b2c3d4", authorization_kind: "apac", target_name: CATARATA.name,
    care_provider: { id: "pr1", name: "Ambulatório de Especialidades" }, performed: { done: 1, total: 1 }, ...over
  };
}
export function apacOptions(): ApacOptions {
  return {
    oci_exit_reasons: [ { code: "1.1", name: "Alta" }, { code: "4.1", name: "Óbito" } ],
    aih_clinics: [ { code: "01", name: "Cirúrgico" }, { code: "02", name: "Obstétrico" }, { code: "03", name: "Clínico" } ],
    faec_programs: [ { code: "030001", name: "Cirurgias eletivas" } ],
    budget_sources: [ { code: "01", name: "Federal" }, { code: "02", name: "Estadual" }, { code: "03", name: "Municipal" }, { code: "04", name: "Outras" } ]
  };
}
export function apacExport(over: Partial<ApacExport> = {}): ApacExport {
  return {
    id: "ae1", competence: "202612", health_unit: { id: "u2", name: "Ambulatório de Especialidades" }, apacs: 3, sha256: "a".repeat(64),
    layout_version: "2026.1", version: 1, generated_at: "2026-12-30T10:00:00-03:00", generated_by: { name: "Dr. Caio Regulador" }, ...over
  };
}
export function ociQueueExport(over: Partial<OciQueueExport> = {}): OciQueueExport {
  return { id: "oq1", competence: "202612", rows: 4, sha256: "b".repeat(64), version: 1, generated_at: "2026-12-30T10:05:00-03:00", ...over };
}
