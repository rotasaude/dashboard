// src/modules/regulation/AuthorizeForm.apac.test.tsx
// Módulo 26b: a autorização do pedido por laudo (e do BPA com FPO) com a prévia do api: linha da FPO, saldo, reserva, número da
// faixa, financiamento, mês previsto e "Autorizar acima do teto" (step-up). O dashboard não calcula o teto: lê `ceiling_ok`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/api")>()), fetchCurrentSession: vi.fn(),
  listCareOffers: vi.fn(), authorizeRegulationRequest: vi.fn(), getAuthorizationPreview: vi.fn(), getApacOptions: vi.fn() }));
import * as api from "../../lib/api";
import { ApiError, type AuthorizationPreview, type RegulationRequest } from "../../lib/api";
import { AuthorizeForm } from "./AuthorizeForm";
import { REGULATION_APAC_ERRORS } from "../../lib/regulationApacErrors";
import { QUOTA_EXHAUSTED_TEXT } from "../../lib/regulation";
import { renderWithProviders } from "../../test/campaignFixtures";
import { ECO, offer, regRequest } from "../../test/regulationFixtures";
import {
  CATARATA, TODAY26B, apacOptions, apacRequest, apacUser, exhaustedPreview, issuedAuthorization, preview
} from "../../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pair = (label: string) => within(screen.getByText(label).parentElement as HTMLElement);
const OF1 = offer({ id: "of1", target: CATARATA, month: "2026-12", quantity: 10, used: 2, available: 8 });
const OF_JAN = offer({ id: "of9", target: CATARATA, month: "2027-01", provider: { id: "pr2", name: "Hospital de Olhos", kind: "contracted" } });
const REASON = "Perda visual rápida com risco de queda";
const authorized = (over: Partial<NonNullable<RegulationRequest["authorization"]>> = {}) =>
  apacRequest({ status: "authorized", authorization: issuedAuthorization(over) });

