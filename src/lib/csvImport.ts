// Auxiliares comuns às planilhas CSV que o api confere e aplica (saldo inicial do 27b e pacientes dos programas do 27), sem React. Cada
// planilha passa o próprio cabeçalho, o teto e as frases (pré-voo A15 do 27: parâmetro, não cópia). A tela só recusa antes o que o api
// recusaria de certo: sem arquivo, outra extensão, acima do teto (antes de ler) e o cabeçalho diferente.
export interface CsvRules {
  header: string;
  maxBytes: number;
  texts: { missing: string; notCsv: string; tooLarge: string; badHeader: string };
}

// O máximo do api (`limit` até 100) nas linhas do relatório.
export const ROWS_PAGE = 100;
const FIRST_LINE_BYTES = 64 * 1024;

export function csvFileProblem(file: File | null | undefined, rules: CsvRules): string | null {
  if (!file) return rules.texts.missing;
  if (!/\.csv$/i.test(file.name)) return rules.texts.notCsv;
  if (file.size > rules.maxBytes) return rules.texts.tooLarge;
  return null;
}

// Q17 do 27b: o BOM do Excel e o `\r` do fim de linha não contam.
export function csvHeaderProblem(firstLine: string, rules: CsvRules): string | null {
  const line = firstLine.replace(/^﻿/, "").replace(/\r$/, "");
  return line === rules.header ? null : rules.texts.badHeader;
}

// Só o começo do arquivo (o tamanho já foi conferido): a primeira linha, sem o fim de linha.
export function readFirstLine(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? "").split("\n")[0].replace(/\r$/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
    reader.readAsText(file.slice(0, FIRST_LINE_BYTES), "utf-8");
  });
}

// Situação da importação (as do 27b; `reverted` só existe no saldo inicial). Situação desconhecida aparece crua.
const STATUS: Record<string, { label: string; tone: "neutral" | "info" | "ok" | "warn" }> = {
  uploaded: { label: "recebida", tone: "neutral" },
  validated: { label: "conferida", tone: "info" },
  applied: { label: "aplicada", tone: "ok" },
  discarded: { label: "descartada", tone: "neutral" },
  reverted: { label: "desfeita", tone: "warn" }
};
export function importStatusView(status: string): { label: string; tone: string } {
  return Object.prototype.hasOwnProperty.call(STATUS, status) ? STATUS[status] : { label: status, tone: "neutral" };
}

export const discardedText = "Importação descartada; o arquivo foi apagado.";
