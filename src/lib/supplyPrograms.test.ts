import { describe, expect, it } from "vitest";
import { ApiError, type SupplyProgramView } from "./api";
import { TODAY27S, enrollmentDetail, supplyUser } from "../test/suppliesFixtures";
import { sessionWith } from "../test/campaignFixtures";
import {
  DIABETES_CID, EMPTY_RULE, MAX_PROGRAM_LINES, MAX_RULES, OSTOMY_CID, PROGRAM_GROUPS, canEnrollSupplies, draftsFrom, newProgramDraft, normalizeCid, programDraftProblems,
  ruleProblems, ruleSetProblem, rulesBody, supplyProgramsFinalizeError, supplyProgramsMissing, supplyProgramsPayload, type RuleDraft
} from "./supplyPrograms";
import { SUPPLIES_ERRORS, SUPPLY_PROGRAMS_DISABLED } from "./suppliesErrors";
import * as supplies from "./supplies";
import * as programs from "./supplyPrograms";

const e = (status: number, body: unknown) => new ApiError(status, body, String(status));
const complete = (o = {}) => ({ ...newProgramDraft("diabetes"), cid: "E11.9", insulin: "none" as const, applications: "0", measurements: "1", unitId: "u1", months: "3", ...o });

describe("CID e quem inscreve", () => {
  it.each([ [ "e11.9", true ], [ "E14", true ], [ "O24.4", true ], [ "E15", false ], [ "E1", false ], [ "Z93.3", false ] ])("CID do diabetes %s", (cid, okCid) => {
    expect(DIABETES_CID.test(normalizeCid(cid))).toBe(okCid);
  });
  it.each([ [ "z93.3", true ], [ "K91", true ], [ "Z9", false ], [ "93Z", false ] ])("CID da estomia %s", (cid, okCid) => {
    expect(OSTOMY_CID.test(normalizeCid(cid))).toBe(okCid);
  });
  it("normalizeCid: maiúscula, sem ponto nem espaço", () => {
    expect(normalizeCid(" e11. 9 ")).toBe("E119");
  });
  it("só médico (CBO 225*) ou enfermeiro (2235*) com o portão dos programas", () => {
    expect(canEnrollSupplies(supplyUser([ "clinician" ]), "225125")).toBe(true);
    expect(canEnrollSupplies(supplyUser([ "clinician" ]), "223505")).toBe(true);
    expect(canEnrollSupplies(supplyUser([ "clinician" ]), "223405")).toBe(false);
    expect(canEnrollSupplies(supplyUser([ "clinician" ]), "")).toBe(false);
    expect(canEnrollSupplies(supplyUser([ "clinician" ]), "515105")).toBe(false);
    expect(canEnrollSupplies(supplyUser([ "clinician" ], [ "pharmacy", "pharmacy_supplies" ]), "225125")).toBe(false);
    expect(canEnrollSupplies(sessionWith([ "clinician" ], { features: [ "pharmacy", "pharmacy_supplies", "supply_programs" ], operator: true }), "225125")).toBe(false);
  });
});

