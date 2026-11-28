// src/lib/regulationRnds.test.ts
import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  alertLines, BLOCK_REASONS, canUseRegulationRnds, cboOf, draftOf, fixActions, fmtSigtap, isStale, miraStatusLabel, pacedLine, priorityLabel,
  REASON_FILTERS, regulationRndsError, requestLink, requesterIdProblem, responsibleCnsProblem, rndsRoles, settingsBody, settingsFieldOf,
  settingsProblems, sigtapOf, syncStatusLabel, syncStatusTone, totals
} from "./regulationRnds";
import { missingPhrase } from "./integrations";
import { REGULATION_DISABLED } from "./regulation";
import { REGULATION_RNDS_DISABLED } from "./regulationRndsErrors";
import { blockedSync, lateStatus, pausedStatus, rejectedSync, rndsSettings, rndsStatus, rndsSync, rndsUser } from "../test/regulationRndsFixtures";

const admin = { admin: true, regulator: false, reader: true };
const reg = { admin: false, regulator: true, reader: true };
const text = (list: ReturnType<typeof fixActions>) => list.map((a) => ("label" in a ? a.label : a.text));

describe("portão e papéis", () => {
  it("exige a regulação e o interruptor ligado, e nunca o operador", () => {
    expect(canUseRegulationRnds(rndsUser())).toBe(true);
    expect(canUseRegulationRnds(rndsUser([ "care_regulator" ], [ "care_regulation", "clinical_record" ]))).toBe(false);
    expect(canUseRegulationRnds(rndsUser([ "care_regulator" ], [ "rnds_regulation" ]))).toBe(false);
    expect(canUseRegulationRnds(null)).toBe(false);
  });
  it("papéis", () => {
    expect(rndsRoles(rndsUser([ "municipal_admin" ]))).toEqual(admin);
    expect(rndsRoles(rndsUser([ "care_regulator" ]))).toEqual(reg);
    expect(rndsRoles(rndsUser([ "health_professional" ]))).toEqual({ admin: false, regulator: false, reader: false });
  });
});

describe("rótulos", () => {
  it("situações, desconhecido cru", () => {
    expect(syncStatusLabel("idle")).toBe("aceito");
    expect(syncStatusLabel("failed")).toBe("falhou: 15 dias de tentativas sem resposta da RNDS");
    expect(syncStatusLabel("erased")).toBe("dados do paciente apagados: nada mais é enviado"); // Q33, item 3
    expect(syncStatusTone("blocked")).toBe("down");
    expect(syncStatusTone("sending")).toBe("info");
    expect(syncStatusLabel("paused_by_platform")).toBe("paused_by_platform");
    expect(syncStatusTone("paused_by_platform")).toBe("neutral");
    expect(miraStatusLabel("returned-to-requester")).toBe("devolvido ao solicitante");
    expect(miraStatusLabel(null)).toBe("—");
    expect(priorityLabel("urgent")).toBe("urgência");
    expect(priorityLabel("routine")).toBe("eletivo");
  });
  it("o filtro de motivo tem os 8 motivos e o literal skeleton, nunca skeleton:<caminho>", () => {
    expect(BLOCK_REASONS).toHaveLength(8);
    expect(REASON_FILTERS).toEqual([ ...BLOCK_REASONS, "skeleton" ]);
    expect(REASON_FILTERS.some((r) => r.startsWith("skeleton:"))).toBe(false);
  });
});

