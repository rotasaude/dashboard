import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listCareProviders: vi.fn(), createCareProvider: vi.fn(), updateCareProvider: vi.fn(), listCareOffers: vi.fn(), createCareOffer: vi.fn(),
  updateCareOffer: vi.fn(), listAllUnits: vi.fn(), searchRegulationTargets: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { RegulationOffers, OFFER_NOT_IN_MONTH_TEXT, OTHER_MONTH_TEXT } from "./RegulationOffers";
import { renderWithProviders } from "../test/campaignFixtures";
import { AMB_ESPEC, CARDIO, ECO, TODAY26, offer, provider, regUser } from "../test/regulationFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const offersPanel = async () => within(await screen.findByRole("region", { name: /^Ofertas e cotas de/ }));
const providersPanel = async () => within(await screen.findByRole("region", { name: "Prestadores" }));
const of3 = (over = {}) => offer({ id: "of3", target: ECO, quantity: 6, used: 2, available: 4, performer_cbo: null, ...over });

async function openEco(cbo: string | null = null) {
  mocked(api.listCareOffers).mockResolvedValue([ of3({ performer_cbo: cbo }) ]);
  renderWithProviders(<RegulationOffers today={TODAY26} />);
  const row = await (await offersPanel()).findByRole("row", { name: /Ecocardiografia/ });
  fireEvent.click(within(row).getByRole("button", { name: "Editar oferta" }));
}
const review = () => fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
const confirm = async () => fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));

async function newProcedureOffer(cbo?: string) {
  renderWithProviders(<RegulationOffers today={TODAY26} />);
  fireEvent.click(await screen.findByRole("button", { name: "Nova oferta" }));
  text("Prestador", "pr1"); text("Tipo do alvo", "procedure"); text("Quantidade no mês", "6");
  mocked(api.searchRegulationTargets).mockResolvedValue([ ECO ]);
  text("Especialidade ou procedimento", "eco");
  fireEvent.click(await screen.findByRole("button", { name: /0205010032 — Ecocardiografia/ }));
  if (cbo !== undefined) text("CBO do executante", cbo);
}

