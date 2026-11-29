// Regras de tela do módulo 27 (insumos na farmácia: retirada pela inscrição, comodato e rótulos; contrato 2026-11-25 §1–§9) sem React.
// O api é a fonte: cota do ciclo, saldo, SIGTAP, CNS, quem libera a exceção e o teto de tentativas são dele. A tela só não envia o que já
// sabe que será recusado.
import type { DispensedItem, PharmacySupplyEnrollment, StockItem, SupplyDispensationInput, SupplyOverride, SupplyQuotaBalance } from "./api";
import { hasFeature } from "./features";
import { NOMINAL_QUERY, STATIC_QUERY, canUsePharmacy, cents, fmtQuantity, pharmacyRoles, type Problem } from "./pharmacy";
import { POLICE_REPORT_FORMAT_TEXT, SERIAL_FORMAT_TEXT, SUPPLIES_ERRORS } from "./suppliesErrors";

export { NOMINAL_QUERY, STATIC_QUERY };

// ─── Portões (A19: o `pharmacy_supplies` desligado é checado antes do `supply_programs`) ───
type SessionLike = { operator: boolean; memberships?: { role: string }[]; features?: unknown } | null | undefined;

// Insumos no estoque e no comodato: `pharmacy` e `pharmacy_supplies` ligados, nunca o operador da plataforma.
export function canUseSupplies(user: SessionLike): boolean {
  return canUsePharmacy(user) && hasFeature(user, "pharmacy_supplies");
}
// Inscrições, retirada e importação: também o `supply_programs`.
export function canUseSupplyPrograms(user: SessionLike): boolean {
  return canUseSupplies(user) && hasFeature(user, "supply_programs");
}
// O ponto de atenção à pessoa estomizada é marcado pela cidade (administrador municipal).
export function canMarkOstomyService(user: SessionLike): boolean {
  return canUseSupplyPrograms(user) && pharmacyRoles(user).admin;
}

// ─── Chaves de leitura ──────────────────────────────────────────────────────
export const SUPPLY_ENROLLMENTS_KEY = "supplyEnrollments";
export const PATIENT_SUPPLY_ENROLLMENTS_KEY = "patientSupplyEnrollments";
export const DEVICE_LOANS_KEY = "deviceLoans";
export const DEVICE_MODELS_KEY = "deviceModels";
export const QUOTA_RULES_KEY = "supplyQuotaRules";
export const SUPPLY_IMPORT_KEY = "supplyEnrollmentImport";
export const LOCATION_PHARMACISTS_KEY = "locationPharmacists";

// ─── Rótulos (código novo do api aparece cru) ───────────────────────────────
const label = (table: Record<string, string>) => (code: string): string => (Object.prototype.hasOwnProperty.call(table, code) ? table[code] : code);

export const programLabel = label({ diabetes: "Diabetes", ostomy: "Estomia" });
export const groupLabel = label({
  glucose_strip: "tira de glicemia", lancet: "lanceta", insulin_syringe: "seringa de insulina", pen_needle: "agulha de caneta",
  ostomy_bag: "bolsa de estomia", ostomy_accessory: "acessório de estomia", other: "outro material"
});
export const enrollmentStatusLabel = label({ active: "ativa", inactive: "inativa", closed: "encerrada" });
const ENROLLMENT_TONE: Record<string, string> = { active: "ok", inactive: "warn", closed: "neutral" };
export const enrollmentStatusTone = (code: string): string => ENROLLMENT_TONE[code] ?? "neutral";
export const originLabel = label({ consultation: "consulta", external_report: "laudo externo", import: "importação" });
export const insulinLabel = label({ nph: "NPH", regular: "regular", analog: "análogo", none: "sem insulina" });
export const stomaLabel = label({ colostomy: "colostomia", ileostomy: "ileostomia", urostomy: "urostomia", other: "outro" });
export const deviceKindLabel = label({ glucometer: "glicosímetro", cgm_reader: "leitor de sensor contínuo" });
export const loanStatusLabel = label({ active: "emprestado", returned: "devolvido", replaced: "trocado", lost: "perdido" });
const LOAN_TONE: Record<string, string> = { active: "ok", returned: "neutral", replaced: "neutral", lost: "down" };
export const loanStatusTone = (code: string): string => LOAN_TONE[code] ?? "neutral";

