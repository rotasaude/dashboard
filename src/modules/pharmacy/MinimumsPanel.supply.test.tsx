// Módulo 27 insumos, Task 4 (B6): os mínimos mandam a lista inteira; sem o interruptor, sem as linhas de insumo (o api as preserva).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/api")>()), fetchCurrentSession: vi.fn(),
  getMinimums: vi.fn(), putMinimums: vi.fn(), searchPharmacyItems: vi.fn() }));
import * as api from "../../lib/api";
import type { StockMinimum } from "../../lib/api";
import { MinimumsPanel } from "./MinimumsPanel";
import { renderWithProviders } from "../../test/campaignFixtures";
import { AMOXI, UBS_FARM } from "../../test/pharmacyFixtures";
import { LANCET, STRIP, supplyUser } from "../../test/suppliesFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const LOC = { ...UBS_FARM, roles: [ "stock_keeper" ] };
const S = "Tira reagente para glicemia capilar"; const L = "Lanceta para punção digital";
const med: StockMinimum = { catalog_item_id: "ci1", minimum: "50", item: AMOXI };
const strip: StockMinimum = { catalog_item_id: null, supply_catalog_item_id: "sc1", minimum: "300", item: STRIP };
const lancet: StockMinimum = { catalog_item_id: null, supply_catalog_item_id: "sc2", minimum: "200", item: LANCET };
const min = (name: string, unit: string) => screen.getByLabelText(`Mínimo de ${name} (${unit})`);

function setup(features?: string[]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "stock_keeper" ], features));
  return renderWithProviders(<MinimumsPanel location={LOC} />);
}

describe("MinimumsPanel: insumo", () => {
  beforeEach(() => {
    for (const fn of [ api.getMinimums, api.putMinimums, api.searchPharmacyItems ]) mocked(fn).mockReset();
    mocked(api.getMinimums).mockResolvedValue([ med, strip, lancet ]);
    mocked(api.putMinimums).mockImplementation(async (_id: string, rows: { minimum: string }[]) => rows.map((_, i) => [ med, strip, lancet ][i] ?? med));
    mocked(api.searchPharmacyItems).mockResolvedValue([ STRIP ]);
  });

  it("(a) ligado: editar uma tira não toca a lanceta; o corpo leva as duas e o medicamento", async () => {
    setup();
    await screen.findByLabelText(`Mínimo de ${S} (unidade)`);
    fireEvent.change(min(S, "unidade"), { target: { value: "500" } });
    expect((min(L, "unidade") as HTMLInputElement).value).toBe("200");
    fireEvent.click(screen.getByRole("button", { name: "Salvar mínimos" }));
    await waitFor(() => expect(mocked(api.putMinimums)).toHaveBeenCalledWith("l2", [
      { catalog_item_id: "ci1", minimum: "50" }, { supply_catalog_item_id: "sc1", minimum: "500" }, { supply_catalog_item_id: "sc2", minimum: "200" } ]));
  });

  it("remover uma tira não remove a lanceta", async () => {
    setup();
    await screen.findByLabelText(`Mínimo de ${S} (unidade)`);
    fireEvent.click(screen.getByRole("button", { name: `Remover ${S}` }));
    expect(screen.queryByLabelText(`Mínimo de ${S} (unidade)`)).toBeNull();
    expect(screen.queryByLabelText(`Mínimo de ${L} (unidade)`)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar mínimos" }));
    await waitFor(() => expect(mocked(api.putMinimums)).toHaveBeenCalledWith("l2", [
      { catalog_item_id: "ci1", minimum: "50" }, { supply_catalog_item_id: "sc2", minimum: "200" } ]));
  });

  it("acrescentar uma tira pelo 'Acrescentar material' manda supply_catalog_item_id", async () => {
    mocked(api.getMinimums).mockResolvedValue([ med ]);
    setup();
    fireEvent.change(await screen.findByLabelText("Acrescentar material"), { target: { value: "tira" } });
    fireEvent.click(await screen.findByRole("button", { name: `${S} · unidade` }));
    expect(mocked(api.searchPharmacyItems)).toHaveBeenCalledWith("tira", "supply");
    fireEvent.change(min(S, "unidade"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar mínimos" }));
    await waitFor(() => expect(mocked(api.putMinimums)).toHaveBeenCalledWith("l2", [ { catalog_item_id: "ci1", minimum: "50" }, { supply_catalog_item_id: "sc1", minimum: "500" } ]));
  });

  it("a mesma tira não entra duas vezes", async () => {
    setup();
    fireEvent.change(await screen.findByLabelText("Acrescentar material"), { target: { value: "tira" } });
    fireEvent.click(await screen.findByRole("button", { name: `${S} · unidade` }));
    expect((await screen.findByText(`${S} já está na lista`))).not.toBeNull();
    expect(screen.getAllByLabelText(`Mínimo de ${S} (unidade)`)).toHaveLength(1);
  });

  it("recusa do api com path: a frase diz o material da linha enviada", async () => {
    mocked(api.putMinimums).mockRejectedValueOnce(new api.ApiError(422, { error: "invalid_request", path: "minimums[1].supply_catalog_item_id" }, "422"));
    setup();
    await screen.findByLabelText(`Mínimo de ${S} (unidade)`);
    fireEvent.click(screen.getByRole("button", { name: "Salvar mínimos" }));
    expect((await screen.findByRole("alert")).textContent).toContain(`${S}: `);
  });

  it("(b2) desligado, com o insumo antes do medicamento: minimums[0] da recusa nomeia o medicamento (índice do corpo enviado)", async () => {
    mocked(api.getMinimums).mockResolvedValue([ strip, med ]);
    mocked(api.putMinimums).mockRejectedValueOnce(new api.ApiError(422, { error: "invalid_request", path: "minimums[0].catalog_item_id" }, "422"));
    setup([ "pharmacy", "clinical_record" ]);
    await screen.findByLabelText("Mínimo de Amoxicilina 500 mg cápsula (cápsula)");
    fireEvent.click(screen.getByRole("button", { name: "Salvar mínimos" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Amoxicilina 500 mg cápsula: ");
    expect(alert.textContent).not.toContain(`${S}: `);
    expect(mocked(api.putMinimums)).toHaveBeenCalledWith("l2", [ { catalog_item_id: "ci1", minimum: "50" } ]);
  });

  it("(b) desligado: a tira aparece sem campo nem botão, e o corpo só leva medicamento", async () => {
    setup([ "pharmacy", "clinical_record" ]);
    await screen.findByLabelText("Mínimo de Amoxicilina 500 mg cápsula (cápsula)");
    expect(screen.getByText(S)).not.toBeNull();
    expect(screen.queryByLabelText(`Mínimo de ${S} (unidade)`)).toBeNull();
    expect(screen.queryByRole("button", { name: `Remover ${S}` })).toBeNull();
    expect(screen.queryByLabelText("Acrescentar material")).toBeNull();
    fireEvent.change(min("Amoxicilina 500 mg cápsula", "cápsula"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar mínimos" }));
    await waitFor(() => expect(mocked(api.putMinimums)).toHaveBeenCalledWith("l2", [ { catalog_item_id: "ci1", minimum: "60" } ]));
  });
});
