// Regras e frases da planilha do saldo inicial (módulo 27b; contrato §5, Q11, Q20, Q24, Q26, Q36–Q38; F-17–F-19), sem React.
// O api lê, valida e aplica: a tela só recusa antes o que ele recusaria de certo (sem arquivo, outra extensão, acima de 5 MB, cabeçalho
// diferente) e mostra o relatório como vem. A planilha e o base64 só vivem no estado do formulário; o nome do arquivo não vai ao api.
// Frases propostas, salvo as do contrato. Código desconhecido aparece cru.
import { ApiError, errorCode, type OpeningImport, type OpeningImportReport } from "./api";
import { bnafarError, fmtCents } from "./bnafar";
import { BNAFAR_ERRORS, rowErrorText } from "./bnafarErrors";
import { ROWS_PAGE, csvFileProblem, csvHeaderProblem, discardedText, importStatusView, readFirstLine, type CsvRules } from "./csvImport";

export { rowErrorText };

export const OPENING_IMPORT_HEADER = "cnes;tipo_produto;codigo_produto;ampp;lote;validade;quantidade;valor_unitario;cnpj_fabricante;registro_anvisa;programa";
export const OPENING_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export { ROWS_PAGE, readFirstLine };

// A15 do 27: as regras do arquivo são de `csvImport.ts`, com o cabeçalho, o teto e as frases daqui.
const OPENING_CSV: CsvRules = {
  header: OPENING_IMPORT_HEADER,
  maxBytes: OPENING_IMPORT_MAX_BYTES,
  texts: {
    missing: "escolha a planilha (.csv)",
    notCsv: "a planilha é um arquivo .csv separado por ponto e vírgula — salve como CSV UTF-8",
    tooLarge: "o arquivo passa de 5 MB — divida a planilha por local",
    badHeader: "o cabeçalho não é o da planilha padrão — baixe o modelo e copie as colunas na mesma ordem"
  }
};

// ─── Antes do envio ─────────────────────────────────────────────────────────
export const fileProblem = (file: File | null | undefined): string | null => csvFileProblem(file, OPENING_CSV);
export const headerProblem = (firstLine: string): string | null => csvHeaderProblem(firstLine, OPENING_CSV);

// ─── Linhas e recusas ───────────────────────────────────────────────────────
// Os 22 códigos de linha do api (validator.rb:40-42), com as frases da tabela única do envio (sem duplicar).
export const ROW_CODES = [
  "cnes_unknown", "invalid_product_type", "product_unknown", "item_not_allowed_here", "domain_disabled", "invalid_lot_number", "invalid_date",
  "expired_lot", "invalid_quantity", "invalid_price", "invalid_cnpj", "invalid_anvisa", "program_unknown", "ampp_missing", "ampp_unknown", "ampp_not_in_vmp",
  "anvisa_mismatch", "manufacturer_not_in_catalog", "lot_mismatch", "duplicate_line", "opening_exists", "too_many_lots"
] as const;
export const ROW_ERRORS: Record<string, string> = Object.fromEntries(ROW_CODES.map((code) => [ code, BNAFAR_ERRORS[code] ]));

// Recusas do envio e dos atos. Sem `import_in_progress`: o api não tem (F-17).
export const IMPORT_ERRORS: Record<string, string> = {
  invalid_file: BNAFAR_ERRORS.invalid_file,
  file_too_large: BNAFAR_ERRORS.file_too_large,
  revert_blocked: BNAFAR_ERRORS.revert_blocked,
  opening_import_changed: BNAFAR_ERRORS.opening_import_changed,
  expected_version_required: BNAFAR_ERRORS.expected_version_required,
  missing_role: "só o administrador municipal ou o almoxarife do almoxarifado central importa o saldo inicial",
  not_found: "esta importação não existe mais — a lista foi relida"
};

export function importErrorText(err: unknown): string {
  const code = errorCode(err);
  if (code && Object.prototype.hasOwnProperty.call(IMPORT_ERRORS, code)) return IMPORT_ERRORS[code];
  return bnafarError(err);
}

// F-19: o 409 `revert_blocked` traz os ids dos locais; o nome vem dos totais do relatório.
export function revertBlockedText(locations: string[], report: OpeningImportReport): string {
  const names = new Map(report.totals_by_location.map((t) => [ t.stock_location_id, t.location_name ]));
  const named = locations.map((id) => names.get(id) || "Local sem nome");
  return named.length ? `${IMPORT_ERRORS.revert_blocked}: ${named.join(", ")}.` : `${IMPORT_ERRORS.revert_blocked}.`;
}

export function blockedLocations(err: unknown): string[] {
  const body = err instanceof ApiError ? (err.body as { locations?: unknown }) : null;
  return Array.isArray(body?.locations) ? body.locations.filter((l): l is string => typeof l === "string") : [];
}

// ─── Situação, valores e resultados ─────────────────────────────────────────
export { importStatusView };

export const fmtCentsBRL = (cents: number): string => `R$ ${fmtCents(cents)}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function appliedText(i: Pick<OpeningImport, "rows_valid" | "report">): string {
  const rows = i.report?.rows_valid ?? i.rows_valid;
  const places = i.report?.totals_by_location.length ?? 0;
  return `Saldo inicial aplicado: ${plural(rows, "linha", "linhas")} em ${plural(places, "local", "locais")}. `
    + "O envio à BNAFAR desses locais começa amanhã, se o envio estiver ligado.";
}
export const revertedText = "Importação desfeita: as aberturas foram estornadas.";
export { discardedText };

// Q26: aviso, não erro.
export const missingSendFieldsText = (n: number): string =>
  `${plural(n, "linha", "linhas")} sem os dados do envio — os lotes ficam nas Pendências do envio à BNAFAR`;

export const OPENING_IMPORT_NOTE = "A planilha vira o saldo de abertura de cada local depois de conferida e aplicada. O envio à BNAFAR do local "
  + "começa no dia seguinte, e desfazer só vale antes de qualquer outro movimento ou envio.";
// Q38: o modelo é só o cabeçalho; o conselho fica na tela.
export const BIG_CITY_ADVICE = "Cidade grande: divida a importação por local, uma planilha para cada local. O modelo traz só o cabeçalho; "
  + "cada planilha vai até 5 MB e 20.000 linhas.";