describe("AuthorizeForm — autorização por laudo (26b)", () => {
  let onDone: ReturnType<typeof vi.fn>;
  let onStale: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    mocked(api.fetchCurrentSession).mockResolvedValue(apacUser());
    mocked(api.listCareOffers).mockReset().mockImplementation(async (q: { month: string }) => (q.month === "2027-01" ? [ OF_JAN ] : [ OF1 ]));
    mocked(api.authorizeRegulationRequest).mockReset().mockResolvedValue(authorized());
    mocked(api.getAuthorizationPreview).mockReset().mockResolvedValue(preview());
    mocked(api.getApacOptions).mockReset().mockResolvedValue(apacOptions());
    onDone = vi.fn();
    onStale = vi.fn();
  });
  const mount = (request: RegulationRequest = apacRequest(), apac = true) =>
    renderWithProviders(<AuthorizeForm request={request} today={TODAY26B} apac={apac} onDone={onDone} onStale={onStale} onCancel={vi.fn()} />);
  const chooseOffer = async (name: RegExp = /Ambulatório de Especialidades/) => {
    const form = await screen.findByRole("form", { name: "Autorizar o pedido" });
    fireEvent.click(within(form).getByLabelText(name));
    return form;
  };
  const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Confirmar autorização" }));
  const confirmButton = () => screen.getByRole("button", { name: "Confirmar autorização" }) as HTMLButtonElement;
  // A prévia lida (ou relida depois de uma troca) libera o "Confirmar".
  const ready = () => waitFor(() => expect(confirmButton().disabled).toBe(false));

  it("prévia: linha, saldo, reserva e número da faixa", async () => {
    const { client } = mount();
    await chooseOffer();
    expect(await screen.findByText("R$ 771,34")).not.toBeNull();
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(1);
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledWith("rr1", { offerId: "of1", financing: null, faecProgram: null });
    expect(pair("Reserva desta autorização").getByText("R$ 771,34")).not.toBeNull();
    expect(pair("Saldo").getByText("R$ 10.000,00")).not.toBeNull();
    expect(pair("Linha da FPO").getByText("procedimento 04.05.05.037-2")).not.toBeNull();
    expect(pair("Competência").getByText("12/2026")).not.toBeNull();
    expect(screen.getByText("Número da faixa: geral (2)")).not.toBeNull();
    expect((screen.getByLabelText("Financiamento") as HTMLSelectElement).value).toBe("mac");
    expect(Array.from((screen.getByLabelText("Financiamento") as HTMLSelectElement).options).map((o) => o.value)).toEqual([ "mac", "faec", "credits" ]);
    // O laudo e o CID nunca entram na chave de cache.
    const keys = JSON.stringify(client.getQueryCache().getAll().map((q) => q.queryKey));
    expect(keys.includes("H251")).toBe(false);
    expect(keys.includes("Opacidade")).toBe(false);

    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3, financing: "mac" }));
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(1);
  });

  it("sem o interruptor ou BPA sem teto: o formulário do 26a", async () => {
    mount(apacRequest(), false);
    await chooseOffer();
    expect(screen.queryByLabelText("Mês previsto do atendimento")).toBeNull();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3 }));
    expect(mocked(api.getAuthorizationPreview)).not.toHaveBeenCalled();
    cleanup();

    // Q5: com o interruptor, todo pedido lê a prévia; o BPA sem FPO fica como hoje.
    mocked(api.authorizeRegulationRequest).mockClear();
    mocked(api.getAuthorizationPreview).mockResolvedValue(preview({ ceiling_applies: false, fpo_line: null, balance_cents: null, reserved_cents: null,
      financing: "other", financing_default: "other", numbered: false, fifth_digit: null }));
    mocked(api.listCareOffers).mockResolvedValue([ offer({ target: ECO, month: "2026-12" }) ]);
    mount(regRequest({ type: "procedure", target: { code: ECO.code, name: ECO.name } }));
    expect(screen.queryByLabelText("Mês previsto do atendimento")).toBeNull();
    await chooseOffer();
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Financiamento")).toBeNull();
    expect(screen.queryByText(/fora do teto/)).toBeNull();
    await ready();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3 }));
    expect(mocked(api.listCareOffers)).toHaveBeenCalledWith({ month: "2026-12", targetCode: ECO.code });
  });

  it("mês previsto: as ofertas do mês escolhido", async () => {
    mount();
    await screen.findByRole("form", { name: "Autorizar o pedido" });
    const month = screen.getByLabelText("Mês previsto do atendimento") as HTMLSelectElement;
    expect(Array.from(month.options).map((o) => [ o.value, o.textContent ])).toEqual([
      [ "2026-12", "dezembro de 2026" ], [ "2027-01", "janeiro de 2027" ], [ "2027-02", "fevereiro de 2027" ]
    ]);
    expect(month.value).toBe("2026-12");
    text("Mês previsto do atendimento", "2027-01");
    await waitFor(() => expect(mocked(api.listCareOffers)).toHaveBeenCalledWith({ month: "2027-01", targetCode: "0405050372" }));
    await chooseOffer(/Hospital de Olhos/);
    await screen.findByText("Competência");
    expect(pair("Competência").getByText("01/2027")).not.toBeNull();
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledWith("rr1", { offerId: "of9", financing: null, faecProgram: null }));
    expect(screen.queryByLabelText(/Ambulatório de Especialidades/)).toBeNull();
  });

  // Como o api (Regulation::AuthorizationTerms): FAEC sem programa num procedimento sem rubrica → 422 path faec_program na prévia;
  // créditos na prévia não pedem a fonte (só o POST).
  const faithful = (rubric: string | null = null, fallback = "mac") =>
    async (_id: string, q: { financing?: string | null; faecProgram?: string | null }) => {
      const chosen = q.financing ?? fallback;
      const program = chosen === "faec" ? q.faecProgram ?? rubric : null;
      if (chosen === "faec" && !program) throw new ApiError(422, { error: "invalid_request", path: "faec_program" }, "422");
      return preview({ financing: chosen, financing_default: fallback, faec_program: program });
    };

  it("FAEC exige o programa (422 da prévia com path faec_program) e créditos exigem a fonte orçamentária", async () => {
    mocked(api.getAuthorizationPreview).mockImplementation(faithful());
    mount();
    await chooseOffer();
    await screen.findByText("R$ 771,34");

    text("Financiamento", "faec");
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenLastCalledWith("rr1", { offerId: "of1", financing: "faec", faecProgram: null }));
    // A prévia recusou: o financiamento e o programa continuam, com a frase abaixo do programa; o "Confirmar" espera o programa.
    const program = await screen.findByLabelText("Programa FAEC") as HTMLSelectElement;
    expect(program.value).toBe("");
    expect((screen.getByLabelText("Financiamento") as HTMLSelectElement).value).toBe("faec");
    const phrase = await screen.findByText("escolha o programa FAEC da lista");
    expect(program.compareDocumentPosition(phrase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
    expect(mocked(api.authorizeRegulationRequest)).not.toHaveBeenCalled();
    text("Programa FAEC", "030001");
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenLastCalledWith("rr1", { offerId: "of1", financing: "faec", faecProgram: "030001" }));
    await ready();
    expect(screen.queryByText("escolha o programa FAEC da lista")).toBeNull();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1",
      { offer_id: "of1", version: 3, financing: "faec", faec_program: "030001" }));
    mocked(api.authorizeRegulationRequest).mockClear();

    text("Financiamento", "credits");
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenLastCalledWith("rr1", { offerId: "of1", financing: "credits", faecProgram: null }));
    expect(screen.queryByLabelText("Programa FAEC")).toBeNull();
    await screen.findByLabelText("Fonte orçamentária");
    await ready();
    confirm();
    expect(await screen.findByText("os créditos exigem a fonte orçamentária")).not.toBeNull();
    expect(mocked(api.authorizeRegulationRequest)).not.toHaveBeenCalled();

    // A recusa do api no campo da fonte fica abaixo dele, com o que foi escolhido.
    text("Fonte orçamentária", "02");
    mocked(api.authorizeRegulationRequest).mockRejectedValueOnce(new ApiError(422, { error: "invalid_request", path: "budget_source" }, "422"));
    confirm();
    expect(await screen.findByText("os créditos exigem a fonte orçamentária")).not.toBeNull();
    expect((screen.getByLabelText("Fonte orçamentária") as HTMLSelectElement).value).toBe("02");
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledTimes(2));
    expect(mocked(api.authorizeRegulationRequest)).toHaveBeenLastCalledWith("rr1",
      { offer_id: "of1", version: 3, financing: "credits", budget_source: "02" });
  });

  it("FAEC por padrão sem rubrica: a primeira prévia já recusa (faec_program); o select fica em FAEC, escolher o programa segue", async () => {
    mocked(api.getAuthorizationPreview).mockImplementation(faithful(null, "faec"));
    mount();
    await chooseOffer();
    const program = await screen.findByLabelText("Programa FAEC") as HTMLSelectElement;
    expect((screen.getByLabelText("Financiamento") as HTMLSelectElement).value).toBe("faec");
    expect(await screen.findByText("escolha o programa FAEC da lista")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Reler a prévia" })).toBeNull();
    text("Programa FAEC", "030001");
    await screen.findByText("R$ 771,34");
    await ready();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1",
      { offer_id: "of1", version: 3, financing: "faec", faec_program: "030001" }));
    expect(program).not.toBeNull();
  });

  it("BPA e especialidade com a prévia recusada (403 feature_disabled): sem teto, nenhum alerta, e o Confirmar manda o corpo do 26a", async () => {
    mocked(api.getAuthorizationPreview).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "care_regulation_apac" }, "403"));
    mocked(api.listCareOffers).mockResolvedValue([ offer({ target: ECO, month: "2026-12" }) ]);
    mount(regRequest({ type: "procedure", target: { code: ECO.code, name: ECO.name } }));
    await chooseOffer();
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(1));
    await ready();
    expect(screen.queryByLabelText("Financiamento")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reler a prévia" })).toBeNull();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3 }));
    cleanup();

    mocked(api.authorizeRegulationRequest).mockClear();
    mocked(api.listCareOffers).mockResolvedValue([ offer({ month: "2026-12" }) ]);
    mount(regRequest());
    await chooseOffer();
    await ready();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3 }));
  });

  it("BPA sem a prévia e o POST recusado num campo do financiamento: a frase aparece (sem o campo à vista)", async () => {
    mocked(api.getAuthorizationPreview).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "care_regulation_apac" }, "403"));
    mocked(api.authorizeRegulationRequest).mockRejectedValueOnce(new ApiError(422, { error: "invalid_request", path: "faec_program" }, "422"));
    mocked(api.listCareOffers).mockResolvedValue([ offer({ target: ECO, month: "2026-12" }) ]);
    mount(regRequest({ type: "procedure", target: { code: ECO.code, name: ECO.name } }));
    await chooseOffer();
    await ready();
    confirm();
    expect(await screen.findByText("escolha o programa FAEC da lista")).not.toBeNull();
  });

  it("BPA com a prévia em 500: o alerta e 'Reler a prévia', mas o Confirmar não espera e manda o corpo do 26a", async () => {
    mocked(api.getAuthorizationPreview).mockRejectedValue(new ApiError(500, { error: "internal" }, "500"));
    mocked(api.listCareOffers).mockResolvedValue([ offer({ target: ECO, month: "2026-12" }) ]);
    mount(regRequest({ type: "procedure", target: { code: ECO.code, name: ECO.name } }));
    await chooseOffer();
    expect(await screen.findByRole("button", { name: "Reler a prévia" })).not.toBeNull();
    expect(screen.getByRole("alert")).not.toBeNull();
    await ready();
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3 }));
  });

  it("pedido por laudo com a prévia em 403 feature_disabled: o alerta e o Confirmar bloqueado", async () => {
    mocked(api.getAuthorizationPreview).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "care_regulation_apac" }, "403"));
    mount();
    await chooseOffer();
    expect(await screen.findByRole("button", { name: "Reler a prévia" })).not.toBeNull();
    expect(screen.getByRole("alert")).not.toBeNull();
    expect(confirmButton().disabled).toBe(true);
  });

  it("prévia com 500 no pedido por laudo: a frase e 'Reler a prévia', que chama a prévia uma vez", async () => {
    mocked(api.getAuthorizationPreview).mockRejectedValueOnce(new ApiError(500, { error: "internal" }, "500")).mockResolvedValue(preview());
    mount();
    await chooseOffer();
    const again = await screen.findByRole("button", { name: "Reler a prévia" });
    expect(confirmButton().disabled).toBe(true);
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(1);
    fireEvent.click(again);
    await screen.findByText("R$ 771,34");
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Reler a prévia" })).toBeNull();
    await ready();
  });

  it("FAEC com o programa padrão da prévia: vai no corpo", async () => {
    mocked(api.getAuthorizationPreview).mockImplementation(async (_id: string, q: { financing?: string | null }) =>
      preview({ financing: q.financing ?? "mac", faec_program: q.financing === "faec" ? "030001" : null }));
    mount();
    await chooseOffer();
    await screen.findByText("R$ 771,34");
    text("Financiamento", "faec");
    await waitFor(() => expect((screen.getByLabelText("Programa FAEC") as HTMLSelectElement).value).toBe("030001"));
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1",
      { offer_id: "of1", version: 3, financing: "faec", faec_program: "030001" }));
  });

  it("autorizar: teto esgotado, acima do teto com step-up, um pedido, faixa esgotada e autorizador recusado", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValue(exhaustedPreview());
    let release: (v: RegulationRequest) => void = () => {};
    mocked(api.authorizeRegulationRequest).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    mount();
    await chooseOffer();
    expect(await screen.findByText(REGULATION_APAC_ERRORS.ceiling_exhausted)).not.toBeNull();
    expect(confirmButton().disabled).toBe(true);
    confirm();
    expect(mocked(api.authorizeRegulationRequest)).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Autorizar acima do teto" }));
    const dialog = screen.getByRole("region", { name: "Autorizar acima do teto" });
    expect(within(dialog).getByText(/A autorização passa do teto programado do prestador e fica marcada/)).not.toBeNull();
    // Motivo de 9 caracteres: recusado antes de enviar.
    fireEvent.change(within(dialog).getByLabelText("Motivo para passar do teto"), { target: { value: "curto 123" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar" }));
    expect(await within(dialog).findByText("o motivo precisa de 10 a 500 caracteres")).not.toBeNull();
    expect(mocked(api.authorizeRegulationRequest)).not.toHaveBeenCalled();

    // Duplo clique: um pedido só, com o motivo.
    fireEvent.change(within(dialog).getByLabelText("Motivo para passar do teto"), { target: { value: REASON } });
    const ok = within(dialog).getByRole("button", { name: "Confirmar" });
    fireEvent.click(ok);
    fireEvent.click(ok);
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledTimes(1));
    expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1",
      { offer_id: "of1", version: 3, financing: "mac", ceiling_override_reason: REASON });
    release(authorized({ ceiling_overridden: true }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      "Autorizado em Ambulatório de Especialidades. Número 4126200000015: informe ao prestador para faturar."));
    cleanup();

    // Step-up vencido: volta ao código, sem nova chamada.
    mocked(api.authorizeRegulationRequest).mockReset().mockRejectedValueOnce(new ApiError(401, { error: "mfa_required" }, "401"));
    mount();
    await chooseOffer();
    fireEvent.click(await screen.findByRole("button", { name: "Autorizar acima do teto" }));
    const again = screen.getByRole("region", { name: "Autorizar acima do teto" });
    fireEvent.change(within(again).getByLabelText("Motivo para passar do teto"), { target: { value: REASON } });
    fireEvent.click(within(again).getByRole("button", { name: "Confirmar" }));
    expect(await within(again).findByLabelText("Código do autenticador")).not.toBeNull();
    expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledTimes(1);
    cleanup();

    // Faixa esgotada e autorizador recusado: a frase, sem nova tentativa.
    mocked(api.getAuthorizationPreview).mockClear().mockResolvedValue(preview());
    mocked(api.authorizeRegulationRequest).mockReset()
      .mockRejectedValueOnce(new ApiError(409, { error: "number_range_exhausted" }, "409"))
      .mockRejectedValueOnce(new ApiError(403, { error: "authorizer_not_allowed" }, "403"));
    mount();
    await chooseOffer();
    await screen.findByText("R$ 771,34");
    confirm();
    expect(await screen.findByText(REGULATION_APAC_ERRORS.number_range_exhausted)).not.toBeNull();
    expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Autorizar acima do teto" })).toBeNull();
    confirm();
    expect(await screen.findByText(REGULATION_APAC_ERRORS.authorizer_not_allowed)).not.toBeNull();
    expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledTimes(2);
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onStale).not.toHaveBeenCalled();
  });

  it("acima do teto: a recusa do api no painel, pela frase do 26b", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValue(exhaustedPreview());
    mocked(api.authorizeRegulationRequest).mockRejectedValueOnce(new ApiError(403, { error: "authorizer_not_allowed" }, "403"));
    mount();
    await chooseOffer();
    fireEvent.click(await screen.findByRole("button", { name: "Autorizar acima do teto" }));
    const dialog = screen.getByRole("region", { name: "Autorizar acima do teto" });
    fireEvent.change(within(dialog).getByLabelText("Motivo para passar do teto"), { target: { value: REASON } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar" }));
    expect(await within(dialog).findByText(REGULATION_APAC_ERRORS.authorizer_not_allowed)).not.toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("corrida do teto: 409 relê a prévia uma vez", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValueOnce(preview()).mockResolvedValue(exhaustedPreview());
    mocked(api.authorizeRegulationRequest).mockRejectedValueOnce(new ApiError(409, { error: "ceiling_exhausted" }, "409"));
    mount();
    await chooseOffer();
    await screen.findByText("R$ 10.000,00");
    expect(confirmButton().disabled).toBe(false);
    confirm();
    expect(await screen.findByText(REGULATION_APAC_ERRORS.ceiling_exhausted)).not.toBeNull();
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("R$ 300,00")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Autorizar acima do teto" })).not.toBeNull();
    expect(confirmButton().disabled).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(2);
    expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledTimes(1);
  });

  it("sucesso com número e no modo depois", async () => {
    mount();
    await chooseOffer();
    await screen.findByText("R$ 771,34");
    confirm();
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      "Autorizado em Ambulatório de Especialidades. Número 4126200000015: informe ao prestador para faturar."));
    cleanup();

    mocked(api.authorizeRegulationRequest).mockResolvedValue(authorized({ number: null, stage: "awaiting_review" }));
    mocked(api.getAuthorizationPreview).mockResolvedValue(preview({ numbered: false, fifth_digit: null }));
    mount();
    await chooseOffer();
    await screen.findByText("R$ 771,34");
    expect(screen.queryByText(/Número da faixa/)).toBeNull();
    confirm();
    await waitFor(() => expect(onDone).toHaveBeenLastCalledWith(
      "Acesso liberado em Ambulatório de Especialidades, com o valor reservado. O número sai na Revisão de APAC, depois do atendimento."));
  });

  it("pedido do estado, ppi ou outro financiamento: fora do teto", async () => {
    const outside: AuthorizationPreview = preview({ ceiling_applies: false, ceiling_ok: true, fpo_line: null, balance_cents: null, reserved_cents: null,
      financing: "other", financing_default: "other" });
    mocked(api.getAuthorizationPreview).mockResolvedValue(outside);
    mount();
    await chooseOffer();
    expect(await screen.findByText("fora do teto: sem reserva nesta autorização")).not.toBeNull();
    expect(screen.queryByText("Saldo")).toBeNull();
    expect(screen.queryByText("Reserva desta autorização")).toBeNull();
    expect(screen.queryByText("Autorizar acima do teto")).toBeNull();
    // Q9: o `other`, quando é o padrão, aparece como a opção já escolhida.
    const financing = screen.getByLabelText("Financiamento") as HTMLSelectElement;
    expect(financing.value).toBe("other");
    expect(financing.options[financing.selectedIndex].textContent).toBe("outro financiamento (fora do teto)");
    expect(confirmButton().disabled).toBe(false);
    confirm();
    await waitFor(() => expect(mocked(api.authorizeRegulationRequest)).toHaveBeenCalledWith("rr1", { offer_id: "of1", version: 3, financing: "other" }));
  });

  it("financiamento desconhecido aparece cru, e a linha sem programação diz que fica fora do teto", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValue(preview({ financing: "fundo_x", financing_default: "fundo_x", fpo_line: null }));
    mount();
    await chooseOffer();
    // Q37: o teto vale por financiamento.
    expect(await screen.findByText("sem programação deste financiamento para este prestador: fora do teto")).not.toBeNull();
    const financing = screen.getByLabelText("Financiamento") as HTMLSelectElement;
    expect(financing.value).toBe("fundo_x");
    expect(financing.options[financing.selectedIndex].textContent).toBe("fundo_x");
  });
  it("prévia que falha depois da escolha do financiamento: a frase fica e o Confirmar não envia sem o financiamento", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValueOnce(preview())
      .mockRejectedValue(new ApiError(500, { error: "internal" }, "500"));
    mount();
    await chooseOffer();
    await screen.findByText("R$ 771,34");
    text("Financiamento", "faec");
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).not.toBeNull();
    await waitFor(() => expect(confirmButton().disabled).toBe(true));
    confirm();
    await new Promise((r) => setTimeout(r, 20));
    expect(mocked(api.authorizeRegulationRequest)).not.toHaveBeenCalled();
  });

  it("409 do teto sem a prévia do teto (BPA que ganhou FPO): a frase aparece e a prévia é relida uma vez", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValue(preview({ ceiling_applies: false, fpo_line: null, balance_cents: null, reserved_cents: null,
      financing: "other", financing_default: "other", numbered: false, fifth_digit: null }));
    mocked(api.listCareOffers).mockResolvedValue([ offer({ target: ECO, month: "2026-12" }) ]);
    mocked(api.authorizeRegulationRequest).mockRejectedValueOnce(new ApiError(409, { error: "ceiling_exhausted" }, "409"));
    mount(regRequest({ type: "procedure", target: { code: ECO.code, name: ECO.name } }));
    await chooseOffer();
    await ready();
    confirm();
    expect(await screen.findByText(REGULATION_APAC_ERRORS.ceiling_exhausted)).not.toBeNull();
    await waitFor(() => expect(mocked(api.getAuthorizationPreview)).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText(REGULATION_APAC_ERRORS.ceiling_exhausted).length).toBe(1);
  });

  it("número da faixa: o nome do 5º dígito com o dígito; dígito desconhecido cru", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValueOnce(preview({ fifth_digit: "7" })).mockResolvedValue(preview({ fifth_digit: "3" }));
    mount();
    await chooseOffer();
    expect(await screen.findByText("Número da faixa: OCI (7)")).not.toBeNull();
    cleanup();
    mount();
    await chooseOffer();
    expect(await screen.findByText("Número da faixa: 3")).not.toBeNull();
  });

  it("acima do teto: cota esgotada limpa a oferta e relê as ofertas, como no Confirmar", async () => {
    mocked(api.getAuthorizationPreview).mockResolvedValue(exhaustedPreview());
    mocked(api.authorizeRegulationRequest).mockRejectedValueOnce(new ApiError(409, { error: "quota_exhausted" }, "409"));
    mount();
    await chooseOffer();
    fireEvent.click(await screen.findByRole("button", { name: "Autorizar acima do teto" }));
    const dialog = screen.getByRole("region", { name: "Autorizar acima do teto" });
    fireEvent.change(within(dialog).getByLabelText("Motivo para passar do teto"), { target: { value: REASON } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(QUOTA_EXHAUSTED_TEXT)).not.toBeNull();
    await waitFor(() => expect(mocked(api.listCareOffers)).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("region", { name: "Autorizar acima do teto" })).toBeNull();
    expect((screen.getByLabelText(/Ambulatório de Especialidades/) as HTMLInputElement).checked).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
  });
});
