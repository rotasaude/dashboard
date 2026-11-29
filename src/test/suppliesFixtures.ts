import type {
  DeviceLoan, DeviceModel, Dispensation, LocationPharmacist, PharmacySupplyEnrollment, SessionUser, StockItem, SupplyEnrollmentDetail,
  SupplyEnrollmentImport, SupplyEnrollmentSummary, SupplyImportRow, SupplyQuotaRuleSet
} from "../lib/api";
import { sessionWith } from "./campaignFixtures";
import { UBS_REF } from "./pharmacyFixtures";

// Formas do api do módulo 27 insumos (apps/api/.claude/mod27s: SupplyPrograms::Json, DeviceLoans::Json, Pharmacy::Json.supply_item,
// SupplyEnrollmentImportsController#render_import; pré-voo B1–B6). Hoje: quinta, 2026-11-26 (Global Constraints do plano); dados ilustrativos.
export const TODAY27S = "2026-11-26";
export const NOW27S = "2026-11-26T10:00:00-03:00";

export const SUPPLY_FEATURES = [ "pharmacy", "pharmacy_supplies", "supply_programs", "clinical_record" ];
export const supplyUser = (roles: string[] = [ "pharmacist" ], features: string[] = SUPPLY_FEATURES): SessionUser =>
  sessionWith(roles, { features });

// <item> do insumo (Json.supply_item): `catalog_item_id` nulo, a chave do material e o grupo; unidade de fornecimento.
const supplyItem = (id: string, catmat: number, name: string, group: string): StockItem => ({
  catalog_item_id: null, catmat_code: catmat, supply_catalog_item_id: id, item_kind: "supply", name, unit: "unidade", dispensing_unit: "unidade",
  group, controlled: false, controlled_list: null, vmp_code: null
});
export const STRIP = supplyItem("sc1", 439626, "Tira reagente para glicemia capilar", "glucose_strip");
export const LANCET = supplyItem("sc2", 439627, "Lanceta para punção digital", "lancet");
export const OSTOMY_BAG = supplyItem("sc3", 439628, "Bolsa de colostomia drenável 60 mm", "ostomy_bag");

const UNIT = { id: "u1", name: "UBS Centro" };
const MODEL_REF = { id: "dm1", name: "Glicosímetro G-100", kind: "glucometer" };

// Lista da farmácia: diabetes ativa, tiras 40 de 90 no ciclo aberto, lancetas sem retirada no ciclo, um glicosímetro em comodato.
export const pharmacyEnrollment = (o: Partial<PharmacySupplyEnrollment> = {}): PharmacySupplyEnrollment => ({
  id: "se1", program: "diabetes", status: "active", valid_until: "2027-02-28", expired: false, preferred_unit: UNIT,
  last_withdrawal_at: "2026-11-10T09:00:00-03:00",
  quotas: [
    { group: "glucose_strip", quantity: 90, period_days: 30, available: 40, period_start: "2026-11-10", period_end: "2026-12-09" },
    { group: "lancet", quantity: 100, period_days: 30, available: 100, period_start: null, period_end: null }
  ],
  devices: [ { loan_id: "dl1", model: MODEL_REF, serial_number: "GL-0042", compatible_item: STRIP } ], ...o
});
// N1: os aparelhos só vêm na inscrição do diabetes.
export const ostomyEnrollment = (o: Partial<PharmacySupplyEnrollment> = {}): PharmacySupplyEnrollment => ({
  id: "se2", program: "ostomy", status: "active", valid_until: "2027-02-28", expired: false, preferred_unit: UNIT, last_withdrawal_at: null,
  quotas: [ { group: "ostomy_bag", quantity: 60, period_days: 30, available: 60, period_start: null, period_end: null } ],
  devices: [], ...o
});

