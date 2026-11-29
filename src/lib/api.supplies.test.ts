import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError, applySupplyEnrollmentImport, createDeviceLoan, createDeviceModel, createExternalSupplyEnrollment, discardSupplyEnrollmentImport,
  fetchSupplyEnrollmentImportTemplate, getMinimums, getSupplyEnrollment, getSupplyEnrollmentImport, getSupplyQuotaRules, listAdminDeviceModels,
  listDeviceLoans, listDeviceModels, listLocationPharmacists, listPatientSupplyEnrollments, listPositions, listSupplyEnrollments, putMinimums,
  putSupplyQuotaRules, recordReceipt, recordSupplyDispensation, replaceDeviceLoan, reportDeviceLoanLost, returnDeviceLoan, searchPharmacyItems,
  updateDeviceModel, uploadSupplyEnrollmentImport
} from "./api";
import { AMOXI } from "../test/pharmacyFixtures";
import {
  PHARMACISTS, STRIP, deviceLoan, deviceModel, enrollmentDetail, enrollmentSummary, importRows, pharmacyEnrollment, quotaRules, supplyDispensation,
  supplyImport
} from "../test/suppliesFixtures";

function reply(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}
const ok = (body: unknown) => reply(body);
// CID, perfil, nome e documento de quem retira, motivo, código do farmacêutico e laudo: nunca na URL.
const SENSITIVE = /E11|nph|Joana|RG12345|justific|123456|laudo/i;
const RULES = quotaRules().rules;