describe("linhas do rascunho", () => {
  it("uma linha por programa (A1)", () => {
    expect(MAX_PROGRAM_LINES).toBe(2);
  });
  it("newProgramDraft: abrir sem inscrição; renovar pré-preenche CID, perfil e unidade", () => {
    const open = newProgramDraft("diabetes");
    expect(open).toMatchObject({ action: "open", program: "diabetes", enrollmentId: null, cid: "", insulin: "", months: "12", override: false, validUntil: null });
    const renew = newProgramDraft("diabetes", enrollmentDetail());
    expect(renew).toMatchObject({
      action: "renew", enrollmentId: "se1", cid: "E119", insulin: "nph", applications: "2", measurements: "3", unitId: "u1", months: "12", validUntil: null
    });
    const ostomy = newProgramDraft("ostomy", enrollmentDetail({ id: "se2", program: "ostomy", cid10: "Z933", profile: { stoma_type: "colostomy" } }));
    expect(ostomy).toMatchObject({ action: "renew", program: "ostomy", stoma: "colostomy", cid: "Z933", insulin: "" });
    expect(new Set([ open.key, renew.key, ostomy.key ]).size).toBe(3);
  });
  it("draftsFrom: o caminho de volta do rascunho salvo; os meses saem da validade e a validade lida fica", () => {
    expect(draftsFrom(undefined, TODAY27S)).toEqual([]);
    const views: SupplyProgramView[] = [
      { action: "renew", program: "diabetes", enrollment_id: "se1", cid10: "E119", valid_until: "2027-02-26", preferred_unit_id: "u1",
        profile: { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 3 },
        quota_overrides: [ { group: "lancet", quantity: 200 } ], override_reason: "paciente usa mais", quotas: [] },
      { action: "close", program: "ostomy", enrollment_id: "se2" }
    ];
    const [ a, b ] = draftsFrom(views, TODAY27S);
    expect(a).toMatchObject({
      action: "renew", program: "diabetes", enrollmentId: "se1", cid: "E119", insulin: "nph", applications: "2", measurements: "3", unitId: "u1",
      months: "3", validUntil: "2027-02-26", override: true, overrideQuotas: { lancet: "200" }, overrideReason: "paciente usa mais"
    });
    expect(b).toMatchObject({ action: "close", program: "ostomy", enrollmentId: "se2" });
    // reabrir não muda o que vai no corpo (N13)
    expect(supplyProgramsPayload([ a ], TODAY27S)).toEqual([ {
      action: "renew", program: "diabetes", enrollment_id: "se1", cid10: "E119", valid_until: "2027-02-26", preferred_unit_id: "u1",
      profile: { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 3 },
      quota_overrides: [ { group: "lancet", quantity: 200 } ], override_reason: "paciente usa mais"
    } ]);
  });
});

