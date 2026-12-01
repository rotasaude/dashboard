// src/modules/RegulationApacExports.test.tsx: Remessa APAC (módulo 26b, Task 10): lista, baixar e gerar com step-up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listAllUnits: vi.fn(), listApacExports: vi.fn(), createApacExport: vi.fn(), fetchApacExportFile: vi.fn() }));
vi.mock("./lab/saveFile", () => ({ saveFile: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { REGULATION_NO_ROLE } from "../lib/regulation";
import { REGULATION_APAC_ERRORS } from "../lib/regulationApacErrors";
import { RegulationApacExports } from "./RegulationApacExports";
import { saveFile } from "./lab/saveFile";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacExport, apacUser } from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const UNITS = [ { id: "u2", name: "Ambulatório de Especialidades", kind: "ambulatory", active: true },
  { id: "u3", name: "Posto Central", kind: "ubs", active: true }, { id: "u9", name: "Unidade Antiga", kind: "ubs", active: false } ];
async function choose(id = "u2") {
  const sel = await screen.findByLabelText("Unidade") as HTMLSelectElement;
  await screen.findByRole("option", { name: "Ambulatório de Especialidades" });
  fireEvent.change(sel, { target: { value: id } });
}

function setup(roles: string[] = [ "billing_clerk" ]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser(roles));
  return renderWithProviders(<RegulationApacExports today={TODAY26B} />);
}

beforeEach(() => {
  for (const fn of [ api.listAllUnits, api.listApacExports, api.createApacExport, api.fetchApacExportFile, saveFile ]) mocked(fn).mockReset();
  mocked(api.listAllUnits).mockResolvedValue(UNITS);
  mocked(api.listApacExports).mockResolvedValue([ apacExport() ]);
  mocked(api.createApacExport).mockResolvedValue(apacExport({ id: "ae2", version: 2 }));
});

describe("RegulationApacExports", () => {
  it("lista e baixar: nome do api ou por competência", async () => {
    setup();
    await choose();
    expect(await screen.findByText("3")).not.toBeNull();
    expect(screen.getByText("Dr. Caio Regulador")).not.toBeNull();
    const sha = screen.getByText("a".repeat(16));
    expect(sha.getAttribute("title")).toBe("a".repeat(64));
    expect(mocked(api.listApacExports)).toHaveBeenCalledWith({ healthUnitId: "u2", competence: "202612" });
    const file = { filename: "APAC-u2.txt" };
    mocked(api.fetchApacExportFile).mockResolvedValue(file);
    fireEvent.click(screen.getByRole("button", { name: "Baixar versão 1" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(file, "APAC-u2.txt"));
    expect(api.fetchApacExportFile).toHaveBeenCalledWith("ae1");
    mocked(api.fetchApacExportFile).mockResolvedValue({ filename: null });
    fireEvent.click(screen.getByRole("button", { name: "Baixar versão 1" }));
    await waitFor(() => expect(saveFile).toHaveBeenLastCalledWith({ filename: null }, "apac-202612-v1.txt"));
  });

  it("item 9: 409 integrity_mismatch no download: a frase de não enviar o arquivo, e nada salvo", async () => {
    mocked(api.fetchApacExportFile).mockRejectedValue(new ApiError(409, { error: "integrity_mismatch" }, "409"));
    setup();
    await choose();
    fireEvent.click(await screen.findByRole("button", { name: "Baixar versão 1" }));
    expect(await screen.findByText(
      "o arquivo desta remessa não confere com o gravado na geração: não envie este arquivo, gere outra versão e avise o suporte")).not.toBeNull();
    expect(saveFile).not.toHaveBeenCalled();
  });

  it("sem unidade escolhida: nada lido nem gerado; unidade inativa não é oferecida", async () => {
    setup();
    await screen.findByRole("option", { name: "Posto Central" });
    expect(screen.queryByRole("option", { name: "Unidade Antiga" })).toBeNull();
    expect((screen.getByLabelText("Unidade") as HTMLSelectElement).value).toBe("");
    expect(screen.getByRole("option", { name: "escolha…" })).not.toBeNull();
    expect((screen.getByRole("button", { name: "Gerar remessa" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("escolha a unidade")).not.toBeNull();
    expect(screen.queryByText("nenhuma remessa gerada para esta unidade nesta competência")).toBeNull();
    expect(api.listApacExports).not.toHaveBeenCalled();
    expect(api.createApacExport).not.toHaveBeenCalled();
  });

  it("outra unidade: lista e gera para ela", async () => {
    setup();
    await choose("u3");
    await waitFor(() => expect(api.listApacExports).toHaveBeenCalledWith({ healthUnitId: "u3", competence: "202612" }));
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    expect(screen.getByText("Gerar remessa de 12/2026 para Posto Central")).not.toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.createApacExport).toHaveBeenCalledWith("u3", "202612"));
  });

  it("competência: a corrente e as passadas, sem as seguintes", async () => {
    setup();
    await screen.findByLabelText("Competência");
    const options = Array.from((screen.getByLabelText("Competência") as HTMLSelectElement).options).map((o) => o.value);
    expect(options[0]).toBe("202612");
    expect(options).toHaveLength(13);
  });

  it("gerar: step-up, um pedido e releitura", async () => {
    setup();
    await choose();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    expect(screen.getByText(/OCI concluídas/)).not.toBeNull();
    expect(screen.getByText("Gerar remessa de 12/2026 para Ambulatório de Especialidades")).not.toBeNull();
    const confirm = await screen.findByRole("button", { name: "Confirmar" });
    const reads = mocked(api.listApacExports).mock.calls.length;
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(api.createApacExport).toHaveBeenCalledWith("u2", "202612"));
    expect(api.createApacExport).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocked(api.listApacExports).mock.calls.length).toBeGreaterThan(reads));
  });

  it.each([ [ "settings_missing" ], [ "nothing_to_export" ], [ "not_own_provider" ] ])("recusa %s: a frase", async (code) => {
    mocked(api.createApacExport).mockRejectedValue(new ApiError(409, { error: code }, "x"));
    setup();
    await choose();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(REGULATION_APAC_ERRORS[code])).not.toBeNull();
  });

  // Q46/Q47/Q74: cada item traz a referência do pedido e o principal; a linha os mostra (nunca dado da pessoa, que o item não tem).
  it("gerar com APAC fora desta remessa: o título, uma linha por item com a referência, o principal e a frase; código novo cru", async () => {
    mocked(api.createApacExport).mockResolvedValue({ ...apacExport({ id: "ae2", version: 2 }), amount_cents: 77_134, skipped: [
      { authorization_id: "0b9e6f1c-1111-4c3a-9d2e-aaaaaaaaaaaa", regulation_request_id: "rr1", request_ref: "A1B2C3D4", sigtap_code: "0301010072",
        reason: "missing_demographics" },
      { authorization_id: "0b9e6f1c-2222-4c3a-9d2e-bbbbbbbbbbbb", regulation_request_id: "rr2", request_ref: "FFEE0011", sigtap_code: null,
        reason: "motivo_novo" } ] });
    setup();
    await choose();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("Remessa gerada.")).not.toBeNull();
    const out = screen.getByRole("region", { name: "APAC fora desta remessa" });
    expect(within(out).getByText("APAC fora desta remessa")).not.toBeNull();
    const first = within(out).getByRole("row", { name: /A1B2C3D4/ });
    expect(within(first).getByText("03.01.01.007-2")).not.toBeNull();
    expect(within(first).getByText("cadastro do paciente incompleto (CEP, sexo, nascimento ou CNS): complete o cadastro e gere outra versão")).not.toBeNull();
    const second = within(out).getByRole("row", { name: /FFEE0011/ });
    expect(within(second).getByText("motivo_novo")).not.toBeNull();
    expect(within(second).getByText("—")).not.toBeNull();
    // A referência do pedido no lugar do id da autorização.
    expect(out.textContent?.includes("0b9e6f1c")).toBe(false);
    // Trocar a competência tira a lista da remessa anterior.
    fireEvent.change(screen.getByLabelText("Competência"), { target: { value: "202611" } });
    expect(screen.queryByRole("region", { name: "APAC fora desta remessa" })).toBeNull();
  });

  it("api velho: item só com authorization_id e reason mostra a autorização", async () => {
    mocked(api.createApacExport).mockResolvedValue({ ...apacExport({ id: "ae2", version: 2 }), skipped: [
      { authorization_id: "0b9e6f1c-1111-4c3a-9d2e-aaaaaaaaaaaa", reason: "missing_cid" } ] });
    setup();
    await choose();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    const out = await screen.findByRole("region", { name: "APAC fora desta remessa" });
    const row = within(out).getByRole("row", { name: /0b9e6f1c-1111/ });
    expect(within(row).getByText("laudo sem CID principal: cancele e refaça o pedido com o laudo completo")).not.toBeNull();
  });

  it("422 nothing_to_export com pendências: a frase da Q47 e a lista", async () => {
    mocked(api.createApacExport).mockRejectedValue(new ApiError(422, { error: "nothing_to_export",
      skipped: [ { authorization_id: "0b9e6f1c-3333-4c3a-9d2e-cccccccccccc", reason: "principal_not_performed" } ] }, "422"));
    setup();
    await choose();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("nenhuma APAC desta competência entrou na remessa: corrija as pendências abaixo e gere outra versão")).not.toBeNull();
    const out = screen.getByRole("region", { name: "APAC fora desta remessa" });
    expect(within(out).getByText("APAC vencida sem o procedimento principal realizado: não vai à remessa")).not.toBeNull();
    expect(screen.queryByText("Remessa gerada.")).toBeNull();
  });

  it("o faturista gera; o regulador não chega aqui", async () => {
    setup([ "care_regulator" ]);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(api.listApacExports).not.toHaveBeenCalled();
    cleanup();
    setup([ "billing_clerk" ]);
    expect(await screen.findByRole("button", { name: "Gerar remessa" })).not.toBeNull();
  });
});
