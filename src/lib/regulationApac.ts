// Módulo 26b (regulação por laudo: APAC, OCI e AIH): regras de tela, sem React. Rótulos, laudo, procedimentos, faixa de numeração, FPO
// e recusas. O api calcula (prévia, saldo, teto, compatibilidade, consulta da OCI, validade): a tela só recusa antes o que ele recusaria
// de certo. Código novo do api aparece cru; nenhuma frase repete valor enviado (CID, laudo, motivo, procedimentos).
import { ApiError, errorCode } from "./api";
import type {
  AihCharacter, ApacExportSkipped, AuthorizationKind, CodeName, FpoLevel, FpoLine, Financing, NumberRangeInput, OciItem, RegulationLaudo, RegulationLaudoInput,
  RegulationRequest, RequestedProcedure, RequestedProcedureInput
} from "./api";
import { BILLING_CLERK_ROLE } from "./billing";
import { competenceLabel, isCompetence, recentCompetences } from "./competence";
import { cid10Problem, normalizeCid10 } from "./consultation";
import { ROWS_PAGE, csvFileProblem, csvHeaderProblem, discardedText, importStatusView, readFirstLine, type CsvRules } from "./csvImport";
import { featureDisabledKey, hasFeature } from "./features";
import { cityIsoDate } from "./format";
import {
  NOMINAL_QUERY, STATIC_QUERY, canUseRegulation, regulationError, regulationRoles, type RegulationRoles
} from "./regulation";
import { REGULATION_APAC_DISABLED, REGULATION_APAC_ERRORS, regulationApacErrorText } from "./regulationApacErrors";
import { fmtCents, parseReais } from "./transport";

export { NOMINAL_QUERY, STATIC_QUERY, ROWS_PAGE, importStatusView, readFirstLine, discardedText };

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const raw = (map: Record<string, string>, code: string | null | undefined): string => (code == null ? "—" : has(map, code) ? map[code] : code);

// ─── Portão e papéis ───────────────────────────────────────────────────────
type SessionLike = { operator: boolean; memberships?: { role: string }[]; features?: unknown } | null | undefined;

// O interruptor `care_regulation_apac` exige o `care_regulation` (e o prontuário); nunca para o operador da plataforma.
export function canUseRegulationApac(user: SessionLike): boolean {
  return canUseRegulation(user) && hasFeature(user, "care_regulation_apac");
}

export function apacRoles(user: SessionLike): RegulationRoles & { clerk: boolean } {
  const roles = user?.memberships?.map((m) => m.role) ?? [];
  return { ...regulationRoles(user), clerk: roles.includes(BILLING_CLERK_ROLE) };
}

// ─── Chaves de consulta ────────────────────────────────────────────────────
export const APAC_PREVIEW_KEY = "apacPreview";
export const APAC_OPTIONS_KEY = "apacOptions";
export const APAC_SETTINGS_KEY = "apacSettings";
export const NUMBER_RANGES_KEY = "regulationNumberRanges";
export const FPO_LINES_KEY = "regulationFpoLines";
export const FPO_IMPORT_KEY = "regulationFpoImport";
export const APAC_EXPORTS_KEY = "apacExports";
export const OCI_QUEUE_EXPORTS_KEY = "ociQueueExports";
export const OCI_LIST_KEY = "regulationOci";
export const REVIEW_LIST_KEY = "regulationReview";
// Secundários compatíveis com o principal (Q28): a chave leva só o código SIGTAP do principal.
export const COMPATIBLE_TARGETS_KEY = "regulationCompatibleTargets";

// A chave da prévia leva só o que muda a resposta: o pedido, a oferta, o financiamento e o programa FAEC.
export const apacPreviewKey = (id: string, offerId: string, financing: string | null | undefined, faecProgram: string | null | undefined) =>
  [ APAC_PREVIEW_KEY, id, offerId, financing ?? null, faecProgram ?? null ];

// ─── Tipo (instrumento) e rótulos ──────────────────────────────────────────
// Ausente ou nulo = BPA (pedido e alvo do 26a).
export function kindOf(t: { authorization_kind?: string | null } | null | undefined): string {
  return t?.authorization_kind ?? "bpa";
}
export const isLaudoKind = (k: string): boolean => k === "apac" || k === "oci" || k === "aih";

