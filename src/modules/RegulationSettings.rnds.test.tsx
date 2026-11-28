import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  getRiskDeadlines: vi.fn(), updateRiskDeadlines: vi.fn(), listNurseItems: vi.fn(), addNurseItem: vi.fn(), removeNurseItem: vi.fn(),
  searchRegulationTargets: vi.fn(), getRegulationRndsSettings: vi.fn(), updateRegulationRndsSettings: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { RegulationSettings } from "./RegulationSettings";
import { renderWithProviders } from "../test/campaignFixtures";
import { AuthProvider } from "../lib/auth";
import { CARDIO, ENDO, deadlines, regUser } from "../test/regulationFixtures";
import { rndsSettings, rndsUser } from "../test/regulationRndsFixtures";
import { DEFAULT_SIGTAP_TEXT, RNDS_SETTINGS_KEY, SEND_EXTERNAL_LABEL, SEND_EXTERNAL_WARNING } from "../lib/regulationRnds";
import { REGULATION_RNDS_ERRORS } from "../lib/regulationRndsErrors";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const SAVE = "Salvar envio à RNDS";
const SIGTAP_LABEL = /Código SIGTAP/;
const rowOf = (cbo: string) => screen.getByText(cbo).closest("[role=row]") as HTMLElement;
const sigtapIn = (cbo: string) => within(rowOf(cbo)).getByLabelText(SIGTAP_LABEL) as HTMLInputElement;
const setSigtap = (cbo: string, value: string) => fireEvent.change(sigtapIn(cbo), { target: { value } });
const confirm = async () => fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: SAVE }));

async function addEndodontia() {
  fireEvent.click(screen.getByRole("button", { name: "Acrescentar especialidade" }));
  fireEvent.change(screen.getByLabelText("Buscar especialidade"), { target: { value: "endo" } });
  fireEvent.click(await screen.findByRole("button", { name: /223212 — Endodontia/ }));
}

