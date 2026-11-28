// Módulo 26c (envio da regulação à RNDS, MIRA): regras de tela. Portão, rótulos, faixa, atalhos, formato e configurações.
// Nada aqui carrega dado de pessoa: a lista identifica o pedido só pelo `request_ref`. Código desconhecido aparece cru.
import { ApiError, errorCode } from "./api";
import type { MiraPriority, RegulationRndsBlockReason, RegulationRndsSettings, RegulationRndsSettingsInput, RegulationRndsStatus, RegulationRndsSync, RiskColor } from "./api";
import { featureDisabledKey, hasFeature } from "./features";
import { missingPhrase } from "./integrations";
import { isValidCns } from "./professionals";
import { canUseRegulation, COLORS, regulationError, regulationRoles, REGULATION_DISABLED } from "./regulation";
import { REGULATION_RNDS_ERRORS, REGULATION_RNDS_DISABLED } from "./regulationRndsErrors";

export { STATIC_QUERY } from "./regulation";

// ─── Portão e papéis ───────────────────────────────────────────────────────
type SessionLike = Parameters<typeof canUseRegulation>[0];

// As leituras só exigem o interruptor LIGADO (Q10): com a credencial recusada a tela abre e a faixa diz o que falta.
export function canUseRegulationRnds(user: SessionLike): boolean {
  return canUseRegulation(user) && hasFeature(user, "rnds_regulation");
}

export interface RndsRoles { admin: boolean; regulator: boolean; reader: boolean }

export function rndsRoles(user: SessionLike): RndsRoles {
  const r = regulationRoles(user);
  return { admin: r.admin, regulator: r.regulator, reader: r.admin || r.regulator };
}

export const RNDS_STATUS_KEY = "regulationRndsStatus";
export const RNDS_SYNCS_KEY = "regulationRndsSyncs";
export const RNDS_SETTINGS_KEY = "regulationRndsSettings";

// ─── Rótulos ───────────────────────────────────────────────────────────────
const SYNC_STATUS: Record<string, { label: string; tone: string }> = {
  idle: { label: "aceito", tone: "ok" },
  queued: { label: "na fila", tone: "info" },
  sending: { label: "enviando", tone: "info" },
  blocked: { label: "parado: dado a corrigir", tone: "down" },
  rejected: { label: "recusado pela RNDS", tone: "down" },
  failed: { label: "falhou: 15 dias de tentativas sem resposta da RNDS", tone: "down" },
  excluded: { label: "fora da regulação municipal", tone: "neutral" },
  erased: { label: "dados do paciente apagados: nada mais é enviado", tone: "neutral" }
};
export function syncStatusLabel(code: string | null | undefined): string {
  return (code && SYNC_STATUS[code]?.label) || code || "—";
}
export function syncStatusTone(code: string | null | undefined): string {
  return (code && SYNC_STATUS[code]?.tone) || "neutral";
}

const MIRA_STATUS: Record<string, string> = {
  pending: "pendente", "returned-to-requester": "devolvido ao solicitante", booked: "agendado",
  attended: "realizado", cancelled: "cancelado", absence: "falta", excluded: "excluído"
};
export function miraStatusLabel(code: string | null | undefined): string {
  return (code && MIRA_STATUS[code]) || code || "—";
}

const PRIORITY: Record<string, string> = { urgent: "urgência", routine: "eletivo" };
export function priorityLabel(code: string | null | undefined): string {
  return (code && PRIORITY[code]) || code || "—";
}

// ─── Filtro de motivo ──────────────────────────────────────────────────────
// Os 8 motivos do api e o literal `skeleton` (nunca `skeleton:<caminho>`, que o api recusa).
export const BLOCK_REASONS = [
  "missing_diagnosis", "requester_unit_without_cnes", "performer_without_cnes", "patient_without_cpf_or_cns",
  "performer_cbo_missing", "specialty_without_sigtap", "missing_priority", "external_absence_without_schedule"
] as const satisfies readonly RegulationRndsBlockReason[];
export const SKELETON_FILTER = "skeleton";
export const SKELETON_FILTER_LABEL = "documento fora do padrão";
export const REASON_FILTERS: string[] = [ ...BLOCK_REASONS, SKELETON_FILTER ];

