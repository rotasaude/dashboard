// src/lib/regulationApac.test.ts
import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  APAC_PREVIEW_KEY, COMPATIBLE_TARGETS_KEY, EMPTY_APAC_DRAFT, EMPTY_LAUDO, FIFTH_DIGITS, FPO_IMPORT_HEADER, FPO_IMPORT_MAX_BYTES, INSTRUMENTS, NOMINAL_QUERY, STATIC_QUERY,
  apacDraftFrom, apacPreviewKey, apacRoles, balanceText, canUseRegulationApac, characterLabel, financingLabel, fmtNumber13, fmtSigtap, fpoCompetences,
  fpoFileProblem, fpoHeaderProblem, fpoLineProblems, fpoRowErrorText, fpoStatusLabel, isLaudoKind, isStale, kindLabel, kindLongLabel, kindOf,
  laudoBody, laudoDraftFrom, laudoFieldOf, laudoProblems, levelLabel, momentLabel, ociAlarms, ociCloseError, ociProgress, optionLabel, outcomeLabel,
  performedLabel, procedureIndexOf, proceduresBody, proceduresProblems, quantityOf, rangeBody, rangeFieldOf, rangeProblems, fifthDigitLabel,
  apacFieldText, apacExportError, fpoFieldOf, namedCode, regulationApacError, sigtapOf, skippedOf, skippedReasonText, stageLabel, stageTone
} from "./regulationApac";
import { STALE_TEXT, regulationError } from "./regulation";
import { REGULATION_APAC_DISABLED } from "./regulationApacErrors";
import { TODAY26B, apacUser, laudo, procedures } from "../test/regulationApacFixtures";
import { regRequest, regUser } from "../test/regulationFixtures";

const err = (status: number, body: Record<string, unknown>) => new ApiError(status, body, "x");

describe("portão e papéis", () => {
  it("exige o interruptor do 26b além do 26a", () => {
    expect(canUseRegulationApac(apacUser())).toBe(true);
    expect(canUseRegulationApac(regUser())).toBe(false);
    expect(canUseRegulationApac(apacUser([ "care_regulator" ], [ "care_regulation_apac" ]))).toBe(false);
    expect(canUseRegulationApac(null)).toBe(false);
  });
  it("papéis do 26a mais o faturista", () => {
    expect(apacRoles(apacUser([ "care_regulator", "billing_clerk" ]))).toEqual({ regulator: true, admin: false, professional: false, clerk: true });
    expect(apacRoles(null).clerk).toBe(false);
  });
  it("chaves e consultas", () => {
    expect(APAC_PREVIEW_KEY).toBe("apacPreview");
    expect(apacPreviewKey("r1", "o1", "faec", "0001")).toEqual([ "apacPreview", "r1", "o1", "faec", "0001" ]);
    expect(COMPATIBLE_TARGETS_KEY).toBe("regulationCompatibleTargets");
    expect(STATIC_QUERY).toBeDefined(); expect(NOMINAL_QUERY).toBeDefined();
  });
});

