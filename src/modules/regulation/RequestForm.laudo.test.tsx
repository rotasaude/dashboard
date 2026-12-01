// src/modules/regulation/RequestForm.laudo.test.tsx
// Módulo 26b: o pedido por laudo (APAC, OCI e AIH) no mesmo formulário do 26a, atrás do `apac`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/api")>()), fetchCurrentSession: vi.fn(),
  searchRegulationTargets: vi.fn(), getApacOptions: vi.fn(), listCompatibleTargets: vi.fn() }));
import * as api from "../../lib/api";
import { ApiError, type RegulationRequestInput, type RegulationTarget } from "../../lib/api";
import { RequestForm } from "./RequestForm";
import { renderWithProviders } from "../../test/campaignFixtures";
import { ECO, regUser } from "../../test/regulationFixtures";
import { CATARATA, COLECISTO, ECO_BPA, OCI_CARDIO, apacOptions } from "../../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const JUST = "Baixa de acuidade visual progressiva há 1 ano, sem melhora com lentes.";
const SUMMARY = "Catarata senil, baixa AV.";   // 25 caracteres
const CONSULTA: RegulationTarget = { type: "procedure", code: "0301010072", name: "Consulta médica em atenção especializada", group: null, nurse_allowed: false };
const ECG: RegulationTarget = { type: "procedure", code: "0211020036", name: "Eletrocardiograma", group: null, nurse_allowed: false };
const TELE: RegulationTarget = { type: "procedure", code: "0301010307", name: "Teleconsulta médica na atenção especializada", group: null, nurse_allowed: false };
const BY_KIND: Record<string, RegulationTarget[]> = { apac: [ CATARATA ], oci: [ OCI_CARDIO ], aih: [ COLECISTO ] };

