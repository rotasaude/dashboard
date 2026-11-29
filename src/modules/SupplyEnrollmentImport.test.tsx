// src/modules/SupplyEnrollmentImport.test.tsx — "Importar pacientes dos programas" (módulo 27, Task 12; contrato §3; D14, Q12, Q28–Q32;
// pré-voo B4, A7, A8, A14, A15). Sem lista: a tela abre a importação que acabou de enviar. Nenhum CPF, CNS ou CID na tela; o arquivo e o
// código do step-up nunca ficam no cache de mutações.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (orig) => ({ ...(await orig<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(), stepUpMfa: vi.fn(),
  uploadSupplyEnrollmentImport: vi.fn(), getSupplyEnrollmentImport: vi.fn(), applySupplyEnrollmentImport: vi.fn(),
  discardSupplyEnrollmentImport: vi.fn(), fetchSupplyEnrollmentImportTemplate: vi.fn() }));
vi.mock("./lab/saveFile", () => ({ saveFile: vi.fn() }));
import * as api from "../lib/api";
import { ApiError, type SupplyEnrollmentImportDetail, type SupplyImportReport } from "../lib/api";
import { PHARMACY_NO_ROLE } from "../lib/pharmacy";
import { SUPPLIES_ERRORS } from "../lib/suppliesErrors";
import { SUPPLY_IMPORT_KEY } from "../lib/supplies";
import { ROW_ERRORS, SUPPLY_IMPORT_HEADER } from "../lib/supplyImport";
import { renderWithProviders } from "../test/campaignFixtures";
import { importRows, supplyImport, supplyUser } from "../test/suppliesFixtures";
import { saveFile } from "./lab/saveFile";
import { SupplyEnrollmentImport } from "./SupplyEnrollmentImport";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const has = (t: string) => (content: string) => content.includes(t);
const ROW = "diabetes;12345678909;;E11;nph;2;3;;2027-05-01;2384299";
const CPF = "12345678909";
const CNS = "700000000000005";
const OLD = new Date(Date.now() - 3_600_000).toISOString();
const INTERRUPTED_APPLY = "As linhas válidas que faltam viram inscrições ativas, com a cota das regras da cidade. As linhas com erro ficam de fora.";

