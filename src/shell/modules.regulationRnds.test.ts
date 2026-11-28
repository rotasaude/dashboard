import { describe, expect, it } from "vitest";
import { NAV_GROUPS, navGroupsFor } from "./modules";
import { CATALOG } from "./catalog";

const BASE = [ "care_regulation", "clinical_record" ];
const user = (roles: string[], features: string[] = [ ...BASE, "rnds_regulation" ], operator = false) =>
  ({ operator, memberships: roles.map((role) => ({ role })), features });
const itemsOf = (groups: ReturnType<typeof navGroupsFor>) => groups.find((g) => g.label === "Regulação")?.items.map((i) => i.id) ?? [];

describe("Envio à RNDS no grupo Regulação (módulo 26c)", () => {
  it("com rnds_regulation, o regulador e o admin veem o item, depois dos demais", () => {
    expect(itemsOf(navGroupsFor(user([ "care_regulator" ])))).toEqual([ "regulation-queue", "regulation-offers", "regulation-rnds" ]);
    expect(itemsOf(navGroupsFor(user([ "municipal_admin" ])))).toEqual([ "regulation-offers", "regulation-settings", "regulation-rnds" ]);
  });
  it("sem rnds_regulation, a lista do 26a não muda", () => {
    expect(itemsOf(navGroupsFor(user([ "care_regulator" ], BASE)))).toEqual([ "regulation-queue", "regulation-offers" ]);
    expect(itemsOf(navGroupsFor(user([ "municipal_admin" ], BASE)))).toEqual([ "regulation-offers", "regulation-settings" ]);
  });
  it("o profissional e o operador não veem", () => {
    expect(itemsOf(navGroupsFor(user([ "health_professional" ])))).toEqual([ "regulation-returned" ]);
    expect(itemsOf(navGroupsFor(user([], undefined, true)))).toEqual([]);
  });
  it("o rótulo aparece uma vez só e o catálogo descreve a tela", () => {
    const all = NAV_GROUPS.flatMap((g) => g.items).filter((i) => i.label === "Envio à RNDS");
    expect(all).toHaveLength(1);
    expect(CATALOG.screens["regulation-rnds"].description).toBe("Pedidos aceitos, parados e recusados pela RNDS, com o motivo");
  });
});
