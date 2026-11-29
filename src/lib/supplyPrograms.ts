// Regras de tela do bloco "Programas de insumos" da consulta e das regras de cota do módulo 27 (contrato 2026-11-25 §3 e §4; Q7, Q22) sem React.
// O api é a fonte: CID da release ativa, perfil, validade (3 a 12 meses de hoje), unidade ativa, cota (Quota.compute) e `enrollment_exists`
// são dele. A tela só não envia o que já sabe que será recusado; a linha incompleta fica fora do corpo e entra no "o que falta".
import {
  ApiError, errorCode,
  type InsulinType, type StomaType, type SupplyEnrollmentDetail, type SupplyGroup, type SupplyProfile, type SupplyProgram, type SupplyProgramAction,
  type SupplyProgramView, type SupplyQuotaRule
} from "./api";
import { REASON_TEXT, canUseSupplyPrograms } from "./supplies";
import { SUPPLIES_ERRORS, suppliesError } from "./suppliesErrors";
import { featureDisabledKey } from "./features";

type SessionLike = { operator: boolean; memberships?: { role: string }[]; features?: unknown } | null | undefined;

// ─── CID e quem inscreve ────────────────────────────────────────────────────
export const DIABETES_CID = /^(E1[0-4]|O24)\d?$/;
export const OSTOMY_CID = /^[A-Z]\d{2}\d?$/;
export const normalizeCid = (raw: string): string => raw.replace(/[\s.]/g, "").toUpperCase();

// Só médico (CBO 225*) ou enfermeiro (2235*) inscreve (api: Supplies::Catalog::ENROLLER_CBO_PREFIXES).
export function canEnrollSupplies(user: SessionLike, cboCode: string): boolean {
  return canUseSupplyPrograms(user) && (cboCode.startsWith("225") || cboCode.startsWith("2235"));
}

// A seção "Programas de insumos" no rascunho: quem inscreve, só na consulta `general` (N7: o api recusa o bloco em outra, mesmo `[]`).
export function supplyProgramsSectionOn(user: SessionLike, c: { kind?: string; cbo_code: string }, urgency: boolean): boolean {
  return canEnrollSupplies(user, c.cbo_code) && (c.kind ?? "general") === "general" && !urgency;
}

// ─── Linhas do rascunho ─────────────────────────────────────────────────────
// A1 (Q22): uma linha por programa; o api recusa programa repetido.
export const MAX_PROGRAM_LINES = 2;

export type SupplyProgramDraft = {
  key: string; action: "open" | "renew" | "close"; program: SupplyProgram; enrollmentId: string | null; cid: string; insulin: InsulinType | "";
  applications: string; measurements: string; stoma: StomaType | ""; unitId: string; months: string;
  // N13: a validade lida do rascunho salvo. Fica no corpo até a pessoa mexer nos meses (a tela põe `null` ao editar); sem ela, hoje + meses.
  validUntil: string | null;
  override: boolean; overrideQuotas: Record<string, string>; overrideReason: string;
};

let counter = 0;
const nextKey = (): string => `sp${++counter}`;
const DEFAULT_MONTHS = "12";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function blank(program: SupplyProgram): SupplyProgramDraft {
  return {
    key: nextKey(), action: "open", program, enrollmentId: null, cid: "", insulin: "", applications: "", measurements: "", stoma: "", unitId: "",
    months: DEFAULT_MONTHS, validUntil: null, override: false, overrideQuotas: {}, overrideReason: ""
  };
}

// `open` sem inscrição; `renew` com ela (pré-preenche CID, perfil e unidade).
export function newProgramDraft(program: SupplyProgram, enrollment?: SupplyEnrollmentDetail): SupplyProgramDraft {
  const d = blank(program);
  if (!enrollment) return d;
  return { ...d, ...profileFields(enrollment.profile), action: "renew", enrollmentId: enrollment.id, cid: enrollment.cid10, unitId: enrollment.preferred_unit?.id ?? "" };
}