describe("programDraftProblems", () => {
  it("o rascunho completo não tem problema e o encerrar nunca tem", () => {
    expect(programDraftProblems(complete(), TODAY27S)).toEqual([]);
    expect(programDraftProblems({ ...newProgramDraft("diabetes", enrollmentDetail()), action: "close" }, TODAY27S)).toEqual([]);
    expect(programDraftProblems({ ...newProgramDraft("diabetes"), action: "close" }, TODAY27S)).toEqual([]);
  });
  it("o CID: vazio, inválido e fora do programa", () => {
    expect(programDraftProblems(complete({ cid: "" }), TODAY27S)).toEqual([ "informe o CID-10" ]);
    expect(programDraftProblems(complete({ cid: "E1" }), TODAY27S)).toEqual([ SUPPLIES_ERRORS.invalid_cid10 ]);
    expect(programDraftProblems(complete({ cid: "Z93.3" }), TODAY27S)).toEqual([ SUPPLIES_ERRORS.cid_not_in_program ]);
    expect(programDraftProblems({ ...newProgramDraft("ostomy"), cid: "Z93.3", stoma: "colostomy", unitId: "u1" }, TODAY27S)).toEqual([]);
    expect(programDraftProblems({ ...newProgramDraft("ostomy"), cid: "93", stoma: "colostomy", unitId: "u1" }, TODAY27S)).toEqual([ SUPPLIES_ERRORS.invalid_cid10 ]);
  });
  it("o perfil do diabetes: insulina e 0 a 10 inteiros; o da estomia: o tipo de estoma", () => {
    expect(programDraftProblems(complete({ insulin: "" }), TODAY27S)).toEqual([ SUPPLIES_ERRORS.invalid_profile ]);
    expect(programDraftProblems(complete({ applications: "11" }), TODAY27S)).toEqual([ SUPPLIES_ERRORS.invalid_profile ]);
    expect(programDraftProblems(complete({ measurements: "2,5" }), TODAY27S)).toEqual([ SUPPLIES_ERRORS.invalid_profile ]);
    expect(programDraftProblems(complete({ measurements: "" }), TODAY27S)).toEqual([ SUPPLIES_ERRORS.invalid_profile ]);
    expect(programDraftProblems(complete({ applications: "10", measurements: "0" }), TODAY27S)).toEqual([]);
    expect(programDraftProblems({ ...newProgramDraft("ostomy"), cid: "Z933", unitId: "u1" }, TODAY27S)).toEqual([ "escolha o tipo de estoma" ]);
  });
  it("unidade e validade de 3 a 12 meses", () => {
    expect(programDraftProblems(complete({ unitId: "" }), TODAY27S)).toEqual([ "escolha a unidade de retirada preferida" ]);
    expect(programDraftProblems(complete({ months: "2" }), TODAY27S)).toEqual([ "a validade é de 3 a 12 meses" ]);
    expect(programDraftProblems(complete({ months: "13" }), TODAY27S)).toEqual([ "a validade é de 3 a 12 meses" ]);
    expect(programDraftProblems(complete({ months: "1,5" }), TODAY27S)).toEqual([ "a validade é de 3 a 12 meses" ]);
    expect(programDraftProblems(complete({ months: "", validUntil: "2027-02-26" }), TODAY27S)).toEqual([]);
    const vu = (validUntil: string) => programDraftProblems(complete({ validUntil }), TODAY27S);
    expect(vu("2026-11-26")).toEqual([ SUPPLIES_ERRORS.invalid_validity ]);
    expect(vu("2027-02-25")).toEqual([ SUPPLIES_ERRORS.invalid_validity ]);
    expect(vu("2027-02-26")).toEqual([]);
    expect(vu("2027-11-26")).toEqual([]);
    expect(vu("2027-11-27")).toEqual([ SUPPLIES_ERRORS.invalid_validity ]);
    expect(programDraftProblems(complete({ validUntil: "2027-02-28" }), "2026-11-30")).toEqual([]);
    expect(programDraftProblems(complete({ validUntil: "2027-02-27" }), "2026-11-30")).toEqual([ SUPPLIES_ERRORS.invalid_validity ]);
  });
  it("cota fixada: justificativa de 10 a 500 e valores inteiros de 1 a 9999", () => {
    const o = { override: true, overrideQuotas: { lancet: "200" }, overrideReason: "paciente usa mais" };
    expect(programDraftProblems(complete(o), TODAY27S)).toEqual([]);
    expect(programDraftProblems(complete({ ...o, overrideReason: "curto" }), TODAY27S)).toEqual([ "a justificativa tem de 10 a 500 caracteres" ]);
    expect(programDraftProblems(complete({ ...o, overrideQuotas: { lancet: "0" } }), TODAY27S)).toEqual([ "a cota fixada é um número inteiro de 1 a 9999" ]);
    expect(programDraftProblems(complete({ ...o, overrideQuotas: { lancet: "10000" } }), TODAY27S)).toEqual([ "a cota fixada é um número inteiro de 1 a 9999" ]);
    expect(programDraftProblems(complete({ ...o, overrideQuotas: {} }), TODAY27S)).toEqual([ "informe ao menos uma cota para fixar" ]);
    expect(programDraftProblems(complete({ override: false, overrideQuotas: { lancet: "0" }, overrideReason: "" }), TODAY27S)).toEqual([]);
  });
});

