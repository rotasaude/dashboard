// src/lib/supplyImport.test.ts — planilha dos pacientes atuais dos programas (módulo 27, Task 12; D14, Q12, Q28–Q32; pré-voo A7, A8, A15).
import { describe, expect, it } from "vitest";
import {
  ROW_COLUMN, ROW_ERRORS, SUPPLY_IMPORT_EXPIRY_NOTE, SUPPLY_IMPORT_HEADER, SUPPLY_IMPORT_MAX_BYTES, SUPPLY_IMPORT_NOTE, SUPPLY_IMPORT_VALUES_NOTE,
  appliedText, discardedText, fileProblem, headerProblem, importStatusView, interruptedText, isInterrupted, readFirstLine, rowColumn, rowErrorText,
  ROWS_PAGE
} from "./supplyImport";
import { supplyImport } from "../test/suppliesFixtures";

const sized = (name: string, size: number): File => {
  const f = new File([ "x" ], name, { type: "text/csv" });
  Object.defineProperty(f, "size", { value: size });
  return f;
};
// Os 13 códigos de linha do api (validator.rb CODES), na ordem das colunas.
const CODES = [
  "invalid_program", "invalid_cpf", "invalid_cns", "person_not_found", "citizen_not_verified", "identifier_conflict", "invalid_cid10",
  "cid_not_in_program", "invalid_profile", "invalid_validity", "unit_unknown", "enrollment_exists", "duplicate_line"
];
const COLUMNS = SUPPLY_IMPORT_HEADER.split(";");

