// Módulo 27 insumos, Task 4: a entrada recebe o material ("Insumo") onde cabe e manda a linha com a chave do insumo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/api")>()), fetchCurrentSession: vi.fn(),
  searchPharmacyItems: vi.fn(), recordReceipt: vi.fn(), recordOpening: vi.fn(), getBnafarDomains: vi.fn(), listObmPresentations: vi.fn() }));
import * as api from "../../lib/api";
import { ReceiptForm } from "./ReceiptForm";
import { renderWithProviders } from "../../test/campaignFixtures";
import { AMOXI, CENTRAL, TODAY27, stockLot } from "../../test/pharmacyFixtures";
import { VC_LOCATION, VECTOR_ITEM } from "../../test/vectorControlFixtures";
import { BNAFAR_DOMAINS } from "../../test/bnafarFixtures";
import { STRIP, supplyUser } from "../../test/suppliesFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const NO_DOMAINS = { ...BNAFAR_DOMAINS, enabled_domains: [] };

function setup(over: { location?: typeof CENTRAL; mode?: "receipt" | "opening"; features?: string[]; domains?: typeof BNAFAR_DOMAINS } = {}) {
  mocked(api.getBnafarDomains).mockResolvedValue(over.domains ?? NO_DOMAINS);
  mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "stock_keeper" ], over.features));
  return renderWithProviders(<ReceiptForm location={over.location ?? CENTRAL} mode={over.mode ?? "receipt"} today={TODAY27} delayMs={0} onDone={() => undefined} />);
}
const doc = () => { text("Número do documento", "NF 1234"); text("Fornecedor ou doador", "Distribuidora Sul"); };