describe("supplyProgramsPayload e supplyProgramsMissing", () => {
  it("incompleto fica fora do corpo e entra no que falta", () => {
    const d = { ...newProgramDraft("diabetes"), cid: "E11", insulin: "nph" as const, applications: "11", measurements: "3", unitId: "u1" };
    expect(supplyProgramsPayload([ d ], TODAY27S)).toEqual([]);
    expect(supplyProgramsMissing([ d ], TODAY27S)).toEqual([ `Programas de insumos: ${SUPPLIES_ERRORS.invalid_profile}` ]);
    expect(supplyProgramsMissing([ complete(), { ...d, action: "close" as const, enrollmentId: "se1" } ], TODAY27S)).toEqual([]);
  });
  it("validade em meses; encerrar só com o enrollment_id", () => {
    const d = complete({ months: "3" });
    expect(supplyProgramsPayload([ d ], "2026-11-30")).toEqual([ { action: "open", program: "diabetes", cid10: "E119", valid_until: "2027-02-28", preferred_unit_id: "u1",
      profile: { insulin_type: "none", applications_per_day: 0, measurements_per_day: 1 } } ]);
    const c = { ...newProgramDraft("diabetes", enrollmentDetail()), action: "close" as const };
    expect(supplyProgramsPayload([ c ], TODAY27S)).toEqual([ { action: "close", program: "diabetes", enrollment_id: "se1" } ]);
  });
  it("a data: fim do mês quando o dia não existe, e o ano que vira", () => {
    const vu = (today: string, months: string) => (supplyProgramsPayload([ complete({ months }) ], today)[0] as { valid_until: string }).valid_until;
    expect(vu("2026-08-31", "3")).toBe("2026-11-30");
    expect(vu("2026-11-26", "12")).toBe("2027-11-26");
    expect(vu("2027-11-30", "3")).toBe("2028-02-29");
    expect(vu("2026-12-15", "6")).toBe("2027-06-15");
  });
  it("renovar leva o enrollment_id; estomia leva o estoma; override só com a marca", () => {
    const r = { ...newProgramDraft("ostomy", enrollmentDetail({ id: "se2", program: "ostomy", cid10: "Z933", profile: { stoma_type: "colostomy" } })), months: "6" };
    expect(supplyProgramsPayload([ r ], TODAY27S)).toEqual([ { action: "renew", program: "ostomy", enrollment_id: "se2", cid10: "Z933", valid_until: "2027-05-26",
      preferred_unit_id: "u1", profile: { stoma_type: "colostomy" } } ]);
    const o = complete({ override: true, overrideQuotas: { lancet: "200", glucose_strip: "" }, overrideReason: " paciente usa mais " });
    expect(supplyProgramsPayload([ o ], TODAY27S)[0]).toMatchObject({ quota_overrides: [ { group: "lancet", quantity: 200 } ], override_reason: "paciente usa mais" });
    expect(Object.keys(supplyProgramsPayload([ complete({ overrideReason: "sobra", overrideQuotas: { lancet: "5" } }) ], TODAY27S)[0])).not.toContain("quota_overrides");
  });
});

describe("supplyProgramsFinalizeError", () => {
  it("recusa do bloco ou código da tabela vira a frase; o resto, null", () => {
    expect(supplyProgramsFinalizeError(e(409, { error: "enrollment_exists", path: "supply_programs[0].program" }))).toBe(SUPPLIES_ERRORS.enrollment_exists);
    expect(supplyProgramsFinalizeError(e(422, { error: "enrollment_not_active", path: "supply_programs[1].enrollment_id" }))).toBe(SUPPLIES_ERRORS.enrollment_not_active);
    expect(supplyProgramsFinalizeError(e(422, { error: "invalid_validity", path: "supply_programs[0].valid_until" }))).toBe(SUPPLIES_ERRORS.invalid_validity);
    expect(supplyProgramsFinalizeError(e(422, { error: "invalid_request", path: "supply_programs[0].cid10" }))).toBe("pedido inválido — recarregue a tela e tente de novo");
    expect(supplyProgramsFinalizeError(e(422, { error: "enroller_not_allowed" }))).toBe(SUPPLIES_ERRORS.enroller_not_allowed);
    expect(supplyProgramsFinalizeError(e(403, { error: "feature_disabled", feature: "supply_programs" }))).toBe(SUPPLY_PROGRAMS_DISABLED);
    expect(supplyProgramsFinalizeError(e(422, { error: "invalid_request", path: "subjective" }))).toBeNull();
    expect(supplyProgramsFinalizeError(e(500, { error: "boom" }))).toBeNull();
    expect(supplyProgramsFinalizeError(new Error("x"))).toBeNull();
    expect(supplyProgramsFinalizeError(e(429, { error: "too_many_requests" }))).toBeNull();
  });
});