describe("faixa e totais", () => {
  it("envio parado pelo missing, atraso no singular e faixa lenta", () => {
    const s = pausedStatus({ counts: { queued: 0, blocked: 0, rejected: 0, failed: 0, late: 1, accepted: 0 }, late_banner: true, initial_load_pending: 1 });
    expect(alertLines(s)).toEqual([
      `O envio à RNDS está parado. Falta: ${missingPhrase("credential_unauthorized:rnds_regulation")}.`,
      "1 pedido passou do prazo: mudou e a RNDS não aceitou até as 23h do dia seguinte à mudança."
    ]);
    // A fila em lote é nota informativa, fora do alerta (m4).
    expect(pacedLine(s)).toBe(
      "1 pedido na fila de envio em lote (carga inicial ou mudança de configuração), no ritmo de 60 por minuto. Só conta como atrasado depois de 72 horas na fila."
    );
    expect(alertLines(rndsStatus())).toEqual([]);
    expect(pacedLine(rndsStatus())).toBeNull();
  });
  it("atraso e faixa lenta no plural; vários motivos faltando se unem com ponto e vírgula", () => {
    const s = lateStatus({ initial_load_pending: 120, usable: false, missing: [ "ibge_code_missing", "uf_missing" ] });
    const lines = alertLines(s);
    expect(lines[0]).toBe(`O envio à RNDS está parado. Falta: ${missingPhrase("ibge_code_missing")}; ${missingPhrase("uf_missing")}.`);
    expect(lines[1]).toBe("3 pedidos passaram do prazo: mudaram e a RNDS não aceitou até as 23h do dia seguinte à mudança.");
    expect(lines).toHaveLength(2);
    expect(pacedLine(s)).toBe(
      "120 pedidos na fila de envio em lote (carga inicial ou mudança de configuração), no ritmo de 60 por minuto. Só contam como atrasados depois de 72 horas na fila."
    );
  });
  it("totais na ordem do contrato", () => {
    expect(totals(lateStatus())).toEqual([
      { label: "Aceitos", value: 40 }, { label: "Na fila", value: 0 }, { label: "Parados", value: 2 },
      { label: "Recusados", value: 1 }, { label: "Com falha", value: 0 }, { label: "Atrasados", value: 3 }
    ]);
  });
});

describe("atalhos", () => {
  it("CBO do executante: o admin abre a oferta (no mês dela) e o prestador; o regulador só lê o texto", () => {
    const cbo = blockedSync([ "performer_cbo_missing" ], { fix: { offer_id: "of3", provider_id: "pr2", unit_id: null, offer_month: "2026-11-01", settings: false } });
    expect(fixActions(cbo, admin)).toEqual([
      { label: "Abrir a oferta", target: { screen: "regulation-offers", offerId: "of3", month: "2026-11" } },
      { label: "Abrir o prestador", target: { screen: "regulation-offers", providerId: "pr2" } }
    ]);
    expect(fixActions(cbo, reg)).toEqual([ { text: "o administrador da cidade informa o CBO na oferta ou no prestador" } ]);
  });
  it("sem oferta vigente, só o prestador; sem o mês, a oferta abre sem mês", () => {
    const noOffer = blockedSync([ "performer_cbo_missing" ], { fix: { offer_id: null, provider_id: "pr2", unit_id: null, offer_month: null, settings: false } });
    expect(text(fixActions(noOffer, admin))).toEqual([ "Abrir o prestador" ]);
    const noMonth = blockedSync([ "performer_cbo_missing" ], { fix: { offer_id: "of3", provider_id: null, unit_id: null, offer_month: null, settings: false } });
    expect(fixActions(noMonth, admin)).toEqual([ { label: "Abrir a oferta", target: { screen: "regulation-offers", offerId: "of3" } } ]);
  });
  it("CNES do executante e da unidade solicitante, sem repetir o atalho", () => {
    const both = blockedSync([ "performer_without_cnes", "requester_unit_without_cnes" ], { fix: { offer_id: null, provider_id: "pr2", unit_id: "u1", offer_month: null, settings: false } });
    expect(text(fixActions(both, admin))).toEqual([ "Abrir o prestador", "Abrir CNES" ]);
    expect(text(fixActions(both, reg))).toEqual([
      "o administrador da cidade corrige o CNES do prestador ou da unidade", "o administrador da cidade confere a unidade na importação do CNES"
    ]);
    const unit = blockedSync([ "requester_unit_without_cnes" ], { fix: { offer_id: null, provider_id: null, unit_id: "u1", offer_month: null, settings: false } });
    expect(fixActions(unit, admin)).toEqual([ { label: "Abrir CNES", target: { screen: "cnes" } } ]);
  });
  it("SIGTAP sem vigência abre as configurações, também só pelo fix.settings", () => {
    expect(fixActions(blockedSync([ "specialty_without_sigtap" ]), admin)).toEqual([ { label: "Abrir Prazos e lista do enfermeiro", target: { screen: "regulation-settings" } } ]);
    expect(fixActions(blockedSync([ "specialty_without_sigtap" ]), reg)).toEqual([ { text: "o administrador da cidade troca o SIGTAP em Prazos e lista do enfermeiro" } ]);
    const flagged = rndsSync({ fix: { offer_id: null, provider_id: null, unit_id: null, offer_month: null, settings: true } });
    expect(text(fixActions(flagged, admin))).toEqual([ "Abrir Prazos e lista do enfermeiro" ]);
  });
  it("diagnóstico e cor: o regulador abre o pedido; o admin lê o texto", () => {
    const open = { label: "Abrir o pedido", target: { screen: "regulation-queue", requestId: "rr1" } };
    expect(fixActions(blockedSync([ "missing_diagnosis" ]), reg)[0]).toEqual(open);
    // m1: a frase do motivo já diz quem corrige; o admin não ganha o mesmo texto de novo.
    expect(fixActions(blockedSync([ "missing_diagnosis" ]), admin)).toEqual([]);
    expect(fixActions(blockedSync([ "missing_priority" ]), reg)).toEqual([ open ]);
    expect(fixActions(blockedSync([ "missing_priority" ]), admin)).toEqual([ { text: "o regulador decide a cor do pedido na fila" } ]);
  });
  it("quem é admin e regulador vê só atalhos de verdade", () => {
    expect(text(fixActions(blockedSync([ "missing_diagnosis" ]), { admin: true, regulator: true, reader: true }))).toEqual([ "Abrir o pedido" ]);
  });
  it("paciente sem identificação, falta antiga e esqueleto nunca têm atalho", () => {
    for (const r of [ "patient_without_cpf_or_cns", "external_absence_without_schedule", "skeleton:Appointment.start[app-2]" ]) {
      expect(fixActions(blockedSync([ r ]), admin)).toEqual([]);
      expect(fixActions(blockedSync([ r ]), reg)).toEqual([]);
    }
  });
  it("recusado: EHR-ERR906 e 881 vão às Integrações (admin); os demais, ao pedido (regulador)", () => {
    expect(fixActions(rejectedSync([ "EHR-ERR906" ]), admin)).toEqual([ { label: "Abrir Integrações", target: { screen: "integrations" } } ]);
    expect(fixActions(rejectedSync([ "EHR-ERR881" ]), reg)).toEqual([]);
    expect(text(fixActions(rejectedSync([ "EDS-MSG009" ]), reg))).toEqual([ "Abrir o pedido" ]);
    expect(fixActions(rejectedSync([ "EDS-MSG009" ]), admin)).toEqual([]);
    expect(fixActions(rejectedSync([]), reg)).toEqual([]);
  });
  it("link do pedido só para quem abre a fila", () => {
    expect(requestLink(rndsSync(), reg)).toEqual({ screen: "regulation-queue", requestId: "rr1" });
    expect(requestLink(rndsSync(), admin)).toBeNull();
  });
});

