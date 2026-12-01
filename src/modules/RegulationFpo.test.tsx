// src/modules/RegulationFpo.test.tsx — Programação e teto (FPO) (módulo 26b, Task 7): linhas, formulário e importação conferida.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listFpoLines: vi.fn(), createFpoLine: vi.fn(), updateFpoLine: vi.fn(), uploadFpoImport: vi.fn(), getFpoImport: vi.fn(), applyFpoImport: vi.fn(),
  discardFpoImport: vi.fn(), fetchFpoImportTemplate: vi.fn(), listCareProviders: vi.fn(), getApacOptions: vi.fn(), listFpoImportRows: vi.fn() }));
vi.mock("./lab/saveFile", () => ({ saveFile: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { FPO_IMPORT_HEADER } from "../lib/regulationApac";
import { refusedText } from "./regulation/apac/FpoImportPanel";
import { REGULATION_APAC_ERRORS } from "../lib/regulationApacErrors";
import { REGULATION_NO_ROLE } from "../lib/regulation";
import { RegulationFpo } from "./RegulationFpo";
import { saveFile } from "./lab/saveFile";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacOptions, apacUser, fpoImport, fpoImportRows, fpoLine } from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const PROVIDER = { id: "pr1", name: "Ambulatório de Especialidades", cnes: "2384310", kind: "own", health_unit: null, active: true, ibge_code: null, default_performer_cbo: null };
const OTHER = { ...PROVIDER, id: "pr2", name: "Clínica Visão", cnes: "2384999", kind: "external" };
const LINES = [
  fpoLine(),
  fpoLine({ id: "fl2", code: "0901010014", name: "OCI avaliação diagnóstica de cardiopatia", amount_cents: 500_000, reserved_cents: 0, balance_cents: 0, complement_cents_per_unit: 25_000 })
];

function setup(roles: string[] = [ "municipal_admin" ]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser(roles));
  return renderWithProviders(<RegulationFpo today={TODAY26B} />);
}
const form = () => screen.getByRole("group", { name: "Linha da programação" });
const type = (label: string, value: string) => fireEvent.change(within(form()).getByLabelText(label), { target: { value } });
const pick = (file: File) => fireEvent.change(screen.getByLabelText("Planilha da programação (FPO)"), { target: { files: [ file ] } });
const CSV = (name = "fpo.csv", head = FPO_IMPORT_HEADER) => new File([ `${head}\r\n202612;2384310;procedimento;0405050372;MAC;;100;10.000,00;0,00\r\n` ], name, { type: "text/csv" });

beforeEach(() => {
  for (const fn of [ api.listFpoLines, api.createFpoLine, api.updateFpoLine, api.uploadFpoImport, api.getFpoImport, api.applyFpoImport, api.discardFpoImport,
    api.fetchFpoImportTemplate, api.listCareProviders, api.getApacOptions, api.listFpoImportRows, saveFile ]) mocked(fn).mockReset();
  mocked(api.listFpoImportRows).mockResolvedValue({ rows: fpoImportRows(), next_before: null });
  mocked(api.listFpoLines).mockResolvedValue({ items: LINES, next_before: null });
  mocked(api.listCareProviders).mockResolvedValue([ PROVIDER, OTHER ]);
  mocked(api.getApacOptions).mockResolvedValue(apacOptions());
  mocked(api.createFpoLine).mockResolvedValue(fpoLine());
  mocked(api.updateFpoLine).mockResolvedValue(fpoLine({ version: 2 }));
});

describe("RegulationFpo: linhas", () => {
  it("linhas: programado, complemento, reservado e saldo; o regulador só lê", async () => {
    setup([ "municipal_admin" ]);
    const row = await screen.findByRole("row", { name: /Facoemulsificação/ });
    for (const t of [ "Ambulatório de Especialidades", "R$ 10.000,00", "R$ 771,34", "R$ 9.228,66" ]) expect(within(row).getByText(t)).not.toBeNull();
    expect(within(row).getByText(/0405050372/)).not.toBeNull();
    expect(within(row).getByRole("button", { name: "Editar" })).not.toBeNull();
    const second = screen.getByRole("row", { name: /cardiopatia/ });
    expect(within(second).getByText("R$ 250,00")).not.toBeNull();
    expect(within(second).getAllByText("R$ 0,00")).toHaveLength(2);
    for (const h of [ "Prestador", "Nível e código", "Financiamento", "Programado", "Complemento por unidade", "Reservado", "Saldo" ]) {
      expect(screen.getAllByText(h).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("button", { name: "Nova linha" })).not.toBeNull();
    expect(screen.getByLabelText("Planilha da programação (FPO)")).not.toBeNull();
    expect(api.listFpoLines).toHaveBeenCalledWith({ competence: "202612", careProviderId: null, before: null });
    cleanup();

    setup([ "care_regulator" ]);
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Nova linha" })).toBeNull();
    expect(screen.queryByLabelText("Planilha da programação (FPO)")).toBeNull();
  });

  it("sem papel: a frase do 26a e nenhuma leitura", async () => {
    setup([ "care_professional" ]);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(api.listFpoLines).not.toHaveBeenCalled();
  });

  it("filtros: a competência e o prestador vão à leitura; Carregar mais usa o next_before", async () => {
    mocked(api.listFpoLines).mockResolvedValueOnce({ items: LINES, next_before: "cur1" }).mockResolvedValue({ items: [ fpoLine({ id: "fl3", code: "0301010072" }) ], next_before: null });
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    await waitFor(() => expect(api.listFpoLines).toHaveBeenLastCalledWith({ competence: "202612", careProviderId: null, before: "cur1" }));
    expect(await screen.findByRole("row", { name: /0301010072/ })).not.toBeNull();
    fireEvent.change(screen.getByLabelText("Competência"), { target: { value: "202701" } });
    fireEvent.change(screen.getByLabelText("Prestador"), { target: { value: "pr2" } });
    await waitFor(() => expect(api.listFpoLines).toHaveBeenLastCalledWith({ competence: "202701", careProviderId: "pr2", before: null }));
  });
});

describe("RegulationFpo: formulário", () => {
  const open = async () => { setup(); await screen.findByRole("row", { name: /Facoemulsificação/ }); fireEvent.click(screen.getByRole("button", { name: "Nova linha" })); };

  it("nova linha: valor digitado com milhar, FAEC com programa e só por procedimento", async () => {
    await open();
    type("Prestador", "pr1"); type("Código", "0405050372"); type("Quantidade", "10"); type("Valor", "1.234,56");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.createFpoLine).toHaveBeenCalledTimes(1));
    expect(api.createFpoLine).toHaveBeenCalledWith({
      competence: "202612", care_provider_id: "pr1", level: "procedure", code: "0405050372", financing: "mac", quantity: 10, amount_cents: 123456,
      complement_cents_per_unit: 0
    });
    await waitFor(() => expect(mocked(api.listFpoLines).mock.calls.length).toBeGreaterThan(1));
  });

  it("complemento por unidade em reais vai em centavos", async () => {
    await open();
    type("Prestador", "pr1"); type("Código", "0405050372"); type("Quantidade", "10"); type("Valor", "100,00"); type("Complemento por unidade", "2,50");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.createFpoLine).toHaveBeenCalledWith(expect.objectContaining({ complement_cents_per_unit: 250, amount_cents: 10000 })));
  });

  it("422 faec_not_procedure (path level, onda final do api): a frase fica no campo Nível, não no financiamento", async () => {
    mocked(api.createFpoLine).mockRejectedValueOnce(new ApiError(422, { error: "faec_not_procedure", path: "level" }, "422"));
    await open();
    type("Prestador", "pr1"); type("Código", "0405050372"); type("Quantidade", "10"); type("Valor", "100,00");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    const level = within(form()).getByLabelText("Nível").closest("div") as HTMLElement;
    expect(await within(level).findByText("a linha FAEC é só por procedimento")).not.toBeNull();
    const financing = within(form()).getByLabelText("Financiamento").closest("div") as HTMLElement;
    expect(within(financing).queryByText("a linha FAEC é só por procedimento")).toBeNull();
    expect((within(form()).getByLabelText("Código") as HTMLInputElement).value).toBe("0405050372");
  });

  it("FAEC sem programa ou por grupo: a frase e nenhuma chamada; com programa vai o código", async () => {
    await open();
    type("Prestador", "pr1"); type("Código", "0405050372"); type("Quantidade", "10"); type("Valor", "100,00"); type("Financiamento", "faec");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    expect(await within(form()).findByText("escolha o programa FAEC da lista")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
    type("Nível", "group"); type("Código", "04");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    expect(await within(form()).findByText("a linha FAEC é só por procedimento")).not.toBeNull();
    expect(api.createFpoLine).not.toHaveBeenCalled();
    type("Nível", "procedure"); type("Código", "0405050372"); type("Programa FAEC", "030001");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.createFpoLine).toHaveBeenCalledWith(expect.objectContaining({ financing: "faec", faec_program: "030001" })));
  });

  it("linha repetida na criação mostra a frase e mantém o digitado", async () => {
    mocked(api.createFpoLine).mockRejectedValue(new ApiError(409, { error: "duplicate_fpo_line" }, "409"));
    await open();
    type("Prestador", "pr1"); type("Código", "0405050372"); type("Quantidade", "10"); type("Valor", "100,00");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(REGULATION_APAC_ERRORS.duplicate_fpo_line)).not.toBeNull();
    expect((within(form()).getByLabelText("Quantidade") as HTMLInputElement).value).toBe("10");
  });

  it("422 com path: a frase vai ao campo (valor e complemento nunca crus)", async () => {
    mocked(api.createFpoLine).mockRejectedValue(new ApiError(422, { error: "invalid_request", path: "complement_cents_per_unit" }, "422"));
    await open();
    type("Prestador", "pr1"); type("Código", "0405050372"); type("Quantidade", "10"); type("Valor", "100,00");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await within(form()).findByText("confira o campo: complemento por unidade")).not.toBeNull();
    expect(screen.queryByText(/complement_cents/)).toBeNull();
    expect((within(form()).getByLabelText("Valor") as HTMLInputElement).value).toBe("100,00");
  });

  it("editar: só quantidade, valor e complemento; 409 relê uma vez e mantém o digitado", async () => {
    mocked(api.updateFpoLine).mockRejectedValueOnce(new ApiError(409, { error: "fpo_line_changed" }, "409")).mockResolvedValue(fpoLine({ version: 3 }));
    setup();
    const row = await screen.findByRole("row", { name: /Facoemulsificação/ });
    fireEvent.click(within(row).getByRole("button", { name: "Editar" }));
    expect(within(form()).queryByLabelText("Código")).toBeNull();
    expect((within(form()).getByLabelText("Quantidade") as HTMLInputElement).value).toBe("100");
    expect((within(form()).getByLabelText("Valor") as HTMLInputElement).value).toBe("10000,00");
    mocked(api.listFpoLines).mockResolvedValue({ items: [ fpoLine({ version: 2 }), LINES[1] ], next_before: null });
    type("Quantidade", "120");
    fireEvent.click(within(form()).getByRole("button", { name: "Revisar linha" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(REGULATION_APAC_ERRORS.fpo_line_changed)).not.toBeNull();
    expect(api.updateFpoLine).toHaveBeenCalledWith("fl1", { quantity: 120, amount_cents: 1_000_000, complement_cents_per_unit: 0, expected_version: 1 });
    await waitFor(() => expect(api.listFpoLines).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(api.listFpoLines).toHaveBeenCalledTimes(2);
    expect((within(form()).getByLabelText("Quantidade") as HTMLInputElement).value).toBe("120");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.updateFpoLine).toHaveBeenLastCalledWith("fl1", { quantity: 120, amount_cents: 1_000_000, complement_cents_per_unit: 0, expected_version: 2 }));
  });
});