const KIND: Record<string, string> = { bpa: "BPA", apac: "APAC", oci: "OCI", aih: "AIH" };
const KIND_LONG: Record<string, string> = { apac: "APAC (laudo)", oci: "OCI (cuidado integrado)", aih: "AIH (internação eletiva)" };
export const kindLabel = (code: string | null | undefined): string => raw(KIND, code);
export const kindLongLabel = (code: string | null | undefined): string => raw({ ...KIND, ...KIND_LONG }, code);
export const INSTRUMENTS: { kind: AuthorizationKind; label: string }[] = [
  { kind: "bpa", label: "BPA (procedimento)" }, { kind: "apac", label: KIND_LONG.apac }, { kind: "oci", label: KIND_LONG.oci }, { kind: "aih", label: KIND_LONG.aih }
];

const STAGE: Record<string, { label: string; tone: string }> = {
  issued: { label: "número emitido", tone: "ok" },
  awaiting_review: { label: "aguardando a revisão", tone: "warn" },
  review_denied: { label: "negada na revisão", tone: "down" }
};
export const stageLabel = (code: string | null | undefined): string => (code && has(STAGE, code) ? STAGE[code].label : code ?? "—");
export const stageTone = (code: string | null | undefined): string => (code && has(STAGE, code) ? STAGE[code].tone : "neutral");

const FINANCING: Record<string, string> = {
  mac: "MAC (teto do prestador)", faec: "FAEC", credits: "créditos do programa federal (fora do teto)", other: "outro financiamento (fora do teto)"
};
export const financingLabel = (code: string | null | undefined): string => raw(FINANCING, code);

const LEVEL: Record<string, string> = { procedure: "procedimento", organization_form: "forma de organização", subgroup: "subgrupo", group: "grupo" };
export const levelLabel = (code: string | null | undefined): string => raw(LEVEL, code);

// N8: o `characterLabel` do faturamento (`billing.ts`) é de outro domínio; não importar os dois no mesmo arquivo.
export const characterLabel = (code: string | null | undefined): string => raw({ elective: "eletivo", urgent: "urgência" }, code);
export const momentLabel = (code: string | null | undefined): string =>
  raw({ before: "antes do atendimento", after: "depois do atendimento comprovado" }, code);
export const outcomeLabel = (code: string | null | undefined): string => raw({ concluded: "concluída", not_concluded: "não concluída" }, code);

// "AAAA-MM-DD" ou instante ISO → dd/mm/aaaa (o dia da cidade).
function fmtDay(value: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : cityIsoDate(new Date(value));
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
}
export function performedLabel(p: Pick<RequestedProcedure, "performed_at" | "performed_source">): string {
  if (!p.performed_at) return "a fazer";
  const day = fmtDay(p.performed_at);
  return p.performed_source === "manual" ? `marcado pela regulação em ${day}` : `realizado (prontuário) em ${day}`;
}

export function optionLabel(code: string, list: CodeName[]): string {
  return list.find((o) => o.code === code)?.name ?? code;
}
// "nome (código)" das listas do api (`apac_options`); sem nome (lista ausente, carregando ou com erro), só o código.
export function namedCode(code: string, list: CodeName[] | null | undefined): string {
  const name = list?.find((o) => o.code === code)?.name;
  return name ? `${name} (${code})` : code;
}

// ─── Formato ───────────────────────────────────────────────────────────────
export function sigtapOf(text: string): string | null {
  const t = text.replace(/[.\-/\s]/g, "");
  return /^\d{10}$/.test(t) ? t : null;
}
export function fmtSigtap(code: string): string {
  return /^\d{10}$/.test(code) ? `${code.slice(0, 2)}.${code.slice(2, 4)}.${code.slice(4, 6)}.${code.slice(6, 9)}-${code.slice(9)}` : code;
}
// Q12: inteiro de 1 a 999.
export function quantityOf(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 999 ? n : null;
}
// O número (13 dígitos) cru, sem agrupar: é o que se digita no SISAIH01 e no APAC-Mag.
export const fmtNumber13 = (n: string | number): string => String(n);

