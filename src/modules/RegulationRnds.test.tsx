import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  getRegulationRndsStatus: vi.fn(), listRegulationRndsSyncs: vi.fn(), retryRegulationRndsSync: vi.fn(), getRegulationRndsSettings: vi.fn() }));
import * as api from "../lib/api";
import { ApiError, type RegulationRndsPage, type RegulationRndsSync } from "../lib/api";
import { RegulationRnds } from "./RegulationRnds";
import { renderWithProviders } from "../test/campaignFixtures";
import {
  blockedSync, failedSync, lateStatus, pausedStatus, rejectedSync, rndsSettings, rndsStatus, rndsSync, rndsUser
} from "../test/regulationRndsFixtures";
import { DEFAULT_SIGTAP_TEXT, REASON_FILTERS, SKELETON_FILTER_LABEL, alertLines, regulationRndsError } from "../lib/regulationRnds";
import { REGULATION_RNDS_DISABLED, REGULATION_RNDS_ERRORS, REJECTED_WITHOUT_CODE, regulationRndsErrorText } from "../lib/regulationRndsErrors";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const page = (items: RegulationRndsSync[], next_before: string | null = null): RegulationRndsPage => ({ items, next_before });
const listCalls = () => mocked(api.listRegulationRndsSyncs).mock.calls.map((c) => c[0]);
const rowOf = async (ref: string) => {
  await screen.findAllByText(new RegExp(ref));
  return screen.getAllByRole("row").find((r) => r.textContent?.includes(ref)) as HTMLElement;
};
const totalOf = (label: string) => within(screen.getByRole("group", { name: "Totais" })).getByText(label).nextSibling?.textContent;
const SUMMARY = "Como os pedidos vão à RNDS";
const SETTINGS_LINK = "Abrir Prazos e lista do enfermeiro";
const LIST_NOTE =
  "A lista não mostra o paciente. Corrija o dado de origem pelo atalho. " +
  "O pedido parado volta à fila sozinho, na verificação de hora em hora, depois que o dado é corrigido. " +
  "A falta antiga, registrada sem horário e prestador, fica parada. E o recusado volta quando o dado muda.";
const PAUSED_NOTE = "o envio está parado — resolva o que falta na faixa acima";
// O api nunca manda dado de pessoa; se mandasse, a tela não o mostraria (só o `request_ref` e os códigos).
const LEAK = { patient: { display_name: "Joana Lima" }, cpf: "12345678909", cns: "898001160660761", cid10: "I209" } as unknown as Partial<RegulationRndsSync>;