describe("regras de cota", () => {
  const rule = (o: Partial<RuleDraft> = {}): RuleDraft => ({ ...EMPTY_RULE("diabetes"), group: "lancet", kind: "fixed", quantity: "100", ...o });
  it("o grupo é do programa", () => {
    expect(PROGRAM_GROUPS.diabetes).toEqual([ "glucose_strip", "lancet", "insulin_syringe", "pen_needle" ]);
    expect(PROGRAM_GROUPS.ostomy).toEqual([ "ostomy_bag", "ostomy_accessory" ]);
    expect(EMPTY_RULE("ostomy").group).toBe("ostomy_bag");
    expect(ruleProblems(rule(), "diabetes")).toEqual([]);
    expect(ruleProblems(rule({ group: "ostomy_bag" }), "diabetes")).toEqual([ "escolha um grupo do programa" ]);
    expect(ruleProblems(rule({ group: "" }), "diabetes")).toEqual([ "escolha um grupo do programa" ]);
  });
  it("fixed: quantidade de 1 a 9999, sem fator nem teto", () => {
    expect(ruleProblems(rule({ quantity: "" }), "diabetes")).toEqual([ "a quantidade é um número inteiro de 1 a 9999" ]);
    expect(ruleProblems(rule({ quantity: "10000" }), "diabetes")).toEqual([ "a quantidade é um número inteiro de 1 a 9999" ]);
    expect(ruleProblems(rule({ quantity: "0" }), "diabetes")).toEqual([ "a quantidade é um número inteiro de 1 a 9999" ]);
    expect(ruleProblems(rule({ factorField: "measurements_per_day" }), "diabetes")).toEqual([ "a regra de quantidade fixa não tem fator nem teto" ]);
    expect(ruleProblems(rule({ cap: "50" }), "diabetes")).toEqual([ "a regra de quantidade fixa não tem fator nem teto" ]);
  });
  it("per_prescription: exige o fator, sem quantidade, teto opcional de 1 a 9999", () => {
    const p = (o: Partial<RuleDraft> = {}) => rule({ kind: "per_prescription", quantity: "", factorField: "measurements_per_day", ...o });
    expect(ruleProblems(p(), "diabetes")).toEqual([]);
    expect(ruleProblems(p({ cap: "150" }), "diabetes")).toEqual([]);
    expect(ruleProblems(p({ factorField: "" }), "diabetes")).toEqual([ "escolha o fator da prescrição" ]);
    expect(ruleProblems(p({ quantity: "30" }), "diabetes")).toEqual([ "a regra pela prescrição não tem quantidade fixa" ]);
    expect(ruleProblems(p({ cap: "0" }), "diabetes")).toEqual([ "o teto é um número inteiro de 1 a 9999" ]);
    expect(ruleProblems(p({ cap: "10000" }), "diabetes")).toEqual([ "o teto é um número inteiro de 1 a 9999" ]);
  });
  it("aplicações por dia só no diabetes (e a regra pela prescrição, só no diabetes)", () => {
    expect(ruleProblems(rule({ kind: "per_prescription", quantity: "", factorField: "applications_per_day" }), "diabetes")).toEqual([]);
    expect(ruleProblems(rule({ group: "ostomy_bag", kind: "per_prescription", quantity: "", factorField: "applications_per_day" }), "ostomy"))
      .toEqual([ "a regra pela prescrição só vale no diabetes" ]);
    expect(ruleProblems(rule({ group: "ostomy_bag", quantity: "60" }), "ostomy")).toEqual([]);
  });
  it("o período de 1 a 365 dias", () => {
    for (const bad of [ "0", "366", "", "7,5" ]) expect(ruleProblems(rule({ periodDays: bad }), "diabetes")).toEqual([ "o período é de 1 a 365 dias" ]);
    expect(ruleProblems(rule({ periodDays: "365" }), "diabetes")).toEqual([]);
  });
  // Task 11 (parqueado da Task 2): o api confere as chaves do perfil do programa e os valores (save_rules.rb valid_match?, profile.rb KEYS/valid?).
  it("profileMatch: só chaves do programa e valores da lista; lista vazia é 'todos'", () => {
    const WHO = "confira para quem a regra vale: só tipos da lista do programa";
    expect(ruleProblems(rule({ profileMatch: { insulin_type: [ "nph", "regular", "analog", "none" ] } }), "diabetes")).toEqual([]);
    expect(ruleProblems(rule({ profileMatch: { insulin_type: [] } }), "diabetes")).toEqual([]);
    expect(ruleProblems(rule({ profileMatch: { measurements_per_day: [ 0, 10 ] } }), "diabetes")).toEqual([]);
    expect(ruleProblems(rule({ profileMatch: { measurements_per_day: [ "0", "10" ] } }), "diabetes")).toEqual([ WHO ]);
    expect(ruleProblems(rule({ profileMatch: { applications_per_day: [ 1.5 ] } }), "diabetes")).toEqual([ WHO ]);
    expect(ruleProblems(rule({ profileMatch: { insulin_type: [ "novo" ] } }), "diabetes")).toEqual([ WHO ]);
    expect(ruleProblems(rule({ profileMatch: { measurements_per_day: [ 11 ] } }), "diabetes")).toEqual([ WHO ]);
    expect(ruleProblems(rule({ profileMatch: { stoma_type: [ "colostomy" ] } }), "diabetes")).toEqual([ WHO ]);
    expect(ruleProblems(rule({ group: "ostomy_bag", quantity: "60", profileMatch: { stoma_type: [ "colostomy", "other" ] } }), "ostomy")).toEqual([]);
    expect(ruleProblems(rule({ group: "ostomy_bag", quantity: "60", profileMatch: { insulin_type: [ "nph" ] } }), "ostomy")).toEqual([ WHO ]);
    expect(ruleProblems(rule({ group: "ostomy_bag", quantity: "60", profileMatch: { stoma_type: [ "bolsa" ] } }), "ostomy")).toEqual([ WHO ]);
  });
  it("o conjunto tem no máximo 100 regras (Supplies::Catalog::MAX_RULES)", () => {
    expect(MAX_RULES).toBe(100);
    expect(ruleSetProblem(100)).toBeNull();
    expect(ruleSetProblem(101)).toBe("o conjunto tem no máximo 100 regras");
  });
  it("rulesBody: na ordem da tela, com números e sem os campos vazios", () => {
    const body = rulesBody([
      rule({ group: "glucose_strip", kind: "per_prescription", quantity: "", factorField: "measurements_per_day", cap: "150", profileMatch: { insulin_type: [ "nph", "regular" ] } }),
      rule({ group: "lancet", quantity: "100", periodDays: "30", profileMatch: { insulin_type: [] } })
    ]);
    expect(body).toEqual([
      { group: "glucose_strip", profile_match: { insulin_type: [ "nph", "regular" ] }, kind: "per_prescription", quantity: null, factor_field: "measurements_per_day",
        period_days: 30, cap: 150 },
      { group: "lancet", profile_match: {}, kind: "fixed", quantity: 100, factor_field: null, period_days: 30, cap: null }
    ]);
  });
});