// ─── Faixa e totais ────────────────────────────────────────────────────────
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// O que vai no alerta: envio parado e prazo vencido. A fila em lote é informativa e fica fora (`pacedLine`).
export function alertLines(s: RegulationRndsStatus): string[] {
  const lines: string[] = [];
  if (!s.usable) lines.push(`O envio à RNDS está parado. Falta: ${s.missing.map(missingPhrase).join("; ")}.`);
  if (s.late_banner) {
    const n = s.counts.late;
    lines.push(`${n} ${plural(n, "pedido passou do prazo: mudou", "pedidos passaram do prazo: mudaram")} e a RNDS não aceitou até as 23h do dia seguinte à mudança.`);
  }
  return lines;
}

// Fila em lote (Q26, Q29): efeito esperado de uma carga ou de salvar uma configuração. Nota informativa, não alerta.
export function pacedLine(s: RegulationRndsStatus): string | null {
  const n = s.initial_load_pending;
  if (n <= 0) return null;
  return `${n} ${plural(n, "pedido", "pedidos")} na fila de envio em lote (carga inicial ou mudança de configuração), no ritmo de 60 por minuto. ` +
    `${plural(n, "Só conta como atrasado", "Só contam como atrasados")} depois de 72 horas na fila.`;
}

export function totals(s: RegulationRndsStatus): { label: string; value: number }[] {
  const c = s.counts;
  return [
    { label: "Aceitos", value: c.accepted }, { label: "Na fila", value: c.queued }, { label: "Parados", value: c.blocked },
    { label: "Recusados", value: c.rejected }, { label: "Com falha", value: c.failed }, { label: "Atrasados", value: c.late }
  ];
}

// ─── Atalhos ───────────────────────────────────────────────────────────────
export type FixTarget =
  | { screen: "regulation-offers"; offerId?: string; providerId?: string; month?: string }
  | { screen: "regulation-queue"; requestId: string }
  | { screen: "regulation-settings" | "cnes" | "integrations" };
export type FixAction = { label: string; target: FixTarget } | { text: string };

const ADMIN_FIXES_CNES = "o administrador da cidade corrige o CNES do prestador ou da unidade";
const ADMIN_CHECKS_UNIT = "o administrador da cidade confere a unidade na importação do CNES";
const ADMIN_SWAPS_SIGTAP = "o administrador da cidade troca o SIGTAP em Prazos e lista do enfermeiro";
const ADMIN_CBO = "o administrador da cidade informa o CBO na oferta ou no prestador";
const ADMIN_PRIORITY = "o regulador decide a cor do pedido na fila";

export function requestLink(item: RegulationRndsSync, roles: RndsRoles): FixTarget | null {
  return roles.regulator ? { screen: "regulation-queue", requestId: item.regulation_request_id } : null;
}