// ─── Laudo ─────────────────────────────────────────────────────────────────
export type LaudoField = "summary" | "cidSecondary" | "findings" | "character" | "clinic";
export interface LaudoDraft { summary: string; cidSecondary: string; findings: string; character: AihCharacter | ""; clinic: string }
export const EMPTY_LAUDO: LaudoDraft = { summary: "", cidSecondary: "", findings: "", character: "", clinic: "" };
export const LAUDO_SUMMARY_MIN = 20;
export const LAUDO_SUMMARY_MAX = 4000;
export const LAUDO_FINDINGS_MAX = 4000;

export function laudoDraftFrom(l: RegulationLaudo): LaudoDraft {
  return {
    summary: l.clinical_summary, cidSecondary: l.cid_secondary ?? "", findings: l.findings ?? "",
    character: l.character === "elective" ? "elective" : l.character === "urgent" ? "urgent" : "", clinic: l.clinic ?? ""
  };
}

// Q6: o CID principal é o `cid10` do pedido (obrigatório em todo CBO nos tipos por laudo).
export function laudoProblems(d: LaudoDraft, kind: string, cid10: string): { field: LaudoField | "cid10"; text: string }[] {
  const out: { field: LaudoField | "cid10"; text: string }[] = [];
  if (normalizeCid10(cid10) === "") out.push({ field: "cid10", text: "o pedido por laudo exige o CID-10 principal" });
  else { const p = cid10Problem(cid10); if (p) out.push({ field: "cid10", text: p }); }
  const summary = d.summary.trim().length;
  if (summary < LAUDO_SUMMARY_MIN || summary > LAUDO_SUMMARY_MAX) out.push({ field: "summary", text: "o resumo clínico do laudo tem de 20 a 4000 caracteres" });
  const sec = cid10Problem(d.cidSecondary);
  if (sec) out.push({ field: "cidSecondary", text: sec });
  if (d.findings.trim().length > LAUDO_FINDINGS_MAX) out.push({ field: "findings", text: "os achados e exames têm no máximo 4000 caracteres" });
  if (kind === "aih") {
    if (d.character !== "elective" && d.character !== "urgent") out.push({ field: "character", text: "escolha o caráter da internação" });
    // Q26: a clínica é escolhida da lista do `tb_tipo_leito` (`apac_options.aih_clinics`).
    if (!/^\d{2}$/.test(d.clinic.trim())) out.push({ field: "clinic", text: "escolha a clínica da lista" });
  }
  return out;
}

// O `path` da recusa do api (`laudo.<campo>` ou `cid10`) → o campo do formulário, para a frase ficar abaixo dele.
const LAUDO_PATH: Record<string, LaudoField | "cid10"> = {
  "laudo.clinical_summary": "summary", "laudo.cid_secondary": "cidSecondary", "laudo.findings": "findings",
  "laudo.character": "character", "laudo.clinic": "clinic", cid10: "cid10",
  // Q34: `cid10_not_allowed_for_cbo` (quem não registra CID na consulta não pede por laudo) vem com este path.
  "laudo.cid10": "cid10"
};
export function laudoFieldOf(err: unknown): LaudoField | "cid10" | null {
  const path = err instanceof ApiError ? (err.body as { path?: unknown } | null)?.path : null;
  return typeof path === "string" && has(LAUDO_PATH, path) ? LAUDO_PATH[path] : null;
}

export function laudoBody(d: LaudoDraft, kind: string): RegulationLaudoInput {
  const body: RegulationLaudoInput = { clinical_summary: d.summary.trim() };
  const sec = normalizeCid10(d.cidSecondary);
  if (sec) body.cid_secondary = sec;
  if (d.findings.trim()) body.findings = d.findings.trim();
  if (kind === "aih") {
    if (d.character === "elective" || d.character === "urgent") body.character = d.character;
    if (d.clinic.trim()) body.clinic = d.clinic.trim();
  }
  return body;
}

// ─── Procedimentos ─────────────────────────────────────────────────────────
export interface ProcedureLine { key: string; code: string; name: string | null; quantity: string }
export const PROCEDURES_MAX = 30;

