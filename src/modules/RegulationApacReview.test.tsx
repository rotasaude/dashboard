// src/modules/RegulationApacReview.test.tsx: Revisão de APAC (módulo 26b, Task 9): lista sem laudo, autorizar com o número, negar com motivo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listAwaitingReview: vi.fn(), getRegulationRequest: vi.fn(), reviewAuthorization: vi.fn(), getApacSettings: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { REGULATION_NO_ROLE } from "../lib/regulation";
import { REGULATION_APAC_ERRORS } from "../lib/regulationApacErrors";
import { RegulationApacReview } from "./RegulationApacReview";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacRequest, apacSettings, apacUser, issuedAuthorization, reviewItem } from "../test/regulationApacFixtures";
import { REVIEW_LIST_KEY } from "../lib/regulationApac";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const err = (status: number, body: object) => new ApiError(status, body, "");
const DENY_REASON = "O prestador não realizou o procedimento no prazo.";

function setup(roles: string[] = [ "care_regulator" ]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser(roles));
  return renderWithProviders(<RegulationApacReview today={TODAY26B} />);
}
async function openFirst() {
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Abrir" }));
  await screen.findByText("Autorizar a APAC");
}

beforeEach(() => {
  for (const fn of [ api.listAwaitingReview, api.getRegulationRequest, api.reviewAuthorization, api.getApacSettings ]) mocked(fn).mockReset();
  mocked(api.getApacSettings).mockResolvedValue(apacSettings({ authorization_moment: "after" }));
  mocked(api.listAwaitingReview).mockResolvedValue({ items: [ reviewItem() ], next_before: null });
  mocked(api.getRegulationRequest).mockResolvedValue(apacRequest({ id: "rr1", version: 7, authorization: issuedAuthorization({ id: undefined, number: null, stage: "awaiting_review" }) }));
  mocked(api.reviewAuthorization).mockResolvedValue(apacRequest({ id: "rr1", version: 8, authorization: issuedAuthorization({ number: "4126200000015" }) }));
});

