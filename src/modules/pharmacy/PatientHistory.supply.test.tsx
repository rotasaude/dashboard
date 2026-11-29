// src/modules/pharmacy/PatientHistory.supply.test.tsx
// Módulo 27 insumos, Task 8: o histórico mostra a retirada pela inscrição ("programa <Diabetes>", "retirada por <nome>"), a bolsa de
// estomia não tem "Registrar devolução" (decisão 17), a devolução da tira relê o saldo da cota e a recusa do api tem frase.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/api")>()), fetchCurrentSession: vi.fn(),
  listDispensations: vi.fn(), listMyPharmacyLocations: vi.fn(), recordReturn: vi.fn() }));
import * as api from "../../lib/api";
import { ApiError } from "../../lib/api";
import { SUPPLY_ENROLLMENTS_KEY } from "../../lib/supplies";
import { PatientHistory } from "./PatientHistory";
import { renderWithProviders } from "../../test/campaignFixtures";
import { UBS_FARM, dispensation, phUser } from "../../test/pharmacyFixtures";
import { OSTOMY_BAG, STRIP, supplyDispensation } from "../../test/suppliesFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const REASON = "o paciente trocou de marca de tira";

// Uma retirada com a tira (di9) e a bolsa (di10), pela inscrição, retirada por terceiro.
const BASE = supplyDispensation();
const withBag = () => supplyDispensation({
  collector: { name: "Pedro Lima" },
  items: [ BASE.items[0], { ...BASE.items[0], id: "di10", supply_catalog_item_id: "sc3", item: OSTOMY_BAG, lot_id: "lt10",
    lot: { id: "lt10", lot_number: "BG2611", expires_on: "2027-06-30" }, quantity: "30.00" } ]
});