export function proceduresProblems(kind: string, principal: string, lines: ProcedureLine[]): { index: number; text: string }[] {
  const out: { index: number; text: string }[] = [];
  if (1 + lines.length > PROCEDURES_MAX) out.push({ index: 0, text: "no máximo 30 procedimentos por pedido" });
  if (kind === "oci" && lines.length < 2) out.push({ index: 0, text: REGULATION_APAC_ERRORS.oci_needs_two_secondaries });
  const seen = new Set<string>();
  const first = sigtapOf(principal);
  if (first) seen.add(first);
  lines.forEach((l, i) => {
    const index = i + 1;
    const code = sigtapOf(l.code);
    if (code === null) out.push({ index, text: "o código SIGTAP tem 10 dígitos" });
    else if (seen.has(code)) out.push({ index, text: "este procedimento já está no pedido" });
    else seen.add(code);
    if (quantityOf(l.quantity) === null) out.push({ index, text: "quantidade inteira de 1 a 999" });
  });
  return out;
}

// O principal vai primeiro; `procedures[i]` das recusas indexa este array.
export function proceduresBody(principal: string, principalQty: string, lines: ProcedureLine[]): RequestedProcedureInput[] {
  return [
    { sigtap_code: sigtapOf(principal) ?? principal, role: "principal", quantity: quantityOf(principalQty) ?? 1 },
    ...lines.map((l) => ({ sigtap_code: sigtapOf(l.code) ?? l.code, role: "secondary" as const, quantity: quantityOf(l.quantity) ?? 1 }))
  ];
}

export function procedureIndexOf(err: unknown): number | null {
  const path = err instanceof ApiError ? (err.body as { path?: unknown } | null)?.path : null;
  const m = typeof path === "string" ? /^procedures\[(\d+)\](?:\.quantity)?$/.exec(path) : null;
  return m ? Number(m[1]) : null;
}

// ─── Rascunho do pedido por laudo (B4: ao lado do `RequestDraft` do 26a, que não muda) ───
export interface ApacDraft { kind: AuthorizationKind; laudo: LaudoDraft; procedures: ProcedureLine[]; principalQty: string }
export const EMPTY_APAC_DRAFT: ApacDraft = { kind: "bpa", laudo: EMPTY_LAUDO, procedures: [], principalQty: "1" };

export function apacDraftFrom(r: RegulationRequest): ApacDraft {
  const list = r.procedures ?? [];
  const principal = list.find((p) => p.role === "principal");
  return {
    kind: kindOf(r) as AuthorizationKind,
    laudo: r.laudo ? laudoDraftFrom(r.laudo) : EMPTY_LAUDO,
    procedures: list.filter((p) => p.role !== "principal").map((p) => ({ key: p.id, code: p.sigtap_code, name: p.name, quantity: String(p.quantity) })),
    principalQty: String(principal?.quantity ?? 1)
  };
}

// ─── Faixa de numeração ────────────────────────────────────────────────────
export const FIFTH_DIGITS: Record<"apac" | "aih", { digit: string; label: string }[]> = {
  apac: [ { digit: "2", label: "geral" }, { digit: "7", label: "OCI" }, { digit: "6", label: "eletiva" }, { digit: "9", label: "créditos" } ],
  aih: [ { digit: "1", label: "geral" }, { digit: "5", label: "eletiva" }, { digit: "8", label: "créditos" } ]
};
// O 5º dígito pelo nome aprovado: "geral (2)"; os dígitos da APAC e da AIH não se repetem.
export function fifthDigitLabel(digit: string): string {
  const label = [ ...FIFTH_DIGITS.apac, ...FIFTH_DIGITS.aih ].find((f) => f.digit === digit)?.label;
  return label ? `${label} (${digit})` : digit;
}
export interface RangeDraft { kind: "apac" | "aih"; fifthDigit: string; year: string; first: string; last: string }
export type RangeField = "kind" | "fifthDigit" | "year" | "first" | "last";
const RANGE_MAX = 9999999;