describe("formato", () => {
  it.each([
    [ "2251-20", "225120" ], [ " 225120 ", "225120" ], [ "22512", null ], [ "2251201", null ], [ "22A120", null ]
  ])("cboOf(%j) = %j", (raw, code) => expect(cboOf(raw)).toBe(code));
  it.each([
    [ "03.01.01.007-2", "0301010072" ], [ "0301010072 ", "0301010072" ], [ "030101007", null ], [ "03010100721", null ]
  ])("sigtapOf(%j) = %j", (raw, code) => expect(sigtapOf(raw)).toBe(code));
  it("mostra o SIGTAP com pontos", () => {
    expect(fmtSigtap("0301010072")).toBe("03.01.01.007-2");
    expect(fmtSigtap("123")).toBe("123");
  });
  it("CNS do responsável e identificador do solicitante, com as frases da recusa do api", () => {
    expect(responsibleCnsProblem("898 0011 6066 0761")).toBeNull();
    expect(responsibleCnsProblem("898001160660762")).toBe("o CNS do responsável tem 15 dígitos e precisa ser válido");
    expect(requesterIdProblem("12345")).toBeNull();
    expect(requesterIdProblem("BRRNDS-12345")).toBe("o identificador do solicitante tem só dígitos, como o DATASUS informou");
    expect(requesterIdProblem("")).not.toBeNull();
    expect(requesterIdProblem("1".repeat(21))).not.toBeNull();
  });
});