function render(onGoTo = vi.fn()) {
  renderWithProviders(<RegulationRnds onGoTo={onGoTo} />);
  return onGoTo;
}
async function openRetry(ref: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Reenviar — ${ref}` }));
  return screen.findByRole("region", { name: `Reenviar o pedido ${ref}` });
}

describe("RegulationRnds", () => {
  beforeEach(() => {
    for (const fn of [ api.getRegulationRndsStatus, api.listRegulationRndsSyncs, api.retryRegulationRndsSync, api.getRegulationRndsSettings ]) mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "care_regulator" ]));
    mocked(api.getRegulationRndsStatus).mockResolvedValue(rndsStatus());
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([ rndsSync() ]));
    mocked(api.getRegulationRndsSettings).mockResolvedValue(rndsSettings());
  });

  it("faixa, totais e lista sem paciente, só leitura para o regulador", async () => {
    mocked(api.getRegulationRndsStatus).mockResolvedValue(lateStatus());
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([
      rndsSync({ id: "s1", request_ref: "AAAA0001", ...LEAK }),
      blockedSync([ "missing_diagnosis" ], { id: "s2", request_ref: "BBBB0002", regulation_request_id: "rr2", ...LEAK }),
      rejectedSync([ "EHR-ERR906" ], { id: "s3", request_ref: "CCCC0003", late: true, ...LEAK })
    ]));
    render();
    const band = await screen.findByRole("alert");
    expect(band.textContent).toContain(alertLines(lateStatus())[0]);
    expect(band.textContent).toContain("3 pedidos passaram do prazo");
    await screen.findByRole("group", { name: "Totais" });
    expect(totalOf("Aceitos")).toBe("40");
    expect(totalOf("Parados")).toBe("2");
    expect(screen.getByRole("note").textContent).toBe(LIST_NOTE);

    expect(within(await rowOf("AAAA0001")).queryByText("atrasado")).toBeNull();
    const blocked = await rowOf("BBBB0002");
    expect(within(blocked).getByText(REGULATION_RNDS_ERRORS.missing_diagnosis)).not.toBeNull();
    expect(within(blocked).queryByText("atrasado")).toBeNull();
    const rejected = await rowOf("CCCC0003");
    expect(within(rejected).getByText("atrasado")).not.toBeNull();
    expect(within(rejected).getByText(REGULATION_RNDS_ERRORS["EHR-ERR906"])).not.toBeNull();
    expect(within(rejected).getByText("recusado pela RNDS")).not.toBeNull();

    for (const leak of [ "Joana", "12345678909", "898001160660761", "I209" ]) expect(document.body.textContent).not.toContain(leak);
    expect(screen.queryAllByRole("button", { name: /Reenviar/ })).toHaveLength(0);
  });

  it("m4: a fila em lote é nota informativa, fora da faixa de alerta; atraso e envio parado ficam no alerta", async () => {
    const PACED = "5 pedidos na fila de envio em lote (carga inicial ou mudança de configuração), no ritmo de 60 por minuto. " +
      "Só contam como atrasados depois de 72 horas na fila.";
    mocked(api.getRegulationRndsStatus).mockResolvedValue(lateStatus({ initial_load_pending: 5 }));
    render();
    const band = await screen.findByRole("alert");
    expect(band.textContent).toContain("3 pedidos passaram do prazo");
    expect(band.textContent).not.toContain("fila de envio em lote");
    expect((await screen.findByRole("status")).textContent).toBe(PACED);

    // Só a fila em lote: nada de alerta.
    cleanup();
    mocked(api.getRegulationRndsStatus).mockResolvedValue(rndsStatus({ initial_load_pending: 1 }));
    render();
    expect((await screen.findByRole("status")).textContent).toBe(
      "1 pedido na fila de envio em lote (carga inicial ou mudança de configuração), no ritmo de 60 por minuto. Só conta como atrasado depois de 72 horas na fila."
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("o regulador abre o pedido pelo request_ref e vê o resumo das configurações; o admin não", async () => {
    const onGoTo = render();
    fireEvent.click(await screen.findByRole("button", { name: "Pedido 4F9A1C2E" }));
    expect(onGoTo).toHaveBeenCalledWith({ screen: "regulation-queue", requestId: "rr1" });
    const summary = await screen.findByRole("region", { name: SUMMARY });
    expect(await within(summary).findByText("vermelho: urgência")).not.toBeNull();
    expect(within(summary).getByText("amarelo: eletivo")).not.toBeNull();
    expect(within(summary).getByText("225120: 03.01.01.007-2")).not.toBeNull();
    expect(within(summary).getByText(DEFAULT_SIGTAP_TEXT)).not.toBeNull();
    expect(within(summary).getByText("não enviados")).not.toBeNull();
    expect(within(summary).getByText("Quem muda é o administrador da cidade, em Prazos e lista do enfermeiro.")).not.toBeNull();
    expect(screen.queryByRole("button", { name: SETTINGS_LINK })).toBeNull();

    // "Atualizar" relê o status, a lista e o resumo.
    await waitFor(() => expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(mocked(api.getRegulationRndsSettings)).toHaveBeenCalledTimes(2));
    expect(mocked(api.getRegulationRndsStatus)).toHaveBeenCalledTimes(2);
    expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenCalledTimes(2);

    cleanup();
    mocked(api.getRegulationRndsSettings).mockClear();
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "municipal_admin" ]));
    const onGoToAdmin = render();
    expect(await screen.findByText("4F9A1C2E")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Pedido 4F9A1C2E" })).toBeNull();
    expect(screen.queryByRole("region", { name: SUMMARY })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: SETTINGS_LINK }));
    expect(onGoToAdmin).toHaveBeenCalledWith({ screen: "regulation-settings" });
    expect(mocked(api.getRegulationRndsSettings)).not.toHaveBeenCalled();
  });

  it("credencial recusada: a tela abre, a faixa diz o que falta e o reenvio fica parado", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "municipal_admin" ]));
    mocked(api.getRegulationRndsStatus).mockResolvedValue(pausedStatus());
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([ rejectedSync([ "EHR-ERR906" ]) ]));
    render();
    const band = await screen.findByRole("alert");
    expect(band.textContent).toBe(alertLines(pausedStatus()).join(""));
    expect(band.textContent).toMatch(/^O envio à RNDS está parado\. Falta: /);
    const retry = await screen.findByRole("button", { name: "Reenviar — 4F9A1C2E" }) as HTMLButtonElement;
    await waitFor(() => expect(retry.disabled).toBe(true));
    expect(screen.getByText(PAUSED_NOTE)).not.toBeNull();

    // O status dizia utilizável, mas o envio parou antes do clique (Q10): o 403 chega antes do step-up e traz a frase do interruptor.
    cleanup();
    mocked(api.getRegulationRndsStatus).mockResolvedValue(rndsStatus());
    mocked(api.retryRegulationRndsSync).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "rnds_regulation" }, "403"));
    render();
    const dialog = await openRetry("4F9A1C2E");
    expect(screen.queryByText(PAUSED_NOTE)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reenviar" }));
    expect(await screen.findByText(REGULATION_RNDS_DISABLED)).not.toBeNull();
    expect(mocked(api.retryRegulationRndsSync)).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocked(api.getRegulationRndsStatus)).toHaveBeenCalledTimes(3));
  });

  it("filtro: situação e motivo vão à URL, e Todos limpa", async () => {
    mocked(api.listRegulationRndsSyncs).mockResolvedValueOnce(page([ rndsSync() ], "c1")).mockResolvedValue(page([ rndsSync({ id: "rs2", request_ref: "EEEE0005" }) ]));
    render();
    await screen.findByText(/4F9A1C2E/);
    expect(listCalls()[0]).toEqual({ status: null, reason: null, before: null });
    expect(screen.queryByLabelText("Motivo")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    await waitFor(() => expect(listCalls()).toContainEqual({ status: null, reason: null, before: "c1" }));
    expect(await screen.findByText(/EEEE0005/)).not.toBeNull();
    expect(screen.getByText(/4F9A1C2E/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Carregar mais" })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Parados" }));
    await waitFor(() => expect(listCalls()).toContainEqual({ status: "blocked", reason: null, before: null }));
    const select = screen.getByLabelText("Motivo") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual([ "", ...REASON_FILTERS ]);
    expect(REASON_FILTERS).toHaveLength(9);
    expect(select.options[select.options.length - 1].textContent).toBe(SKELETON_FILTER_LABEL);
    expect(Array.from(select.options).find((o) => o.value === "missing_priority")?.textContent).toBe(regulationRndsErrorText("missing_priority"));
    fireEvent.change(select, { target: { value: "performer_cbo_missing" } });
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenLastCalledWith({ status: "blocked", reason: "performer_cbo_missing", before: null }));

    // O literal `skeleton` vai cru na URL (o api recusa `skeleton:<caminho>`).
    const real = await vi.importActual<typeof import("../lib/api")>("../lib/api");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [], next_before: null }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    mocked(api.listRegulationRndsSyncs).mockImplementation(real.listRegulationRndsSyncs);
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "skeleton" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]), "http://curitiba.localhost");
    expect(url.pathname + url.search).toBe("/regulation/rnds/syncs?status=blocked&reason=skeleton");
    vi.unstubAllGlobals();
    mocked(api.listRegulationRndsSyncs).mockReset();
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([ rndsSync() ]));

    fireEvent.click(screen.getByRole("tab", { name: "Na fila" }));
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenLastCalledWith({ status: "queued", reason: null, before: null }));
    expect(screen.queryByLabelText("Motivo")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Parados" }));
    fireEvent.change(await screen.findByLabelText("Motivo"), { target: { value: "missing_diagnosis" } });
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenLastCalledWith({ status: "blocked", reason: "missing_diagnosis", before: null }));
    fireEvent.click(screen.getByRole("tab", { name: "Todos" }));
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenLastCalledWith({ status: null, reason: null, before: null }));
    expect(screen.queryByLabelText("Motivo")).toBeNull();
  });

  it("coluna Motivo: recusa sem código, última recusa numa linha na fila, tentativas da falha; o Todos mostra o enviando", async () => {
    // D11: o filtro `status=queued` do api não traz o `sending`, mas o total "Na fila" traz. A tela não tenta igualar os dois:
    // no "Todos", o `sending` aparece com a Tag "enviando".
    mocked(api.getRegulationRndsStatus).mockResolvedValue(rndsStatus({ counts: { queued: 2, blocked: 0, rejected: 1, failed: 1, late: 0, accepted: 40 } }));
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([
      rejectedSync([], { id: "s1", request_ref: "AAAA0001" }),
      rndsSync({ id: "s2", request_ref: "BBBB0002", status: "queued", last_error_codes: [ "EDS-MSG009" ] }),
      failedSync({ id: "s3", request_ref: "CCCC0003" }),
      rndsSync({ id: "s4", request_ref: "DDDD0004", status: "sending", sent_status: null, last_accepted_at: "2026-11-20T08:00:00-03:00" })
    ]));
    render();
    expect(within(await rowOf("AAAA0001")).getByText(REJECTED_WITHOUT_CODE)).not.toBeNull();
    expect(within(await rowOf("BBBB0002")).getByText(`última recusa: ${REGULATION_RNDS_ERRORS["EDS-MSG009"]}`)).not.toBeNull();
    // Q32: os rótulos da coluna Envio.
    expect(within(await rowOf("BBBB0002")).getByText("situação a enviar: pendente")).not.toBeNull();
    expect(within(await rowOf("BBBB0002")).getByText("última situação aceita pela RNDS: pendente")).not.toBeNull();
    expect(within(await rowOf("CCCC0003")).getByText("30 tentativas")).not.toBeNull();
    const sending = await rowOf("DDDD0004");
    expect(within(sending).getByText("enviando")).not.toBeNull();
    expect(within(sending).queryByText("nunca aceito")).toBeNull();
    expect(within(await rowOf("AAAA0001")).getByText("nunca aceito")).not.toBeNull();
    expect(totalOf("Na fila")).toBe("2");
  });

  it("reenviar: step-up, um pedido, estado mudado relê, só admin e só recusado ou falho", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "municipal_admin" ]));
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([
      blockedSync([ "missing_diagnosis" ], { id: "s2", request_ref: "BBBB0002" }),
      rejectedSync([ "EHR-ERR906" ], { id: "s3", request_ref: "CCCC0003" }),
      failedSync({ id: "s4", request_ref: "DDDD0004" })
    ]));
    let release: (v: RegulationRndsSync) => void = () => {};
    mocked(api.retryRegulationRndsSync).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    render();
    expect(within(await rowOf("BBBB0002")).queryByRole("button", { name: /Reenviar/ })).toBeNull();

    // Duplo clique: um pedido só. Depois, a lista e o status são relidos.
    const dialog = await openRetry("CCCC0003");
    expect(within(dialog).getByText(/Reenvia o mesmo documento, sem mudar o conteúdo/)).not.toBeNull();
    const confirm = within(dialog).getByRole("button", { name: "Reenviar" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(mocked(api.retryRegulationRndsSync)).toHaveBeenCalledTimes(1));
    expect(mocked(api.retryRegulationRndsSync)).toHaveBeenCalledWith("s3");
    release(rejectedSync([ "EHR-ERR906" ], { id: "s3", request_ref: "CCCC0003", status: "queued", attempts: 0 }));
    expect(await screen.findByText("Pedido CCCC0003 de volta à fila de envio.")).not.toBeNull();
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenCalledTimes(2));
    expect(mocked(api.getRegulationRndsStatus)).toHaveBeenCalledTimes(2);

    // Step-up vencido: volta ao código, sem nova chamada.
    mocked(api.retryRegulationRndsSync).mockRejectedValueOnce(new ApiError(401, { error: "mfa_required" }, "401"));
    fireEvent.click(within(await openRetry("CCCC0003")).getByRole("button", { name: "Reenviar" }));
    expect(await screen.findByLabelText("Código do autenticador")).not.toBeNull();
    expect(mocked(api.retryRegulationRndsSync)).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    // Estado mudado (409): a frase e UMA releitura da lista.
    const reads = mocked(api.listRegulationRndsSyncs).mock.calls.length;
    mocked(api.retryRegulationRndsSync).mockRejectedValueOnce(new ApiError(409, { error: "not_retryable" }, "409"));
    fireEvent.click(within(await openRetry("DDDD0004")).getByRole("button", { name: "Reenviar" }));
    expect(await screen.findByText(REGULATION_RNDS_ERRORS.not_retryable)).not.toBeNull();
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenCalledTimes(reads + 1));
    expect(screen.queryByRole("region", { name: "Reenviar o pedido DDDD0004" })).toBeNull();

    // Pedido sumiu (404, D12): a frase genérica e uma releitura.
    const notFound = new ApiError(404, { error: "not_found" }, "404");
    mocked(api.retryRegulationRndsSync).mockRejectedValueOnce(notFound);
    fireEvent.click(within(await openRetry("DDDD0004")).getByRole("button", { name: "Reenviar" }));
    expect(await screen.findByText(regulationRndsError(notFound))).not.toBeNull();
    await waitFor(() => expect(mocked(api.listRegulationRndsSyncs)).toHaveBeenCalledTimes(reads + 2));
    expect(mocked(api.retryRegulationRndsSync)).toHaveBeenCalledTimes(4);
  });

  it("atalhos por motivo e por papel, sem paciente", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "municipal_admin" ]));
    const rows = [
      blockedSync([ "performer_cbo_missing" ], { id: "s1", request_ref: "AAAA0001",
        fix: { offer_id: "of3", provider_id: "pr2", unit_id: null, offer_month: "2026-11-01", settings: false } }),
      blockedSync([ "performer_without_cnes" ], { id: "s2", request_ref: "BBBB0002",
        fix: { offer_id: null, provider_id: "pr2", unit_id: "u1", offer_month: null, settings: false } }),
      blockedSync([ "patient_without_cpf_or_cns" ], { id: "s3", request_ref: "CCCC0003" }),
      blockedSync([ "missing_diagnosis" ], { id: "s4", request_ref: "DDDD0004", regulation_request_id: "rr4" })
    ];
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page(rows));
    const onGoTo = render();
    fireEvent.click(within(await rowOf("AAAA0001")).getByRole("button", { name: "Abrir a oferta" }));
    expect(onGoTo).toHaveBeenLastCalledWith({ screen: "regulation-offers", offerId: "of3", month: "2026-11" });
    fireEvent.click(within(await rowOf("BBBB0002")).getByRole("button", { name: "Abrir CNES" }));
    expect(onGoTo).toHaveBeenLastCalledWith({ screen: "cnes" });
    const patient = await rowOf("CCCC0003");
    expect(within(patient).getByText(REGULATION_RNDS_ERRORS.patient_without_cpf_or_cns)).not.toBeNull();
    expect(within(patient).queryAllByRole("button")).toHaveLength(0);
    expect(within(await rowOf("DDDD0004")).queryByRole("button", { name: "Abrir o pedido" })).toBeNull();

    cleanup();
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "care_regulator" ]));
    const onGoToReg = render();
    fireEvent.click(within(await rowOf("DDDD0004")).getByRole("button", { name: "Abrir o pedido" }));
    expect(onGoToReg).toHaveBeenLastCalledWith({ screen: "regulation-queue", requestId: "rr4" });
    expect(screen.queryByRole("button", { name: "Abrir CNES" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Abrir a oferta" })).toBeNull();
    expect(within(await rowOf("CCCC0003")).queryAllByRole("button").map((b) => b.textContent)).toEqual([ "Pedido CCCC0003" ]);
  });

  it("motivo, recusa e situação desconhecidos aparecem crus", async () => {
    mocked(api.listRegulationRndsSyncs).mockResolvedValue(page([
      blockedSync([ "skeleton:Appointment.start[app-2]" ], { id: "s1", request_ref: "AAAA0001" }),
      rejectedSync([ "EHR-ERR999" ], { id: "s2", request_ref: "BBBB0002" }),
      blockedSync([ "performer_on_vacation" ], { id: "s4", request_ref: "DDDD0004" }),
      rndsSync({ id: "s3", request_ref: "CCCC0003", status: "paused_by_platform" }),
      rndsSync({ id: "s5", request_ref: "EEEE0005", status: "queued", last_error_codes: [ "EHR-ERR999" ] }),
      rejectedSync([ "EHR-ERR777", "EHR-ERR777" ], { id: "s6", request_ref: "FFFF0006" })
    ]));
    render();
    const skeleton = within(await rowOf("AAAA0001")).getByText(regulationRndsErrorText("skeleton:Appointment.start[app-2]"));
    expect(skeleton.textContent).toContain("Appointment.start[app-2]");
    expect(within(await rowOf("BBBB0002")).getByText("recusa da RNDS: EHR-ERR999")).not.toBeNull();
    // Q32: fora do recusado, o código desconhecido fica "última recusa da RNDS: <código>", nunca com o prefixo dobrado.
    const queued = await rowOf("EEEE0005");
    expect(within(queued).getByText("última recusa da RNDS: EHR-ERR999")).not.toBeNull();
    expect(within(queued).queryByText(/última recusa: recusa da RNDS/)).toBeNull();
    // T7-M4: duas linhas iguais no Motivo aparecem as duas (chaves únicas).
    expect(within(await rowOf("FFFF0006")).getAllByText("recusa da RNDS: EHR-ERR777")).toHaveLength(2);
    expect(within(await rowOf("CCCC0003")).getByText("paused_by_platform")).not.toBeNull();
    // Motivo de bloqueio é local, não da RNDS: o inventado ganha a frase neutra, com o código cru.
    const invented = await rowOf("DDDD0004");
    expect(within(invented).getByText("parado antes do envio: motivo não reconhecido por esta versão (performer_on_vacation)")).not.toBeNull();
    expect(within(invented).queryByText(/recusa da RNDS/)).toBeNull();
  });

  it("sem rnds_regulation ou com 403 feature_disabled: a frase do interruptor", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "care_regulator" ], [ "care_regulation", "clinical_record" ]));
    render();
    expect(await screen.findByText(REGULATION_RNDS_DISABLED)).not.toBeNull();
    expect(mocked(api.getRegulationRndsStatus)).not.toHaveBeenCalled();
    expect(mocked(api.listRegulationRndsSyncs)).not.toHaveBeenCalled();

    cleanup();
    mocked(api.fetchCurrentSession).mockResolvedValue(rndsUser([ "care_regulator" ]));
    mocked(api.getRegulationRndsStatus).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "rnds_regulation" }, "403"));
    mocked(api.listRegulationRndsSyncs).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "rnds_regulation" }, "403"));
    render();
    expect(await screen.findByText(REGULATION_RNDS_DISABLED)).not.toBeNull();
    expect(screen.queryByRole("tab", { name: "Todos" })).toBeNull();
  });
});