export function rangeProblems(d: RangeDraft, today: string): { field: RangeField; text: string }[] {
  const out: { field: RangeField; text: string }[] = [];
  if (!FIFTH_DIGITS[d.kind].some((f) => f.digit === d.fifthDigit)) {
    out.push({ field: "fifthDigit", text: "o 5º dígito não serve para este tipo: APAC usa 2, 7, 6 ou 9; AIH usa 1, 5 ou 8" });
  }
  const current = Number(today.slice(0, 4));
  if (d.year !== String(current) && d.year !== String(current + 1)) out.push({ field: "year", text: "o ano da faixa é o corrente ou o seguinte" });
  const rangeText = "a faixa precisa de primeiro e último números de 1 a 9999999, com o primeiro menor ou igual ao último";
  const wholeText = "digite só o sequencial (até 7 dígitos, depois do 5º dígito): o número inteiro do ofício da SES tem 13 dígitos";
  const parse = (field: "first" | "last", text: string): number | null => {
    const t = text.trim();
    if (/^\d{8,}$/.test(t)) { out.push({ field, text: wholeText }); return null; }
    const n = /^\d+$/.test(t) ? Number(t) : NaN;
    if (!(n >= 1 && n <= RANGE_MAX)) { out.push({ field, text: rangeText }); return null; }
    return n;
  };
  const first = parse("first", d.first);
  const last = parse("last", d.last);
  if (first !== null && last !== null && first > last) out.push({ field: "last", text: rangeText });
  return out;
}

export function rangeBody(d: RangeDraft): NumberRangeInput {
  return { kind: d.kind, fifth_digit: d.fifthDigit, year: Number(d.year), first_number: Number(d.first), last_number: Number(d.last) };
}

// O `path` do `invalid_request` da faixa → o campo do formulário.
export function rangeFieldOf(err: unknown): RangeField | null {
  const path = err instanceof ApiError ? (err.body as { path?: unknown } | null)?.path : null;
  const map: Record<string, RangeField> = { first_number: "first", last_number: "last", fifth_digit: "fifthDigit", year: "year", kind: "kind" };
  return typeof path === "string" && has(map, path) ? map[path] : null;
}

// ─── FPO ───────────────────────────────────────────────────────────────────
export const FPO_LEVELS: { level: FpoLevel; label: string; digits: number }[] = [
  { level: "procedure", label: LEVEL.procedure, digits: 10 }, { level: "organization_form", label: LEVEL.organization_form, digits: 6 },
  { level: "subgroup", label: LEVEL.subgroup, digits: 4 }, { level: "group", label: LEVEL.group, digits: 2 }
];
// O `other` nunca é escolhido na linha (é o padrão sem reserva de teto).
export const FINANCINGS: { financing: Exclude<Financing, "other">; label: string }[] = [
  { financing: "mac", label: FINANCING.mac }, { financing: "faec", label: FINANCING.faec }, { financing: "credits", label: FINANCING.credits }
];

export interface FpoDraft {
  competence: string; level: FpoLevel; code: string; financing: Exclude<Financing, "other">; faecProgram: string; quantity: string; amount: string;
  // B3: complemento por unidade (Q9); vazio = 0.
  complement?: string;
}
export type FpoField = "competence" | "provider" | "level" | "code" | "faecProgram" | "financing" | "quantity" | "amount" | "complement";

// Tabela única: o `path` do `invalid_request` do api (nomes do contrato) → o campo da linha. Ajuste só aqui.
const FPO_PATH_FIELD: Record<string, FpoField> = {
  competence: "competence", care_provider_id: "provider", level: "level", code: "code", financing: "financing", faec_program: "faecProgram",
  quantity: "quantity", amount_cents: "amount", complement_cents_per_unit: "complement"
};
// Recusas por código que também apontam um campo. Onda final do api: `faec_not_procedure` é 422 próprio com `path` `level`.
const FPO_CODE_FIELD: Record<string, FpoField> = { invalid_faec_program: "faecProgram", faec_not_procedure: "level" };
// Rótulo do campo na frase "confira o campo: <rótulo>" (o que o 26a ainda não nomeia).
const FPO_PATH_LABEL: Record<string, string> = {
  competence: "competência", level: "nível", code: "código", financing: "financiamento", amount_cents: "valor",
  complement_cents_per_unit: "complemento por unidade"
};