describe("supplyImport", () => {
  it("constantes do D14 e da Q12: cabeçalho, 2 MB e páginas de 100", () => {
    expect(SUPPLY_IMPORT_HEADER).toBe("programa;cpf;cns;cid10;tipo_insulina;aplicacoes_dia;medicoes_dia;tipo_estoma;validade;cnes_unidade");
    expect(SUPPLY_IMPORT_MAX_BYTES).toBe(2 * 1024 * 1024);
    expect(ROWS_PAGE).toBe(100);
  });

  it.each([
    [ "sem arquivo", null, "escolha a planilha (.csv)" ],
    [ ".xlsx", sized("pacientes.xlsx", 100), "a planilha é um arquivo .csv separado por ponto e vírgula: salve como CSV UTF-8" ],
    [ "2 MB + 1", sized("pacientes.csv", 2 * 1024 * 1024 + 1), "o arquivo passa de 2 MB ou de 5.000 linhas: divida a planilha" ],
    [ "PACIENTES.CSV com exatamente 2 MB", sized("PACIENTES.CSV", 2 * 1024 * 1024), null ]
  ])("fileProblem: %s", (_name, file, expected) => {
    expect(fileProblem(file)).toBe(expected);
  });

  it("headerProblem: exato, com BOM e \\r passam; vírgula, colunas trocadas, o cabeçalho do 27b e vazio recusam", () => {
    const refused = "o cabeçalho não é o da planilha padrão: baixe o modelo e copie as colunas na mesma ordem";
    expect(headerProblem(SUPPLY_IMPORT_HEADER)).toBeNull();
    expect(headerProblem(`﻿${SUPPLY_IMPORT_HEADER}\r`)).toBeNull();
    expect(headerProblem(SUPPLY_IMPORT_HEADER.replace(/;/g, ","))).toBe(refused);
    expect(headerProblem(SUPPLY_IMPORT_HEADER.replace("cpf;cns", "cns;cpf"))).toBe(refused);
    expect(headerProblem("cnes;tipo_produto;codigo_produto;ampp;lote;validade;quantidade;valor_unitario;cnpj_fabricante;registro_anvisa;programa")).toBe(refused);
    expect(headerProblem("")).toBe(refused);
  });

  it("readFirstLine: a primeira linha, sem o BOM do lado de fora do cabeçalho conferido", async () => {
    const f = new File([ `﻿${SUPPLY_IMPORT_HEADER}\r\ndiabetes;12345678909;;E11;nph;2;3;;2027-05-01;2384299\r\n` ], "p.csv");
    expect(headerProblem(await readFirstLine(f))).toBeNull();
  });

  it("os 13 códigos de linha têm frase e coluna; frases sem sublinhado fora do nome da coluna; o desconhecido volta cru", () => {
    expect(Object.keys(ROW_ERRORS).sort()).toEqual([ ...CODES ].sort());
    expect(Object.keys(ROW_COLUMN).sort()).toEqual([ ...CODES ].sort());
    for (const code of CODES) {
      const text = rowErrorText(code);
      expect(text, code).not.toBe(code);
      expect(COLUMNS.reduce((t, c) => t.replaceAll(c, ""), text), code).not.toContain("_");
      expect(COLUMNS, code).toContain(rowColumn(code));
    }
    expect(rowErrorText("codigo_novo")).toBe("codigo_novo");
    expect(rowErrorText("constructor")).toBe("constructor");
    expect(rowColumn("codigo_novo")).toBeNull();
    expect(rowColumn("toString")).toBeNull();
  });

  it("as frases da §5 e do A7, letra por letra, e o mapa de colunas da Q30", () => {
    expect(ROW_ERRORS).toEqual({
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
    });
    expect(ROW_COLUMN).toEqual({
      invalid_program: "programa", invalid_cpf: "cpf", invalid_cns: "cns", person_not_found: "cpf", citizen_not_verified: "cpf", identifier_conflict: "cns",
      invalid_cid10: "cid10", cid_not_in_program: "cid10", invalid_profile: "tipo_insulina", invalid_validity: "validade", unit_unknown: "cnes_unidade",
      enrollment_exists: "programa", duplicate_line: "programa"
    });
  });

  it("notas da tela (§5, Q29, Q30)", () => {
    expect(SUPPLY_IMPORT_NOTE).toBe("Cada linha vira uma inscrição ativa depois de conferida e aplicada. A conferência casa o CPF ou o CNS sem criar ninguém; o paciente que falta só é criado na aplicação.");
    expect(SUPPLY_IMPORT_VALUES_NOTE).toBe("Valores aceitos: programa diabetes ou estomia; tipo_insulina nph, regular, analogica ou nenhuma; tipo_estoma colostomia, ileostomia, urostomia ou outro; validade AAAA-MM-DD.");
    expect(SUPPLY_IMPORT_EXPIRY_NOTE).toBe("A importação conferida e não aplicada é descartada em 7 dias, e o arquivo é apagado.");
  });

  it("situação: os rótulos do 27b, reaproveitados; a desconhecida crua", () => {
    expect([ "uploaded", "validated", "applied", "discarded" ].map((s) => importStatusView(s).label)).toEqual([ "recebida", "conferida", "aplicada", "descartada" ]);
    expect(importStatusView("situacao_nova").label).toBe("situacao_nova");
  });

  it("Q32: appliedText usa o rows_applied; o descarte depois de linha aplicada diz que as inscrições ficam", () => {
    const applied = supplyImport({ status: "applied", rows_valid: 7, report: { rows_valid: 0, rows_applied: 7, rows_error: 3, errors_by_code: {} } });
    expect(appliedText(applied)).toBe(
      "Pacientes importados: 7 inscrições ativas. A cota de cada uma sai das regras da cidade; o paciente que faltava foi criado agora."
    );
    expect(appliedText(supplyImport({ status: "applied", report: { rows_valid: 0, rows_applied: 1, rows_error: 0, errors_by_code: {} } }))).toBe(
      "Pacientes importados: 1 inscrição ativa. A cota de cada uma sai das regras da cidade; o paciente que faltava foi criado agora."
    );
    expect(discardedText(supplyImport({ status: "discarded" }))).toBe("Importação descartada; o arquivo foi apagado.");
    expect(discardedText(supplyImport({ status: "discarded", report: { rows_valid: 8, rows_applied: 3, rows_error: 2, errors_by_code: {} } }))).toBe(
      "Importação descartada: as inscrições já aplicadas ficam; o arquivo foi apagado."
    );
  });

  it("A8 com a Q32: interrompida = conferida com linha aplicada, pelo rows_applied", () => {
    expect(isInterrupted(supplyImport())).toBe(false);
    expect(isInterrupted(supplyImport({ report: { rows_valid: 8, rows_applied: 3, rows_error: 2, errors_by_code: {} } }))).toBe(true);
    expect(isInterrupted(supplyImport({ status: "applied", report: { rows_valid: 0, rows_applied: 3, rows_error: 2, errors_by_code: {} } }))).toBe(false);
    expect(interruptedText).toBe("a aplicação parou no meio: aplique de novo para seguir ou descarte as linhas que faltam");
  });
});
