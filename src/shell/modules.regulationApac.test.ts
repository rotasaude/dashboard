import { describe, expect, it } from "vitest";
import { NAV_GROUPS, navGroupsFor, withApacReviewMode } from "./modules";
import { CATALOG } from "./catalog";

const FEATURES = [ "care_regulation", "clinical_record", "care_regulation_apac" ];
const user = (roles: string[], features: string[] | undefined = FEATURES, operator = false) =>
  ({ operator, memberships: roles.map((role) => ({ role })), features });
const itemsOf = (groups: ReturnType<typeof navGroupsFor>) => groups.find((g) => g.label === "Regulação")?.items.map((i) => i.id) ?? [];
const APAC_IDS = [ "regulation-apac-settings", "regulation-fpo", "regulation-oci", "regulation-apac-review", "regulation-apac-exports", "regulation-oci-queue" ];
const apacOnly = (ids: string[]) => ids.filter((id) => APAC_IDS.includes(id));
const withMode = (u: ReturnType<typeof user>, moment: string | null) => itemsOf(withApacReviewMode(navGroupsFor(u), moment));

describe("grupo Regulação: telas da regulação por laudo (módulo 26b)", () => {
  it("com o interruptor e o modo after, o regulador vê FPO, OCI e a revisão", () => {
    expect(apacOnly(withMode(user([ "care_regulator" ]), "after"))).toEqual([ "regulation-fpo", "regulation-oci", "regulation-apac-review" ]);
  });
  it("o admin vê numeração, FPO e remessa; a fila nominal da OCI fica fora até a Task 14 do api (Q74)", () => {
    expect(apacOnly(withMode(user([ "municipal_admin" ]), "after"))).toEqual([
      "regulation-apac-settings", "regulation-fpo", "regulation-apac-exports" ]);
    expect(NAV_GROUPS.flatMap((g) => g.items).some((i) => i.id === "regulation-oci-queue")).toBe(false);
    expect(CATALOG.screens["regulation-oci-queue"]).toBeUndefined();
  });
  it("o faturista vê só a remessa APAC no grupo", () => {
    expect(withMode(user([ "billing_clerk" ]), "after")).toEqual([ "regulation-apac-exports" ]);
  });
  it("no modo before, ou sem leitura do momento, o regulador não vê a revisão", () => {
    expect(withMode(user([ "care_regulator" ]), "before")).not.toContain("regulation-apac-review");
    expect(withMode(user([ "care_regulator" ]), null)).not.toContain("regulation-apac-review");
    expect(withMode(user([ "care_regulator" ]), "before")).toContain("regulation-oci");
  });
  it("enquanto o momento carrega, a revisão continua no menu (a rota direta sobrevive)", () => {
    expect(withMode(user([ "care_regulator" ]), "loading")).toContain("regulation-apac-review");
  });
  it("withApacReviewMode devolve o mesmo objeto quando não há o que esconder", () => {
    const groups = navGroupsFor(user([ "care_regulator" ]));
    expect(withApacReviewMode(groups, "after")).toBe(groups);
  });
  it("os itens vêm depois de Prazos e antes do Envio à RNDS", () => {
    const ids = itemsOf(withApacReviewMode(navGroupsFor(user([ "care_regulator", "municipal_admin" ], [ ...FEATURES, "rnds_regulation" ])), "after"));
    expect(ids.indexOf("regulation-apac-settings")).toBe(ids.indexOf("regulation-settings") + 1);
    expect(ids.indexOf("regulation-rnds")).toBe(ids.length - 1);
  });
  it("sem care_regulation_apac, a lista do grupo é a de hoje", () => {
    const off = [ "care_regulation", "clinical_record" ];
    expect(itemsOf(navGroupsFor(user([ "care_regulator", "municipal_admin", "billing_clerk" ], off)))).toEqual([
      "regulation-queue", "regulation-offers", "regulation-settings" ]);
    expect(itemsOf(withApacReviewMode(navGroupsFor(user([ "care_regulator" ], off)), "after"))).toEqual([ "regulation-queue", "regulation-offers" ]);
  });
  it("o profissional e o operador não veem nenhum", () => {
    expect(apacOnly(withMode(user([ "health_professional" ]), "after"))).toEqual([]);
    expect(apacOnly(withMode(user([], undefined, true), "after"))).toEqual([]);
  });
  it("cada rótulo aparece uma vez em NAV_GROUPS e o CATALOG tem as cinco descrições", () => {
    const items = NAV_GROUPS.flatMap((g) => g.items).filter((i) => APAC_IDS.includes(i.id));
    expect(items.map((i) => i.label).sort()).toEqual([
      "Numeração e momento da autorização", "OCI em andamento", "Programação e teto (FPO)", "Remessa APAC", "Revisão de APAC" ]);
    expect(items.map((i) => i.icon).sort()).toEqual([ "$", "⇩", "№", "✓", "◔" ].sort());
    expect(CATALOG.screens["regulation-apac-settings"].description).toBe("Faixas recebidas da SES e quando o número sai");
    expect(CATALOG.screens["regulation-fpo"].description).toBe("Teto em dinheiro por prestador e competência, com a planilha");
    expect(CATALOG.screens["regulation-oci"].description).toBe("Secundários, encerramento e prazo da oncologia");
    expect(CATALOG.screens["regulation-apac-review"].description).toBe("Autorizar a APAC depois do atendimento comprovado");
    expect(CATALOG.screens["regulation-apac-exports"].description).toBe("Arquivo da APAC da rede própria por competência");
  });
});