// Atalhos de um motivo: o que o admin faz e o que o regulador faz. Quem não tem o papel recebe só a frase de quem corrige.
function reasonFixes(code: string, item: RegulationRndsSync): { admin: FixAction[]; regulator: FixAction[] } {
  const fix = item.fix;
  const open: FixAction = { label: "Abrir o pedido", target: { screen: "regulation-queue", requestId: item.regulation_request_id } };
  const provider: FixAction[] = fix.provider_id ? [ { label: "Abrir o prestador", target: { screen: "regulation-offers", providerId: fix.provider_id } } ] : [];
  const cnes: FixAction = { label: "Abrir CNES", target: { screen: "cnes" } };
  switch (code) {
    case "performer_cbo_missing": {
      const month = fix.offer_month?.slice(0, 7);
      const offer: FixAction[] = fix.offer_id
        ? [ { label: "Abrir a oferta", target: { screen: "regulation-offers", offerId: fix.offer_id, ...(month ? { month } : {}) } } ] : [];
      return { admin: [ ...offer, ...provider ], regulator: [ { text: ADMIN_CBO } ] };
    }
    case "performer_without_cnes":
      return { admin: [ ...provider, ...(fix.unit_id ? [ cnes ] : []) ], regulator: [ { text: ADMIN_FIXES_CNES } ] };
    case "requester_unit_without_cnes":
      return { admin: [ cnes ], regulator: [ { text: ADMIN_CHECKS_UNIT } ] };
    case "specialty_without_sigtap":
      return { admin: [ { label: "Abrir Prazos e lista do enfermeiro", target: { screen: "regulation-settings" } } ], regulator: [ { text: ADMIN_SWAPS_SIGTAP } ] };
    case "missing_diagnosis":
      // A frase do motivo já diz quem corrige (m1): o admin não ganha texto repetido.
      return { admin: [], regulator: [ open ] };
    case "missing_priority":
      return { admin: [ { text: ADMIN_PRIORITY } ], regulator: [ open ] };
    default:
      // patient_without_cpf_or_cns, external_absence_without_schedule e skeleton:*: só a frase, sem atalho.
      return { admin: [], regulator: [] };
  }
}

export function fixActions(item: RegulationRndsSync, roles: RndsRoles): FixAction[] {
  const out: FixAction[] = [];
  const add = (list: FixAction[]) => list.forEach((a) => out.push(a));
  const pick = (f: { admin: FixAction[]; regulator: FixAction[] }) => {
    if (roles.admin) add(f.admin);
    if (roles.regulator) add(f.regulator);
  };
  for (const code of item.blocked_reasons) pick(reasonFixes(code, item));
  if (item.fix.settings && !item.blocked_reasons.includes("specialty_without_sigtap")) pick(reasonFixes("specialty_without_sigtap", item));
  if (item.status === "rejected" || item.status === "failed") {
    for (const code of item.last_error_codes) {
      if (code === "EHR-ERR906" || code === "EHR-ERR881") {
        if (roles.admin) out.push({ label: "Abrir Integrações", target: { screen: "integrations" } });
      } else if (roles.regulator) {
        out.push({ label: "Abrir o pedido", target: { screen: "regulation-queue", requestId: item.regulation_request_id } });
      }
    }
  }
  const seen = new Set<string>();
  const unique = out.filter((a) => {
    const k = JSON.stringify(a);
    return seen.has(k) ? false : (seen.add(k), true);
  });
  // Com atalho de verdade, a frase de "quem corrige" só atrapalharia.
  return unique.some((a) => "label" in a) ? unique.filter((a) => "label" in a) : unique;
}

// ─── Formato (recusar, nunca cortar; o api confere de novo) ────────────────
export const digitsOf = (raw: string): string => raw.replace(/[\s.\-/]/g, "");

export function cboOf(raw: string): string | null {
  const d = digitsOf(raw);
  return /^\d{6}$/.test(d) ? d : null;
}
export function sigtapOf(raw: string): string | null {
  const d = digitsOf(raw);
  return /^\d{10}$/.test(d) ? d : null;
}
export function fmtSigtap(code: string): string {
  return /^\d{10}$/.test(code) ? `${code.slice(0, 2)}.${code.slice(2, 4)}.${code.slice(4, 6)}.${code.slice(6, 9)}-${code.slice(9)}` : code;
}
export function requesterIdProblem(raw: string): string | null {
  return /^\d{1,20}$/.test(digitsOf(raw)) ? null : REGULATION_RNDS_ERRORS.invalid_requester_id;
}
export function responsibleCnsProblem(raw: string): string | null {
  return isValidCns(digitsOf(raw)) ? null : REGULATION_RNDS_ERRORS.invalid_responsible_cns;
}