function profileFields(profile: SupplyProfile | undefined): Partial<SupplyProgramDraft> {
  if (!profile) return {};
  if ("stoma_type" in profile) return { stoma: profile.stoma_type };
  return { insulin: profile.insulin_type, applications: String(profile.applications_per_day), measurements: String(profile.measurements_per_day) };
}

const monthIndex = (iso: string): number => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

// O caminho de volta do rascunho salvo: os meses saem da `valid_until` (3 a 12), e a própria `valid_until` fica na linha.
export function draftsFrom(views: SupplyProgramView[] | undefined, today: string): SupplyProgramDraft[] {
  return (views ?? []).map((v): SupplyProgramDraft => {
    const d = blank(v.program);
    if (v.action === "close") return { ...d, action: "close", enrollmentId: v.enrollment_id };
    const months = Math.min(12, Math.max(3, monthIndex(v.valid_until) - monthIndex(today)));
    const overrides = v.quota_overrides ?? [];
    return {
      ...d, ...profileFields(v.profile), action: v.action, enrollmentId: v.action === "renew" ? v.enrollment_id : null, cid: v.cid10,
      unitId: v.preferred_unit_id, months: String(months), validUntil: v.valid_until, override: overrides.length > 0,
      overrideQuotas: Object.fromEntries(overrides.map((o) => [ o.group, String(o.quantity) ])), overrideReason: v.override_reason ?? ""
    };
  });
}

// ─── Regras de formato ──────────────────────────────────────────────────────
const WHOLE = /^\d+$/;
const inRange = (raw: string, min: number, max: number): boolean => WHOLE.test(raw.trim()) && Number(raw.trim()) >= min && Number(raw.trim()) <= max;
export const VALIDITY_TEXT = "a validade é de 3 a 12 meses";
export const OVERRIDE_REASON_TEXT = REASON_TEXT;
export const UNIT_TEXT = "escolha a unidade de retirada preferida";
export const OVERRIDE_QUOTA_TEXT = "a cota fixada é um número inteiro de 1 a 9999";

export function programDraftProblems(d: SupplyProgramDraft, today: string): string[] {
  if (d.action === "close") return [];
  const out: string[] = [];
  const cid = normalizeCid(d.cid);
  if (cid === "") out.push("informe o CID-10");
  else if (!OSTOMY_CID.test(cid)) out.push(SUPPLIES_ERRORS.invalid_cid10);
  else if (d.program === "diabetes" && !DIABETES_CID.test(cid)) out.push(SUPPLIES_ERRORS.cid_not_in_program);

  if (d.program === "diabetes") {
    if (d.insulin === "" || !inRange(d.applications, 0, 10) || !inRange(d.measurements, 0, 10)) out.push(SUPPLIES_ERRORS.invalid_profile);
  } else if (d.stoma === "") out.push("escolha o tipo de estoma");

  if (d.unitId === "") out.push(UNIT_TEXT);

  if (d.validUntil !== null) {
    // O api aceita de hoje + 3 a hoje + 12 meses, nas duas pontas (draft_input.rb: `on >> 3 .. on >> 12`).
    if (!DATE.test(d.validUntil) || d.validUntil < addMonths(today, 3) || d.validUntil > addMonths(today, 12)) out.push(SUPPLIES_ERRORS.invalid_validity);
  } else if (!inRange(d.months, 3, 12)) out.push(VALIDITY_TEXT);

  if (d.override) {
    const reason = d.overrideReason.trim().length;
    if (reason < 10 || reason > 500) out.push(OVERRIDE_REASON_TEXT);
    const filled = Object.values(d.overrideQuotas).filter((v) => v.trim() !== "");
    if (filled.length === 0) out.push("informe ao menos uma cota para fixar");
    else if (filled.some((v) => !inRange(v, 1, 9999))) out.push(OVERRIDE_QUOTA_TEXT);
  }
  return out;
}

