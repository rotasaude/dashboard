// src/lib/api.regulationRnds.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCareOffer, getRegulationRndsStatus, listRegulationRndsSyncs, retryRegulationRndsSync, setRndsRegulationCredential,
  updateCareOffer, updateRegulationRndsSettings
} from "./api";
import { rejectedSync, rndsSettings, rndsStatus } from "../test/regulationRndsFixtures";

function ok(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
}

describe("cliente do envio da regulação à RNDS (módulo 26c)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(() => ok({})); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const urlOf = (i = 0) => new URL(String(fetchMock.mock.calls[i][0]), "http://curitiba.localhost");
  const initOf = (i = 0) => (fetchMock.mock.calls[i][1] ?? {}) as RequestInit;
  const bodyOf = (i = 0) => JSON.parse(String(initOf(i).body));

  it("status, lista sem filtro vazio na URL e reenvio com corpo vazio", async () => {
    fetchMock.mockImplementationOnce(() => ok(rndsStatus())).mockImplementationOnce(() => ok({})).mockImplementationOnce(() => ok(rejectedSync([ "EHR-ERR906" ])));
    await getRegulationRndsStatus(); expect(urlOf(0).pathname).toBe("/regulation/rnds/status");
    expect(await listRegulationRndsSyncs({ status: "blocked", reason: "", before: null })).toEqual({ items: [], next_before: null });
    expect(urlOf(1).pathname + urlOf(1).search).toBe("/regulation/rnds/syncs?status=blocked");
    await retryRegulationRndsSync("rs1");
    expect([ urlOf(2).pathname, initOf(2).method, bodyOf(2) ]).toEqual([ "/regulation/rnds/syncs/rs1/retry", "POST", {} ]);
  });

  it("configurações: PUT com o corpo inteiro e expected_version", async () => {
    const s = rndsSettings();
    await updateRegulationRndsSettings({ priority_by_color: s.priority_by_color, specialty_sigtap: s.specialty_sigtap, send_external: true, expected_version: 1 });
    expect([ urlOf(0).pathname, initOf(0).method, bodyOf(0).expected_version, bodyOf(0).send_external ]).toEqual([ "/regulation/admin/rnds_settings", "PUT", 1, true ]);
  });

  it("credencial da regulação: certificado, senha, CNES, identificador e CNS só no corpo", async () => {
    await setRndsRegulationCredential(new File([ "abc" ], "cert.pfx"), " s3nh@ ", "2384310", "12345", "898001160660761");
    expect([ urlOf(0).pathname, urlOf(0).search, initOf(0).method ]).toEqual([ "/integrations/credentials/rnds_regulation", "", "PUT" ]);
    expect(bodyOf(0)).toEqual({ pfx_base64: "YWJj", pfx_password: " s3nh@ ", requester_cnes: "2384310", requester_id: "12345", responsible_cns: "898001160660761" });
  });

  it("oferta: o PATCH leva só as chaves que vêm (Q12) e o POST leva o CBO", async () => {
    await updateCareOffer("of1", { performer_cbo: "225120" }); expect(bodyOf(0)).toEqual({ performer_cbo: "225120" });
    await updateCareOffer("of1", { quantity: 12 }); expect(bodyOf(1)).toEqual({ quantity: 12 });
    await updateCareOffer("of1", { quantity: 12, performer_cbo: null }); expect(bodyOf(2)).toEqual({ quantity: 12, performer_cbo: null });
    await createCareOffer({ provider_id: "pr2", target_type: "procedure", target_code: "0205010032", month: "2026-12", quantity: 4, performer_cbo: "225120" });
    expect(bodyOf(3).performer_cbo).toBe("225120");
  });
});
