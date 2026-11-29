import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../lib/api")>();
  return { ...real, fetchCurrentSession: vi.fn() };
});

import * as api from "../../lib/api";
import { SuppliesGate } from "./SuppliesGate";
import { PHARMACY_DISABLED, PHARMACY_NO_ROLE } from "../../lib/pharmacy";
import { SUPPLIES_DISABLED, SUPPLY_PROGRAMS_DISABLED } from "../../lib/suppliesErrors";
import { renderWithProviders } from "../../test/campaignFixtures";
import { supplyUser } from "../../test/suppliesFixtures";

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
afterEach(cleanup);

const gate = () => renderWithProviders(
  <SuppliesGate title="Retirada" sub="x" allow={(r) => r.pharmacist}>{() => <p>conteúdo</p>}</SuppliesGate>);

describe("SuppliesGate", () => {
  beforeEach(() => mocked(api.fetchCurrentSession).mockReset());

  it("com os interruptores e o papel, mostra o conteúdo", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "pharmacist" ]));
    gate();
    expect(await screen.findByText("conteúdo")).not.toBeNull();
  });
  it("sem pharmacy: PHARMACY_DISABLED", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "pharmacist" ], [ "pharmacy_supplies", "supply_programs" ]));
    gate();
    expect(await screen.findByText(PHARMACY_DISABLED)).not.toBeNull();
    expect(screen.queryByText("conteúdo")).toBeNull();
  });
  it("sem pharmacy_supplies, com supply_programs ainda na sessão: SUPPLIES_DISABLED", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "pharmacist" ], [ "pharmacy", "supply_programs" ]));
    gate();
    expect(await screen.findByText(SUPPLIES_DISABLED)).not.toBeNull();
    expect(screen.queryByText(SUPPLY_PROGRAMS_DISABLED)).toBeNull();
    expect(screen.queryByText("conteúdo")).toBeNull();
  });
  it("sem supply_programs: SUPPLY_PROGRAMS_DISABLED", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "pharmacist" ], [ "pharmacy", "pharmacy_supplies" ]));
    gate();
    expect(await screen.findByText(SUPPLY_PROGRAMS_DISABLED)).not.toBeNull();
    expect(screen.queryByText("conteúdo")).toBeNull();
  });
  it("sem papel: PHARMACY_NO_ROLE", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "health_professional" ]));
    gate();
    expect(await screen.findByText(PHARMACY_NO_ROLE)).not.toBeNull();
    expect(screen.queryByText("conteúdo")).toBeNull();
  });
  it("o operador da plataforma nunca entra", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue({ ...supplyUser([ "pharmacist" ]), operator: true });
    gate();
    expect(await screen.findByText(PHARMACY_DISABLED)).not.toBeNull();
  });
});