describe("tipo e rótulos", () => {
  it.each([ [ undefined, "bpa" ], [ null, "bpa" ], [ "apac", "apac" ], [ "oci", "oci" ], [ "bpa_c", "bpa_c" ] ])("kindOf(%j) = %j", (k, out) =>
    expect(kindOf(k === undefined ? {} : { authorization_kind: k as string })).toBe(out));
  it("kindOf(null) é bpa; laudo = apac, oci, aih", () => {
    expect(kindOf(null)).toBe("bpa");
    expect([ "apac", "oci", "aih", "bpa", "x" ].map(isLaudoKind)).toEqual([ true, true, true, false, false ]);
  });
  it("instrumentos na ordem BPA, APAC, OCI, AIH", () => {
    expect(INSTRUMENTS).toEqual([
      { kind: "bpa", label: "BPA (procedimento)" }, { kind: "apac", label: "APAC (laudo)" },
      { kind: "oci", label: "OCI (cuidado integrado)" }, { kind: "aih", label: "AIH (internação eletiva)" }
    ]);
  });
  it("rótulos conhecidos", () => {
    expect([ kindLabel("oci"), kindLongLabel("aih"), stageLabel("issued"), stageLabel("awaiting_review"), stageLabel("review_denied") ])
      .toEqual([ "OCI", "AIH (internação eletiva)", "número emitido", "aguardando a revisão", "negada na revisão" ]);
    expect([ stageTone("issued"), stageTone("awaiting_review"), stageTone("review_denied"), stageTone("x") ]).toEqual([ "ok", "warn", "down", "neutral" ]);
    expect([ financingLabel("mac"), financingLabel("faec"), financingLabel("credits"), financingLabel("other") ]).toEqual([
      "MAC (teto do prestador)", "FAEC", "créditos do programa federal (fora do teto)", "outro financiamento (fora do teto)"
    ]);
    expect([ levelLabel("organization_form"), characterLabel("urgent"), momentLabel("after"), outcomeLabel("not_concluded") ])
      .toEqual([ "forma de organização", "urgência", "depois do atendimento comprovado", "não concluída" ]);
  });
  it("rótulos desconhecidos aparecem crus", () => {
    expect([ kindLabel("sus_x"), stageLabel("paused"), financingLabel("ppi"), levelLabel("rubric"), outcomeLabel("partial") ])
      .toEqual([ "sus_x", "paused", "ppi", "rubric", "partial" ]);
  });
  it("realizado e lista de opções", () => {
    expect(performedLabel({ performed_at: null, performed_source: null })).toBe("a fazer");
    expect(performedLabel({ performed_at: "2026-11-03", performed_source: "performed_procedure" })).toBe("realizado (prontuário) em 03/11/2026");
    expect(performedLabel({ performed_at: "2026-11-03", performed_source: "manual" })).toBe("marcado pela regulação em 03/11/2026");
    expect(optionLabel("4.1", [ { code: "4.1", name: "Óbito" } ])).toBe("Óbito");
    expect(optionLabel("9", [ { code: "4.1", name: "Óbito" } ])).toBe("9");
  });
});

describe("formato", () => {
  it("SIGTAP, quantidade e número de 13 dígitos", () => {
    expect(sigtapOf("03.01.01.007-2")).toBe("0301010072");
    expect(sigtapOf(" 0301010072 ")).toBe("0301010072");
    expect(sigtapOf("030101007")).toBeNull();
    expect(sigtapOf("03010100AB")).toBeNull();
    expect(fmtSigtap("0301010072")).toBe("03.01.01.007-2");
    expect(fmtSigtap("12")).toBe("12");
    expect([ "1", "999", "0", "1000", "2,5", "", "07" ].map(quantityOf)).toEqual([ 1, 999, null, null, null, null, 7 ]);
    expect(fmtNumber13("4126200000015")).toBe("4126200000015");
  });
});