describe("RequestForm — pedido por laudo (26b)", () => {
  beforeEach(() => {
    mocked(api.fetchCurrentSession).mockResolvedValue(regUser([ "health_professional" ]));
    mocked(api.searchRegulationTargets).mockReset()
      .mockImplementation(async (_q: string, _type: string, kind?: string) => (kind && BY_KIND[kind] ? BY_KIND[kind] : [ ECO_BPA ]));
    mocked(api.getApacOptions).mockReset().mockResolvedValue(apacOptions());
    // O principal volta na lista do api de propósito: a tela o tira (Q33), como os já escolhidos.
    mocked(api.listCompatibleTargets).mockReset().mockResolvedValue([ CONSULTA, ECG, TELE, OCI_CARDIO ]);
  });
  const mount = (over: Partial<Parameters<typeof RequestForm>[0]> = {}) => {
    const onSubmit = vi.fn(async (_body: RegulationRequestInput) => undefined);
    const out = renderWithProviders(<RequestForm cbo="225142" cid10Allowed apac submitLabel="Salvar pedido" mode="create" delayMs={0}
      onSubmit={onSubmit} onCancel={vi.fn()} {...over} />);
    return { onSubmit, client: out.client };
  };
  const instrument = (label: string) => {
    fireEvent.click(screen.getByLabelText("Procedimento"));
    fireEvent.click(screen.getByLabelText(label));
  };
  const pick = async (term: string, name: RegExp) => {
    text("Especialidade ou procedimento", term);
    fireEvent.click(await screen.findByRole("button", { name }));
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Salvar pedido" }));
  const common = (cid = "h25.1") => { text("CID-10 principal", cid); text("Resumo clínico (laudo)", SUMMARY); text("Justificativa", JUST); text("Cor de risco sugerida", "yellow"); };
  const addSecondary = async (name: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar secundário" }));
    const list = await screen.findByRole("list", { name: "secundários compatíveis" });
    fireEvent.click(within(list).getByRole("button", { name }));
  };

  it("BPA e interruptor desligado: o formulário do 26a", async () => {
    const off = mount({ apac: false });
    fireEvent.click(screen.getByLabelText("Procedimento"));
    expect(screen.queryByRole("group", { name: "Instrumento" })).toBeNull();
    expect(screen.queryByLabelText("Resumo clínico (laudo)")).toBeNull();
    await pick("eco", /Ecocardiografia/);
    expect(mocked(api.searchRegulationTargets)).toHaveBeenLastCalledWith("eco", "procedure");
    text("CID-10", "I209"); text("Justificativa", JUST); text("Cor de risco sugerida", "green");
    save();
    await waitFor(() => expect(off.onSubmit.mock.calls[0][0]).toEqual({ type: "procedure", target_code: ECO.code, cid10: "I209", justification: JUST,
      suggested_color: "green" }));
    cleanup();

    const on = mount();
    instrument("BPA (procedimento)");
    expect(screen.getByRole("group", { name: "Instrumento" })).not.toBeNull();
    await pick("eco", /Ecocardiografia/);
    expect(screen.queryByLabelText("Resumo clínico (laudo)")).toBeNull();
    expect(screen.queryByText(/^Pedido por laudo/)).toBeNull();
    text("CID-10", "I209"); text("Justificativa", JUST); text("Cor de risco sugerida", "green");
    save();
    await waitFor(() => expect(on.onSubmit.mock.calls[0][0]).toEqual({ type: "procedure", target_code: ECO.code, cid10: "I209", justification: JUST,
      suggested_color: "green" }));
  });

  it("APAC: instrumento, busca com kind e laudo no corpo", async () => {
    const { onSubmit } = mount();
    instrument("APAC (laudo)");
    expect(screen.getByText("Pedido por laudo: o regulador autoriza com o número de APAC ou AIH e reserva o valor no teto do prestador.")).not.toBeNull();
    await pick("faco", /Facoemulsificação/);
    expect(mocked(api.searchRegulationTargets)).toHaveBeenLastCalledWith("faco", "procedure", "apac");
    expect(screen.queryByLabelText("CID-10")).toBeNull();
    common();
    expect(screen.getByText("25 de 4000")).not.toBeNull();
    save();
    await waitFor(() => expect(onSubmit.mock.calls[0][0]).toEqual({
      type: "procedure", target_code: "0405050372", cid10: "H251", justification: JUST, suggested_color: "yellow", authorization_kind: "apac",
      laudo: { clinical_summary: SUMMARY }, procedures: [ { sigtap_code: "0405050372", role: "principal", quantity: 1 } ]
    }));
  });

  it("resumo curto ou CID-10 vazio recusados antes, com foco no campo", async () => {
    const doctor = mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    common();
    text("Resumo clínico (laudo)", "x".repeat(19));
    save();
    expect(await screen.findByText("o resumo clínico do laudo tem de 20 a 4000 caracteres")).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Resumo clínico (laudo)"));
    expect(doctor.onSubmit).not.toHaveBeenCalled();
    cleanup();

    const empty = mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    text("Resumo clínico (laudo)", SUMMARY); text("Justificativa", JUST); text("Cor de risco sugerida", "blue");
    save();
    expect(await screen.findByText("o pedido por laudo exige o CID-10 principal")).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("CID-10 principal"));
    expect(empty.onSubmit).not.toHaveBeenCalled();
  });

  it("Q34: só quem registra CID na consulta pede por laudo; os outros ficam no BPA do 26a", async () => {
    mocked(api.searchRegulationTargets).mockResolvedValue([ ECO ]);
    const nurse = mount({ cbo: "223505", cid10Allowed: false });
    fireEvent.click(screen.getByLabelText("Procedimento"));
    expect(screen.queryByRole("group", { name: "Instrumento" })).toBeNull();
    expect(screen.queryByLabelText("APAC (laudo)")).toBeNull();
    await pick("eco", /Ecocardiografia/);
    expect(mocked(api.searchRegulationTargets)).toHaveBeenLastCalledWith("eco", "procedure");
    text("CIAP-2", "k86"); text("Justificativa", JUST); text("Cor de risco sugerida", "blue");
    save();
    await waitFor(() => expect(nurse.onSubmit.mock.calls[0][0]).toEqual({ type: "procedure", target_code: ECO.code, ciap2: "K86", justification: JUST,
      suggested_color: "blue" }));
  });

  it("Q34: a recusa cid10_not_allowed_for_cbo (laudo.cid10) fica abaixo do CID-10 principal", async () => {
    const { onSubmit } = mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    common();
    onSubmit.mockRejectedValueOnce(new ApiError(422, { error: "cid10_not_allowed_for_cbo", path: "laudo.cid10" }, "x"));
    save();
    const phrase = await screen.findByText("o pedido por laudo exige o CID-10, e sua ocupação não registra CID-10 na consulta");
    expect(screen.getByLabelText("CID-10 principal").compareDocumentPosition(phrase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("OCI: secundários conferidos antes e recusa do api na linha certa", async () => {
    const { onSubmit } = mount();
    instrument("OCI (cuidado integrado)");
    await pick("oci", /OCI avaliação/);
    common("I209");
    expect(screen.getByText("Secundários previstos")).not.toBeNull();
    expect(screen.getByText("Pelo menos 2 secundários, um deles consulta ou teleconsulta. O regulador marca cada um como realizado.")).not.toBeNull();
    await addSecondary(/Consulta médica/);
    expect(mocked(api.listCompatibleTargets)).toHaveBeenCalledWith("0901010014", null, 50);
    save();
    expect(await screen.findByText("a OCI precisa de pelo menos 2 procedimentos secundários")).not.toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();

    await addSecondary(/Eletrocardiograma/);
    // Q33: o principal e os já escolhidos não voltam na lista; lista que não veio cheia, sem busca.
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar secundário" }));
    const offered = await screen.findByRole("list", { name: "secundários compatíveis" });
    expect(within(offered).getAllByRole("button").map((b) => b.textContent)).toEqual([ "03.01.01.030-7 Teleconsulta médica na atenção especializada" ]);
    expect(screen.queryByLabelText("Buscar secundário")).toBeNull();
    expect(mocked(api.listCompatibleTargets)).toHaveBeenLastCalledWith("0901010014", null, 50);
    fireEvent.click(within(offered).getByRole("button"));

    fireEvent.click(within(screen.getByRole("listitem", { name: "secundário 3" })).getByRole("button", { name: "Retirar" }));
    text("Quantidade do secundário 2", "2,5");
    save();
    expect(within(await screen.findByRole("listitem", { name: "secundário 2" })).getByText("quantidade inteira de 1 a 999")).not.toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();

    text("Quantidade do secundário 2", "1");
    onSubmit.mockRejectedValueOnce(new ApiError(422, { error: "oci_needs_consultation", path: "procedures" }, "x"));
    save();
    const top = await screen.findByText("um dos secundários da OCI precisa ser consulta ou teleconsulta");
    // Acima dos secundários.
    expect(top.compareDocumentPosition(screen.getByText("Secundários previstos")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(onSubmit.mock.calls[0][0].procedures).toEqual([
      { sigtap_code: "0901010014", role: "principal", quantity: 1 },
      { sigtap_code: "0301010072", role: "secondary", quantity: 1 }, { sigtap_code: "0211020036", role: "secondary", quantity: 1 }
    ]);

    onSubmit.mockRejectedValueOnce(new ApiError(422, { error: "incompatible_secondary", path: "procedures[2]" }, "x"));
    save();
    const second = await screen.findByRole("listitem", { name: "secundário 2" });
    expect(await within(second).findByText("este secundário não é compatível com o principal na SIGTAP: troque ou retire")).not.toBeNull();
    expect(screen.queryByText("um dos secundários da OCI precisa ser consulta ou teleconsulta")).toBeNull();
    expect((screen.getByLabelText("Resumo clínico (laudo)") as HTMLTextAreaElement).value).toBe(SUMMARY);
    expect((screen.getByLabelText("Justificativa") as HTMLTextAreaElement).value).toBe(JUST);
    expect(screen.getAllByRole("listitem", { name: /^secundário / })).toHaveLength(2);
  });

  it("recusa do api num campo do laudo fica abaixo do campo", async () => {
    const { onSubmit } = mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    common();
    onSubmit.mockRejectedValueOnce(new ApiError(422, { error: "invalid_request", path: "laudo.clinical_summary" }, "x"));
    save();
    expect(await screen.findByText("confira o campo: resumo clínico")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AIH: caráter e clínica obrigatórios", async () => {
    const { onSubmit } = mount();
    instrument("AIH (internação eletiva)");
    await pick("colecist", /Colecistectomia/);
    common("K802");
    save();
    expect(await screen.findByText("escolha o caráter da internação")).not.toBeNull();
    expect(screen.getByText("escolha a clínica da lista")).not.toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
    text("Caráter da internação", "elective");
    expect(await screen.findByRole("option", { name: "Cirúrgico" })).not.toBeNull();
    text("Clínica", "01");
    // Q32: AIH aceita secundários (sem a regra e a frase da OCI).
    expect(screen.queryByText(/^Pelo menos 2 secundários/)).toBeNull();
    await addSecondary(/Eletrocardiograma/);
    save();
    await waitFor(() => expect(onSubmit.mock.calls[0][0]).toMatchObject({ authorization_kind: "aih",
      laudo: { clinical_summary: SUMMARY, character: "elective", clinic: "01" },
      procedures: [ { sigtap_code: COLECISTO.code, role: "principal", quantity: 1 }, { sigtap_code: ECG.code, role: "secondary", quantity: 1 } ] }));
    expect(mocked(api.listCompatibleTargets)).toHaveBeenCalledWith(COLECISTO.code, null, 50);
  });

  it("Q33: a lista cheia (50) mostra a busca, que relê com q", async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ ...CONSULTA, code: `03010100${String(10 + i)}`, name: `Procedimento ${i + 1}` }));
    mocked(api.listCompatibleTargets).mockImplementation(async (_p: string, q?: string | null) => (q ? [ ECG ] : fifty));
    mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar secundário" }));
    expect(within(await screen.findByRole("list", { name: "secundários compatíveis" })).getAllByRole("button")).toHaveLength(50);
    text("Buscar secundário", "eletro");
    await waitFor(() => expect(mocked(api.listCompatibleTargets)).toHaveBeenLastCalledWith("0405050372", "eletro", 50));
    const list = await screen.findByRole("list", { name: "secundários compatíveis" });
    await waitFor(() => expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual([ "02.11.02.003-6 Eletrocardiograma" ]));
    fireEvent.click(within(list).getByRole("button"));
    expect(within(screen.getByRole("listitem", { name: "secundário 1" })).getByText("Eletrocardiograma")).not.toBeNull();
  });

  it("trocar o instrumento limpa o alvo, o laudo, os secundários e a quantidade do principal", async () => {
    mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    text("Resumo clínico (laudo)", SUMMARY);
    text("Quantidade do principal", "3");
    await addSecondary(/Eletrocardiograma/);
    expect(screen.getAllByRole("listitem", { name: /^secundário / })).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("OCI (cuidado integrado)"));
    expect(screen.queryByText(/Facoemulsificação/)).toBeNull();
    expect(screen.getByLabelText("Especialidade ou procedimento")).not.toBeNull();
    expect((screen.getByLabelText("Resumo clínico (laudo)") as HTMLTextAreaElement).value).toBe("");
    await pick("oci", /OCI avaliação/);
    expect((screen.getByLabelText("Quantidade do principal") as HTMLInputElement).value).toBe("1");
    expect(screen.queryAllByRole("listitem", { name: /^secundário / })).toHaveLength(0);
  });

  it("o laudo nunca vai a chave de cache", async () => {
    const { onSubmit, client } = mount();
    instrument("APAC (laudo)");
    await pick("faco", /Facoemulsificação/);
    common();
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const keys = client.getQueryCache().getAll().map((q) => JSON.stringify(q.queryKey));
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(k).not.toContain(SUMMARY);
      expect(k).not.toContain("H251");
      expect(k).not.toContain("h25.1");
    }
  });
});