describe("ReceiptForm: insumo na entrada", () => {
  beforeEach(() => {
    for (const fn of [ api.recordReceipt, api.recordOpening, api.searchPharmacyItems, api.getBnafarDomains, api.listObmPresentations ]) mocked(fn).mockReset();
    mocked(api.searchPharmacyItems).mockImplementation(async (_q: string, kind?: string) => (kind === "vector_control" ? [ VECTOR_ITEM ] : kind === "supply" ? [ STRIP ] : [ AMOXI ]));
    mocked(api.listObmPresentations).mockResolvedValue([]);
    mocked(api.recordReceipt).mockResolvedValue({ id: "r1", location: CENTRAL, kind: "invoice", items: [ { lot: stockLot(), quantity: "10" } ], at: "2026-10-29T09:00:00-03:00" });
    mocked(api.recordOpening).mockResolvedValue({ id: "r2", location: CENTRAL, kind: "opening", items: [ { lot: stockLot(), quantity: "10" } ], at: "2026-10-29T09:00:00-03:00" });
  });

  it("com pharmacy_supplies: Insumo busca com 'supply'; a nota leva um medicamento e uma tira, cada um com a sua chave", async () => {
    setup();
    fireEvent.click(await screen.findByRole("tab", { name: "Insumo" }));
    text("Buscar material", "tira");
    const pick = await screen.findByRole("button", { name: "Tira reagente para glicemia capilar · unidade" });
    expect(screen.getByText("tira de glicemia")).not.toBeNull();
    fireEvent.click(pick);
    expect(mocked(api.searchPharmacyItems)).toHaveBeenCalledWith("tira", "supply");
    fireEvent.click(screen.getByRole("tab", { name: "Medicamento" }));
    text("Buscar medicamento", "amox");
    fireEvent.click(await screen.findByRole("button", { name: "Amoxicilina 500 mg cápsula · cápsula" }));
    doc();
    const T = "Tira reagente para glicemia capilar"; const A = "Amoxicilina 500 mg cápsula";
    text(`Lote — ${T}`, "TR2611"); text(`Validade — ${T}`, "2027-06-30"); fireEvent.click(screen.getByLabelText(`Por embalagem — ${T}`));
    text(`Unidades por embalagem — ${T}`, "50"); text(`Embalagens — ${T}`, "4");
    text(`Lote — ${A}`, "AMX1"); text(`Validade — ${A}`, "2027-06-30"); text(`Quantidade (cápsula) — ${A}`, "10");
    fireEvent.click(screen.getByRole("button", { name: "Registrar entrada" }));
    await waitFor(() => expect(mocked(api.recordReceipt)).toHaveBeenCalledTimes(1));
    expect(mocked(api.recordReceipt)).toHaveBeenCalledWith({ location_id: "l1", document: { kind: "invoice", number: "NF 1234", supplier: "Distribuidora Sul" },
      items: [
        { supply_catalog_item_id: "sc1", lot_number: "TR2611", expires_on: "2027-06-30", quantity: "200", package: { units_per_package: 50, packages: 4 } },
        { catalog_item_id: "ci1", lot_number: "AMX1", expires_on: "2027-06-30", quantity: "10" } ] });
  });

  it("insumo vazio: 'nenhum material encontrado'", async () => {
    setup();
    mocked(api.searchPharmacyItems).mockResolvedValue([]);
    fireEvent.click(await screen.findByRole("tab", { name: "Insumo" }));
    text("Buscar material", "zzz");
    expect(await screen.findByText("nenhum material encontrado")).not.toBeNull();
  });

  it("abertura: o Insumo também aparece e a linha vai na abertura", async () => {
    setup({ mode: "opening" });
    fireEvent.click(await screen.findByRole("tab", { name: "Insumo" }));
    text("Buscar material", "tira");
    fireEvent.click(await screen.findByRole("button", { name: "Tira reagente para glicemia capilar · unidade" }));
    text("Lote", "TR1"); text("Validade", "2027-06-30"); text("Quantidade (unidade)", "100");
    fireEvent.click(screen.getByRole("button", { name: "Registrar abertura" }));
    await waitFor(() => expect(mocked(api.recordOpening)).toHaveBeenCalledWith({ location_id: "l1",
      items: [ { supply_catalog_item_id: "sc1", lot_number: "TR1", expires_on: "2027-06-30", quantity: "100" } ] }));
  });

  it("BNAFAR ligada: a linha do insumo pede os campos do lote como o medicamento, sem AMPP, e não manda ampp_code", async () => {
    setup({ domains: BNAFAR_DOMAINS });
    fireEvent.click(await screen.findByRole("tab", { name: "Insumo" }));
    text("Buscar material", "tira");
    fireEvent.click(await screen.findByRole("button", { name: "Tira reagente para glicemia capilar · unidade" }));
    doc();
    text("Lote", "TR1"); text("Validade", "2027-06-30"); text("Quantidade (unidade)", "100");
    expect(screen.getByLabelText("Valor unitário (R$)")).not.toBeNull();
    expect(screen.queryByLabelText("Apresentação (AMPP)")).toBeNull();
    expect(screen.queryByText(/ainda não tem VMP no catálogo/)).toBeNull();
    text("Valor unitário (R$)", "0,50"); text("CNPJ do fabricante", "11.222.333/0001-81"); text("Registro ANVISA", "1234567890123"); text("Programa de saúde", "AF");
    fireEvent.click(screen.getByRole("button", { name: "Registrar entrada" }));
    await waitFor(() => expect(mocked(api.recordReceipt)).toHaveBeenCalledTimes(1));
    const [ body ] = mocked(api.recordReceipt).mock.calls[0];
    expect(body.items).toEqual([ { supply_catalog_item_id: "sc1", lot_number: "TR1", expires_on: "2027-06-30", quantity: "100", unit_price_cents: 50,
      manufacturer_cnpj: "11222333000181", anvisa_registration: "1234567890123", health_program: "AF" } ]);
  });

  it("sem pharmacy_supplies: nenhum seletor; só a busca de medicamento", async () => {
    setup({ features: [ "pharmacy", "clinical_record" ] });
    await screen.findByLabelText("Buscar medicamento");
    await waitFor(() => expect(mocked(api.fetchCurrentSession)).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("tab", { name: "Insumo" })).toBeNull();
    expect(screen.queryByLabelText("Buscar material")).toBeNull();
  });

  it("local vector_control: nenhum seletor, e a busca de campo segue com 'vector_control'", async () => {
    setup({ location: VC_LOCATION as typeof CENTRAL, features: [ "pharmacy", "pharmacy_supplies", "vector_control" ] });
    text("Buscar produto de controle vetorial", "pyri");
    await screen.findByRole("button", { name: "Pyriproxyfen 0,5% G · g" });
    expect(mocked(api.searchPharmacyItems)).toHaveBeenCalledWith("pyri", "vector_control");
    expect(screen.queryByRole("tab", { name: "Insumo" })).toBeNull();
  });
});