type Deferred<T> = { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void; let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

let current = supplyImport();
const detail = (o: Partial<SupplyEnrollmentImportDetail> = {}): SupplyEnrollmentImportDetail =>
  ({ ...current, rows: importRows(3), next_before: null, ...o });
const report = (o: Partial<SupplyImportReport>): SupplyImportReport => ({ ...supplyImport().report, ...o });

function setup(o: { roles?: string[]; user?: Partial<ReturnType<typeof supplyUser>> } = {}) {
  mocked(api.fetchCurrentSession).mockResolvedValue({ ...supplyUser(o.roles ?? [ "municipal_admin" ]), ...(o.user ?? {}) });
  return renderWithProviders(<SupplyEnrollmentImport />);
}
const input = () => screen.findByLabelText("Planilha dos pacientes dos programas");
const pick = async (file: File) => fireEvent.change(await input(), { target: { files: [ file ] } });
const csv = (name = "pacientes.csv") => new File([ `﻿${SUPPLY_IMPORT_HEADER}\r\n${ROW}\r\n` ], name, { type: "text/csv" });
async function upload(name?: string) {
  await pick(csv(name));
  fireEvent.click(await screen.findByRole("button", { name: "enviar e conferir" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
  return screen.findByRole("region", { name: "Importação" });
}

describe("SupplyEnrollmentImport", () => {
  beforeEach(() => {
    current = supplyImport();
    for (const fn of [ api.fetchCurrentSession, api.stepUpMfa, api.uploadSupplyEnrollmentImport, api.getSupplyEnrollmentImport,
      api.applySupplyEnrollmentImport, api.discardSupplyEnrollmentImport, api.fetchSupplyEnrollmentImportTemplate, saveFile ]) mocked(fn).mockReset();
    window.localStorage.clear(); window.sessionStorage.clear();
    mocked(api.stepUpMfa).mockResolvedValue(undefined);
    mocked(api.uploadSupplyEnrollmentImport).mockImplementation(() => Promise.resolve(detail()));
    mocked(api.getSupplyEnrollmentImport).mockImplementation(() => Promise.resolve(detail()));
  });

  it("as notas (o que a importação faz, os valores aceitos e a expiração) e o modelo pelo nome do api", async () => {
    mocked(api.fetchSupplyEnrollmentImportTemplate).mockResolvedValue({ blob: new Blob([ SUPPLY_IMPORT_HEADER ]), filename: null });
    setup();
    expect(await screen.findByText(has("Cada linha vira uma inscrição ativa depois de conferida e aplicada."))).not.toBeNull();
    expect(screen.getByText(has("Valores aceitos: programa diabetes ou estomia;"))).not.toBeNull();
    expect(screen.getByText("A importação conferida e não aplicada é descartada em 7 dias, e o arquivo é apagado.")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Baixar o modelo" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.objectContaining({ filename: null }), "pacientes-programas.csv"));
    expect(api.getSupplyEnrollmentImport).not.toHaveBeenCalled();
  });

  it("só o administrador: o farmacêutico vê PHARMACY_NO_ROLE", async () => {
    setup({ roles: [ "pharmacist" ] });
    expect(await screen.findByText(PHARMACY_NO_ROLE)).not.toBeNull();
    expect(screen.queryByLabelText("Planilha dos pacientes dos programas")).toBeNull();
  });

  it("arquivo recusado antes: nenhuma chamada", async () => {
    setup();
    await pick(new File([ SUPPLY_IMPORT_HEADER ], "pacientes.xlsx"));
    expect(await screen.findByText("a planilha é um arquivo .csv separado por ponto e vírgula: salve como CSV UTF-8")).not.toBeNull();
    const big = new File([ SUPPLY_IMPORT_HEADER ], "pacientes.csv");
    Object.defineProperty(big, "size", { value: 2 * 1024 * 1024 + 1 });
    await pick(big);
    expect(await screen.findByText("o arquivo passa de 2 MB ou de 5.000 linhas: divida a planilha")).not.toBeNull();
    await pick(new File([ `${SUPPLY_IMPORT_HEADER.replace(/;/g, ",")}\r\n${ROW}` ], "pacientes.csv"));
    expect(await screen.findByText("o cabeçalho não é o da planilha padrão: baixe o modelo e copie as colunas na mesma ordem")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "enviar e conferir" })).toBeNull();
    expect(api.uploadSupplyEnrollmentImport).not.toHaveBeenCalled();
  });

  it("envio com BOM: relatório aberto e nome fora do corpo; o arquivo sai do estado e do cache de mutações", async () => {
    const { client } = setup();
    const file = csv("pacientes-ubs-centro.csv");
    await pick(file);
    fireEvent.click(await screen.findByRole("button", { name: "enviar e conferir" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.uploadSupplyEnrollmentImport).toHaveBeenCalledTimes(1));
    expect(mocked(api.uploadSupplyEnrollmentImport).mock.calls[0]).toEqual([ file ]);
    const rep = await screen.findByRole("region", { name: "Importação" });
    expect(await within(rep).findByText(`${ROW_ERRORS.person_not_found} (coluna cpf): 1`)).not.toBeNull();
    expect(within(rep).getByText(`${ROW_ERRORS.invalid_cid10} (coluna cid10): 1`)).not.toBeNull();
    expect(within(rep).getByText("8 de 10")).not.toBeNull();
    expect(within(rep).getByText("conferida")).not.toBeNull();
    expect(within(rep).getByText("Helena Prado")).not.toBeNull();
    expect(screen.queryByText(has("pacientes-ubs-centro"))).toBeNull();
    expect(api.getSupplyEnrollmentImport).toHaveBeenCalledWith("si1", { limit: 100 });
    // O arquivo saiu do estado: sem o botão de envio, e o campo vazio.
    expect(screen.queryByRole("button", { name: "enviar e conferir" })).toBeNull();
    expect((await input() as HTMLInputElement).files?.length ?? 0).toBe(0);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain("pacientes");
  });

  it("duplo clique no enviar: um pedido só", async () => {
    const sent = deferred<SupplyEnrollmentImportDetail>();
    mocked(api.uploadSupplyEnrollmentImport).mockReturnValue(sent.promise);
    setup();
    await pick(csv());
    fireEvent.click(await screen.findByRole("button", { name: "enviar e conferir" }));
    const confirm = screen.getByRole("button", { name: "Confirmar" });
    act(() => { confirm.click(); confirm.click(); });
    fireEvent.click(confirm);
    expect(api.uploadSupplyEnrollmentImport).toHaveBeenCalledTimes(1);
    await act(async () => { sent.resolve(detail()); });
    expect(await screen.findByRole("region", { name: "Importação" })).not.toBeNull();
    expect(api.uploadSupplyEnrollmentImport).toHaveBeenCalledTimes(1);
  });

  it("recusa do envio: a frase do api, sem relatório", async () => {
    mocked(api.uploadSupplyEnrollmentImport).mockRejectedValue(new ApiError(413, { error: "file_too_large", path: "file_base64" }, "413"));
    setup();
    await pick(csv());
    fireEvent.click(await screen.findByRole("button", { name: "enviar e conferir" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(SUPPLIES_ERRORS.file_too_large)).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Importação" })).toBeNull();
  });

  it("linhas em páginas: before na segunda leitura; só com erro pelo filtro do api; a coluna ao lado da frase", async () => {
    mocked(api.getSupplyEnrollmentImport)
      .mockResolvedValueOnce(detail({ rows: importRows(100), next_before: "c100" }))
      .mockResolvedValueOnce(detail({ rows: importRows(2).map((r, i) => ({ ...r, line: 500 + i })), next_before: null }))
      .mockResolvedValue(detail({ rows: importRows(1, { status: "error", error_codes: [ "identifier_conflict", "codigo_novo" ], line: 7 }) }));
    setup();
    const rep = await upload();
    const rows = await within(rep).findByRole("table", { name: "Linhas da planilha" });
    expect(within(rows).getAllByRole("row")).toHaveLength(101);
    fireEvent.click(within(rep).getByRole("button", { name: "carregar mais" }));
    await waitFor(() => expect(mocked(api.getSupplyEnrollmentImport)).toHaveBeenLastCalledWith("si1", { before: "c100", limit: 100 }));
    await waitFor(() => expect(within(rows).getAllByRole("row")).toHaveLength(103));
    expect(within(rep).queryByRole("button", { name: "carregar mais" })).toBeNull();
    fireEvent.click(within(rep).getByLabelText("só com erro"));
    await waitFor(() => expect(mocked(api.getSupplyEnrollmentImport)).toHaveBeenLastCalledWith("si1", { status: "error", limit: 100 }));
    const errors = await within(rep).findByRole("table", { name: "Linhas da planilha" });
    expect(await within(errors).findByText(`${ROW_ERRORS.identifier_conflict} (coluna cns)`)).not.toBeNull();
    expect(within(errors).getByText("codigo_novo")).not.toBeNull();
    expect(within(errors).getByText("com erro")).not.toBeNull();
  });

  it("aplicar: step-up, um pedido, versão na chamada; 401 mfa_required volta ao step-up; o código não fica no cache", async () => {
    const first = deferred<SupplyEnrollmentImportDetail>();
    mocked(api.applySupplyEnrollmentImport)
      .mockReturnValueOnce(first.promise)
      .mockImplementationOnce(() => {
        current = supplyImport({ status: "applied", version: 2, rows_valid: 8, applied_at: "2026-11-26T10:05:00-03:00",
          report: report({ rows_valid: 0, rows_applied: 8 }) });
        return Promise.resolve(detail());
      });
    const { client } = setup();
    const rep = await upload();
    fireEvent.click(await within(rep).findByRole("button", { name: "Aplicar 8 linhas" }));
    const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    confirm(); confirm();
    expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(1);
    expect(api.applySupplyEnrollmentImport).toHaveBeenCalledWith("si1", 1);
    await act(async () => { first.reject(new ApiError(401, { error: "mfa_required" }, "401")); });
    fireEvent.change(await screen.findByLabelText("Código do autenticador"), { target: { value: "123456" } });
    const reads = mocked(api.getSupplyEnrollmentImport).mock.calls.length;
    confirm();
    await waitFor(() => expect(api.stepUpMfa).toHaveBeenCalledWith("123456"));
    await waitFor(() => expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(2));
    expect(mocked(api.applySupplyEnrollmentImport).mock.calls[1]).toEqual([ "si1", 1 ]);
    expect(await screen.findByText(
      "Pacientes importados: 8 inscrições ativas. A cota de cada uma sai das regras da cidade; o paciente que faltava foi criado agora."
    )).not.toBeNull();
    await waitFor(() => expect(mocked(api.getSupplyEnrollmentImport).mock.calls.length).toBeGreaterThan(reads));
    expect(await within(rep).findByText("aplicada")).not.toBeNull();
    // O relatório refeito no `finish` tem rows_valid 0; os totais usam o rows_valid do resumo (= as aplicadas).
    expect(within(rep).getByText("8 de 10")).not.toBeNull();
    expect(within(rep).queryByText("0 de 10")).toBeNull();
    expect(within(rep).queryByRole("button", { name: /^Aplicar/ })).toBeNull();
    expect(within(rep).queryByRole("button", { name: "Descartar" })).toBeNull();
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain("123456");
  });

  it("aplicar: dois envios no mesmo instante mandam um pedido só (guarda da chamada em curso)", async () => {
    const pending = deferred<SupplyEnrollmentImportDetail>();
    mocked(api.applySupplyEnrollmentImport).mockReturnValue(pending.promise);
    setup();
    const rep = await upload();
    fireEvent.click(await within(rep).findByRole("button", { name: "Aplicar 8 linhas" }));
    const form = screen.getByRole("button", { name: "Confirmar aplicação" }).closest("form") as HTMLFormElement;
    // Os dois na mesma tarefa: o `busy` do SensitiveAction ainda não chegou à tela.
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    await waitFor(() => expect(api.applySupplyEnrollmentImport).toHaveBeenCalled());
    expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(1);
    current = supplyImport({ status: "applied", version: 2, report: report({ rows_valid: 0, rows_applied: 8 }) });
    await act(async () => { pending.resolve(detail()); });
    expect(await screen.findByText(has("Pacientes importados: 8 inscrições ativas."))).not.toBeNull();
    expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(1);
  });

  it("409 supply_enrollment_import_changed: a frase e uma releitura, sem reenvio", async () => {
    mocked(api.applySupplyEnrollmentImport).mockRejectedValue(new ApiError(409, { error: "supply_enrollment_import_changed" }, "409"));
    setup({ user: { mfa_verified_at: OLD } });
    const rep = await upload();
    fireEvent.click(await within(rep).findByRole("button", { name: "Aplicar 8 linhas" }));
    fireEvent.change(await screen.findByLabelText("Código do autenticador"), { target: { value: "123456" } });
    const reads = mocked(api.getSupplyEnrollmentImport).mock.calls.length;
    current = supplyImport({ status: "discarded", version: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    expect(await within(rep).findByText(SUPPLIES_ERRORS.supply_enrollment_import_changed)).not.toBeNull();
    await waitFor(() => expect(mocked(api.getSupplyEnrollmentImport).mock.calls.length).toBe(reads + 1));
    expect(await within(rep).findByText("descartada")).not.toBeNull();
    expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("Código do autenticador")).toBeNull();
  });

  it("aplicação interrompida (conferida com linha aplicada): a frase, Aplicar de novo e Descartar; o descarte diz que as inscrições ficam", async () => {
    current = supplyImport({ report: report({ rows_applied: 3 }) });
    mocked(api.discardSupplyEnrollmentImport).mockImplementation(() => {
      current = supplyImport({ status: "discarded", version: 2, report: report({ rows_applied: 3 }) });
      return Promise.resolve(detail());
    });
    setup();
    const rep = await upload();
    expect(await within(rep).findByText("a aplicação parou no meio: aplique de novo para seguir ou descarte as linhas que faltam")).not.toBeNull();
    expect(within(rep).getByRole("button", { name: "Aplicar" })).not.toBeNull();
    expect(within(rep).queryByRole("button", { name: /^Aplicar \d/ })).toBeNull();
    expect(within(rep).queryByText(has("nenhuma linha válida"))).toBeNull();
    fireEvent.click(within(rep).getByRole("button", { name: "Aplicar" }));
    expect(screen.getByText(INTERRUPTED_APPLY)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(within(rep).getByRole("button", { name: "Descartar" }));
    fireEvent.click(within(rep).getByRole("button", { name: "Confirmar" }));
    expect(await within(rep).findByText("Importação descartada: as inscrições já aplicadas ficam; o arquivo foi apagado.")).not.toBeNull();
    expect(api.discardSupplyEnrollmentImport).toHaveBeenCalledWith("si1", 1);
  });

  it("interrompida com todas as válidas já aplicadas (rows_applied == rows_valid): 'Aplicar' fica e a aplicação sai", async () => {
    current = supplyImport({ report: report({ rows_valid: 8, rows_applied: 8 }) });
    mocked(api.applySupplyEnrollmentImport).mockImplementation(() => {
      current = supplyImport({ status: "applied", version: 2, rows_valid: 8, report: report({ rows_valid: 0, rows_applied: 8 }) });
      return Promise.resolve(detail());
    });
    setup();
    const rep = await upload();
    expect(await within(rep).findByText(has("a aplicação parou no meio"))).not.toBeNull();
    expect(within(rep).queryByText(has("nenhuma linha válida"))).toBeNull();
    fireEvent.click(within(rep).getByRole("button", { name: "Aplicar" }));
    expect(screen.getByText(INTERRUPTED_APPLY)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    await waitFor(() => expect(api.applySupplyEnrollmentImport).toHaveBeenCalledWith("si1", 1));
    expect(await screen.findByText(has("Pacientes importados: 8 inscrições ativas."))).not.toBeNull();
  });

  it("uma linha válida: o step-up diz '1 linha vira inscrição ativa'", async () => {
    current = supplyImport({ rows_valid: 1, report: report({ rows_valid: 1 }) });
    setup();
    const rep = await upload();
    fireEvent.click(await within(rep).findByRole("button", { name: "Aplicar 1 linha" }));
    expect(screen.getByText("1 linha vira inscrição ativa, com a cota das regras da cidade. As linhas com erro ficam de fora.")).not.toBeNull();
  });

  it.each([
    [ "409 supply_enrollment_import_changed", new ApiError(409, { error: "supply_enrollment_import_changed" }, "409") ],
    [ "500", new ApiError(500, { error: "boom" }, "500") ]
  ])("%s: a releitura vale para os dois filtros (o outro não guarda a versão velha)", async (_name, err) => {
    mocked(api.applySupplyEnrollmentImport).mockRejectedValue(err);
    const { client } = setup();
    const rep = await upload();
    const errorsKey = [ SUPPLY_IMPORT_KEY, "si1", "error" ];
    fireEvent.click(await within(rep).findByLabelText("só com erro"));
    await waitFor(() => expect(mocked(api.getSupplyEnrollmentImport)).toHaveBeenLastCalledWith("si1", { status: "error", limit: 100 }));
    await waitFor(() => expect(client.getQueryState(errorsKey)?.status).toBe("success"));
    fireEvent.click(within(rep).getByLabelText("só com erro"));
    fireEvent.click(await within(rep).findByRole("button", { name: "Aplicar 8 linhas" }));
    expect(client.getQueryState(errorsKey)?.isInvalidated).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    await waitFor(() => expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(client.getQueryState(errorsKey)?.isInvalidated).toBe(true));
    expect(api.applySupplyEnrollmentImport).toHaveBeenCalledTimes(1);
  });

  it("descartar: só leitura depois", async () => {
    mocked(api.discardSupplyEnrollmentImport).mockImplementation(() => {
      current = supplyImport({ status: "discarded", version: 2 });
      return Promise.resolve(detail());
    });
    setup();
    const rep = await upload();
    fireEvent.click(await within(rep).findByRole("button", { name: "Descartar" }));
    fireEvent.click(within(rep).getByRole("button", { name: "Confirmar" }));
    expect(await within(rep).findByText("Importação descartada; o arquivo foi apagado.")).not.toBeNull();
    expect(api.discardSupplyEnrollmentImport).toHaveBeenCalledWith("si1", 1);
    expect(await within(rep).findByText("descartada")).not.toBeNull();
    expect(within(rep).queryByRole("button", { name: /^Aplicar/ })).toBeNull();
    expect(within(rep).queryByRole("button", { name: "Descartar" })).toBeNull();
    expect(within(rep).getByText("só leitura: esta importação não tem mais atos")).not.toBeNull();
  });

  it("relatório sem CPF nem CNS: a linha com chaves a mais do que o api manda não as mostra (A14)", async () => {
    const leaky = importRows(2, { status: "error", error_codes: [ "person_not_found" ] })
      .map((r) => ({ ...r, cpf: CPF, cns: CNS, cid10: "E11", programa: "diabetes" }));
    mocked(api.getSupplyEnrollmentImport).mockResolvedValue(detail({ rows: leaky }));
    setup();
    const rep = await upload();
    const table = await within(rep).findByRole("table", { name: "Linhas da planilha" });
    expect(within(table).getAllByText(`${ROW_ERRORS.person_not_found} (coluna cpf)`)).toHaveLength(2);
    const text = rep.textContent ?? "";
    expect(text).not.toContain(CPF);
    expect(text).not.toContain(CNS);
    expect(text).not.toContain("E11");
    expect(table.textContent ?? "").not.toMatch(/\d{11}|\d{15}/);
  });
});