describe("laudo", () => {
  it("CID-10 obrigatório, resumo 20–4000, AIH com caráter e clínica de 2 dígitos", () => {
    const d = { ...EMPTY_LAUDO, summary: "curto" };
    expect(laudoProblems(d, "apac", "H251").map((p) => p.field)).toEqual([ "summary" ]);
    expect(laudoProblems({ ...d, summary: "x".repeat(20) }, "apac", "").map((p) => p.field)).toEqual([ "cid10" ]);
    expect(laudoProblems({ ...d, summary: "x".repeat(20) }, "apac", "")[0].text).toBe("o pedido por laudo exige o CID-10 principal");
    expect(laudoProblems({ ...d, summary: "x".repeat(4001) }, "apac", "H251")[0].text).toBe("o resumo clínico do laudo tem de 20 a 4000 caracteres");
    expect(laudoProblems({ ...d, summary: "x".repeat(20), clinic: "1" }, "aih", "H251").map((p) => p.field)).toEqual([ "character", "clinic" ]);
    expect(laudoProblems({ ...d, summary: "x".repeat(20), character: "elective", clinic: "01" }, "aih", "H251")).toEqual([]);
    expect(laudoProblems({ ...d, summary: "x".repeat(20), cidSecondary: "zz" }, "oci", "H251").map((p) => p.field)).toEqual([ "cidSecondary" ]);
    expect(laudoProblems({ ...d, summary: "x".repeat(20), findings: "y".repeat(4001) }, "apac", "H251").map((p) => p.field)).toEqual([ "findings" ]);
    expect(laudoProblems({ ...d, summary: "x".repeat(20), clinic: "1" }, "apac", "H251")).toEqual([]);
  });
  it("AIH: a clínica vem da lista (frase do coordenador)", () => {
    const d = { ...EMPTY_LAUDO, summary: "x".repeat(20), character: "elective" as const };
    expect(laudoProblems(d, "aih", "H251")).toEqual([ { field: "clinic", text: "escolha a clínica da lista" } ]);
  });
  it("laudoFieldOf: o path do api cai no campo do rascunho", () => {
    const at = (path: unknown, error = "invalid_request") => laudoFieldOf(err(422, { error, path }));
    expect(at("laudo.clinical_summary")).toBe("summary");
    expect(at("laudo.cid_secondary")).toBe("cidSecondary");
    expect(at("laudo.findings")).toBe("findings");
    expect(at("laudo.character")).toBe("character");
    expect(at("laudo.clinic")).toBe("clinic");
    expect(at("cid10")).toBe("cid10");
    expect(at("cid10", "diagnosis_required")).toBe("cid10");
    // Q34: o api recusa quem não pode registrar CID com `cid10_not_allowed_for_cbo`, path `laudo.cid10`: cai no CID-10 principal.
    expect(at("laudo.cid10", "cid10_not_allowed_for_cbo")).toBe("cid10");
    expect(at("laudo.other")).toBeNull();
    expect(at("procedures[1]")).toBeNull();
    expect(at(undefined)).toBeNull();
    expect(laudoFieldOf(new TypeError("x"))).toBeNull();
  });
  it("corpo: sem espaços nas pontas, character e clinic só na AIH, nunca o CID principal", () => {
    const d = { ...EMPTY_LAUDO, summary: `  ${"x".repeat(20)}  `, character: "urgent" as const, clinic: "01" };
    expect(laudoBody(d, "apac")).toEqual({ clinical_summary: "x".repeat(20) });
    expect(laudoBody({ ...d, cidSecondary: " h25.1 ", findings: " ok " }, "aih"))
      .toEqual({ clinical_summary: "x".repeat(20), cid_secondary: "H251", findings: "ok", character: "urgent", clinic: "01" });
  });
  it("rascunho a partir do laudo do api", () => {
    expect(laudoDraftFrom(laudo({ cid_secondary: "I10", findings: "ECG", character: "elective", clinic: "01" })))
      .toEqual({ summary: "Opacidade do cristalino com baixa de acuidade.", cidSecondary: "I10", findings: "ECG", character: "elective", clinic: "01" });
    expect(laudoDraftFrom(laudo())).toEqual({ summary: "Opacidade do cristalino com baixa de acuidade.", cidSecondary: "", findings: "", character: "", clinic: "" });
  });
});

describe("procedimentos", () => {
  const l = (code: string, quantity = "1") => ({ key: code, code, name: null, quantity });
  it("OCI: menos de 2 secundários, repetido, quantidade e teto de 30, com o índice contando o principal", () => {
    expect(proceduresProblems("oci", "0901010014", [ l("0301010072") ]).map((p) => p.text)).toEqual([ "a OCI precisa de pelo menos 2 procedimentos secundários" ]);
    expect(proceduresProblems("oci", "0901010014", [ l("03.01.01.007-2"), l("0301010072"), l("0211020036", "2,5") ]))
      .toEqual([ { index: 2, text: "este procedimento já está no pedido" }, { index: 3, text: "quantidade inteira de 1 a 999" } ]);
    const many = Array.from({ length: 30 }, (_, i) => l(`03010100${String(10 + i)}`));
    expect(proceduresProblems("apac", "0405050372", many)[0].text).toBe("no máximo 30 procedimentos por pedido");
    expect(procedureIndexOf(new ApiError(422, { error: "incompatible_secondary", path: "procedures[2]" }, ""))).toBe(2);
  });
  it("código do principal repetido, formato do código e APAC sem secundários", () => {
    expect(proceduresProblems("apac", "0405050372", [])).toEqual([]);
    expect(proceduresProblems("apac", "0405050372", [ l("0405050372") ])).toEqual([ { index: 1, text: "este procedimento já está no pedido" } ]);
    expect(proceduresProblems("apac", "0405050372", [ l("123") ])).toEqual([ { index: 1, text: "o código SIGTAP tem 10 dígitos" } ]);
  });
  it("corpo: principal primeiro; índice do erro lê procedures[n] e .quantity", () => {
    expect(proceduresBody("0901010014", "2", [ l("03.01.01.007-2", "3") ])).toEqual([
      { sigtap_code: "0901010014", role: "principal", quantity: 2 }, { sigtap_code: "0301010072", role: "secondary", quantity: 3 }
    ]);
    expect(procedureIndexOf(err(422, { error: "invalid_request", path: "procedures[1].quantity" }))).toBe(1);
    expect(procedureIndexOf(err(422, { error: "oci_needs_two_secondaries", path: "procedures" }))).toBeNull();
    expect(procedureIndexOf(new TypeError("x"))).toBeNull();
  });
  it("rascunho a partir do pedido: secundários e quantidade do principal", () => {
    expect(EMPTY_APAC_DRAFT).toEqual({ kind: "bpa", laudo: EMPTY_LAUDO, procedures: [], principalQty: "1" });
    const d = apacDraftFrom({ ...regRequest(), authorization_kind: "oci", laudo: laudo(), procedures: procedures() });
    expect(d.kind).toBe("oci");
    expect(d.principalQty).toBe("1");
    expect(d.procedures.map((p) => p.code)).toEqual(procedures().filter((p) => p.role === "secondary").map((p) => p.sigtap_code));
    expect(d.laudo.summary).toBe("Opacidade do cristalino com baixa de acuidade.");
    expect(apacDraftFrom(regRequest())).toEqual(EMPTY_APAC_DRAFT);
  });
});