describe("configurações", () => {
  it("rascunho vem do api, com o CBO como chave", () => {
    const d = draftOf(rndsSettings());
    expect(d.rows).toEqual([ { key: "225120", cbo: "225120", name: null, sigtap: "0301010072" } ]);
    expect(d.priority.red).toBe("urgent");
    expect(d.sendExternal).toBe(false);
  });
  it("código limpo, repetido recusado, corpo com a versão e sem o default_sigtap", () => {
    const d = { ...draftOf(rndsSettings()), rows: [ { key: "a", cbo: "2251-20", name: "Cardiologia", sigtap: "03.01.01.007-2" }, { key: "b", cbo: "225120", name: null, sigtap: "0301010072" } ] };
    expect(settingsProblems(d).map((p) => p.text)).toEqual([ "esta especialidade já está na lista" ]);
    const { version: _v, default_sigtap: _d, ...rest } = rndsSettings();
    expect(settingsBody({ ...d, rows: d.rows.slice(0, 1) }, 3)).toEqual({ ...rest, specialty_sigtap: { "225120": "0301010072" }, expected_version: 3 });
  });
  it("formato do CBO e do SIGTAP, e caráter fora de urgente ou eletivo", () => {
    const d = { ...draftOf(rndsSettings()), rows: [ { key: "a", cbo: "22512", name: null, sigtap: "030101007" } ] };
    expect(settingsProblems(d).map((p) => p.text)).toEqual([ "o CBO tem 6 dígitos", "o código SIGTAP tem 10 dígitos" ]);
    const bad = { ...draftOf(rndsSettings()), priority: { red: "urgent", yellow: "normal", green: "routine", blue: "routine" } } as unknown as ReturnType<typeof draftOf>;
    expect(settingsProblems(bad)).toEqual([ { field: "priority_by_color.yellow", text: "o caráter de cada cor é urgência ou eletivo" } ]);
    expect(settingsProblems(draftOf(rndsSettings()))).toEqual([]);
  });
  it("recusa das configurações cai no campo, pelo código da Q13 ou pelo invalid_request", () => {
    expect(settingsFieldOf(new ApiError(422, { error: "invalid_sigtap", path: "specialty_sigtap.225120" }, ""))).toBe("specialty_sigtap.225120");
    expect(settingsFieldOf(new ApiError(422, { error: "invalid_request", path: "priority_by_color.blue" }, ""))).toBe("priority_by_color.blue");
    expect(settingsFieldOf(new ApiError(422, { error: "invalid_request", path: "send_external" }, ""))).toBeNull();
    expect(settingsFieldOf(new ApiError(409, { error: "rnds_settings_changed" }, ""))).toBeNull();
    expect(settingsFieldOf(new TypeError("x"))).toBeNull();
  });
});

describe("recusas", () => {
  it("sem conexão, interruptores, códigos, e o resto cai no 26a", () => {
    expect(regulationRndsError(new TypeError("x"))).toBe("sem conexão com o servidor — tente de novo");
    expect(regulationRndsError(new ApiError(403, { error: "feature_disabled", feature: "care_regulation" }, ""))).toBe(REGULATION_DISABLED);
    expect(regulationRndsError(new ApiError(403, { error: "feature_disabled", feature: "rnds_regulation" }, ""))).toBe(REGULATION_RNDS_DISABLED);
    expect(regulationRndsError(new ApiError(409, { error: "not_retryable" }, ""))).toBe("este pedido não está mais recusado nem com falha: a lista foi relida");
    expect(regulationRndsError(new ApiError(422, { error: "invalid_cbo", path: "specialty_sigtap.22512" }, ""))).toBe("o CBO tem 6 dígitos");
    expect(regulationRndsError(new ApiError(404, { error: "not_found" }, ""))).toBe("pedido não encontrado");
    expect(regulationRndsError(new ApiError(422, { error: "invalid_request", path: "send_external" }, ""))).toContain("confira o campo");
    expect(regulationRndsError("x")).toBe("não foi possível concluir — tente de novo");
  });
  it("isStale só vale para 409 com o código", () => {
    expect(isStale(new ApiError(409, { error: "rnds_settings_changed" }, ""), "rnds_settings_changed")).toBe(true);
    expect(isStale(new ApiError(422, { error: "rnds_settings_changed" }, ""), "rnds_settings_changed")).toBe(false);
    expect(isStale(new ApiError(409, { error: "other" }, ""), "rnds_settings_changed")).toBe(false);
    expect(isStale(new TypeError("x"), "rnds_settings_changed")).toBe(false);
  });
});