export function fpoFieldOf(err: unknown): FpoField | null {
  if (!(err instanceof ApiError)) return null;
  const code = errorCode(err);
  if (code && has(FPO_CODE_FIELD, code)) return FPO_CODE_FIELD[code];
  const path = (err.body as { path?: unknown } | null)?.path;
  return code === "invalid_request" && typeof path === "string" && has(FPO_PATH_FIELD, path) ? FPO_PATH_FIELD[path] : null;
}

const FAEC_ONLY_PROCEDURE = "a linha FAEC é só por procedimento";
const AMOUNT_TEXT = "valor com vírgula, maior ou igual a zero";

export function fpoLineProblems(d: FpoDraft): { field: FpoField; text: string }[] {
  const out: { field: FpoField; text: string }[] = [];
  if (!isCompetence(d.competence)) out.push({ field: "competence", text: "escolha a competência" });
  const level = FPO_LEVELS.find((l) => l.level === d.level);
  const code = d.code.replace(/[.\-/\s]/g, "");
  if (level && !new RegExp(`^\\d{${level.digits}}$`).test(code)) out.push({ field: "code", text: `o código do nível tem ${level.digits} dígitos` });
  if (d.financing === "faec") {
    // No campo nível, como a recusa do api (`faec_not_procedure`, path `level`).
    if (d.level !== "procedure") out.push({ field: "level", text: FAEC_ONLY_PROCEDURE });
    if (!d.faecProgram.trim()) out.push({ field: "faecProgram", text: "escolha o programa FAEC da lista" });
  }
  if (!/^\d+$/.test(d.quantity.trim())) out.push({ field: "quantity", text: "quantidade inteira maior ou igual a zero" });
  if (parseReais(d.amount) === null) out.push({ field: "amount", text: AMOUNT_TEXT });
  if ((d.complement ?? "").trim() !== "" && parseReais(d.complement ?? "") === null) out.push({ field: "complement", text: AMOUNT_TEXT });
  return out;
}

// N9: o `fmtCents` já traz o "R$".
export function balanceText(l: Pick<FpoLine, "balance_cents" | "amount_cents" | "reserved_cents">): string {
  return `saldo ${fmtCents(l.balance_cents)} de ${fmtCents(l.amount_cents)} (reservado ${fmtCents(l.reserved_cents)})`;
}

// A9: a corrente, as 2 seguintes e as 12 anteriores, da mais nova para a mais velha.
export function fpoCompetences(today: string): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const next = (k: number): string => { const t = y * 12 + (m - 1) + k; return `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`; };
  return [ next(2), next(1), ...recentCompetences(today, 13) ];
}
export { competenceLabel };

// ─── Planilha da FPO (molde do 27 em `csvImport.ts`; B3: 9 colunas) ────────
export const FPO_IMPORT_HEADER = "competencia;cnes;nivel;codigo;financiamento;programa_faec;quantidade;valor;complemento_unitario";
export const FPO_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

const FPO_CSV: CsvRules = {
  header: FPO_IMPORT_HEADER,
  maxBytes: FPO_IMPORT_MAX_BYTES,
  texts: {
    missing: "escolha a planilha da programação (.csv)",
    notCsv: "a planilha é um arquivo .csv separado por ponto e vírgula: salve como CSV UTF-8",
    tooLarge: "o arquivo passa de 5 MB: divida a planilha por competência",
    badHeader: "o cabeçalho não é o da planilha padrão: baixe o modelo e copie as colunas na mesma ordem"
  }
};
export const fpoFileProblem = (file: File | null | undefined): string | null => csvFileProblem(file, FPO_CSV);
export const fpoHeaderProblem = (firstLine: string): string | null => csvHeaderProblem(firstLine, FPO_CSV);