describe("faixa", () => {
  it("5º dígito por tipo", () => {
    expect(FIFTH_DIGITS.apac.map((f) => f.digit)).toEqual([ "2", "7", "6", "9" ]);
    expect(FIFTH_DIGITS.aih.map((f) => f.digit)).toEqual([ "1", "5", "8" ]);
  });
  it("número inteiro colado, ordem, 5º dígito do tipo e ano", () => {
    const d = { kind: "aih" as const, fifthDigit: "7", year: "2026", first: "4126200000015", last: "10" };
    expect(rangeProblems(d, TODAY26B).map((p) => p.field)).toEqual([ "fifthDigit", "first" ]);
    expect(rangeProblems(d, TODAY26B)[1].text).toBe("digite só o sequencial (até 7 dígitos, depois do 5º dígito): o número inteiro do ofício da SES tem 13 dígitos");
    expect(rangeProblems({ ...d, fifthDigit: "5", first: "200", last: "100" }, TODAY26B)[0].text).toMatch(/primeiro menor ou igual/);
    expect(rangeProblems({ ...d, fifthDigit: "5", first: "1", last: "9999999", year: "2025" }, TODAY26B)[0].field).toBe("year");
    expect(rangeProblems({ ...d, fifthDigit: "5", first: "1", last: "9999999", year: "2027" }, TODAY26B)).toEqual([]);
    expect(rangeProblems({ ...d, fifthDigit: "5", first: "0", last: "10" }, TODAY26B).map((p) => p.field)).toEqual([ "first" ]);
  });
  it("corpo e campo da recusa", () => {
    expect(rangeBody({ kind: "apac", fifthDigit: "2", year: "2026", first: "1", last: "99" }))
      .toEqual({ kind: "apac", fifth_digit: "2", year: 2026, first_number: 1, last_number: 99 });
    expect([ "first_number", "last_number", "fifth_digit", "year", "kind" ].map((p) => rangeFieldOf(err(422, { error: "invalid_request", path: p }))))
      .toEqual([ "first", "last", "fifthDigit", "year", "kind" ]);
    expect([ fifthDigitLabel("2"), fifthDigitLabel("7"), fifthDigitLabel("1"), fifthDigitLabel("4") ]).toEqual([ "geral (2)", "OCI (7)", "geral (1)", "4" ]);
  });
});

