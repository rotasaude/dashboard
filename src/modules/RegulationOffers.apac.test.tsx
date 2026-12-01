import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listCareProviders: vi.fn(), listCareOffers: vi.fn(), createCareOffer: vi.fn(), listAllUnits: vi.fn(), searchRegulationTargets: vi.fn() }));
import * as api from "../lib/api";
import { RegulationOffers } from "./RegulationOffers";
import { renderWithProviders } from "../test/campaignFixtures";
import { CARDIO, ECO, TODAY26, offer, provider } from "../test/regulationFixtures";
import { APAC_FEATURES, CATARATA, apacUser } from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function setup(features: string[]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser([ "municipal_admin" ], features));
  mocked(api.listCareProviders).mockResolvedValue([ provider() ]);
  mocked(api.listAllUnits).mockResolvedValue([]);
  mocked(api.listCareOffers).mockResolvedValue([ offer() ]);
  mocked(api.createCareOffer).mockResolvedValue(offer());
}

describe("RegulationOffers: alvo por laudo (26b)", () => {
  beforeEach(() => {
    for (const fn of [ api.listCareProviders, api.listCareOffers, api.createCareOffer, api.listAllUnits, api.searchRegulationTargets ]) mocked(fn).mockReset();
  });

  it("com o interruptor, APAC busca com kind=apac e cria a oferta", async () => {
    setup(APAC_FEATURES);
    mocked(api.searchRegulationTargets).mockResolvedValue([ CATARATA ]);
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    fireEvent.click(await screen.findByRole("button", { name: "Nova oferta" }));
    text("Tipo do alvo", "procedure");
    text("Instrumento", "apac");
    text("Prestador", "pr1"); text("Quantidade no mês", "5");
    text("Especialidade ou procedimento", "facoemulsificação");
    fireEvent.click(await screen.findByRole("button", { name: /0405050372/ }));
    expect(mocked(api.searchRegulationTargets)).toHaveBeenLastCalledWith("facoemulsificação", "procedure", "apac");
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mocked(api.createCareOffer)).toHaveBeenCalledWith({ provider_id: "pr1", target_type: "procedure",
      target_code: "0405050372", month: "2026-10", quantity: 5 }));
  });

  it("o instrumento só existe no procedimento; BPA busca como o 26a", async () => {
    setup(APAC_FEATURES);
    mocked(api.searchRegulationTargets).mockResolvedValue([ ECO ]);
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    fireEvent.click(await screen.findByRole("button", { name: "Nova oferta" }));
    expect(screen.queryByLabelText("Instrumento")).toBeNull();
    text("Tipo do alvo", "procedure");
    text("Especialidade ou procedimento", "eco");
    await screen.findByRole("button", { name: /0205010032/ });
    expect(mocked(api.searchRegulationTargets)).toHaveBeenLastCalledWith("eco", "procedure");
  });

  it("sem o interruptor, o formulário de hoje", async () => {
    setup([ "care_regulation", "clinical_record" ]);
    mocked(api.searchRegulationTargets).mockResolvedValue([ CARDIO ]);
    renderWithProviders(<RegulationOffers today={TODAY26} />);
    fireEvent.click(await screen.findByRole("button", { name: "Nova oferta" }));
    text("Tipo do alvo", "procedure");
    expect(screen.queryByLabelText("Instrumento")).toBeNull();
  });
});