// ─── Configurações ─────────────────────────────────────────────────────────
export const DEFAULT_SIGTAP = "0301010072";
export const DEFAULT_SIGTAP_TEXT =
  "As demais especialidades vão como 03.01.01.007-2, consulta médica em atenção especializada. " +
  "Se um código deixar de ser regulável ou vigente, os pedidos da especialidade param, com o motivo na lista.";
export const SEND_EXTERNAL_LABEL = "Enviar também os pedidos regulados pelo estado";
export const SEND_EXTERNAL_WARNING = "Ligue só se a cidade pactuou com o estado ser a responsável pelo envio desses pedidos.";
const SIGTAP_FORMAT_TEXT = "o código SIGTAP tem 10 dígitos";
const DUPLICATE_TEXT = "esta especialidade já está na lista";

export interface RndsSettingsDraft {
  priority: Record<RiskColor, MiraPriority>;
  rows: { key: string; cbo: string; name: string | null; sigtap: string }[];
  sendExternal: boolean;
}

// Os nomes das especialidades não vêm do api: só o CBO (a chave).
export function draftOf(s: RegulationRndsSettings): RndsSettingsDraft {
  return {
    priority: { ...s.priority_by_color },
    rows: Object.entries(s.specialty_sigtap).map(([ cbo, sigtap ]) => ({ key: cbo, cbo, name: null, sigtap })),
    sendExternal: s.send_external
  };
}

export function settingsProblems(d: RndsSettingsDraft): { field: string; text: string }[] {
  const out: { field: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const row of d.rows) {
    const cbo = cboOf(row.cbo);
    if (!cbo) out.push({ field: `specialty_sigtap.${row.key}.cbo`, text: REGULATION_RNDS_ERRORS.invalid_cbo });
    else if (seen.has(cbo)) out.push({ field: `specialty_sigtap.${row.key}.cbo`, text: DUPLICATE_TEXT });
    else seen.add(cbo);
    if (!sigtapOf(row.sigtap)) out.push({ field: `specialty_sigtap.${row.key}.sigtap`, text: SIGTAP_FORMAT_TEXT });
  }
  for (const c of COLORS) {
    if (d.priority[c.key] !== "urgent" && d.priority[c.key] !== "routine") {
      out.push({ field: `priority_by_color.${c.key}`, text: REGULATION_RNDS_ERRORS.invalid_priority });
    }
  }
  return out;
}

// O campo da recusa pelo `path`, tanto pelos códigos da Q13 quanto pelo `invalid_request`.
export function settingsFieldOf(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const path = (err.body as { path?: unknown } | null)?.path;
  return typeof path === "string" && /^(specialty_sigtap|priority_by_color)(\.|$)/.test(path) ? path : null;
}

// Só linhas válidas vão (a tela barra o resto antes por `settingsProblems`); o api confere de novo.
export function settingsBody(d: RndsSettingsDraft, version: number): RegulationRndsSettingsInput {
  const specialty_sigtap: Record<string, string> = {};
  for (const row of d.rows) {
    const cbo = cboOf(row.cbo);
    const sigtap = sigtapOf(row.sigtap);
    if (cbo && sigtap) specialty_sigtap[cbo] = sigtap;
  }
  return { priority_by_color: { ...d.priority }, specialty_sigtap, send_external: d.sendExternal, expected_version: version };
}

// ─── Recusas ───────────────────────────────────────────────────────────────
export function regulationRndsError(err: unknown): string {
  if (err instanceof TypeError) return "sem conexão com o servidor — tente de novo";
  const key = featureDisabledKey(err);
  if (key !== null) return key === "care_regulation" ? REGULATION_DISABLED : REGULATION_RNDS_DISABLED;
  const code = errorCode(err);
  if (code && Object.hasOwn(REGULATION_RNDS_ERRORS, code)) return REGULATION_RNDS_ERRORS[code];
  return regulationError(err);
}

// 409 com este código: o dado mudou; a tela relê uma vez e mantém o digitado.
export function isStale(err: unknown, code: string): boolean {
  return err instanceof ApiError && err.status === 409 && errorCode(err) === code;
}