// ─── Cota ───────────────────────────────────────────────────────────────────
export const quotaLine = (q: { group: string; quantity: number; period_days: number }): string =>
  `${q.quantity} · ${groupLabel(q.group)} a cada ${q.period_days} dias`;

export const quotaOf = (e: Pick<PharmacySupplyEnrollment, "quotas">, group: string): SupplyQuotaBalance | null =>
  e.quotas.find((q) => q.group === group) ?? null;

// ─── Retirada ───────────────────────────────────────────────────────────────
export const MAX_WITHDRAWAL_ITEMS = 20;
export const NOTHING_TO_WITHDRAW = "informe a quantidade de ao menos um item";
export const TOO_MANY_ITEMS = `a entrega tem no máximo ${MAX_WITHDRAWAL_ITEMS} materiais`;
export const PICK_SUPPLY = "escolha o material do catálogo";
export const PICK_LOT = "escolha o lote";
export const REASON_TEXT = "a justificativa tem de 10 a 500 caracteres";
export const PICK_PHARMACIST = "escolha o farmacêutico que libera";
export const CODE_TEXT = "o código do autenticador tem 6 dígitos";
export const COLLECTOR_NAME_TEXT = "nome de quem retira: de 3 a 120 caracteres";
export const COLLECTOR_DOC_MISSING = "documento de quem retira: informe o documento";
export const COLLECTOR_DOC_FORMAT = "documento de quem retira: de 4 a 30 letras, números, ponto, barra ou hífen";

export type WithdrawalLine = { key: string; item: StockItem | null; lotId: string; quantity: string };
export type Collector = { on: boolean; name: string; document: string };
export type WithdrawalDraft = {
  lines: WithdrawalLine[]; balances: Record<string, string>; enrollment: PharmacySupplyEnrollment; locationId: string;
  overReason: string; asAssistant: boolean; pharmacistId: string; code: string; collector: Collector;
};

const INTEGER = /^\d+$/;
const filledLines = (lines: WithdrawalLine[]): WithdrawalLine[] => lines.filter((l) => l.quantity.trim() !== "");
const wholeQuantity = (l: WithdrawalLine): number | null => (INTEGER.test(l.quantity.trim()) ? Number(l.quantity.trim()) : null);

// Soma inteira por grupo do material; a quantidade que não é inteira não entra (a recusa dela é outra).
export function withdrawalUsage(lines: WithdrawalLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    const group = l.item?.group;
    const n = wholeQuantity(l);
    if (!group || n === null) continue;
    out[group] = (out[group] ?? 0) + n;
  }
  return out;
}

// Os grupos da inscrição em que o uso passa do saldo do ciclo (`available`). Grupo fora da cota não é "acima": é `item_not_in_program`.
export function overQuotaGroups(e: Pick<PharmacySupplyEnrollment, "quotas">, lines: WithdrawalLine[]): string[] {
  return Object.entries(withdrawalUsage(lines)).filter(([ group, used ]) => {
    const quota = quotaOf(e, group);
    return quota !== null && used > quota.available;
  }).map(([ group ]) => group);
}

function lineProblem(l: WithdrawalLine, d: WithdrawalDraft): { path: string; text: string } | null {
  if (!l.item || !l.item.supply_catalog_item_id) return { path: "supply_catalog_item_id", text: PICK_SUPPLY };
  const named = (text: string) => ({ text: `${l.item!.name}: ${text}` });
  if (!l.item.group || !quotaOf(d.enrollment, l.item.group)) return { path: "supply_catalog_item_id", ...named(SUPPLIES_ERRORS.item_not_in_program) };
  if (!l.lotId) return { path: "lot_id", ...named(PICK_LOT) };
  const n = wholeQuantity(l);
  if (n === null || n < 1) return { path: "quantity", ...named(SUPPLIES_ERRORS.invalid_quantity) };
  const balance = d.balances[l.lotId];
  if (balance !== undefined && n * 100 > cents(balance)) return { path: "quantity", ...named(`saída maior que o saldo do lote (${fmtQuantity(balance)})`) };
  return null;
}