describe("RegulationOffers — CBO do executante", () => {
  beforeEach(() => {
    for (const fn of [ api.createCareProvider, api.updateCareProvider, api.createCareOffer, api.updateCareOffer, api.listCareOffers, api.listAllUnits, api.listCareProviders ]) mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(regUser([ "municipal_admin" ]));
    mocked(api.listCareProviders).mockResolvedValue([ provider(), provider({ id: "pr2", name: "Clínica do Coração", cnes: "7654321", kind: "contracted", health_unit: null, default_performer_cbo: "225250" }) ]);
    mocked(api.listAllUnits).mockResolvedValue([ { ...AMB_ESPEC, kind: "other", active: true } ]);
    mocked(api.listCareOffers).mockResolvedValue([ offer(), of3() ]);
    mocked(api.searchRegulationTargets).mockResolvedValue([ CARDIO ]);
    mocked(api.createCareOffer).mockResolvedValue(offer({ target: ECO, performer_cbo: null }));
    mocked(api.updateCareOffer).mockResolvedValue(of3());
    mocked(api.updateCareProvider).mockResolvedValue(provider());
  });

  it("criar oferta de procedimento com CBO formatado manda só os dígitos", async () => {
    await newProcedureOffer("2251-20");
    review(); await confirm();
    await waitFor(() => expect(mocked(api.createCareOffer)).toHaveBeenCalledWith({ provider_id: "pr1", target_type: "procedure",
      target_code: "0205010032", month: "2026-10", quantity: 6, performer_cbo: "225120" }));
  });

  it("CBO com 5 dígitos é recusado antes da confirmação, sem chamada", async () => {
    await newProcedureOffer("22512");
    review();
    expect((await screen.findByRole("alert")).textContent).toBe("o CBO tem 6 dígitos");
    expect(mocked(api.createCareOffer)).not.toHaveBeenCalled();
  });

  it("CBO em branco: o corpo vai sem a chave, e a frase de sucesso mostra o CBO herdado que a resposta trouxer", async () => {
    mocked(api.createCareOffer).mockResolvedValue(offer({ target: ECO, performer_cbo: "225125" }));
    await newProcedureOffer();
    review(); await confirm();
    await waitFor(() => expect(mocked(api.createCareOffer)).toHaveBeenCalled());
    expect("performer_cbo" in mocked(api.createCareOffer).mock.calls[0][0]).toBe(false);
    expect((await screen.findByRole("status")).textContent).toBe("Oferta criada. CBO do executante: 225125.");
  });

  it("oferta de especialidade não tem o campo", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    fireEvent.click(await screen.findByRole("button", { name: "Nova oferta" }));
    expect(screen.queryByLabelText("CBO do executante")).toBeNull();
    text("Tipo do alvo", "procedure");
    expect(screen.queryByLabelText("CBO do executante")).not.toBeNull();
    text("Tipo do alvo", "specialty");
    expect(screen.queryByLabelText("CBO do executante")).toBeNull();
  });

  it("editar só o CBO manda só o CBO; apagar manda null; só a quantidade manda só a quantidade", async () => {
    await openEco();
    text("CBO do executante", "225120");
    review(); await confirm();
    await waitFor(() => expect(mocked(api.updateCareOffer)).toHaveBeenLastCalledWith("of3", { performer_cbo: "225120" }));
    cleanup();
    mocked(api.updateCareOffer).mockClear();
    await openEco("225120");
    text("CBO do executante", "");
    review(); await confirm();
    await waitFor(() => expect(mocked(api.updateCareOffer)).toHaveBeenLastCalledWith("of3", { performer_cbo: null }));
    cleanup();
    mocked(api.updateCareOffer).mockClear();
    await openEco("225120");
    text("Quantidade no mês", "7");
    review(); await confirm();
    await waitFor(() => expect(mocked(api.updateCareOffer)).toHaveBeenLastCalledWith("of3", { quantity: 7 }));
  });

  it("editar sem mudar nada: 'nada mudou' considera a quantidade e o CBO", async () => {
    await openEco("225120");
    review();
    expect((await screen.findByRole("alert")).textContent).toBe("nada mudou: a quantidade e o CBO são os mesmos");
    expect(mocked(api.updateCareOffer)).not.toHaveBeenCalled();
  });

  it("quantity_below_used recusa e a tela mantém o CBO digitado", async () => {
    mocked(api.updateCareOffer).mockRejectedValue(new ApiError(422, { error: "quantity_below_used", used: 2 }, "x"));
    await openEco();
    text("Quantidade no mês", "1"); text("CBO do executante", "225120");
    review(); await confirm();
    expect(await screen.findByText("a quantidade não pode ficar abaixo do que já foi autorizado no mês (2)")).not.toBeNull();
    expect((screen.getByLabelText("CBO do executante") as HTMLInputElement).value).toBe("225120");
  });

  it("invalid_cbo do api vira a frase do CBO", async () => {
    mocked(api.updateCareOffer).mockRejectedValue(new ApiError(422, { error: "invalid_cbo", path: "performer_cbo" }, "x"));
    await openEco();
    text("CBO do executante", "225120");
    review(); await confirm();
    expect(await screen.findByText("o CBO tem 6 dígitos")).not.toBeNull();
  });

  it("prestador: o CBO padrão vai em default_performer_cbo; vazio vai null; curto é recusado", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    const line = await (await providersPanel()).findByRole("row", { name: /Clínica do Coração/ });
    expect(line.textContent).toContain("225250");
    fireEvent.click(within(line).getByRole("button", { name: "Editar" }));
    expect((screen.getByLabelText("CBO do executante") as HTMLInputElement).value).toBe("225250");
    text("CBO do executante", "2252");
    review();
    expect((await screen.findByRole("alert")).textContent).toBe("o CBO tem 6 dígitos");
    text("CBO do executante", "2251-20");
    review(); await confirm();
    await waitFor(() => expect(mocked(api.updateCareProvider)).toHaveBeenLastCalledWith("pr2", { name: "Clínica do Coração", cnes: "7654321",
      kind: "contracted", active: true, ibge_code: null, default_performer_cbo: "225120" }));
  });

  it("prestador: campo vazio manda default_performer_cbo null", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    const line = await (await providersPanel()).findByRole("row", { name: /Clínica do Coração/ });
    fireEvent.click(within(line).getByRole("button", { name: "Editar" }));
    text("CBO do executante", "");
    review(); await confirm();
    await waitFor(() => expect(mocked(api.updateCareProvider)).toHaveBeenLastCalledWith("pr2", expect.objectContaining({ default_performer_cbo: null })));
  });

  it("colunas: procedimento mostra o CBO ou —; especialidade, 'do alvo'", async () => {
    mocked(api.listCareOffers).mockResolvedValue([ offer(), of3({ performer_cbo: "225120" }), of3({ id: "of4", performer_cbo: null }) ]);
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    const panel = await offersPanel();
    const rows = await panel.findAllByRole("row");
    const eco = rows.filter((r) => /Ecocardiografia/.test(r.textContent ?? ""));
    expect(eco[0].textContent).toContain("225120");
    expect(eco[1].textContent).toContain("—");
    expect(rows.find((r) => /Cardiologia/.test(r.textContent ?? ""))?.textContent).toContain("do alvo");
  });

  it("atalho com a oferta no mês corrente abre 'Editar a oferta'", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} focus={{ offerId: "of3" }} />);
    const editor = await screen.findByRole("region", { name: "Editar a oferta" });
    expect(editor.textContent).toContain("Ecocardiografia");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("atalho com o mês de outra data abre a tela naquele mês e a oferta achada nele", async () => {
    mocked(api.listCareOffers).mockImplementation(async ({ month }: { month: string }) => month === "2026-11" ? [ of3({ month: "2026-11" }) ] : []);
    renderWithProviders(<RegulationOffers today={TODAY26} focus={{ offerId: "of3", month: "2026-11" }} />);
    expect(await screen.findByRole("region", { name: "Editar a oferta" })).not.toBeNull();
    expect(screen.getByText("Ofertas e cotas de novembro de 2026")).not.toBeNull();
    expect(mocked(api.listCareOffers)).toHaveBeenCalledWith({ month: "2026-11" });
    expect(screen.queryByText(OTHER_MONTH_TEXT)).toBeNull();
  });

  it("atalho sem o mês e oferta fora do mês corrente: a frase do mês desconhecido e o prestador abre", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} focus={{ offerId: "ofX", providerId: "pr2" }} />);
    expect((await screen.findByRole("status")).textContent).toBe("não foi possível saber o mês da oferta: escolha o mês em Ver o mês, ou corrija o CBO padrão do prestador");
    expect(await screen.findByRole("region", { name: "Editar prestador" })).not.toBeNull();
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Clínica do Coração");
    expect(screen.queryByRole("region", { name: "Editar a oferta" })).toBeNull();
  });

  it("atalho com o mês e a oferta ausente nele: o aviso da oferta não encontrada e o prestador abre (Q33, item 74)", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} focus={{ offerId: "ofX", providerId: "pr2", month: "2026-10" }} />);
    expect((await screen.findByRole("status")).textContent)
      .toBe("a oferta do atalho não foi encontrada neste mês: confira em Ver o mês, ou corrija o CBO padrão do prestador");
    expect(screen.getByText(OFFER_NOT_IN_MONTH_TEXT)).not.toBeNull();
    expect(await screen.findByRole("region", { name: "Editar prestador" })).not.toBeNull();
    expect(screen.queryByText(OTHER_MONTH_TEXT)).toBeNull();
  });

  it("atalho com o mês, a oferta ausente nele e sem o prestador: só o aviso, nenhum editor", async () => {
    renderWithProviders(<RegulationOffers today={TODAY26} focus={{ offerId: "ofX", month: "2026-10" }} />);
    expect((await screen.findByRole("status")).textContent).toBe(OFFER_NOT_IN_MONTH_TEXT);
    expect(screen.queryByRole("region", { name: "Editar prestador" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Editar a oferta" })).toBeNull();
  });

  it("o regulador vê a coluna e não vê 'Editar oferta' nem abre editor pelo atalho", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(regUser([ "care_regulator" ]));
    renderWithProviders(<RegulationOffers today={TODAY26} focus={{ offerId: "of3" }} />);
    await (await offersPanel()).findByRole("row", { name: /Ecocardiografia/ });
    expect(screen.getAllByText("CBO do executante").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Editar oferta" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Editar a oferta" })).toBeNull();
  });
});