// Painel do paciente (/attendance): a lista sem CID nem perfil; o detalhe com os dois.
export const enrollmentSummary = (o: Partial<SupplyEnrollmentSummary> = {}): SupplyEnrollmentSummary => ({
  id: "se1", version: 1, program: "diabetes", status: "active", valid_until: "2027-02-28", preferred_unit: UNIT,
  quotas: [
    { rule_id: "r1", group: "glucose_strip", quantity: 90, period_days: 30 },
    { rule_id: "r2", group: "lancet", quantity: 100, period_days: 30 }
  ],
  last_withdrawal_at: null, ...o
});
export const enrollmentDetail = (o: Partial<SupplyEnrollmentDetail> = {}): SupplyEnrollmentDetail => ({
  ...enrollmentSummary(), cid10: "E119", profile: { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 3 },
  origin: "consultation", external_report: null, ...o
});

// <dispensation> da retirada pela inscrição: sem receita, com a inscrição e quem retirou (nunca o documento).
export const supplyDispensation = (o: Partial<Dispensation> = {}): Dispensation => ({
  id: "dp9", location: UBS_REF, prescription: null, supply_enrollment: { id: "se1", program: "diabetes" }, collector: null,
  patient: { id: "pa1", display_name: "Joana Lima", has_cpf: true, cns_masked: null },
  by: { name: "Marta Souza", role: "pharmacist" }, at: NOW27S,
  items: [ {
    id: "di9", prescription_item_id: null, catalog_item_id: null, supply_catalog_item_id: "sc1", item: STRIP, lot_id: "lt9",
    lot: { id: "lt9", lot_number: "TR2611", expires_on: "2027-06-30" }, quantity: "50.00", returned_total: "0.00", mapped_from_free_text: false
  } ],
  retention: null, ...o
});

export const deviceModel = (o: Partial<DeviceModel> = {}): DeviceModel => ({
  ...MODEL_REF, version: 1, supplier: "Distribuidora Sul", compatible_supply_catalog_item_id: "sc1", compatible_item: STRIP, active: true, ...o
});
// B3: `closed_health_unit` é a unidade do ato que encerrou (nula no ativo).
export const deviceLoan = (o: Partial<DeviceLoan> = {}): DeviceLoan => ({
  id: "dl1", version: 1, status: "active", model: MODEL_REF, serial_number: "GL-0042", patient_id: "pa1", health_unit: UNIT, closed_health_unit: null,
  term_accepted_at: NOW27S, loaned_at: NOW27S, returned_at: null, replaced_by_loan_id: null, ...o
});

// GET das regras (N12): com `id` e `position` (a partir de 1), na ordem de aplicação.
export const quotaRules = (o: Partial<SupplyQuotaRuleSet> = {}): SupplyQuotaRuleSet => ({
  program: "diabetes", version: 3,
  rules: [
    { id: "r1", position: 1, group: "glucose_strip", profile_match: { insulin_type: [ "nph", "regular", "analog" ] }, kind: "per_prescription",
      quantity: null, factor_field: "measurements_per_day", period_days: 30, cap: 150 },
    { id: "r2", position: 2, group: "lancet", profile_match: {}, kind: "fixed", quantity: 100, factor_field: null, period_days: 30, cap: null }
  ], ...o
});

// B4/Q32: o relatório com `rows_applied` (contado das linhas aplicadas) e `errors_by_code` em objeto.
export const supplyImport = (o: Partial<SupplyEnrollmentImport> = {}): SupplyEnrollmentImport => ({
  id: "si1", status: "validated", version: 1, rows_total: 10, rows_valid: 8, created_at: NOW27S, applied_at: null, uploaded_by: { name: "Helena Prado" },
  report: { rows_valid: 8, rows_applied: 0, rows_error: 2, errors_by_code: { person_not_found: 1, invalid_cid10: 1 } }, ...o
});
export const importRows = (n: number, o: Partial<SupplyImportRow> = {}): SupplyImportRow[] =>
  Array.from({ length: n }, (_, i): SupplyImportRow => ({ line: i + 2, status: "valid", error_codes: [], ...o }));

export const PHARMACISTS: LocationPharmacist[] = [ { user_id: "u-ph1", name: "Ana Farmacêutica" } ];