describe("RegulationApacReview", () => {
  it("Q75, modo antes: a lista é lida mesmo assim (uma autorização que ficou à espera tem caminho); vazia, a frase do modo antes", async () => {
    mocked(api.getApacSettings).mockResolvedValue(apacSettings({ authorization_moment: "before" }));
    setup();
    expect(await screen.findByText("a1b2c3d4")).not.toBeNull();
    expect(api.listAwaitingReview).toHaveBeenCalled();
    cleanup();
    mocked(api.listAwaitingReview).mockResolvedValue({ items: [], next_before: null });
    setup();
    expect(await screen.findByText("a cidade autoriza antes do atendimento: não há revisão")).not.toBeNull();
  });

  it("item 11: a referência abre o detalhe do pedido na fila (o mesmo caminho do envio à RNDS); sem o nome na linha", async () => {
    const onGoTo = vi.fn();
    mocked(api.fetchCurrentSession).mockResolvedValue(apacUser([ "care_regulator" ]));
    renderWithProviders(<RegulationApacReview today={TODAY26B} onGoTo={onGoTo} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pedido a1b2c3d4" }));
    expect(onGoTo).toHaveBeenCalledWith({ screen: "regulation-queue", requestId: "rr1" });
    expect(api.getRegulationRequest).not.toHaveBeenCalled();
    expect(document.body.textContent?.includes("Joana")).toBe(false);
  });

  it("sem papel de regulador: a frase do papel, sem leitura", async () => {
    setup([ "municipal_admin" ]);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(api.getApacSettings).not.toHaveBeenCalled();
    expect(api.listAwaitingReview).not.toHaveBeenCalled();
  });

  it("lista sem laudo: tipo, procedimento e realizados", async () => {
    mocked(api.listAwaitingReview).mockResolvedValue({ items: [ reviewItem(), reviewItem({ id: "au2", regulation_request_id: "rr2", request_ref: "ffee0011", performed: { done: 0, total: 3 } }) ], next_before: null });
    setup();
    await screen.findByText("a1b2c3d4");
    expect(screen.getAllByText("APAC")).toHaveLength(2);
    expect(screen.getByText("1 de 1")).not.toBeNull();
    expect(screen.getByText("0 de 3")).not.toBeNull();
    expect(screen.getAllByText("Ambulatório de Especialidades")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/H251|Opacidade|laudo clínico/i);
    expect(api.getRegulationRequest).not.toHaveBeenCalled();
  });

  it("Q39: ao sair da tela, a lista sem pessoa fica em cache; o pedido aberto (nominal, com trilha) sai", async () => {
    const { client, unmount } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Abrir" }));
    await screen.findByText("Autorizar a APAC");
    unmount();
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getQueryCache().find({ queryKey: [ REVIEW_LIST_KEY ] })?.state.data).not.toBeUndefined();
    expect(client.getQueryCache().getAll().filter((q) => JSON.stringify(q.queryKey).includes("rr1"))).toEqual([]);
  });

  it("autorizar a APAC: um pedido e o número na frase", async () => {
    await openFirst();
    expect(api.getRegulationRequest).toHaveBeenCalledWith("rr1");
    fireEvent.click(screen.getByRole("button", { name: "Autorizar a APAC" }));
    const group = screen.getByRole("group", { name: "Emitir o número da APAC agora?" });
    const confirm = within(group).getByRole("button", { name: "Confirmar" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(api.reviewAuthorization).toHaveBeenCalledTimes(1));
    expect(api.reviewAuthorization).toHaveBeenCalledWith("au1", { decision: "issue", version: 7 });
    expect((await screen.findByRole("status")).textContent).toBe("Número 4126200000015 emitido.");
    await waitFor(() => expect(api.listAwaitingReview).toHaveBeenCalledTimes(2));
  });

  it("negar: motivo obrigatório e frase da reserva", async () => {
    mocked(api.reviewAuthorization).mockResolvedValue(apacRequest({ id: "rr1", version: 8, authorization: issuedAuthorization({ stage: "review_denied" as never }) }));
    await openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Negar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Negar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("o motivo precisa de 10 a 500 caracteres");
    expect(api.reviewAuthorization).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Motivo da negativa"), { target: { value: DENY_REASON } });
    fireEvent.click(screen.getByRole("button", { name: "Negar" }));
    await waitFor(() => expect(api.reviewAuthorization).toHaveBeenCalledTimes(1));
    expect(api.reviewAuthorization).toHaveBeenCalledWith("au1", { decision: "deny", reason: DENY_REASON, version: 7 });
    expect((await screen.findByRole("status")).textContent).toBe("APAC negada: a reserva voltou ao teto, e o que foi feito vai para o BPA-I.");
  });

  it("estado mudado: invalid_transition relê uma vez", async () => {
    mocked(api.reviewAuthorization).mockRejectedValue(err(409, { error: "invalid_transition" }));
    await openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Autorizar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("este pedido mudou de situação — recarregue");
    await waitFor(() => expect(api.listAwaitingReview).toHaveBeenCalledTimes(2));
    expect(api.reviewAuthorization).toHaveBeenCalledTimes(1);
    expect(api.listAwaitingReview).toHaveBeenCalledTimes(2);
  });

  it("faixa esgotada na revisão: a frase", async () => {
    mocked(api.reviewAuthorization).mockRejectedValue(err(409, { error: "number_range_exhausted" }));
    await openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Autorizar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(REGULATION_APAC_ERRORS.number_range_exhausted);
  });

  it("cidade sem IBGE: a frase de settings_missing; sem permissão: a frase do autorizador", async () => {
    mocked(api.reviewAuthorization).mockRejectedValueOnce(err(409, { error: "settings_missing" }));
    await openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Autorizar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(REGULATION_APAC_ERRORS.settings_missing);
    mocked(api.reviewAuthorization).mockRejectedValueOnce(err(403, { error: "authorizer_not_allowed" }));
    fireEvent.click(screen.getByRole("button", { name: "Autorizar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(REGULATION_APAC_ERRORS.authorizer_not_allowed));
  });

  it("stale_version: a frase e 'Recarregar' relê o pedido e envia a versão nova", async () => {
    mocked(api.reviewAuthorization).mockRejectedValueOnce(err(409, { error: "stale_version" }));
    await openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Autorizar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Recarregar" }));
    mocked(api.getRegulationRequest).mockResolvedValue(apacRequest({ id: "rr1", version: 9, authorization: issuedAuthorization({ number: null, stage: "awaiting_review" }) }));
    await waitFor(() => expect(api.getRegulationRequest).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Recarregar" })).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Autorizar a APAC" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.reviewAuthorization).toHaveBeenCalledTimes(2));
  });
});