export const FPO_ROW_ERRORS: Record<string, string> = {
  // Frase a aprovar pelo coordenador (onda final do dashboard).
  invalid_competence: "competência deve ser AAAAMM (ano e mês de 01 a 12)",
  provider_not_found: "CNES sem prestador da cidade (a rede própria vale pelo CNES da unidade)",
  invalid_level: "nível deve ser procedimento, forma, subgrupo ou grupo",
  invalid_code: "código fora da SIGTAP da competência ou do tamanho do nível",
  invalid_financing: "financiamento deve ser MAC, FAEC ou créditos",
  invalid_faec_program: "programa FAEC fora da lista da SIGTAP",
  faec_not_procedure: FAEC_ONLY_PROCEDURE,
  invalid_quantity: "quantidade inteira maior ou igual a zero",
  invalid_amount: AMOUNT_TEXT,
  duplicate_line: "linha repetida (mesma competência, prestador, nível, código e financiamento)"
};
export const fpoRowErrorText = (code: string): string => (has(FPO_ROW_ERRORS, code) ? FPO_ROW_ERRORS[code] : code);

export const FPO_IMPORT_ERRORS: Record<string, string> = {
  invalid_file: REGULATION_APAC_ERRORS.invalid_file, file_too_large: REGULATION_APAC_ERRORS.file_too_large
};

// A situação da importação é a de `csvImport.ts` (conferida, aplicada, descartada).
export const fpoStatusLabel = (status: string): string => importStatusView(status).label;

// ─── OCI ───────────────────────────────────────────────────────────────────
export function ociAlarms(item: Pick<OciItem, "oncology_alert" | "expired" | "days_open">): string[] {
  const out: string[] = [];
  if (item.oncology_alert && item.days_open !== null) {
    out.push(`OCI de oncologia aberta há ${item.days_open} dias, contados do primeiro atendimento: o prazo é de 30 dias corridos`);
  }
  if (item.expired) out.push("OCI vencida: encerre como concluída ou não concluída");
  return out;
}

export function ociProgress(item: Pick<OciItem, "secondaries">): string {
  return `${item.secondaries.filter((s) => s.performed_at).length} de ${item.secondaries.length} secundários`;
}

// ─── Recusas ───────────────────────────────────────────────────────────────
const LAUDO_FIELD: Record<string, string> = {
  clinical_summary: "resumo clínico", cid_secondary: "CID-10 secundário", findings: "achados e exames", character: "caráter da internação", clinic: "clínica"
};
const RANGE_FIELD: Record<string, string> = {
  first_number: "primeiro sequencial", last_number: "último sequencial", fifth_digit: "5º dígito", year: "ano", kind: "tipo"
};
const FIELD_TEXT: Record<string, string> = {
  exit_reason: "escolha o motivo de saída da lista oficial",
  outcome: "para concluir, os secundários e a consulta precisam estar realizados",
  performed_at: "a data do atendimento fica dentro da validade e não passa de hoje",
  budget_source: "os créditos exigem a fonte orçamentária",
  faec_program: "escolha o programa FAEC da lista"
};

// A frase de um campo do 26b pelo `path` (a mesma da recusa `invalid_request` do api); path sem frase própria → null.
export function apacFieldText(path: string): string | null {
  return has(FIELD_TEXT, path) ? FIELD_TEXT[path] : null;
}

export function regulationApacError(err: unknown): string {
  if (err instanceof TypeError) return regulationError(err);
  const key = featureDisabledKey(err);
  if (key !== null) return key === "care_regulation_apac" ? REGULATION_APAC_DISABLED : regulationError(err);
  if (!(err instanceof ApiError)) return regulationError(err);
  const body = (err.body ?? {}) as { path?: unknown };
  const code = errorCode(err);
  const path = typeof body.path === "string" ? body.path : null;
  if (code === "invalid_target") return path === "authorization_kind" ? REGULATION_APAC_ERRORS.invalid_target : regulationError(err);
  if (code === "invalid_request" && path) {
    const field = apacFieldText(path);
    if (field) return field;
    if (path.startsWith("laudo.")) { const f = path.slice(6); return `confira o campo: ${LAUDO_FIELD[f] ?? f}`; }
    if (/^procedures(\[\d+\])?\.quantity$/.test(path)) return "quantidade inteira de 1 a 999";
    if (path.startsWith("procedures")) return "confira o campo: procedimentos";
    if (has(RANGE_FIELD, path)) return `confira o campo: ${RANGE_FIELD[path]}`;
    if (has(FPO_PATH_LABEL, path)) return `confira o campo: ${FPO_PATH_LABEL[path]}`;
    return regulationError(err);
  }
  // As duas recusas da linha FAEC dizem a frase da linha da planilha (uma fonte só: `FPO_ROW_ERRORS`).
  if (code && has(FPO_CODE_FIELD, code)) return fpoRowErrorText(code);
  if (code === "cid10_not_allowed_for_cbo" && path !== null && path.startsWith("laudo.")) return REGULATION_APAC_ERRORS["cid10_not_allowed_for_cbo.laudo"];
  // Onda final do api (complemento): `procedures` = um realizado saiu da lista; `procedures[i]` = o papel de um realizado mudou; outro path,
  // a frase genérica.
  if (code === "procedure_already_performed") {
    if (path === "procedures") return REGULATION_APAC_ERRORS["procedure_already_performed.removed"];
    if (path !== null && /^procedures\[\d+\]$/.test(path)) return REGULATION_APAC_ERRORS["procedure_already_performed.role"];
    return regulationError(err);
  }
  return regulationApacErrorText(code) ?? regulationError(err);
}