describe("RegulationSettings — Envio à RNDS", () => {
  beforeEach(() => {
    for (const fn of [ api.updateRiskDeadlines, api.addNurseItem, api.removeNurseItem, api.getRiskDeadlines, api.listNurseItems,
      api.searchRegulationTargets, api.getRegulationRndsSettings, api.updateRegulationRndsSettings ]) mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(regUser([ "municipal_admin" ]));
    mocked(api.getRiskDeadlines).mockResolvedValue(deadlines());
    mocked(api.listNurseItems).mockResolvedValue([]);
    mocked(api.searchRegulationTargets).mockImplementation(async (_q: string, type: string) => (type === "procedure" ? [] : [ CARDIO, ENDO ]));
    mocked(api.getRegulationRndsSettings).mockResolvedValue(rndsSettings());
    mocked(api.updateRegulationRndsSettings).mockImplementation(async () => rndsSettings());
  });

  it("abre com os quatro caracteres, a linha 225120 com o SIGTAP formatado, a nota de topo e o aviso dos externos", async () => {
    renderWithProviders(<RegulationSettings />);
    expect(await screen.findByRole("heading", { name: "Envio à RNDS" })).not.toBeNull();
    await screen.findByText("225120");
    for (const [ label, value ] of [ [ "Vermelho", "urgent" ], [ "Amarelo", "routine" ], [ "Verde", "routine" ], [ "Azul", "routine" ] ]) {
      const select = screen.getByLabelText(label) as HTMLSelectElement;
      expect(select.value).toBe(value);
      expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([ "urgência", "eletivo" ]);
    }
    expect(sigtapIn("225120").value).toBe("03.01.01.007-2");
    expect(screen.getByText(DEFAULT_SIGTAP_TEXT)).not.toBeNull();
    expect(screen.getByText(/60 por minuto/).textContent).toContain("30 dias");
    expect(screen.getByRole("note").textContent).toBe(SEND_EXTERNAL_WARNING);
    expect((screen.getByLabelText(SEND_EXTERNAL_LABEL) as HTMLInputElement).checked).toBe(false);
  });

  it("a seção aparece com ou sem rnds_regulation na sessão", async () => {
    renderWithProviders(<RegulationSettings />);
    expect(await screen.findByRole("heading", { name: "Envio à RNDS" })).not.toBeNull();
    cleanup();
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "municipal_admin" ]));
    renderWithProviders(<RegulationSettings />);
    expect(await screen.findByRole("heading", { name: "Envio à RNDS" })).not.toBeNull();
    expect(await screen.findByText("225120")).not.toBeNull();
  });

  it("trocar amarelo, acrescentar Endodontia e ligar os externos: o aviso na confirmação e o corpo inteiro", async () => {
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    fireEvent.change(screen.getByLabelText("Amarelo"), { target: { value: "urgent" } });
    await addEndodontia();
    expect(within(rowOf("223212")).getByText("Endodontia")).not.toBeNull();
    expect(sigtapIn("223212").value).toBe("03.01.01.007-2");
    setSigtap("223212", "03.01.01.007-2");
    fireEvent.click(screen.getByLabelText(SEND_EXTERNAL_LABEL));
    save();
    const section = await screen.findByRole("region", { name: "Mudar o envio à RNDS" });
    expect(within(section).getByText(new RegExp(SEND_EXTERNAL_WARNING))).not.toBeNull();
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(1));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[0][0]).toEqual({
      priority_by_color: { red: "urgent", yellow: "urgent", green: "routine", blue: "routine" },
      specialty_sigtap: { "225120": "0301010072", "223212": "0301010072" }, send_external: true, expected_version: 1
    });
    expect(await screen.findByText("Configurações do envio à RNDS salvas.")).not.toBeNull();
  });

  it("sem ligar os externos a confirmação não traz o aviso", async () => {
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    save();
    const section = await screen.findByRole("region", { name: "Mudar o envio à RNDS" });
    expect(within(section).queryByText(new RegExp(SEND_EXTERNAL_WARNING))).toBeNull();
  });

  it("configurações: 409 relê uma vez, mantém o digitado e reenvia com a versão nova", async () => {
    mocked(api.updateRegulationRndsSettings).mockRejectedValueOnce(new ApiError(409, { error: "rnds_settings_changed" }, "x"));
    mocked(api.getRegulationRndsSettings).mockResolvedValueOnce(rndsSettings()).mockResolvedValue(rndsSettings({ version: 2, send_external: true }));
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    fireEvent.change(screen.getByLabelText("Verde"), { target: { value: "urgent" } });
    save();
    await confirm();
    expect(await screen.findByText(REGULATION_RNDS_ERRORS.rnds_settings_changed)).not.toBeNull();
    await waitFor(() => expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect((screen.getByLabelText("Verde") as HTMLSelectElement).value).toBe("urgent");
    expect((screen.getByLabelText(SEND_EXTERNAL_LABEL) as HTMLInputElement).checked).toBe(false);
    // Depois do 409 nada é reenviado sozinho: só o novo clique do usuário salva.
    expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(1);
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[1][0]).toEqual({
      priority_by_color: { red: "urgent", yellow: "routine", green: "urgent", blue: "routine" },
      specialty_sigtap: { "225120": "0301010072" }, send_external: false, expected_version: 2
    });
    expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(3);
  });

  it("I1: o rascunho feito na versão 1 não desfaz a versão 2 de outro admin: sai com expected_version 1 e recebe o 409", async () => {
    mocked(api.getRegulationRndsSettings).mockResolvedValueOnce(rndsSettings()).mockResolvedValue(rndsSettings({ version: 2, send_external: true }));
    mocked(api.updateRegulationRndsSettings).mockRejectedValueOnce(new ApiError(409, { error: "rnds_settings_changed" }, "x"));
    const { client } = renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    fireEvent.change(screen.getByLabelText("Verde"), { target: { value: "urgent" } });
    // Outro admin salvou a versão 2: a releitura chega com o rascunho aberto e não o refaz.
    await act(async () => { await client.invalidateQueries({ queryKey: [ RNDS_SETTINGS_KEY ] }); });
    expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText("Verde") as HTMLSelectElement).value).toBe("urgent");
    save();
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(1));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[0][0].expected_version).toBe(1);
    expect(await screen.findByText(REGULATION_RNDS_ERRORS.rnds_settings_changed)).not.toBeNull();
    expect((screen.getByLabelText("Verde") as HTMLSelectElement).value).toBe("urgent");
    // O próximo clique, só dele, vai com a versão da releitura do 409.
    await waitFor(() => expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(3));
    expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(1);
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[1][0].expected_version).toBe(2);
  });

  it("I1: com a versão 1 no cache e a 2 no api, o formulário só abre com a leitura nova", async () => {
    mocked(api.getRegulationRndsSettings).mockResolvedValue(rndsSettings({ version: 2, send_external: true }));
    // Como o app: cache de 30 s, e a versão 1 lida há um minuto.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    client.setQueryData([ RNDS_SETTINGS_KEY ], rndsSettings(), { updatedAt: Date.now() - 60_000 });
    render(<QueryClientProvider client={client}><AuthProvider><RegulationSettings /></AuthProvider></QueryClientProvider>);
    await screen.findByText("225120");
    expect((screen.getByLabelText(SEND_EXTERNAL_LABEL) as HTMLInputElement).checked).toBe(true);
    save();
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(1));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[0][0]).toMatchObject({ send_external: true, expected_version: 2 });
  });

  it("T5-M2: salvou, mas a releitura falhou: o rascunho fica no que foi salvo, a falha aparece e a versão é a da resposta", async () => {
    const savedV2 = rndsSettings({ version: 2, priority_by_color: { red: "urgent", yellow: "routine", green: "urgent", blue: "routine" } });
    mocked(api.getRegulationRndsSettings).mockResolvedValueOnce(rndsSettings()).mockRejectedValue(new TypeError("Failed to fetch"));
    mocked(api.updateRegulationRndsSettings).mockResolvedValue(savedV2);
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    fireEvent.change(screen.getByLabelText("Verde"), { target: { value: "urgent" } });
    save();
    await confirm();
    expect(await screen.findByText("Configurações do envio à RNDS salvas.")).not.toBeNull();
    await waitFor(() => expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("sem conexão com o servidor — tente de novo")).not.toBeNull();
    expect((screen.getByLabelText("Verde") as HTMLSelectElement).value).toBe("urgent");
    save();
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[1][0]).toMatchObject({
      priority_by_color: { red: "urgent", yellow: "routine", green: "urgent", blue: "routine" }, expected_version: 2
    });
  });

  it("SIGTAP com 9 dígitos: a frase na linha e nenhuma chamada", async () => {
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    setSigtap("225120", "030101007");
    save();
    expect(within(rowOf("225120")).getByText("o código SIGTAP tem 10 dígitos")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
    expect(mocked(api.updateRegulationRndsSettings)).not.toHaveBeenCalled();
    expect(sigtapIn("225120").value).toBe("030101007");
  });

  it("422 invalid_sigtap numa linha acrescentada: a frase na linha da Endodontia e o digitado fica", async () => {
    mocked(api.updateRegulationRndsSettings).mockRejectedValue(new ApiError(422, { error: "invalid_sigtap", path: "specialty_sigtap.223212" }, "x"));
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    await addEndodontia();
    setSigtap("223212", "0301010015");
    save();
    await confirm();
    await waitFor(() => expect(within(rowOf("223212")).getByText(REGULATION_RNDS_ERRORS.invalid_sigtap)).not.toBeNull());
    expect(within(rowOf("225120")).queryByText(REGULATION_RNDS_ERRORS.invalid_sigtap)).toBeNull();
    expect(sigtapIn("223212").value).toBe("03.01.01.001-5");
  });

  it("D15: a recusa cai na linha que o usuário não tocou e Retirar funciona antes de salvar de novo", async () => {
    mocked(api.getRegulationRndsSettings).mockResolvedValue(rndsSettings({ specialty_sigtap: { "225120": "0301010072", "225250": "0301010064" } }));
    mocked(api.updateRegulationRndsSettings).mockRejectedValueOnce(new ApiError(422, { error: "invalid_sigtap", path: "specialty_sigtap.225250" }, "x"));
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225250");
    save();
    await confirm();
    await waitFor(() => expect(within(rowOf("225250")).getByText(REGULATION_RNDS_ERRORS.invalid_sigtap)).not.toBeNull());
    expect(within(rowOf("225120")).queryByText(REGULATION_RNDS_ERRORS.invalid_sigtap)).toBeNull();
    fireEvent.click(within(rowOf("225250")).getByRole("button", { name: "Retirar" }));
    expect(screen.queryByText("225250")).toBeNull();
    save();
    await confirm();
    await waitFor(() => expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect(mocked(api.updateRegulationRndsSettings).mock.calls[1][0].specialty_sigtap).toEqual({ "225120": "0301010072" });
  });

  it("invalid_priority cai no caráter da cor", async () => {
    mocked(api.updateRegulationRndsSettings).mockRejectedValue(new ApiError(422, { error: "invalid_priority", path: "priority_by_color.yellow" }, "x"));
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    save();
    await confirm();
    const select = screen.getByLabelText("Amarelo");
    await waitFor(() => expect(select.getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByLabelText("Vermelho").getAttribute("aria-invalid")).toBeNull();
    expect(document.getElementById(select.getAttribute("aria-describedby") as string)?.textContent).toBe(REGULATION_RNDS_ERRORS.invalid_priority);
  });

  it("expected_version_required mostra a frase", async () => {
    mocked(api.updateRegulationRndsSettings).mockRejectedValue(new ApiError(422, { error: "expected_version_required" }, "x"));
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    save();
    await confirm();
    expect(await screen.findByText(REGULATION_RNDS_ERRORS.expected_version_required)).not.toBeNull();
  });

  it("o duplo clique em Confirmar manda um pedido só", async () => {
    let release: (v: ReturnType<typeof rndsSettings>) => void = () => undefined;
    mocked(api.updateRegulationRndsSettings).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    renderWithProviders(<RegulationSettings />);
    await screen.findByText("225120");
    save();
    const button = await screen.findByRole("button", { name: "Confirmar" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mocked(api.updateRegulationRndsSettings)).toHaveBeenCalledTimes(1);
    release(rndsSettings());
    await screen.findByText("Configurações do envio à RNDS salvas.");
  });
});