// Os caminhos `items[i].campo` seguem o CORPO ENVIADO (só as linhas com quantidade), como os do api.
export function withdrawalProblems(d: WithdrawalDraft): Problem[] {
  const out: Problem[] = [];
  const filled = filledLines(d.lines);
  if (filled.length === 0) return [ { path: "items", text: NOTHING_TO_WITHDRAW } ];
  if (filled.length > MAX_WITHDRAWAL_ITEMS) out.push({ path: "items", text: TOO_MANY_ITEMS });
  filled.forEach((l, i) => {
    const p = lineProblem(l, d);
    if (p) out.push({ path: `items[${i}].${p.path}`, text: p.text });
  });
  if (overQuotaGroups(d.enrollment, filled).length > 0) {
    const reason = d.overReason.trim().length;
    if (reason < 10 || reason > 500) out.push({ path: "override.reason", text: REASON_TEXT });
    if (d.asAssistant) {
      if (!d.pharmacistId) out.push({ path: "override.pharmacist_user_id", text: PICK_PHARMACIST });
      if (!/^\d{6}$/.test(d.code)) out.push({ path: "override.code", text: CODE_TEXT });
    }
  }
  if (d.collector.on) {
    const name = d.collector.name.trim(), document = d.collector.document.trim();
    if (name.length < 3 || name.length > 120) out.push({ path: "collector.name", text: COLLECTOR_NAME_TEXT });
    if (document === "") out.push({ path: "collector.document", text: COLLECTOR_DOC_MISSING });
    else if (!/^[0-9A-Za-z./-]{4,30}$/.test(document)) out.push({ path: "collector.document", text: COLLECTOR_DOC_FORMAT });
  }
  return out;
}

// Q10: `override` só com grupo acima da cota (o farmacêutico na própria sessão não manda `pharmacist_user_id` nem `code`);
// `collector` só com a marca, aparado. Só depois de `withdrawalProblems` vazio.
export function withdrawalBody(d: WithdrawalDraft): SupplyDispensationInput {
  const filled = filledLines(d.lines).filter((l) => l.item?.supply_catalog_item_id);
  const body: SupplyDispensationInput = {
    location_id: d.locationId, enrollment_id: d.enrollment.id,
    items: filled.map((l) => ({ supply_catalog_item_id: l.item!.supply_catalog_item_id as string, lot_id: l.lotId, quantity: l.quantity.trim() }))
  };
  if (overQuotaGroups(d.enrollment, filled).length > 0) {
    const override: SupplyOverride = { reason: d.overReason.trim() };
    if (d.asAssistant) {
      override.pharmacist_user_id = d.pharmacistId;
      override.code = d.code;
    }
    body.override = override;
  }
  if (d.collector.on) body.collector = { name: d.collector.name.trim(), document: d.collector.document.trim() };
  return body;
}

// Insumo na linha de uma retirada (catálogo de insumos ou tipo `supply`).
export const isSupplyItem = (i: DispensedItem): boolean => !!i.supply_catalog_item_id || i.item.item_kind === "supply";

// ─── Comodato ───────────────────────────────────────────────────────────────
export const SERIAL = /^[0-9A-Za-z./-]{1,40}$/;
const POLICE_REPORT = /^[0-9A-Za-z./-]{1,40}$/;

export function serialProblem(raw: string): string | null {
  const t = raw.trim();
  if (t === "") return "informe o número de série do aparelho";
  return SERIAL.test(t) ? null : SERIAL_FORMAT_TEXT;
}

export function policeReportProblem(raw: string): string | null {
  const t = raw.trim();
  if (t === "") return "informe o número do boletim de ocorrência";
  return POLICE_REPORT.test(t) ? null : POLICE_REPORT_FORMAT_TEXT;
}
