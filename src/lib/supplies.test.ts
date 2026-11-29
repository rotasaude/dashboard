import { describe, expect, it } from "vitest";
import { ostomyEnrollment, pharmacyEnrollment, LANCET, OSTOMY_BAG, STRIP, supplyUser, SUPPLY_FEATURES } from "../test/suppliesFixtures";
import { sessionWith } from "../test/campaignFixtures";
import {
  DEVICE_LOANS_KEY, DEVICE_MODELS_KEY, LOCATION_PHARMACISTS_KEY, NOMINAL_QUERY, PATIENT_SUPPLY_ENROLLMENTS_KEY, QUOTA_RULES_KEY, SERIAL,
  STATIC_QUERY, SUPPLY_ENROLLMENTS_KEY, SUPPLY_IMPORT_KEY, canMarkOstomyService, canUseSupplies, canUseSupplyPrograms, deviceKindLabel, enrollmentStatusLabel,
  enrollmentStatusTone, groupLabel, insulinLabel, loanStatusLabel, loanStatusTone, originLabel, overQuotaGroups, policeReportProblem, programLabel, quotaLine,
  quotaOf, serialProblem, stomaLabel, withdrawalBody, withdrawalProblems, withdrawalUsage, type WithdrawalDraft, type WithdrawalLine
} from "./supplies";
import { SUPPLIES_ERRORS } from "./suppliesErrors";

const base: WithdrawalDraft = {
  lines: [], balances: { lt9: "200.00", lt8: "100.00", lt7: "10.00" }, enrollment: pharmacyEnrollment(), locationId: "loc1",
  overReason: "", asAssistant: false, pharmacistId: "", code: "", collector: { on: false, name: "", document: "" }
};
const line = (key: string, item: WithdrawalLine["item"], lotId: string, quantity: string): WithdrawalLine => ({ key, item, lotId, quantity });
const texts = (d: Partial<WithdrawalDraft>) => withdrawalProblems({ ...base, ...d }).map((p) => p.text);

describe("portões (A19)", () => {
  it("canUseSupplies exige pharmacy e pharmacy_supplies; nunca o operador", () => {
    expect(canUseSupplies(supplyUser())).toBe(true);
    expect(canUseSupplies(supplyUser([ "pharmacist" ], [ "pharmacy" ]))).toBe(false);
    expect(canUseSupplies(supplyUser([ "pharmacist" ], [ "pharmacy_supplies" ]))).toBe(false);
    expect(canUseSupplies(sessionWith([ "pharmacist" ], { features: SUPPLY_FEATURES, operator: true }))).toBe(false);
    expect(canUseSupplies(null)).toBe(false);
  });
  it("canUseSupplyPrograms exige também supply_programs", () => {
    expect(canUseSupplyPrograms(supplyUser())).toBe(true);
    expect(canUseSupplyPrograms(supplyUser([ "pharmacist" ], [ "pharmacy", "pharmacy_supplies" ]))).toBe(false);
    expect(canUseSupplyPrograms(supplyUser([ "pharmacist" ], [ "pharmacy", "supply_programs" ]))).toBe(false);
  });
  it("canMarkOstomyService: os programas ligados e o municipal_admin", () => {
    expect(canMarkOstomyService(supplyUser([ "municipal_admin" ]))).toBe(true);
    expect(canMarkOstomyService(supplyUser([ "pharmacist" ]))).toBe(false);
    expect(canMarkOstomyService(supplyUser([ "municipal_admin" ], [ "pharmacy", "pharmacy_supplies" ]))).toBe(false);
  });
});

