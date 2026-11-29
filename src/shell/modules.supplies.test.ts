import { describe, expect, it } from "vitest";
import { navGroupsFor } from "./modules";
import { CATALOG } from "./catalog";

const FULL = [ "pharmacy", "pharmacy_supplies", "supply_programs" ];
const user = (roles: string[], features: string[] = FULL, operator = false) =>
  ({ operator, memberships: roles.map((role) => ({ role })), features });
const itemsOf = (u: ReturnType<typeof user>) => navGroupsFor(u).find((g) => g.label === "Farmácia")?.items.map((i) => i.id) ?? [];
const SUPPLY_IDS = [ "supply-withdrawal", "supply-external-enrollment", "device-loans", "supply-enrollment-import" ];
const mine = (u: ReturnType<typeof user>) => itemsOf(u).filter((id) => SUPPLY_IDS.includes(id));

describe("itens de insumos no grupo Farmácia (módulo 27)", () => {
  it("farmacêutico vê três, sem a importação", () => {
    expect(mine(user([ "pharmacist" ]))).toEqual([ "supply-withdrawal", "supply-external-enrollment", "device-loans" ]);
  });
  it("auxiliar vê dois", () => {
    expect(mine(user([ "pharmacy_assistant" ]))).toEqual([ "supply-withdrawal", "device-loans" ]);
  });
  it("administrador municipal vê a importação, antes de Locais e configurações", () => {
    const ids = itemsOf(user([ "municipal_admin" ]));
    expect(mine(user([ "municipal_admin" ]))).toEqual([ "supply-enrollment-import" ]);
    expect(ids.indexOf("supply-enrollment-import")).toBe(ids.indexOf("pharmacy-admin") - 1);
  });
  it("os três ficam depois de Receita externa", () => {
    const ids = itemsOf(user([ "pharmacist" ]));
    expect(ids.indexOf("supply-withdrawal")).toBe(ids.indexOf("pharmacy-external") + 1);
  });
  it("sem supply_programs, nenhum dos quatro e os do 27a ficam", () => {
    const f = [ "pharmacy", "pharmacy_supplies" ];
    expect(mine(user([ "pharmacist", "municipal_admin" ], f))).toEqual([]);
    expect(itemsOf(user([ "pharmacist" ], f))).toContain("pharmacy-dispensing");
    expect(itemsOf(user([ "municipal_admin" ], f))).toContain("pharmacy-admin");
  });
  it("sem pharmacy_supplies (com supply_programs na sessão) ou sem pharmacy, nenhum dos quatro", () => {
    expect(mine(user([ "pharmacist", "municipal_admin" ], [ "pharmacy", "supply_programs" ]))).toEqual([]);
    expect(mine(user([ "pharmacist", "municipal_admin" ], [ "pharmacy_supplies", "supply_programs" ]))).toEqual([]);
  });
  it("o operador não vê nenhum", () => {
    expect(mine(user([ "pharmacist", "municipal_admin" ], FULL, true))).toEqual([]);
  });
  it("o catálogo tem as quatro descrições", () => {
    expect(CATALOG.screens["supply-withdrawal"].description).toBe("Inscrições, saldo do período, entrega por lote e exceção");
    expect(CATALOG.screens["supply-external-enrollment"].description).toBe("Inscrição no programa a partir de laudo de fora, por até 3 meses");
    expect(CATALOG.screens["device-loans"].description).toBe("Glicosímetros emprestados, devolução, troca e perda");
    expect(CATALOG.screens["supply-enrollment-import"].description).toBe("Planilha dos pacientes atuais, conferência e aplicação");
  });
});