describe("guarda das frases de tela (sem sublinhado, sem ' — ')", () => {
  it("toda constante de frase exportada e toda frase que as funções devolvem", () => {
    const bad = complete({ cid: "", insulin: "", applications: "x", unitId: "", months: "1", override: true, overrideReason: "", overrideQuotas: {} });
    const ruleBad = { ...EMPTY_RULE("diabetes"), group: "" as const, periodDays: "0", quantity: "", factorField: "measurements_per_day" as const, cap: "5" };
    const ruleBad2 = { ...ruleBad, kind: "per_prescription" as const, factorField: "" as const, quantity: "3", cap: "0" };
    const constants = ([ ...Object.values(supplies), ...Object.values(programs) ] as unknown[]).filter((v): v is string => typeof v === "string");
    const phrases = [
      ...constants, ...programDraftProblems(bad, TODAY27S), ...programDraftProblems({ ...bad, program: "ostomy" }, TODAY27S),
      ...ruleProblems(ruleBad, "diabetes"), ...ruleProblems(ruleBad2, "diabetes"), ...ruleProblems(ruleBad2, "ostomy"),
      supplies.serialProblem("") ?? "", supplies.serialProblem("a b") ?? "", supplies.policeReportProblem("") ?? "", supplies.policeReportProblem("a b") ?? ""
    ].filter((t) => t.length > 12 && !/^[a-z]+[A-Z]/.test(t));
    expect(phrases.length).toBeGreaterThan(20);
    for (const t of phrases) {
      if (/^[a-z0-9]+_[a-z_0-9]+$/.test(t) && !t.includes(" ")) continue;
      expect(t.includes(" — "), t).toBe(false);
      expect(t.includes("_"), t).toBe(false);
    }
  });
});