describe("chaves e reexportações", () => {
  it("chaves distintas e a consulta nominal/estática do 27a", () => {
    const keys = [ SUPPLY_ENROLLMENTS_KEY, PATIENT_SUPPLY_ENROLLMENTS_KEY, DEVICE_LOANS_KEY, DEVICE_MODELS_KEY, QUOTA_RULES_KEY, SUPPLY_IMPORT_KEY, LOCATION_PHARMACISTS_KEY ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(NOMINAL_QUERY).toBeDefined();
    expect(STATIC_QUERY).toBeDefined();
  });
});

describe("rótulos", () => {
  it("os do contrato, e o desconhecido volta cru", () => {
    expect(programLabel("diabetes")).toBe("Diabetes");
    expect(programLabel("ostomy")).toBe("Estomia");
    expect(groupLabel("glucose_strip")).toBe("tira de glicemia");
    expect(groupLabel("ostomy_accessory")).toBe("acessório de estomia");
    expect(enrollmentStatusLabel("inactive")).toBe("inativa");
    expect([ enrollmentStatusTone("active"), enrollmentStatusTone("inactive"), enrollmentStatusTone("closed") ]).toEqual([ "ok", "warn", "neutral" ]);
    expect(originLabel("external_report")).toBe("laudo externo");
    expect(insulinLabel("analog")).toBe("análogo");
    expect(stomaLabel("ileostomy")).toBe("ileostomia");
    expect(deviceKindLabel("cgm_reader")).toBe("leitor de sensor contínuo");
    expect(loanStatusLabel("lost")).toBe("perdido");
    expect(loanStatusTone("active")).toBe("ok");
    for (const f of [ programLabel, groupLabel, enrollmentStatusLabel, originLabel, insulinLabel, stomaLabel, deviceKindLabel, loanStatusLabel ]) {
      expect(f("novo_codigo")).toBe("novo_codigo");
    }
  });
  it("a cota e a busca do saldo por grupo", () => {
    expect(quotaLine({ group: "glucose_strip", quantity: 90, period_days: 30 })).toBe("90 · tira de glicemia a cada 30 dias");
    const e = pharmacyEnrollment();
    expect(quotaOf(e, "lancet")?.available).toBe(100);
    expect(quotaOf(e, "ostomy_bag")).toBeNull();
  });
});

describe("retirada", () => {
  const over: WithdrawalLine[] = [ line("a", STRIP, "lt9", "50"), line("b", LANCET, "lt8", "10") ];

  it("o uso soma por grupo e só o grupo acima do saldo está acima da cota", () => {
    expect(withdrawalUsage([ ...over, line("c", STRIP, "lt9", "5") ])).toEqual({ glucose_strip: 55, lancet: 10 });
    expect(overQuotaGroups(base.enrollment, over)).toEqual([ "glucose_strip" ]);
    expect(overQuotaGroups(base.enrollment, [ line("a", STRIP, "lt9", "40") ])).toEqual([]);
    expect(overQuotaGroups(base.enrollment, [ line("a", STRIP, "lt9", "25"), line("b", STRIP, "lt9", "16") ])).toEqual([ "glucose_strip" ]);
  });

  it("acima da cota: o auxiliar manda override com o farmacêutico e o código", () => {
    const body = withdrawalBody({ ...base, lines: over, overReason: " viagem longa do paciente ", asAssistant: true, pharmacistId: "u-ph1", code: "123456" });
    expect(body.location_id).toBe("loc1");
    expect(body.enrollment_id).toBe("se1");
    expect(body.items).toEqual([
      { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "50" }, { supply_catalog_item_id: "sc2", lot_id: "lt8", quantity: "10" }
    ]);
    expect(body.override).toEqual({ reason: "viagem longa do paciente", pharmacist_user_id: "u-ph1", code: "123456" });
    expect(withdrawalBody({ ...base, lines: over, overReason: "viagem longa do paciente", asAssistant: false }).override)
      .toEqual({ reason: "viagem longa do paciente" });
  });
  it("dentro da cota não há override, mesmo com motivo digitado", () => {
    const body = withdrawalBody({ ...base, lines: [ line("a", STRIP, "lt9", "10") ], overReason: "viagem longa do paciente" });
    expect("override" in body).toBe(false);
    expect("collector" in body).toBe(false);
  });
  it("quem retira só vai com a marca, aparado", () => {
    const body = withdrawalBody({ ...base, lines: [ line("a", STRIP, "lt9", "10") ], collector: { on: true, name: " Joana Lima ", document: " RG12345 " } });
    expect(body.collector).toEqual({ name: "Joana Lima", document: "RG12345" });
    expect("collector" in withdrawalBody({ ...base, lines: [ line("a", STRIP, "lt9", "10") ], collector: { on: false, name: "x", document: "y" } })).toBe(false);
  });
  it("as linhas sem quantidade não vão no corpo", () => {
    const body = withdrawalBody({ ...base, lines: [ line("a", STRIP, "lt9", ""), line("b", LANCET, "lt8", " 3 ") ] });
    expect(body.items).toEqual([ { supply_catalog_item_id: "sc2", lot_id: "lt8", quantity: "3" } ]);
  });

  it("sem quantidade em nenhuma linha, e mais de 20", () => {
    expect(texts({ lines: [ line("a", STRIP, "lt9", "") ] })).toEqual([ "informe a quantidade de ao menos um item" ]);
    const many = Array.from({ length: 21 }, (_, i) => line(`k${i}`, LANCET, "lt8", "1"));
    expect(texts({ lines: many })).toContain("a entrega tem no máximo 20 materiais");
    expect(texts({ lines: many.slice(0, 20) })).toEqual([]);
  });
  it.each([ [ "2,5" ], [ "1.5" ], [ "0" ], [ "-1" ], [ "abc" ] ])("quantidade %s recusada antes", (q) => {
    expect(texts({ lines: [ line("a", LANCET, "lt8", q) ] })).toEqual([ `${LANCET.name}: ${SUPPLIES_ERRORS.invalid_quantity}` ]);
  });
  it("quantidade inteira e dentro do saldo do lote passa; acima do saldo, não", () => {
    expect(texts({ lines: [ line("a", LANCET, "lt8", "100") ] })).toEqual([]);
    expect(texts({ lines: [ line("a", LANCET, "lt7", "11") ] })).toEqual([ `${LANCET.name}: saída maior que o saldo do lote (10)` ]);
  });
  it("material e lote são obrigatórios, e os caminhos seguem o corpo enviado", () => {
    const p = withdrawalProblems({ ...base, lines: [ line("x", STRIP, "lt9", ""), line("a", null, "lt8", "3"), line("b", LANCET, "", "3") ] });
    expect(p).toEqual([
      { path: "items[0].supply_catalog_item_id", text: "escolha o material do catálogo" },
      { path: "items[1].lot_id", text: `${LANCET.name}: escolha o lote` }
    ]);
  });
  it("item fora da cota da inscrição é recusado antes", () => {
    expect(texts({ lines: [ line("a", OSTOMY_BAG, "lt1", "2") ], balances: { lt1: "50.00" } }))
      .toEqual([ `${OSTOMY_BAG.name}: ${SUPPLIES_ERRORS.item_not_in_program}` ]);
    expect(texts({ enrollment: ostomyEnrollment(), lines: [ line("a", OSTOMY_BAG, "lt1", "2") ], balances: { lt1: "50.00" } })).toEqual([]);
  });
  it("acima da cota: justificativa de 10 a 500; o auxiliar também o farmacêutico e o código de 6 dígitos", () => {
    expect(texts({ lines: over })).toEqual([ "a justificativa tem de 10 a 500 caracteres" ]);
    expect(texts({ lines: over, overReason: "x".repeat(501) })).toEqual([ "a justificativa tem de 10 a 500 caracteres" ]);
    expect(texts({ lines: over, overReason: "viagem longa do paciente" })).toEqual([]);
    const asst = { lines: over, overReason: "viagem longa do paciente", asAssistant: true };
    expect(texts({ ...asst })).toEqual([ "escolha o farmacêutico que libera", "o código do autenticador tem 6 dígitos" ]);
    expect(texts({ ...asst, pharmacistId: "u-ph1", code: "12345" })).toEqual([ "o código do autenticador tem 6 dígitos" ]);
    expect(texts({ ...asst, pharmacistId: "u-ph1", code: "123456" })).toEqual([]);
  });
  it("dentro da cota o auxiliar não precisa de farmacêutico nem de código", () => {
    expect(texts({ lines: [ line("a", STRIP, "lt9", "10") ], asAssistant: true })).toEqual([]);
  });
  it.each([
    [ { on: true, name: "Joana", document: "" }, "quem retira" ], [ { on: true, name: "", document: "RG12345" }, "quem retira" ],
    [ { on: true, name: "Joana", document: "RG 123" }, "documento" ], [ { on: true, name: "Jo", document: "RG12345" }, "quem retira" ],
    [ { on: true, name: "Joana", document: "RG12345" }, null ], [ { on: false, name: "x", document: "" }, null ]
  ])("terceiro: os dois ou nenhum (%j)", (collector, hint) => {
    const t = texts({ lines: [ line("a", STRIP, "lt9", "10") ], collector });
    if (hint === null) expect(t).toEqual([]);
    else {
      expect(t).toHaveLength(1);
      expect(t[0]).toContain(hint);
    }
  });
});

describe("comodato", () => {
  it("número de série", () => {
    expect(SERIAL.test("GL-0042")).toBe(true);
    expect(serialProblem("GL-0042")).toBeNull();
    expect(serialProblem(" GL/0042.A ")).toBeNull();
    expect(serialProblem("")).toBe("informe o número de série do aparelho");
    expect(serialProblem("GL 0042")).toBe("número de série: até 40 letras, números, ponto, barra ou hífen");
    expect(serialProblem("A".repeat(41))).toBe("número de série: até 40 letras, números, ponto, barra ou hífen");
  });
  it("boletim de ocorrência", () => {
    expect(policeReportProblem("2026/123456-7")).toBeNull();
    expect(policeReportProblem("")).toBe("informe o número do boletim de ocorrência");
    expect(policeReportProblem("BO 12")).toBe("boletim de ocorrência: até 40 letras, números, ponto, barra ou hífen");
  });
});