describe("FPO", () => {
  const line = { competence: "202612", level: "procedure" as const, code: "0405050372", financing: "mac" as const, faecProgram: "", quantity: "10", amount: "1.000,00", complement: "" };
  it("FAEC só por procedimento; planilha com BOM e \\r passa, com vírgula recusa", () => {
    expect(fpoLineProblems({ competence: "202612", level: "group", code: "04", financing: "faec", faecProgram: "0001", quantity: "1", amount: "10,00" })
      .map((p) => [ p.field, p.text ])).toEqual([ [ "level", "a linha FAEC é só por procedimento" ] ]);
    expect(fpoHeaderProblem(`﻿${FPO_IMPORT_HEADER}\r`)).toBeNull(); expect(fpoHeaderProblem(FPO_IMPORT_HEADER.replace(/;/g, ","))).not.toBeNull();
  });
  it("fpoFieldOf: o path (ou o código) da recusa vira o campo da linha", () => {
    const map: [ string, string ][] = [
      [ "competence", "competence" ], [ "care_provider_id", "provider" ], [ "level", "level" ], [ "code", "code" ], [ "financing", "financing" ],
      [ "faec_program", "faecProgram" ], [ "quantity", "quantity" ], [ "amount_cents", "amount" ], [ "complement_cents_per_unit", "complement" ]
    ];
    for (const [ path, field ] of map) expect(fpoFieldOf(err(422, { error: "invalid_request", path })), path).toBe(field);
    expect(fpoFieldOf(err(422, { error: "invalid_faec_program" }))).toBe("faecProgram");
    // Onda final do api: 422 faec_not_procedure com path level → o campo nível.
    expect(fpoFieldOf(err(422, { error: "faec_not_procedure", path: "level" }))).toBe("level");
    expect(fpoFieldOf(err(422, { error: "invalid_request", path: "zzz" }))).toBeNull();
    expect(fpoFieldOf(err(422, { error: "invalid_request" }))).toBeNull();
    expect(fpoFieldOf(err(409, { error: "duplicate_fpo_line" }))).toBeNull();
    expect(fpoFieldOf(new TypeError("x"))).toBeNull();
    expect(fpoFieldOf(err(422, { error: "invalid_request", path: "toString" }))).toBeNull();
  });
  it("valor e complemento nunca aparecem crus na recusa", () => {
    expect(regulationApacError(err(422, { error: "invalid_request", path: "amount_cents" }))).toBe("confira o campo: valor");
    expect(regulationApacError(err(422, { error: "invalid_request", path: "complement_cents_per_unit" }))).toBe("confira o campo: complemento por unidade");
    expect(regulationApacError(err(422, { error: "invalid_request", path: "level" }))).toBe("confira o campo: nível");
    expect(regulationApacError(err(422, { error: "invalid_request", path: "code" }))).toBe("confira o campo: código");
    expect(regulationApacError(err(422, { error: "invalid_request", path: "financing" }))).toBe("confira o campo: financiamento");
    expect(regulationApacError(err(422, { error: "invalid_request", path: "competence" }))).toBe("confira o campo: competência");
    expect(regulationApacError(err(422, { error: "invalid_request", path: "faec_program" }))).toBe("escolha o programa FAEC da lista");
    expect(regulationApacError(err(422, { error: "invalid_faec_program" }))).toBe("programa FAEC fora da lista da SIGTAP");
    expect(regulationApacError(err(422, { error: "faec_not_procedure" }))).toBe("a linha FAEC é só por procedimento");
  });
  it("cabeçalho de 9 colunas com o complemento", () => {
    expect(FPO_IMPORT_HEADER).toBe("competencia;cnes;nivel;codigo;financiamento;programa_faec;quantidade;valor;complemento_unitario");
    expect(FPO_IMPORT_MAX_BYTES).toBe(5 * 1024 * 1024);
  });
  it("linha válida; código com o tamanho do nível; FAEC exige o programa; quantidade e valores", () => {
    expect(fpoLineProblems(line)).toEqual([]);
    expect(fpoLineProblems({ ...line, level: "subgroup" }).map((p) => p.field)).toEqual([ "code" ]);
    expect(fpoLineProblems({ ...line, level: "subgroup", code: "0405" })).toEqual([]);
    expect(fpoLineProblems({ ...line, financing: "faec" }).map((p) => p.text)).toEqual([ "escolha o programa FAEC da lista" ]);
    expect(fpoLineProblems({ ...line, financing: "faec", faecProgram: "0001" })).toEqual([]);
    expect(fpoLineProblems({ ...line, quantity: "-1" })[0].text).toBe("quantidade inteira maior ou igual a zero");
    expect(fpoLineProblems({ ...line, quantity: "0", amount: "0,00" })).toEqual([]);
    expect(fpoLineProblems({ ...line, amount: "10.5.0" })[0].text).toBe("valor com vírgula, maior ou igual a zero");
    expect(fpoLineProblems({ ...line, amount: "" })[0].field).toBe("amount");
    expect(fpoLineProblems({ ...line, complement: "abc" }).map((p) => p.field)).toEqual([ "complement" ]);
    expect(fpoLineProblems({ ...line, complement: "2,50" })).toEqual([]);
    expect(fpoLineProblems({ ...line, competence: "2026" }).map((p) => p.field)).toEqual([ "competence" ]);
  });
  it("saldo, competências e rótulos de importação", () => {
    const text = balanceText({ balance_cents: 700000, amount_cents: 1000000, reserved_cents: 300000 } as never);
    expect(text.replace(/ /g, " ")).toBe("saldo R$ 7.000,00 de R$ 10.000,00 (reservado R$ 3.000,00)");
    expect(fpoCompetences("2026-12-01")).toEqual([
      "202702", "202701", "202612", "202611", "202610", "202609", "202608", "202607", "202606", "202605", "202604", "202603", "202602", "202601", "202512"
    ]);
    expect([ fpoStatusLabel("validated"), fpoStatusLabel("applied"), fpoStatusLabel("discarded"), fpoStatusLabel("zzz") ]).toEqual([ "conferida", "aplicada", "descartada", "zzz" ]);
  });
  it("arquivo: sem arquivo, outra extensão, acima de 5 MB", () => {
    expect(fpoFileProblem(null)).toBe("escolha a planilha da programação (.csv)");
    expect(fpoFileProblem(new File([ "x" ], "a.xlsx"))).toMatch(/\.csv/);
    expect(fpoFileProblem({ name: "a.csv", size: FPO_IMPORT_MAX_BYTES + 1 } as File)).toBe("o arquivo passa de 5 MB: divida a planilha por competência");
    expect(fpoFileProblem(new File([ "x" ], "a.csv"))).toBeNull();
  });
  it("códigos de linha da planilha, desconhecido cru", () => {
    expect(fpoRowErrorText("invalid_faec_program")).toBe("programa FAEC fora da lista da SIGTAP");
    expect(fpoRowErrorText("faec_not_procedure")).toBe("a linha FAEC é só por procedimento");
    // Frase a aprovar pelo coordenador (onda final do dashboard).
    expect(fpoRowErrorText("invalid_competence")).toBe("competência deve ser AAAAMM (ano e mês de 01 a 12)");
    expect(fpoRowErrorText("duplicate_line")).toMatch(/^linha repetida/);
    expect(fpoRowErrorText("provider_not_found")).toMatch(/^CNES sem prestador/);
    expect(fpoRowErrorText("zzz")).toBe("zzz");
    expect(fpoRowErrorText("toString")).toBe("toString");
  });
});