describe("RegulationFpo: linhas recusadas no aplicar (Q73 d)", () => {
  it("plural de verdade: 1 linha / N linhas, com os números separados por vírgula", () => {
    expect(refusedText([ 3 ])).toBe("1 linha ficou de fora da aplicação porque o prestador deixou de valer para o teto: linha 3");
    expect(refusedText([ 3, 7, 12 ])).toBe("3 linhas ficaram de fora da aplicação porque o prestador deixou de valer para o teto: linhas 3, 7, 12");
  });
});

describe("RegulationFpo: importação conferida", () => {
  const sendable = async () => {
    mocked(api.uploadFpoImport).mockResolvedValue(fpoImport());
    mocked(api.getFpoImport).mockResolvedValue(fpoImport());
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
  };
  const send = async (file: File) => {
    pick(file);
    fireEvent.click(await screen.findByRole("button", { name: "enviar e conferir" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    return screen.findByRole("region", { name: "Importação da programação" });
  };

  it("modelo: baixa pelo nome do api", async () => {
    const file = { blob: new Blob([ FPO_IMPORT_HEADER ]), filename: "fpo-modelo.csv" };
    mocked(api.fetchFpoImportTemplate).mockResolvedValue(file);
    await sendable();
    fireEvent.click(screen.getByRole("button", { name: "Baixar o modelo" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(file, "fpo-modelo.csv"));
  });

  it("arquivo recusado antes: nenhuma chamada", async () => {
    await sendable();
    pick(new File([ "x" ], "fpo.xlsx"));
    expect(await screen.findByText(/^a planilha é um arquivo \.csv/)).not.toBeNull();
    const big = CSV(); Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
    pick(big);
    expect(await screen.findByText("o arquivo passa de 5 MB: divida a planilha por competência")).not.toBeNull();
    pick(CSV("fpo.csv", FPO_IMPORT_HEADER.replace(/;/g, ",")));
    expect(await screen.findByText(/o cabeçalho não é o da planilha padrão/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "enviar e conferir" })).toBeNull();
    expect(api.uploadFpoImport).not.toHaveBeenCalled();
  });

  it("envio com BOM: relatório aberto e nome fora do corpo", async () => {
    await sendable();
    const file = new File([ `﻿${FPO_IMPORT_HEADER}\r\n202612;2384310;procedimento;0405050372;MAC;;100;10.000,00;0,00\r\n` ], "fpo.csv");
    const report = await send(file);
    expect(api.uploadFpoImport).toHaveBeenCalledWith(file);
    expect(mocked(api.uploadFpoImport).mock.calls[0]).toHaveLength(1);
    expect(await within(report).findByText("conferida")).not.toBeNull();
    expect(within(report).getByText("Totais por prestador", { selector: "h4" })).not.toBeNull();
    const totals = within(report).getByRole("row", { name: /Ambulatório de Especialidades/ });
    expect(within(totals).getByText("R$ 15.000,00")).not.toBeNull();
    expect(within(report).getByText("programa FAEC fora da lista da SIGTAP: 1")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "enviar e conferir" })).toBeNull();
  });

  it("invalid_file e file_too_large: as frases", async () => {
    mocked(api.uploadFpoImport).mockRejectedValueOnce(new ApiError(422, { error: "invalid_file" }, "422"));
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    pick(CSV());
    fireEvent.click(await screen.findByRole("button", { name: "enviar e conferir" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(REGULATION_APAC_ERRORS.invalid_file)).not.toBeNull();
  });

  it("linha FAEC por grupo no relatório: faec_not_procedure com a frase; só com erro filtra", async () => {
    mocked(api.listFpoImportRows).mockResolvedValue({ rows: [ ...fpoImportRows(),
      { line: 5, status: "error", error_codes: [ "faec_not_procedure" ], cnes: "2384310", level: "group", code: "04", financing: "faec", quantity: 1, amount_cents: 100 } ],
    next_before: null });
    mocked(api.uploadFpoImport).mockResolvedValue(fpoImport());
    mocked(api.getFpoImport).mockResolvedValue(fpoImport());
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    const report = await send(CSV());
    const err = await within(report).findByRole("row", { name: /linha 5/ });
    expect(within(err).getByText("a linha FAEC é só por procedimento")).not.toBeNull();
    expect(within(report).getByRole("row", { name: /linha 2/ })).not.toBeNull();
    fireEvent.click(within(report).getByLabelText("só com erro"));
    expect(within(report).queryByRole("row", { name: /linha 2 / })).toBeNull();
    expect(within(report).getByRole("row", { name: /linha 5/ })).not.toBeNull();
  });

  it("onda final do api: a importação vem sem linhas; elas vêm paginadas, com 'Carregar mais' pelo cursor", async () => {
    mocked(api.listFpoImportRows).mockResolvedValueOnce({ rows: fpoImportRows().slice(0, 2), next_before: "c2" })
      .mockResolvedValueOnce({ rows: fpoImportRows().slice(2), next_before: null });
    await sendable();
    const report = await send(CSV());
    expect(await within(report).findByRole("row", { name: /linha 2/ })).not.toBeNull();
    expect(within(report).queryByRole("row", { name: /linha 4/ })).toBeNull();
    expect(api.listFpoImportRows).toHaveBeenCalledWith("fi1", null);
    fireEvent.click(within(report).getByRole("button", { name: "Carregar mais" }));
    expect(await within(report).findByRole("row", { name: /linha 4/ })).not.toBeNull();
    expect(api.listFpoImportRows).toHaveBeenLastCalledWith("fi1", "c2");
    expect(within(report).getByRole("row", { name: /linha 2/ })).not.toBeNull();
    expect(within(report).queryByRole("button", { name: "Carregar mais" })).toBeNull();
  });

  it("invalid_competence: a linha tem frase própria", async () => {
    mocked(api.listFpoImportRows).mockResolvedValue({ rows: [
      { line: 7, status: "error", error_codes: [ "invalid_competence" ], competence: "2026-12", cnes: "2384310", level: "procedure", code: "0405050372",
        financing: "mac", quantity: 1, amount_cents: 100 } ], next_before: null });
    await sendable();
    const report = await send(CSV());
    const row = await within(report).findByRole("row", { name: /linha 7/ });
    expect(within(row).getByText("competência deve ser AAAAMM (ano e mês de 01 a 12)")).not.toBeNull();
  });

  it("aplicar com linhas recusadas na aplicação: o relatório diz quais, e as linhas são relidas", async () => {
    let applied = false;
    const report2 = { ...fpoImport().report, lines_created: 1, lines_updated: 0, lines_unchanged: 0, lines_refused: 1, refused_lines: [ 3 ] };
    mocked(api.applyFpoImport).mockImplementation(() => { applied = true; return Promise.resolve(fpoImport({ status: "applied", version: 2, report: report2 })); });
    mocked(api.getFpoImport).mockImplementation(() => Promise.resolve(applied ? fpoImport({ status: "applied", version: 2, report: report2 }) : fpoImport()));
    mocked(api.uploadFpoImport).mockResolvedValue(fpoImport());
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    const report = await send(CSV());
    await within(report).findByRole("row", { name: /linha 3/ });
    mocked(api.listFpoImportRows).mockResolvedValue({ rows: fpoImportRows().map((r) => (r.line === 3
      ? { ...r, status: "error", error_codes: [ "provider_not_found" ] } : r)), next_before: null });
    fireEvent.click(await within(report).findByRole("button", { name: "Aplicar 2 linhas" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    const refused = await within(report).findByText("1 linha ficou de fora da aplicação porque o prestador deixou de valer para o teto: linha 3");
    expect(refused.getAttribute("role")).toBe("status");
    const row = within(report).getByRole("row", { name: /linha 3/ });
    expect(await within(row).findByText("CNES sem prestador da cidade (a rede própria vale pelo CNES da unidade)")).not.toBeNull();
    expect(within(report).getByText("só leitura: esta importação já foi aplicada ou descartada")).not.toBeNull();
  });

  it("aplicar: step-up, um pedido, versão na chamada", async () => {
    let applied = false;
    mocked(api.applyFpoImport).mockImplementation(() => { applied = true; return Promise.resolve(fpoImport({ status: "applied", version: 2 })); });
    mocked(api.getFpoImport).mockImplementation(() => Promise.resolve(applied ? fpoImport({ status: "applied", version: 2 }) : fpoImport()));
    mocked(api.uploadFpoImport).mockResolvedValue(fpoImport());
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    const report = await send(CSV());
    fireEvent.click(await within(report).findByRole("button", { name: "Aplicar 2 linhas" }));
    const confirm = screen.getByRole("button", { name: "Confirmar" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(api.applyFpoImport).toHaveBeenCalledTimes(1));
    expect(api.applyFpoImport).toHaveBeenCalledWith("fi1", 1);
    expect(await within(report).findByText("aplicada")).not.toBeNull();
    expect(within(report).queryByRole("button", { name: /Aplicar/ })).toBeNull();
    expect(within(report).queryByRole("button", { name: "Descartar" })).toBeNull();
    await waitFor(() => expect(mocked(api.listFpoLines).mock.calls.length).toBeGreaterThan(1));
  });

  it("409 fpo_import_changed: a frase e uma releitura; a nova versão vai na próxima chamada", async () => {
    mocked(api.applyFpoImport).mockRejectedValueOnce(new ApiError(409, { error: "fpo_import_changed" }, "409")).mockResolvedValue(fpoImport({ status: "applied", version: 4 }));
    mocked(api.uploadFpoImport).mockResolvedValue(fpoImport());
    mocked(api.getFpoImport).mockResolvedValueOnce(fpoImport()).mockResolvedValue(fpoImport({ version: 3 }));
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    const report = await send(CSV());
    fireEvent.click(await within(report).findByRole("button", { name: "Aplicar 2 linhas" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(REGULATION_APAC_ERRORS.fpo_import_changed)).not.toBeNull();
    await waitFor(() => expect(api.getFpoImport).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(api.getFpoImport).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.applyFpoImport).toHaveBeenLastCalledWith("fi1", 3));
  });

  it("descartar: confirmação e só leitura depois", async () => {
    let discarded = false;
    mocked(api.discardFpoImport).mockImplementation(() => { discarded = true; return Promise.resolve(fpoImport({ status: "discarded", version: 2 })); });
    mocked(api.uploadFpoImport).mockResolvedValue(fpoImport());
    mocked(api.getFpoImport).mockImplementation(() => Promise.resolve(discarded ? fpoImport({ status: "discarded", version: 2 }) : fpoImport()));
    setup();
    await screen.findByRole("row", { name: /Facoemulsificação/ });
    const report = await send(CSV());
    fireEvent.click(await within(report).findByRole("button", { name: "Descartar" }));
    expect(api.discardFpoImport).not.toHaveBeenCalled();
    // O api não guarda o arquivo (só as linhas conferidas): a confirmação não promete apagá-lo.
    expect(screen.queryByText(/O arquivo é apagado/)).toBeNull();
    expect(screen.getByText("Descartar esta importação? Nenhuma linha da programação muda.")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.discardFpoImport).toHaveBeenCalledWith("fi1", 1));
    expect(await within(report).findByText("descartada")).not.toBeNull();
    expect(within(report).getByText("só leitura: esta importação já foi aplicada ou descartada")).not.toBeNull();
    expect(within(report).queryByRole("button", { name: "Descartar" })).toBeNull();
    expect(within(report).queryByRole("button", { name: /Aplicar/ })).toBeNull();
  });
});