describe("cliente dos insumos (módulo 27; contrato §1–§9; pré-voo B1–B6)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(() => ok({})); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const urlOf = (i = fetchMock.mock.calls.length - 1) => new URL(String(fetchMock.mock.calls[i][0]), "http://curitiba.localhost");
  const initOf = (i = fetchMock.mock.calls.length - 1) => (fetchMock.mock.calls[i][1] ?? {}) as RequestInit;
  const bodyOf = (i?: number) => JSON.parse(String(initOf(i).body));
  const writeOf = (i?: number) => [ urlOf(i).pathname, initOf(i).method, (initOf(i).headers as Record<string, string>)["Content-Type"] ];
  const pathOf = (i?: number) => urlOf(i).pathname + urlOf(i).search;
  const allUrlsClean = () => { for (const call of fetchMock.mock.calls) expect(SENSITIVE.test(decodeURIComponent(String(call[0])))).toBe(false); };

  it("retirada: lotes, motivo, terceiro e código só no corpo", async () => {
    fetchMock.mockReturnValueOnce(reply(supplyDispensation(), 201));
    const input = {
      location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "100" } ],
      collector: { name: "Joana Lima", document: "RG12345" }, override: { reason: "viagem longa do paciente", pharmacist_user_id: "u-ph1", code: "123456" }
    };
    const saved = await recordSupplyDispensation(input);
    expect(writeOf()).toEqual([ "/pharmacy/supply_dispensations", "POST", "application/json" ]);
    expect(bodyOf()).toEqual(input);
    expect(bodyOf().override).toEqual({ reason: "viagem longa do paciente", pharmacist_user_id: "u-ph1", code: "123456" });
    expect(urlOf().search).toBe("");
    expect(SENSITIVE.test(urlOf().href)).toBe(false);
    expect([ saved.prescription, saved.supply_enrollment, saved.items[0].supply_catalog_item_id ]).toEqual([ null, { id: "se1", program: "diabetes" }, "sc1" ]);
  });

  it("retirada recusada (B5): 422 do código, 403 do farmacêutico e 429 do teto chegam com o status e o corpo do api", async () => {
    const input = { location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "100" } ],
      override: { reason: "viagem longa do paciente", pharmacist_user_id: "u-ph1", code: "000000" } };
    fetchMock.mockReturnValueOnce(reply({ error: "override_code_invalid", path: "override.code" }, 422))
      .mockReturnValueOnce(reply({ error: "override_requires_pharmacist", path: "override.pharmacist_user_id" }, 403))
      .mockReturnValueOnce(reply({ error: "too_many_requests" }, 429));
    const failures: ApiError[] = [];
    for (let i = 0; i < 3; i++) failures.push(await recordSupplyDispensation(input).then(() => { throw new Error("aceitou"); }, (e: ApiError) => e));
    expect(failures.map((e) => [ e instanceof ApiError, e.status, e.body ])).toEqual([
      [ true, 422, { error: "override_code_invalid", path: "override.code" } ],
      [ true, 403, { error: "override_requires_pharmacist", path: "override.pharmacist_user_id" } ],
      [ true, 429, { error: "too_many_requests" } ]
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("inscrições do paciente: só o id na URL, na farmácia e no prontuário (/attendance, B1)", async () => {
    fetchMock.mockReturnValueOnce(ok({ items: [ pharmacyEnrollment() ], next_before: null }));
    expect(await listSupplyEnrollments("p1")).toEqual([ pharmacyEnrollment() ]);
    expect([ pathOf(), initOf().method ]).toEqual([ "/pharmacy/supply_enrollments?patient_id=p1", undefined ]);
    expect(await listSupplyEnrollments("p1")).toEqual([]);

    fetchMock.mockReturnValueOnce(ok({ items: [ enrollmentSummary() ], next_before: null }));
    expect(await listPatientSupplyEnrollments("p1")).toEqual([ enrollmentSummary() ]);
    expect([ pathOf(), initOf().method ]).toEqual([ "/attendance/patients/p1/supply_enrollments", undefined ]);
    expect(await listPatientSupplyEnrollments("p1")).toEqual([]);

    fetchMock.mockReturnValueOnce(ok(enrollmentDetail()));
    const detail = await getSupplyEnrollment("se1");
    expect([ pathOf(), detail.cid10, detail.profile ]).toEqual([
      "/attendance/supply_enrollments/se1", "E119", { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 3 }
    ]);
    allUrlsClean();
  });

  it("inscrição com laudo externo: tudo no corpo; volta o resumo", async () => {
    fetchMock.mockReturnValueOnce(reply(enrollmentSummary({ id: "se5" }), 201));
    const input = {
      location_id: "l2", patient_id: "pa1", program: "diabetes" as const, cid10: "E119",
      profile: { insulin_type: "nph" as const, applications_per_day: 2, measurements_per_day: 3 }, preferred_unit_id: "u1", valid_until: "2027-02-28",
      external_report: { professional_name: "Dra. Helena Prado (laudo)", council: "CRM" as const, council_state: "PR", council_number: "12345", issued_on: "2026-11-20" }
    };
    expect((await createExternalSupplyEnrollment(input)).id).toBe("se5");
    expect([ ...writeOf(), urlOf().search, bodyOf() ]).toEqual([ "/pharmacy/supply_enrollments", "POST", "application/json", "", input ]);
    allUrlsClean();
  });

  it("farmacêuticos do local: a lista do envelope (vazia sem a chave)", async () => {
    fetchMock.mockReturnValueOnce(ok({ items: PHARMACISTS, next_before: null }));
    expect(await listLocationPharmacists("l2")).toEqual(PHARMACISTS);
    expect([ pathOf(), initOf().method ]).toEqual([ "/pharmacy/locations/l2/pharmacists", undefined ]);
    expect(await listLocationPharmacists("l2")).toEqual([]);
  });

  it("comodato (B3): empréstimo e fim com location_id no corpo; troca com o termo e o 201 do novo; lista por unidade e situação", async () => {
    fetchMock.mockReturnValueOnce(reply(deviceLoan(), 201));
    const lend = { location_id: "l2", patient_id: "pa1", device_model_id: "dm1", serial_number: "GL-0042", term_accepted: true as const };
    expect((await createDeviceLoan(lend)).id).toBe("dl1");
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/device_loans", "POST", "application/json", lend ]);

    fetchMock.mockReturnValueOnce(ok(deviceLoan({ status: "returned", version: 3 })));
    expect((await returnDeviceLoan("dl1", { location_id: "l2", expected_version: 2 })).status).toBe("returned");
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/device_loans/dl1/return", "POST", "application/json", { location_id: "l2", expected_version: 2 } ]);

    fetchMock.mockReturnValueOnce(reply(deviceLoan({ id: "dl2", serial_number: "GL-0099" }), 201));
    const replace = { location_id: "l2", expected_version: 2, device_model_id: "dm1", serial_number: "GL-0099", term_accepted: true as const };
    expect((await replaceDeviceLoan("dl1", replace)).id).toBe("dl2");
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/device_loans/dl1/replace", "POST", "application/json", replace ]);

    fetchMock.mockReturnValueOnce(ok(deviceLoan({ status: "lost", version: 3 })));
    expect((await reportDeviceLoanLost("dl1", { location_id: "l2", expected_version: 2, police_report_number: "BO-778" })).status).toBe("lost");
    expect([ ...writeOf(), urlOf().search, bodyOf() ]).toEqual([
      "/pharmacy/device_loans/dl1/loss", "POST", "application/json", "", { location_id: "l2", expected_version: 2, police_report_number: "BO-778" }
    ]);
    expect(urlOf().href).not.toMatch(/BO-778/);

    fetchMock.mockReturnValueOnce(ok({ items: [ deviceLoan() ], next_before: "c1" }));
    expect(await listDeviceLoans({ healthUnitId: "u1", status: "active" })).toEqual({ items: [ deviceLoan() ], next_before: "c1" });
    expect([ urlOf().pathname, Object.fromEntries(urlOf().searchParams) ]).toEqual([ "/pharmacy/device_loans", { health_unit_id: "u1", status: "active", limit: "50" } ]);
    expect(pathOf()).toBe("/pharmacy/device_loans?health_unit_id=u1&status=active&limit=50");
    expect(await listDeviceLoans({ healthUnitId: "u1", before: "c1" })).toEqual({ items: [], next_before: null });
    expect(pathOf()).toBe("/pharmacy/device_loans?health_unit_id=u1&before=c1&limit=50");
  });

  it("modelos de aparelho: ativos para quem entrega; todos e a escrita no admin, o PATCH com expected_version", async () => {
    fetchMock.mockReturnValueOnce(ok({ items: [ deviceModel() ], next_before: null }));
    expect(await listDeviceModels()).toEqual([ deviceModel() ]);
    expect([ pathOf(), initOf().method ]).toEqual([ "/pharmacy/device_models", undefined ]);
    fetchMock.mockReturnValueOnce(ok({ items: [ deviceModel(), deviceModel({ id: "dm2", active: false }) ], next_before: null }));
    expect(await listAdminDeviceModels()).toHaveLength(2);
    expect(pathOf()).toBe("/pharmacy/admin/device_models");
    expect(await listAdminDeviceModels()).toEqual([]);

    const input = { name: "Glicosímetro G-100", kind: "glucometer" as const, supplier: null, compatible_supply_catalog_item_id: "sc1", active: true };
    fetchMock.mockReturnValueOnce(reply(deviceModel(), 201));
    expect((await createDeviceModel(input)).id).toBe("dm1");
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/admin/device_models", "POST", "application/json", input ]);
    fetchMock.mockReturnValueOnce(ok(deviceModel({ version: 2, active: false })));
    expect((await updateDeviceModel("dm1", { active: false }, 1)).version).toBe(2);
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/admin/device_models/dm1", "PATCH", "application/json", { active: false, expected_version: 1 } ]);
  });

  it("regras de cota: GET por programa; PUT com o programa, a versão e as regras", async () => {
    fetchMock.mockReturnValueOnce(ok(quotaRules()));
    expect(await getSupplyQuotaRules("diabetes")).toEqual(quotaRules());
    expect([ pathOf(), initOf().method ]).toEqual([ "/pharmacy/admin/supply_quota_rules?program=diabetes", undefined ]);
    fetchMock.mockReturnValueOnce(ok(quotaRules({ version: 4 })));
    expect((await putSupplyQuotaRules("diabetes", RULES, 3)).version).toBe(4);
    expect([ ...writeOf(), urlOf().search, bodyOf() ]).toEqual([
      "/pharmacy/admin/supply_quota_rules", "PUT", "application/json", "", { program: "diabetes", expected_version: 3, rules: RULES }
    ]);
  });

  it("importação (B4): base64 sem nome; página por before opaco e situação; aplicar e descartar com expected_version; modelo pelo binaryFetch", async () => {
    const detail = { ...supplyImport(), rows: importRows(2), next_before: "cur-2" };
    fetchMock.mockReturnValueOnce(reply(detail, 201));
    expect(await uploadSupplyEnrollmentImport(new File([ "abc" ], "pacientes Joana.csv"))).toEqual(detail);
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/supply_enrollment_imports", "POST", "application/json", { file_base64: "YWJj" } ]);
    expect(String(initOf().body)).not.toMatch(/Joana|\.csv/);

    fetchMock.mockReturnValueOnce(ok({ ...supplyImport(), rows: importRows(1, { status: "error", error_codes: [ "person_not_found" ] }), next_before: null }));
    const page = await getSupplyEnrollmentImport("si1", { before: "cur-2", status: "error" });
    expect([ pathOf(), page.next_before, page.report.errors_by_code ]).toEqual([
      "/pharmacy/supply_enrollment_imports/si1?before=cur-2&status=error", null, { person_not_found: 1, invalid_cid10: 1 }
    ]);
    fetchMock.mockReturnValueOnce(ok({ ...supplyImport(), rows: importRows(1, { status: "applied" }), next_before: "cur-3" }));
    await getSupplyEnrollmentImport("si1", { status: "applied", limit: 1 });
    expect(pathOf()).toBe("/pharmacy/supply_enrollment_imports/si1?status=applied&limit=1");
    await getSupplyEnrollmentImport("si1", { limit: 0 });
    expect(pathOf()).toBe("/pharmacy/supply_enrollment_imports/si1?limit=0");
    fetchMock.mockReturnValueOnce(ok(supplyImport()));
    expect(await getSupplyEnrollmentImport("si1")).toEqual({ ...supplyImport(), rows: [], next_before: null });
    expect(pathOf()).toBe("/pharmacy/supply_enrollment_imports/si1");

    fetchMock.mockReturnValueOnce(ok({ ...supplyImport({ status: "applied", version: 2, report: { ...supplyImport().report, rows_applied: 8 } }), rows: [], next_before: null }));
    expect((await applySupplyEnrollmentImport("si1", 1)).report.rows_applied).toBe(8);
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/supply_enrollment_imports/si1/apply", "POST", "application/json", { expected_version: 1 } ]);
    fetchMock.mockReturnValueOnce(ok({ ...supplyImport({ status: "discarded", version: 2 }), rows: [], next_before: null }));
    expect((await discardSupplyEnrollmentImport("si1", 1)).status).toBe("discarded");
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/supply_enrollment_imports/si1/discard", "POST", "application/json", { expected_version: 1 } ]);

    fetchMock.mockReturnValueOnce(Promise.resolve(new Response("programa;cpf;cns\r\n", {
      status: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="pacientes-programas.csv"' }
    })));
    const template = await fetchSupplyEnrollmentImportTemplate();
    expect([ template.filename, await template.blob.text() ]).toEqual([ "pacientes-programas.csv", "programa;cpf;cns\r\n" ]);
    expect([ pathOf(), (initOf().headers as Record<string, string>).Accept ]).toEqual([ "/pharmacy/supply_enrollment_imports/template.csv", "text/csv" ]);
  });

  it("estoque: busca pelo item_kind; entrada, posição e mínimos pela chave do insumo", async () => {
    fetchMock.mockReturnValueOnce(ok({ items: [ STRIP ] }));
    expect(await searchPharmacyItems("tira", "supply")).toEqual([ STRIP ]);
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/items/search", "POST", "application/json", { q: "tira", item_kind: "supply" } ]);
    await searchPharmacyItems("larvicida", "vector_control");
    expect(bodyOf()).toEqual({ q: "larvicida", domain: "vector_control" });
    await searchPharmacyItems("amox");
    expect(bodyOf()).toEqual({ q: "amox" });

    const line = { supply_catalog_item_id: "sc1", lot_number: "TR2611", expires_on: "2027-06-30", quantity: "500",
      package: { units_per_package: 50, packages: 10 } };
    const receipt = { location_id: "l1", document: { kind: "invoice" as const, number: "NF 77", supplier: "Distribuidora Sul" }, items: [ line ] };
    await recordReceipt(receipt);
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/receipts", "POST", "application/json", receipt ]);

    expect(await listPositions({ locationId: "l2", supplyCatalogItemId: "sc1" })).toEqual({ positions: [], next_before: null });
    expect([ urlOf().pathname, Object.fromEntries(urlOf().searchParams) ]).toEqual([
      "/pharmacy/positions", { location_id: "l2", supply_catalog_item_id: "sc1", limit: "50" }
    ]);

    const rows = [ { catalog_item_id: null, supply_catalog_item_id: "sc1", minimum: "200.00", item: STRIP }, { catalog_item_id: "ci1", minimum: "50.00", item: AMOXI } ];
    fetchMock.mockReturnValueOnce(ok({ minimums: rows }));
    expect(await getMinimums("l2")).toEqual(rows);
    await putMinimums("l2", [ { supply_catalog_item_id: "sc1", minimum: "250" }, { catalog_item_id: "ci1", minimum: "50" } ]);
    expect([ ...writeOf(), bodyOf() ]).toEqual([ "/pharmacy/locations/l2/minimums", "PUT", "application/json",
      { minimums: [ { supply_catalog_item_id: "sc1", minimum: "250" }, { catalog_item_id: "ci1", minimum: "50" } ] } ]);
  });
});