describe("OCI", () => {
  const item = { id: "o1", request_ref: "r", target_name: "t", care_provider: null, authorization_number: null, valid_until_competence: null, secondaries: [
    { id: "s1", sigtap_code: "1", name: "a", performed_at: "2026-11-01" }, { id: "s2", sigtap_code: "2", name: "b", performed_at: null }, { id: "s3", sigtap_code: "3", name: "c", performed_at: null }
  ], days_open: 24, oncology_alert: false, expired: false };
  it("alarmes e andamento", () => {
    expect(ociAlarms(item)).toEqual([]);
    expect(ociAlarms({ ...item, oncology_alert: true })).toEqual([ "OCI de oncologia aberta há 24 dias, contados do primeiro atendimento: o prazo é de 30 dias corridos" ]);
    expect(ociAlarms({ ...item, expired: true })).toEqual([ "OCI vencida: encerre como concluída ou não concluída" ]);
    expect(ociAlarms({ ...item, oncology_alert: true, days_open: null })).toEqual([]);
    expect(ociAlarms({ ...item, oncology_alert: true, expired: true }).length).toBe(2);
    expect(ociProgress(item)).toBe("1 de 3 secundários");
  });
});

describe("recusas", () => {
  it("frase do 26b, campo do laudo e da OCI, e queda no 26a", () => {
    expect(regulationApacError(new ApiError(409, { error: "ceiling_exhausted" }, ""))).toBe("o teto do prestador nesta competência não cobre este procedimento");
    expect(regulationApacError(new ApiError(422, { error: "invalid_request", path: "laudo.clinical_summary" }, ""))).toBe("confira o campo: resumo clínico");
    expect(regulationApacError(new ApiError(422, { error: "invalid_request", path: "exit_reason" }, ""))).toBe("escolha o motivo de saída da lista oficial");
    expect(regulationApacError(new ApiError(409, { error: "stale_version" }, ""))).toBe(STALE_TEXT);
  });
  it("campos: outcome, performed_at, budget_source, faec_program, procedures e faixa", () => {
    const inv = (path: string) => regulationApacError(err(422, { error: "invalid_request", path }));
    expect(inv("outcome")).toBe("para concluir, os secundários e a consulta precisam estar realizados");
    expect(inv("performed_at")).toBe("a data do atendimento fica dentro da validade e não passa de hoje");
    expect(inv("budget_source")).toBe("os créditos exigem a fonte orçamentária");
    expect(inv("faec_program")).toBe("escolha o programa FAEC da lista");
    expect(inv("procedures[1].quantity")).toBe("quantidade inteira de 1 a 999");
    expect(inv("procedures")).toBe("confira o campo: procedimentos");
    expect(inv("laudo.clinic")).toBe("confira o campo: clínica");
    expect(inv("first_number")).toBe("confira o campo: primeiro sequencial");
    expect(inv("cid10")).toBe(regulationError(err(422, { error: "invalid_request", path: "cid10" })));
  });
  it("invalid_target só com path authorization_kind; senão o 26a", () => {
    expect(regulationApacError(err(422, { error: "invalid_target", path: "authorization_kind" })))
      .toBe("este procedimento é autorizado por APAC ou AIH, e a regulação por laudo está desligada nesta cidade");
    const other = err(422, { error: "invalid_target", hint: "exam_order" });
    expect(regulationApacError(other)).toBe(regulationError(other));
    const target = err(422, { error: "invalid_target", path: "target_code" });
    expect(regulationApacError(target)).toBe(regulationError(target));
  });
  it("feature_disabled só pela chave do 26b", () => {
    expect(regulationApacError(err(403, { error: "feature_disabled", feature: "care_regulation_apac" }))).toBe(REGULATION_APAC_DISABLED);
    const other = err(403, { error: "feature_disabled", feature: "care_regulation" });
    expect(regulationApacError(other)).toBe(regulationError(other));
  });
  it("sem conexão, código do 26a e lixo", () => {
    expect(regulationApacError(new TypeError("fetch"))).toBe("sem conexão com o servidor — tente de novo");
    expect(regulationApacError(err(403, { error: "authorizer_not_allowed" }))).toMatch(/^você não pode autorizar/);
    expect(regulationApacError(err(413, { error: "file_too_large" }))).toBe("o arquivo passa de 5 MB: divida a planilha por competência");
    expect(regulationApacError("x")).toBe(regulationError("x"));
  });
  it("cid10_not_allowed_for_cbo: com path laudo.*, a frase do pedido por laudo; sem ele, a do 26a", () => {
    expect(regulationApacError(err(422, { error: "cid10_not_allowed_for_cbo", path: "laudo.cid10" })))
      .toBe("o pedido por laudo exige o CID-10, e sua ocupação não registra CID-10 na consulta");
    const plain = err(422, { error: "cid10_not_allowed_for_cbo", path: "cid10" });
    expect(regulationApacError(plain)).toBe(regulationError(plain));
  });
  it("Q35: laudo_signed com a frase aprovada", () => {
    expect(regulationApacError(err(422, { error: "laudo_signed", path: "laudo" })))
      .toBe("o laudo já foi assinado e não muda: para outro laudo, cancele e refaça o pedido");
  });
  it("procedure_already_performed (onda final do api): uma frase para o retirado e outra para o papel trocado", () => {
    expect(regulationApacError(err(422, { error: "procedure_already_performed", path: "procedures" })))
      .toBe("um procedimento já realizado não sai do pedido: acrescente-o de novo à lista");
    expect(regulationApacError(err(422, { error: "procedure_already_performed", path: "procedures[2]" })))
      .toBe("este procedimento já foi realizado: o papel dele no pedido não muda");
    // Outro path (ou nenhum): a frase genérica, como todo código sem frase.
    for (const body of [ { error: "procedure_already_performed", path: "laudo" }, { error: "procedure_already_performed" },
      { error: "procedure_already_performed", path: "procedures[1].quantity" } ]) {
      expect(regulationApacError(err(422, body))).toBe(regulationError(err(422, body)));
    }
  });
  it("encerramento da OCI: os dois códigos oci_* têm frase própria", () => {
    expect(ociCloseError(err(422, { error: "oci_needs_two_secondaries" }))).toBe("para concluir a OCI, pelo menos 2 secundários precisam estar realizados");
    expect(ociCloseError(err(422, { error: "oci_needs_consultation" }))).toBe("para concluir a OCI, a consulta ou teleconsulta precisa estar realizada");
    expect(ociCloseError(err(409, { error: "ceiling_exhausted" }))).toBe(regulationApacError(err(409, { error: "ceiling_exhausted" })));
  });
  it("isStale", () => {
    for (const c of [ "stale_version", "invalid_transition", "apac_settings_changed", "fpo_line_changed", "fpo_import_changed" ]) expect(isStale(err(409, { error: c })), c).toBe(true);
    expect(isStale(err(409, { error: "ceiling_exhausted" }))).toBe(false);
    expect(isStale(new TypeError("x"))).toBe(false);
  });
});

