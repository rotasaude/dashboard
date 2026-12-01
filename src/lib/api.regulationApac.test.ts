// src/lib/api.regulationApac.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  discardFpoImport, createNumberRange, createOciQueueExport, fetchApacExportFile, fetchFpoImportTemplate, fetchOciQueueExportFile,
  getApacOptions, getApacSettings, getFpoImport, listNumberRanges,
  applyFpoImport, authorizeRegulationRequest, closeOci, createApacExport, createFpoLine, createRegulationRequest, getAuthorizationPreview,
  complementRegulationRequest, fetchRegulationLaudoPdf, listAwaitingReview, listApacExports, listCompatibleTargets, listFpoLines, listOci,
  listFpoImportRows, listOciQueueExports, markProcedurePerformed, reviewAuthorization, searchRegulationTargets, setNumberRangeActive, updateApacSettings,
  updateFpoLine, uploadFpoImport
} from "./api";

function ok(body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }): Promise<Response> {
  return Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers }));
}

describe("cliente da regulação por laudo (26b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(() => ok({})); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const urlOf = (i = 0) => new URL(String(fetchMock.mock.calls[i][0]), "http://curitiba.localhost");
  const initOf = (i = 0) => (fetchMock.mock.calls[i][1] ?? {}) as RequestInit;
  const bodyOf = (i = 0) => JSON.parse(String(initOf(i).body));

  it("pedido por laudo: tipo, laudo e procedimentos só no corpo, sem CID principal no laudo", async () => {
    await createRegulationRequest("c1", { type: "procedure", target_code: "0901010014", justification: "dor torácica aos esforços",
      suggested_color: "yellow", cid10: "I209", authorization_kind: "oci", laudo: { clinical_summary: "a".repeat(40) },
      procedures: [ { sigtap_code: "0901010014", role: "principal", quantity: 1 }, { sigtap_code: "0301010072", role: "secondary", quantity: 1 } ] });
    expect([ urlOf(0).pathname, urlOf(0).search, initOf(0).method ]).toEqual([ "/attendance/consultations/c1/regulation_requests", "", "POST" ]);
    expect([ bodyOf(0).cid10, "cid_principal" in bodyOf(0).laudo, bodyOf(0).procedures.length ]).toEqual([ "I209", false, 2 ]);
  });

  it("complemento leva só laudo e procedimentos, nunca o instrumento", async () => {
    await complementRegulationRequest("rr1", { justification: "mais dados clínicos do paciente", version: 3, laudo: { clinical_summary: "a".repeat(40) } });
    expect([ urlOf(0).pathname, "authorization_kind" in bodyOf(0), bodyOf(0).laudo.clinical_summary.length ]).toEqual([ "/regulation/requests/rr1/complement", false, 40 ]);
  });

  it("busca por instrumento: kind só quando não é BPA", async () => {
    await searchRegulationTargets("catarata", "procedure", "apac"); expect(urlOf(0).searchParams.get("kind")).toBe("apac");
    await searchRegulationTargets("eco", "procedure", "bpa"); expect(urlOf(1).searchParams.has("kind")).toBe(false);
    await searchRegulationTargets("eco", "procedure"); expect(urlOf(2).searchParams.has("kind")).toBe(false);
  });

  it("secundários compatíveis: principal na URL, envelope ausente vira lista vazia", async () => {
    fetchMock.mockImplementationOnce(() => ok({ targets: [ { type: "procedure", code: "0301010072", name: "Consulta" } ] }));
    expect((await listCompatibleTargets("0901010014")).length).toBe(1);
    expect([ urlOf(0).pathname, Object.fromEntries(urlOf(0).searchParams) ]).toEqual([ "/regulation/targets/compatible", { principal: "0901010014", limit: "20" } ]);
    expect(await listCompatibleTargets("0901010014")).toEqual([]);
    // Q33: `q` (código ou nome) só quando não está vazio; `limit` até 50.
    await listCompatibleTargets("0901010014", "eletro", 50);
    expect(Object.fromEntries(urlOf(2).searchParams)).toEqual({ principal: "0901010014", q: "eletro", limit: "50" });
    await listCompatibleTargets("0901010014", "  ", 50);
    expect(Object.fromEntries(urlOf(3).searchParams)).toEqual({ principal: "0901010014", limit: "50" });
    await listCompatibleTargets("0901010014", null);
    expect(Object.fromEntries(urlOf(4).searchParams)).toEqual({ principal: "0901010014", limit: "20" });
  });

  it("prévia, autorização com financiamento, fonte orçamentária e acima do teto", async () => {
    await getAuthorizationPreview("rr1", { offerId: "of1", financing: null, faecProgram: "" });
    expect(urlOf(0).pathname + urlOf(0).search).toBe("/regulation/requests/rr1/authorization_preview?offer_id=of1");
    await getAuthorizationPreview("rr1", { offerId: "of1", financing: "faec", faecProgram: "030001" });
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ offer_id: "of1", financing: "faec", faec_program: "030001" });
    await authorizeRegulationRequest("rr1", { offer_id: "of1", version: 3, financing: "credits", budget_source: "02", ceiling_override_reason: "paciente com risco de perda visual" });
    expect(bodyOf(2)).toEqual({ offer_id: "of1", version: 3, financing: "credits", budget_source: "02", ceiling_override_reason: "paciente com risco de perda visual" });
  });

  it("laudo em PDF", async () => {
    fetchMock.mockImplementationOnce(() => ok("%PDF", { "Content-Type": "application/pdf" }));
    await fetchRegulationLaudoPdf("rr1");
    expect(urlOf(0).pathname).toBe("/regulation/requests/rr1/laudo.pdf");
  });

  it("revisão, OCI e encerramento com outcome e motivo de saída", async () => {
    await listAwaitingReview(null); expect([ urlOf(0).pathname, urlOf(0).searchParams.get("stage") ]).toEqual([ "/regulation/authorizations", "awaiting_review" ]);
    await reviewAuthorization("au1", { decision: "deny", reason: "atendimento não comprovado", version: 4 });
    expect([ urlOf(1).pathname, bodyOf(1).decision ]).toEqual([ "/regulation/authorizations/au1/review", "deny" ]);
    await listOci(null); expect(urlOf(2).pathname).toBe("/regulation/oci");
    await markProcedurePerformed("rr1", "rp2", { performed_at: "2026-12-01", version: 4 });
    expect(urlOf(3).pathname).toBe("/regulation/requests/rr1/procedures/rp2/performed");
    await closeOci("rr1", { outcome: "not_concluded", exit_reason: "4.1", version: 5 });
    expect([ urlOf(4).pathname, bodyOf(4) ]).toEqual([ "/regulation/requests/rr1/oci_close", { outcome: "not_concluded", exit_reason: "4.1", version: 5 } ]);
  });

  it("momento por PUT com expected_version; faixa e FPO com complemento", async () => {
    await updateApacSettings({ authorization_moment: "after", expected_version: 2 });
    expect([ urlOf(0).pathname, initOf(0).method, bodyOf(0) ]).toEqual([ "/regulation/admin/apac_settings", "PUT", { authorization_moment: "after", expected_version: 2 } ]);
    await setNumberRangeActive("nr1", false); expect([ initOf(1).method, bodyOf(1) ]).toEqual([ "PATCH", { active: false } ]);
    await listFpoLines({ competence: "202612", careProviderId: null });
    expect([ urlOf(2).searchParams.get("competence"), urlOf(2).searchParams.has("care_provider_id") ]).toEqual([ "202612", false ]);
    await createFpoLine({ competence: "202612", care_provider_id: "pr1", level: "procedure", code: "0405050372", financing: "mac", quantity: 10, amount_cents: 1000, complement_cents_per_unit: 250 });
    expect(bodyOf(3).complement_cents_per_unit).toBe(250);
    await updateFpoLine("fl1", { quantity: 12, amount_cents: 1200, complement_cents_per_unit: 0, expected_version: 1 });
    expect([ urlOf(4).pathname, initOf(4).method, bodyOf(4) ]).toEqual([ "/regulation/admin/fpo_lines/fl1", "PATCH", { quantity: 12, amount_cents: 1200, complement_cents_per_unit: 0, expected_version: 1 } ]);
  });

  it("planilha da FPO: só o base64 no corpo, nome fora", async () => {
    await uploadFpoImport(new File([ "abc" ], "fpo-dezembro.csv")); expect(bodyOf(0)).toEqual({ file_base64: "YWJj" });
    await applyFpoImport("fi1", 1); expect([ urlOf(1).pathname, bodyOf(1) ]).toEqual([ "/regulation/admin/fpo_imports/fi1/apply", { expected_version: 1 } ]);
  });

  it("linhas da importação (onda final do api): rota própria com cursor e limite; envelope ausente vira vazio", async () => {
    fetchMock.mockImplementationOnce(() => ok({ rows: [ { line: 2 } ], next_before: "c2" })).mockImplementationOnce(() => ok({}));
    expect(await listFpoImportRows("fi1")).toEqual({ rows: [ { line: 2 } ], next_before: "c2" });
    expect([ urlOf(0).pathname, Object.fromEntries(urlOf(0).searchParams), initOf(0).method ?? "GET" ])
      .toEqual([ "/regulation/admin/fpo_imports/fi1/rows", { limit: "50" }, "GET" ]);
    expect(await listFpoImportRows("fi1", "c2")).toEqual({ rows: [], next_before: null });
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ limit: "50", before: "c2" });
  });

    it("remessa e fila nominal: listas vazias sem envelope", async () => {
    fetchMock.mockImplementationOnce(() => ok({})).mockImplementationOnce(() => ok({}));
    expect(await listApacExports({ healthUnitId: "u1", competence: null })).toEqual([]);
    expect(urlOf(0).search).toBe("?health_unit_id=u1");
    expect(await listOciQueueExports()).toEqual([]);
    await createApacExport("u1", "202612"); expect(bodyOf(2)).toEqual({ health_unit_id: "u1", competence: "202612" });
  });

  it("listas paginadas: envelope populado, before e limit", async () => {
    const page = { items: [ { id: "x1" } ], next_before: "cur2" };
    fetchMock.mockImplementation(() => ok(page));
    expect(await listAwaitingReview("cur1")).toEqual(page);
    expect(Object.fromEntries(urlOf(0).searchParams)).toEqual({ stage: "awaiting_review", before: "cur1", limit: "50" });
    expect(await listOci("cur1")).toEqual(page);
    expect([ urlOf(1).pathname, Object.fromEntries(urlOf(1).searchParams) ]).toEqual([ "/regulation/oci", { before: "cur1", limit: "50" } ]);
    expect(await listFpoLines({ competence: "202612", careProviderId: "pr1", before: "cur1" })).toEqual(page);
    expect(Object.fromEntries(urlOf(2).searchParams)).toEqual({ competence: "202612", before: "cur1", limit: "50", care_provider_id: "pr1" });
  });

  it("listas em envelope { items } populado", async () => {
    fetchMock.mockImplementation(() => ok({ items: [ { id: "x1" } ] }));
    expect(await listNumberRanges()).toEqual([ { id: "x1" } ]);
    expect(urlOf(0).pathname).toBe("/regulation/admin/number_ranges");
    expect(await listApacExports({})).toEqual([ { id: "x1" } ]);
    expect(await listOciQueueExports()).toEqual([ { id: "x1" } ]);
    expect(urlOf(2).pathname).toBe("/regulation/oci_queue_exports");
  });

  it("marcar procedimento realizado: corpo", async () => {
    await markProcedurePerformed("rr1", "rp2", { performed_at: "2026-12-01", version: 4 });
    expect(bodyOf(0)).toEqual({ performed_at: "2026-12-01", version: 4 });
    expect(initOf(0).method).toBe("POST");
  });

  it("leituras e escritas administrativas: método, caminho e corpo", async () => {
    const RANGE = { kind: "apac" as const, fifth_digit: "2", year: 2026, first_number: 1, last_number: 9000 };
    const cases: [ () => Promise<unknown>, string, string, unknown? ][] = [
      [ () => createNumberRange(RANGE), "POST", "/regulation/admin/number_ranges", RANGE ],
      [ () => getApacSettings(), "GET", "/regulation/admin/apac_settings" ],
      [ () => getApacOptions(), "GET", "/regulation/apac_options" ],
      [ () => getFpoImport("fi1"), "GET", "/regulation/admin/fpo_imports/fi1" ],
      [ () => discardFpoImport("fi1", 2), "POST", "/regulation/admin/fpo_imports/fi1/discard", { expected_version: 2 } ],
      [ () => createOciQueueExport("202612"), "POST", "/regulation/oci_queue_exports", { competence: "202612" } ]
    ];
    for (const [ i, [ call, method, path, body ] ] of cases.entries()) {
      await call();
      expect([ urlOf(i).pathname, initOf(i).method ?? "GET" ]).toEqual([ path, method ]);
      if (body !== undefined) expect(bodyOf(i)).toEqual(body);
    }
  });

  it("arquivos: caminho e Accept", async () => {
    const cases: [ () => Promise<unknown>, string, string ][] = [
      [ () => fetchFpoImportTemplate(), "/regulation/admin/fpo_imports/template.csv", "text/csv" ],
      [ () => fetchApacExportFile("ae1"), "/regulation/apac_exports/ae1/file", "application/octet-stream, */*" ],
      [ () => fetchOciQueueExportFile("oq1"), "/regulation/oci_queue_exports/oq1/file", "text/csv" ]
    ];
    for (const [ i, [ call, path, accept ] ] of cases.entries()) {
      fetchMock.mockImplementationOnce(() => ok("a;b", { "Content-Type": "text/csv" }));
      await call();
      expect(urlOf(i).pathname).toBe(path);
      expect((initOf(i).headers as Record<string, string>).Accept).toBe(accept);
    }
  });
});