// ─── Remessa APAC: APAC fora desta remessa (Q46, Q47) ─────────────────────
// O motivo de cada APAC deixada fora do arquivo; código novo do api aparece cru (frase nova pelo coordenador).
const SKIPPED_REASON: Record<string, string> = {
  oci_without_secondary: "OCI encerrada sem secundário realizado nesta unidade: confira os procedimentos realizados",
  missing_demographics: "cadastro do paciente incompleto (CEP, sexo, nascimento ou CNS): complete o cadastro e gere outra versão",
  missing_patient_cns: "paciente sem CNS: complete o cadastro e gere outra versão",
  missing_requester_cns: "profissional solicitante sem CNS: complete o cadastro do profissional e gere outra versão",
  missing_authorizer: "autorizador ausente: confira quem autorizou e o cadastro dele, e gere outra versão",
  missing_cid: "laudo sem CID principal: cancele e refaça o pedido com o laudo completo",
  missing_cbo: "solicitante sem CBO: complete o cadastro do profissional e gere outra versão",
  invalid_field: "um campo não passa na validação do layout da APAC: confira os cadastros e gere outra versão",
  principal_not_performed: "APAC vencida sem o procedimento principal realizado: não vai à remessa"
};
export const skippedReasonText = (code: string): string => (has(SKIPPED_REASON, code) ? SKIPPED_REASON[code] : code);

// O `skipped` do 422 `nothing_to_export` (no corpo, ao lado do `error`); outra recusa ou corpo estranho → lista vazia.
export function skippedOf(err: unknown): ApacExportSkipped[] {
  if (!(err instanceof ApiError) || errorCode(err) !== "nothing_to_export") return [];
  const list = (err.body as { skipped?: unknown } | null)?.skipped;
  return Array.isArray(list) ? list.filter((x): x is ApacExportSkipped => !!x && typeof (x as ApacExportSkipped).reason === "string") : [];
}
// Q47: com pendências listadas, a frase manda corrigi-las; sem nenhuma, a frase da Task 10 (nada realizado nesta competência).
export function apacExportError(err: unknown): string {
  return skippedOf(err).length > 0 ? REGULATION_APAC_ERRORS["nothing_to_export.skipped"] : regulationApacError(err);
}

// No encerramento da OCI os dois códigos `oci_*` dizem o que falta para concluir (A11); o resto é a recusa de sempre.
export function ociCloseError(err: unknown): string {
  const code = errorCode(err);
  if (code === "oci_needs_two_secondaries") return "para concluir a OCI, pelo menos 2 secundários precisam estar realizados";
  if (code === "oci_needs_consultation") return "para concluir a OCI, a consulta ou teleconsulta precisa estar realizada";
  return regulationApacError(err);
}

const STALE_CODES = [ "stale_version", "invalid_transition", "apac_settings_changed", "fpo_line_changed", "fpo_import_changed" ];
export function isStale(err: unknown): boolean {
  const code = errorCode(err);
  return code !== undefined && STALE_CODES.includes(code);
}