// hoje + meses em AAAA-MM-DD, no fim do mês quando o dia não existe (o `>>` do Ruby).
export function addMonths(date: string, months: number): string {
  const total = monthIndex(date) + months;
  const year = Math.floor(total / 12), month = total % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(Number(date.slice(8, 10)), last);
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function profileOf(d: SupplyProgramDraft): SupplyProfile {
  return d.program === "diabetes"
    ? { insulin_type: d.insulin as InsulinType, applications_per_day: Number(d.applications), measurements_per_day: Number(d.measurements) }
    : { stoma_type: d.stoma as StomaType };
}

function actionOf(d: SupplyProgramDraft, today: string): SupplyProgramAction | null {
  if (d.action === "close") return d.enrollmentId ? { action: "close", program: d.program, enrollment_id: d.enrollmentId } : null;
  const common = {
    program: d.program, cid10: normalizeCid(d.cid), profile: profileOf(d), valid_until: d.validUntil ?? addMonths(today, Number(d.months.trim())),
    preferred_unit_id: d.unitId
  };
  const overrides = d.override
    ? {
      quota_overrides: Object.entries(d.overrideQuotas).filter(([ , v ]) => v.trim() !== "").map(([ group, v ]) => ({ group: group as SupplyGroup, quantity: Number(v.trim()) })),
      override_reason: d.overrideReason.trim()
    }
    : {};
  if (d.action === "renew") return d.enrollmentId ? { action: "renew", enrollment_id: d.enrollmentId, ...common, ...overrides } : null;
  return { action: "open", ...common, ...overrides };
}

// Só as linhas sem problema (B2: quem monta o corpo manda a chave sempre, `[]` limpa o bloco gravado).
export function supplyProgramsPayload(list: SupplyProgramDraft[], today: string): SupplyProgramAction[] {
  return list.filter((d) => programDraftProblems(d, today).length === 0).flatMap((d) => actionOf(d, today) ?? []);
}

// Para o `missing` do editor: o primeiro problema de cada linha incompleta.
export function supplyProgramsMissing(list: SupplyProgramDraft[], today: string): string[] {
  return list.flatMap((d) => {
    const first = programDraftProblems(d, today)[0];
    return first ? [ `Programas de insumos: ${first}` ] : [];
  });
}

// A recusa do bloco na finalização (ou no PATCH): path `supply_programs…`, código da tabela dos insumos ou interruptor do módulo → a frase;
// qualquer outra → null (a tela cai no erro da consulta).
export function supplyProgramsFinalizeError(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const code = errorCode(err);
  const path = typeof (err.body as { path?: unknown } | null)?.path === "string" ? (err.body as { path: string }).path : "";
  const feature = featureDisabledKey(err);
  const known = !!code && Object.prototype.hasOwnProperty.call(SUPPLIES_ERRORS, code);
  const ours = feature === "pharmacy_supplies" || feature === "supply_programs";
  return path.startsWith("supply_programs") || known || ours ? suppliesError(err) : null;
}

// ─── Regras de cota (api: SupplyPrograms::SaveRules) ────────────────────────
// A1/A17: copia a lista do api (app/services/supplies/catalog.rb:12, `PROGRAM_GROUPS`); o `other` não pertence a nenhum programa.
export const PROGRAM_GROUPS: Record<SupplyProgram, SupplyGroup[]> = {
  diabetes: [ "glucose_strip", "lancet", "insulin_syringe", "pen_needle" ], ostomy: [ "ostomy_bag", "ostomy_accessory" ]
};

// Até 100 regras por conjunto (catalog.rb `MAX_RULES`; save_rules.rb: acima disso `invalid_request` path `rules`).
export const MAX_RULES = 100;
export const RULES_MAX_TEXT = `o conjunto tem no máximo ${MAX_RULES} regras`;
export const ruleSetProblem = (count: number): string | null => (count > MAX_RULES ? RULES_MAX_TEXT : null);

// Chaves e valores do `profile_match` por programa (api: SupplyPrograms::Profile::KEYS e `valid?`; save_rules.rb `valid_match?`).
export const INSULIN_TYPES: InsulinType[] = [ "nph", "regular", "analog", "none" ];
export const STOMA_TYPES: StomaType[] = [ "colostomy", "ileostomy", "urostomy", "other" ];
const MATCH_KEYS: Record<SupplyProgram, string[]> = { diabetes: [ "insulin_type", "applications_per_day", "measurements_per_day" ], ostomy: [ "stoma_type" ] };
export const PROFILE_MATCH_TEXT = "confira para quem a regra vale: só tipos da lista do programa";

// As medições e aplicações por dia são inteiros 0–10 (profile.rb `valid?`: `Integer`), nunca texto.
function matchValueOk(key: string, value: string | number): boolean {
  if (key === "insulin_type") return typeof value === "string" && (INSULIN_TYPES as string[]).includes(value);
  if (key === "stoma_type") return typeof value === "string" && (STOMA_TYPES as string[]).includes(value);
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10;
}

// As frases da regra, que a recusa tardia do api também usa (a tela as importa, não as redigita).
export const RULE_GROUP_TEXT = "escolha um grupo do programa";
export const RULE_PERIOD_TEXT = "o período é de 1 a 365 dias";
export const RULE_QUANTITY_TEXT = "a quantidade é um número inteiro de 1 a 9999";
export const RULE_FACTOR_TEXT = "escolha o fator da prescrição";
export const RULE_CAP_TEXT = "o teto é um número inteiro de 1 a 9999";

// Lista vazia vale como "todos" (o `rulesBody` a tira do corpo).
const matchProblem = (r: RuleDraft, program: SupplyProgram): boolean =>
  Object.entries(r.profileMatch).some(([ key, values ]) => values.length > 0 && (!MATCH_KEYS[program].includes(key) || !values.every((v) => matchValueOk(key, v))));

export type RuleDraft = {
  key: string; group: SupplyGroup | ""; kind: "fixed" | "per_prescription"; quantity: string; factorField: "" | "measurements_per_day" | "applications_per_day";
  periodDays: string; cap: string; profileMatch: Record<string, (string | number)[]>;
};

export const EMPTY_RULE = (program: SupplyProgram): RuleDraft => ({
  key: nextKey(), group: PROGRAM_GROUPS[program][0], kind: "fixed", quantity: "", factorField: "", periodDays: "30", cap: "", profileMatch: {}
});

const BLANK = (v: string): boolean => v.trim() === "";

export function ruleProblems(r: RuleDraft, program: SupplyProgram): string[] {
  const out: string[] = [];
  if (r.group === "" || !PROGRAM_GROUPS[program].includes(r.group)) out.push(RULE_GROUP_TEXT);
  if (!inRange(r.periodDays, 1, 365)) out.push(RULE_PERIOD_TEXT);
  if (r.kind === "fixed") {
    if (!inRange(r.quantity, 1, 9999)) out.push(RULE_QUANTITY_TEXT);
    if (r.factorField !== "" || !BLANK(r.cap)) out.push("a regra de quantidade fixa não tem fator nem teto");
  } else if (program !== "diabetes") {
    out.push("a regra pela prescrição só vale no diabetes");
  } else {
    if (r.factorField === "") out.push(RULE_FACTOR_TEXT);
    if (!BLANK(r.quantity)) out.push("a regra pela prescrição não tem quantidade fixa");
    if (!BLANK(r.cap) && !inRange(r.cap, 1, 9999)) out.push(RULE_CAP_TEXT);
  }
  if (matchProblem(r, program)) out.push(PROFILE_MATCH_TEXT);
  return out;
}

// Na ordem da tela (a primeira regra que casa vale). `id` e `position` o api ignora (N12).
export function rulesBody(list: RuleDraft[]): SupplyQuotaRule[] {
  return list.map((r) => ({
    group: r.group as SupplyGroup,
    profile_match: Object.fromEntries(Object.entries(r.profileMatch).filter(([ , values ]) => values.length > 0)),
    kind: r.kind,
    quantity: r.kind === "fixed" ? Number(r.quantity.trim()) : null,
    factor_field: r.kind === "per_prescription" && r.factorField !== "" ? r.factorField : null,
    period_days: Number(r.periodDays.trim()),
    cap: r.kind === "per_prescription" && !BLANK(r.cap) ? Number(r.cap.trim()) : null
  }));
}