describe("remessa APAC: APAC fora desta remessa (Q46, Q47)", () => {
  it("cada motivo com a frase aprovada, letra por letra; código desconhecido cru", () => {
    const cases: [ string, string ][] = [
      [ "oci_without_secondary", "OCI encerrada sem secundário realizado nesta unidade: confira os procedimentos realizados" ],
      [ "missing_demographics", "cadastro do paciente incompleto (CEP, sexo, nascimento ou CNS): complete o cadastro e gere outra versão" ],
      [ "missing_patient_cns", "paciente sem CNS: complete o cadastro e gere outra versão" ],
      [ "missing_requester_cns", "profissional solicitante sem CNS: complete o cadastro do profissional e gere outra versão" ],
      [ "missing_authorizer", "autorizador ausente: confira quem autorizou e o cadastro dele, e gere outra versão" ],
      [ "missing_cid", "laudo sem CID principal: cancele e refaça o pedido com o laudo completo" ],
      [ "missing_cbo", "solicitante sem CBO: complete o cadastro do profissional e gere outra versão" ],
      [ "invalid_field", "um campo não passa na validação do layout da APAC: confira os cadastros e gere outra versão" ],
      [ "principal_not_performed", "APAC vencida sem o procedimento principal realizado: não vai à remessa" ]
    ];
    for (const [ code, text ] of cases) expect(skippedReasonText(code), code).toBe(text);
    expect(skippedReasonText("motivo_novo")).toBe("motivo_novo");
  });
  it("422 nothing_to_export: com pendências, a frase da Q47 e a lista do corpo; sem pendências, a frase da Task 10", () => {
    const skipped = [ { authorization_id: "au1", reason: "missing_cid" } ];
    const withList = err(422, { error: "nothing_to_export", skipped });
    expect(apacExportError(withList)).toBe("nenhuma APAC desta competência entrou na remessa: corrija as pendências abaixo e gere outra versão");
    expect(skippedOf(withList)).toEqual(skipped);
    const empty = err(422, { error: "nothing_to_export", skipped: [] });
    expect(apacExportError(empty)).toBe("nenhuma APAC com procedimento realizado nem OCI concluída desta unidade nesta competência");
    expect(skippedOf(empty)).toEqual([]);
    expect(skippedOf(err(409, { error: "settings_missing" }))).toEqual([]);
    expect(skippedOf(err(422, { error: "nothing_to_export", skipped: "x" }))).toEqual([]);
    expect(apacExportError(err(409, { error: "settings_missing" }))).toBe(regulationApacError(err(409, { error: "settings_missing" })));
  });
});

describe("frase do campo (Task 5, fix 1)", () => {
  it("apacFieldText dá a frase do path, a mesma da recusa do api; path desconhecido → null", () => {
    expect(apacFieldText("budget_source")).toBe("os créditos exigem a fonte orçamentária");
    expect(apacFieldText("faec_program")).toBe("escolha o programa FAEC da lista");
    expect(apacFieldText("faec_program")).toBe(regulationApacError(err(422, { error: "invalid_request", path: "faec_program" })));
    expect(apacFieldText("constructor")).toBeNull();
    expect(apacFieldText("nada")).toBeNull();
  });
});

describe("nome (código) das listas do api (Task 5, fix 6)", () => {
  it("com nome, \"nome (código)\"; sem nome ou sem lista, só o código", () => {
    const list = [ { code: "02", name: "Estadual" } ];
    expect(namedCode("02", list)).toBe("Estadual (02)");
    expect(namedCode("07", list)).toBe("07");
    expect(namedCode("02", undefined)).toBe("02");
  });
});