describe("PatientHistory: insumos", () => {
  beforeEach(() => {
    for (const fn of [ api.listDispensations, api.recordReturn, api.listMyPharmacyLocations ]) mocked(fn).mockReset();
    window.localStorage.clear(); window.sessionStorage.clear();
    mocked(api.fetchCurrentSession).mockResolvedValue(phUser([ "pharmacist" ]));
    mocked(api.listMyPharmacyLocations).mockResolvedValue([ UBS_FARM ]);
    mocked(api.listDispensations).mockResolvedValue({ dispensations: [ withBag() ], next_before: null });
  });

  const openForm = async () => {
    const view = renderWithProviders(<PatientHistory patientId="pa1" />);
    fireEvent.click(await screen.findByRole("button", { name: `Registrar devolução de ${STRIP.name}` }));
    await screen.findByRole("form", { name: "Registrar devolução" });
    return view;
  };

  it("a retirada pela inscrição mostra o programa e quem retirou; a bolsa não tem botão e a tira tem", async () => {
    renderWithProviders(<PatientHistory patientId="pa1" />);
    const row = await screen.findByRole("row", { name: /26\/11\/2026/ });
    expect(row.textContent).toContain("programa Diabetes");
    expect(row.textContent).toContain("retirada por Pedro Lima");
    expect(row.textContent).toContain(`${STRIP.name} — 50 (lote TR2611)`);
    expect(await screen.findByRole("button", { name: `Registrar devolução de ${STRIP.name}` })).not.toBeNull();
    expect(screen.queryByRole("button", { name: `Registrar devolução de ${OSTOMY_BAG.name}` })).toBeNull();
  });

  it("a retirada do próprio paciente não tem \"retirada por\"; a estomia mostra \"programa Estomia\"", async () => {
    mocked(api.listDispensations).mockResolvedValue({ next_before: null, dispensations: [
      supplyDispensation({ supply_enrollment: { id: "se2", program: "ostomy" }, collector: null }) ] });
    renderWithProviders(<PatientHistory patientId="pa1" />);
    const row = await screen.findByRole("row", { name: /26\/11\/2026/ });
    expect(row.textContent).toContain("programa Estomia");
    expect(row.textContent).not.toContain("retirada por");
  });

  it("a dispensação por receita do 27a continua igual: sem programa nem terceiro", async () => {
    mocked(api.listDispensations).mockResolvedValue({ dispensations: [ dispensation() ], next_before: null });
    renderWithProviders(<PatientHistory patientId="pa1" />);
    const row = await screen.findByRole("row", { name: /29\/10\/2026/ });
    expect(row.textContent).not.toContain("programa");
    expect(row.textContent).not.toContain("retirada por");
    expect(await screen.findByRole("button", { name: "Registrar devolução de Amoxicilina 500 mg cápsula" })).not.toBeNull();
  });

  it("devolver 10 tiras: o corpo leva o dispensation_item_id e a cota (SUPPLY_ENROLLMENTS_KEY) é relida", async () => {
    mocked(api.recordReturn).mockResolvedValue(supplyDispensation({ collector: { name: "Pedro Lima" },
      items: [ { ...BASE.items[0], returned_total: "10.00" }, withBag().items[1] ] }));
    const { client } = await openForm();
    client.setQueryData([ SUPPLY_ENROLLMENTS_KEY, "pa1" ], { items: [] });
    expect(client.getQueryState([ SUPPLY_ENROLLMENTS_KEY, "pa1" ])?.isInvalidated).toBe(false);
    text("Quantidade a devolver", "10"); text("Motivo da devolução", REASON);
    fireEvent.click(screen.getByRole("button", { name: "Registrar devolução" }));
    await waitFor(() => expect(mocked(api.recordReturn)).toHaveBeenCalledWith({ location_id: "l2", dispensation_item_id: "di9", quantity: "10", reason: REASON }));
    expect((await screen.findByRole("status")).textContent).toBe("Devolução registrada.");
    await waitFor(() => expect(client.getQueryState([ SUPPLY_ENROLLMENTS_KEY, "pa1" ])?.isInvalidated).toBe(true));
    expect(screen.getByText("devolvido 10")).not.toBeNull();
  });

  it("a devolução de medicamento não mexe na chave das inscrições", async () => {
    mocked(api.listDispensations).mockResolvedValue({ dispensations: [ dispensation() ], next_before: null });
    mocked(api.recordReturn).mockResolvedValue(dispensation({ items: [ { ...dispensation().items[0], returned_total: "2.00" } ] }));
    const view = renderWithProviders(<PatientHistory patientId="pa1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Registrar devolução de Amoxicilina 500 mg cápsula" }));
    await screen.findByRole("form", { name: "Registrar devolução" });
    view.client.setQueryData([ SUPPLY_ENROLLMENTS_KEY, "pa1" ], { items: [] });
    text("Quantidade a devolver", "2"); text("Motivo da devolução", REASON);
    fireEvent.click(screen.getByRole("button", { name: "Registrar devolução" }));
    await screen.findByRole("status");
    expect(view.client.getQueryState([ SUPPLY_ENROLLMENTS_KEY, "pa1" ])?.isInvalidated).toBe(false);
  });

  it("422 ostomy_return_not_allowed mostra a frase e não relê a cota", async () => {
    mocked(api.recordReturn).mockRejectedValue(new ApiError(422, { error: "ostomy_return_not_allowed", path: "dispensation_item_id" }, "422"));
    const { client } = await openForm();
    client.setQueryData([ SUPPLY_ENROLLMENTS_KEY, "pa1" ], { items: [] });
    text("Quantidade a devolver", "2"); text("Motivo da devolução", REASON);
    fireEvent.click(screen.getByRole("button", { name: "Registrar devolução" }));
    expect((await screen.findByText("bolsa de estomia entregue não é devolvida")).closest("[role=alert]")).not.toBeNull();
    expect(client.getQueryState([ SUPPLY_ENROLLMENTS_KEY, "pa1" ])?.isInvalidated).toBe(false);
  });
});
