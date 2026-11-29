// Planilha dos pacientes atuais dos programas de insumos (módulo 27, Task 12; contrato §3; D14, Q12, Q28–Q32; pré-voo A7, A8, A15), sem
// React. O api lê, confere em dry_run e aplica (SupplyEnrollmentImports::Reader/Validator/Apply): a tela só recusa antes o que ele recusaria
// de certo e mostra o relatório como vem, só com o número da linha, a situação e os códigos (nunca CPF, CNS, CID ou perfil). As regras do
// arquivo, o tamanho da página e a situação são os de `csvImport.ts` (A15); aqui ficam o cabeçalho, o teto e as frases desta planilha.
// Frases da §5 do pré-voo (Q34), com o ": " da Q33 (A10). Código desconhecido aparece cru.
import type { SupplyEnrollmentImport } from "./api";
import { ROWS_PAGE, csvFileProblem, csvHeaderProblem, discardedText as DISCARDED, importStatusView, readFirstLine, type CsvRules } from "./csvImport";

export { ROWS_PAGE, importStatusView, readFirstLine };

// D14: o cabeçalho exato (Reader::HEADER); 2 MB decodificados (Reader::MAX_BYTES).
export const SUPPLY_IMPORT_HEADER = "programa;cpf;cns;cid10;tipo_insulina;aplicacoes_dia;medicoes_dia;tipo_estoma;validade;cnes_unidade";
export const SUPPLY_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

const SUPPLY_CSV: CsvRules = {
  header: SUPPLY_IMPORT_HEADER,
  maxBytes: SUPPLY_IMPORT_MAX_BYTES,
  texts: {
    missing: "escolha a planilha (.csv)",
    notCsv: "a planilha é um arquivo .csv separado por ponto e vírgula: salve como CSV UTF-8",
    tooLarge: "o arquivo passa de 2 MB ou de 5.000 linhas: divida a planilha",
    badHeader: "o cabeçalho não é o da planilha padrão: baixe o modelo e copie as colunas na mesma ordem"
  }
};
export const fileProblem = (file: File | null | undefined): string | null => csvFileProblem(file, SUPPLY_CSV);
export const headerProblem = (firstLine: string): string | null => csvHeaderProblem(firstLine, SUPPLY_CSV);

// ─── Linhas: os 13 códigos do api (validator.rb CODES) e a coluna de cada um (Q30) ───
export const ROW_ERRORS: Record<string, string> = {
  invalid_program: "programa deve ser diabetes ou estomia",
  invalid_cpf: "CPF inválido",
  invalid_cns: "CNS inválido",
  person_not_found: "CPF/CNS sem cadastro e sem par validado: vai para o relatório",
  citizen_not_verified: "cadastro do cidadão ainda sem validação presencial",
  identifier_conflict: "o CNS é de outro paciente da cidade: confira o CPF e o CNS da linha",
  invalid_cid10: "CID-10 inválido",
  cid_not_in_program: "CID fora da lista do programa",
  invalid_profile: "perfil fora da lista: tipo_insulina nph, regular, analogica ou nenhuma; aplicações e medições de 0 a 10; tipo_estoma colostomia, ileostomia, urostomia ou outro",
  invalid_validity: "validade em AAAA-MM-DD, depois de hoje e até 12 meses",
  unit_unknown: "CNES sem unidade nesta cidade",
  enrollment_exists: "o paciente já tem inscrição ativa neste programa",
  duplicate_line: "linha repetida (mesmo paciente e programa)"
};
export const ROW_COLUMN: Record<string, string> = {
  invalid_program: "programa", invalid_cpf: "cpf", invalid_cns: "cns", person_not_found: "cpf", citizen_not_verified: "cpf", identifier_conflict: "cns",
  invalid_cid10: "cid10", cid_not_in_program: "cid10", invalid_profile: "tipo_insulina", invalid_validity: "validade", unit_unknown: "cnes_unidade",
  enrollment_exists: "programa", duplicate_line: "programa"
};

const own = (table: Record<string, string>, code: string) => Object.prototype.hasOwnProperty.call(table, code);
export const rowErrorText = (code: string): string => (own(ROW_ERRORS, code) ? ROW_ERRORS[code] : code);
export const rowColumn = (code: string): string | null => (own(ROW_COLUMN, code) ? ROW_COLUMN[code] : null);
// A frase com a coluna ao lado; o código desconhecido, cru e sem coluna.
export const rowErrorWithColumn = (code: string): string => {
  const column = rowColumn(code);
  return column ? `${rowErrorText(code)} (coluna ${column})` : rowErrorText(code);
};

// ─── Notas da tela ──────────────────────────────────────────────────────────
export const SUPPLY_IMPORT_NOTE = "Cada linha vira uma inscrição ativa depois de conferida e aplicada. A conferência casa o CPF ou o CNS sem criar "
  + "ninguém; o paciente que falta só é criado na aplicação.";
// Q29: os valores na grafia do CSV.
export const SUPPLY_IMPORT_VALUES_NOTE = "Valores aceitos: programa diabetes ou estomia; tipo_insulina nph, regular, analogica ou nenhuma; "
  + "tipo_estoma colostomia, ileostomia, urostomia ou outro; validade AAAA-MM-DD.";
// Q30: a retenção do ExpireJob.
export const SUPPLY_IMPORT_EXPIRY_NOTE = "A importação conferida e não aplicada é descartada em 7 dias, e o arquivo é apagado.";

// ─── Resultados (Q31, Q32) ──────────────────────────────────────────────────
type WithReport = Pick<SupplyEnrollmentImport, "status" | "report">;

// Q32: `rows_applied` é contado das linhas aplicadas, em qualquer situação; o resto do relatório é o retrato da conferência.
const enrollments = (n: number) => `${n} ${n === 1 ? "inscrição ativa" : "inscrições ativas"}`;
export function appliedText(i: WithReport): string {
  return `Pacientes importados: ${enrollments(i.report.rows_applied)}. A cota de cada uma sai das regras da cidade; o paciente que faltava foi criado agora.`;
}

// Q31: o descarte depois de uma aplicação interrompida mantém as inscrições já abertas.
export function discardedText(i: WithReport): string {
  return i.report.rows_applied > 0 ? "Importação descartada: as inscrições já aplicadas ficam; o arquivo foi apagado." : DISCARDED;
}

// A8 com a Q32 (ruling do ledger): a aplicação parou no meio quando a importação segue conferida com alguma linha aplicada.
export const isInterrupted = (i: WithReport): boolean => i.status === "validated" && i.report.rows_applied > 0;
export const interruptedText = "a aplicação parou no meio: aplique de novo para seguir ou descarte as linhas que faltam";
