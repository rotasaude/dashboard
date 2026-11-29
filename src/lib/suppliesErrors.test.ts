import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { pharmacyError } from "./pharmacy";
import { OVERRIDE_RATE_LIMITED, READ_RATE_LIMITED, SUPPLIES_DISABLED, SUPPLIES_ERRORS, SUPPLY_PROGRAMS_DISABLED, suppliesError, suppliesRefusals } from "./suppliesErrors";

const e = (status: number, body: unknown) => new ApiError(status, body, String(status));

// Os códigos do api do módulo 27 (apps/api/.claude/mod27s) com frase de tela; B5: o código do farmacêutico é 422, o teto é 429 (nunca 401).
const CODES = [
  "quota_exceeded", "ostomy_return_not_allowed", "not_ostomy_service", "patient_without_cns", "sigtap_max_quantity", "supply_without_sigtap",
  "enrollment_exists", "enrollment_not_active", "enrollment_expired", "supply_enrollment_changed", "supply_quota_rules_changed",
  "device_loan_changed", "device_model_changed", "supply_enrollment_import_changed", "serial_in_use", "term_required", "item_not_in_program",
  "invalid_profile", "invalid_cid10", "cid_not_in_program", "invalid_validity", "invalid_quantity", "enroller_not_allowed",
  "override_requires_pharmacist", "override_code_invalid", "invalid_file", "file_too_large",
  "ostomy_service_not_allowed_in_ubs", "ostomy_service_requires_cnes", "ostomy_responsible_not_linked", "expected_version_required",
  "device_model_inactive"
];

describe("SUPPLIES_ERRORS", () => {
  it("cada código tem frase", () => {
    for (const code of CODES) {
      expect(typeof SUPPLIES_ERRORS[code], code).toBe("string");
      expect(SUPPLIES_ERRORS[code].length, code).toBeGreaterThan(5);
    }
  });
  it("as frases são distintas, sem sublinhado e sem dado de pessoa", () => {
    const seen = new Map<string, string>();
    for (const [ code, text ] of Object.entries(SUPPLIES_ERRORS)) {
      expect(text.includes("_"), `${code}: ${text}`).toBe(false);
      expect(/\d{11}|\d{15}/.test(text), code).toBe(false);
      expect(seen.get(text), `${code} repete a frase de ${seen.get(text)}`).toBeUndefined();
      seen.set(text, code);
    }
  });
  it("as frases aprovadas na Q34 e a forma ': ' do A10", () => {
    expect(SUPPLIES_ERRORS.override_code_invalid).toBe("o código do farmacêutico não confere: peça o código atual do autenticador");
    expect(SUPPLIES_ERRORS.supply_without_sigtap).toBe(
      "a bolsa ainda não tem código SIGTAP válido nesta cidade: a entrega espera a revisão do catálogo ou a carga da SIGTAP"
    );
    expect(SUPPLIES_ERRORS.quota_exceeded).toBe("passa da cota do período: a entrega acima da cota pede a liberação do farmacêutico, com justificativa");
    expect(OVERRIDE_RATE_LIMITED).toBe("muitas tentativas com o código do farmacêutico: espere alguns minutos e tente de novo");
    expect(READ_RATE_LIMITED).toBe("muitas consultas seguidas: espere um minuto e tente de novo");
    expect(SUPPLIES_ERRORS.too_many_requests).toBeUndefined();
    for (const t of [ OVERRIDE_RATE_LIMITED, READ_RATE_LIMITED ]) expect(t.includes("_") || t.includes(" — ")).toBe(false);
    expect(Object.values(SUPPLIES_ERRORS).some((t) => t.includes(" — "))).toBe(false);
  });
  it("as duas frases dos interruptores", () => {
    expect(SUPPLIES_DISABLED).toBe("os insumos na farmácia estão desligados nesta cidade");
    expect(SUPPLY_PROGRAMS_DISABLED).toBe("os programas de insumos estão desligados nesta cidade");
  });
});

describe("suppliesError", () => {
  it("a tabela vale primeiro, pelo código e não pelo status", () => {
    expect(suppliesError(e(422, { error: "override_code_invalid", path: "override.code" }))).toBe(SUPPLIES_ERRORS.override_code_invalid);
    expect(suppliesError(e(403, { error: "override_requires_pharmacist", path: "override.pharmacist_user_id" })))
      .toBe(SUPPLIES_ERRORS.override_requires_pharmacist);
    expect(suppliesError(e(409, { error: "supply_enrollment_changed" }))).toBe(SUPPLIES_ERRORS.supply_enrollment_changed);
  });
  it("429 por rota: a retirada com código, a leitura nominal, e sem opção não é a frase do farmacêutico", () => {
    const tooMany = e(429, { error: "too_many_requests" });
    expect(suppliesError(tooMany, { override: true })).toBe(OVERRIDE_RATE_LIMITED);
    expect(suppliesError(tooMany, { read: true })).toBe(READ_RATE_LIMITED);
    expect(suppliesError(tooMany)).toBe(pharmacyError(tooMany));
    expect(suppliesError(tooMany)).not.toBe(OVERRIDE_RATE_LIMITED);
    expect(suppliesRefusals(tooMany, { override: true })[0].text).toBe(OVERRIDE_RATE_LIMITED);
    expect(suppliesRefusals(tooMany, { read: true })[0].text).toBe(READ_RATE_LIMITED);
    expect(suppliesRefusals(tooMany)[0].text).toBe(pharmacyError(tooMany));
  });
  it("feature_disabled de cada interruptor", () => {
    expect(suppliesError(e(403, { error: "feature_disabled", feature: "pharmacy_supplies" }))).toBe(SUPPLIES_DISABLED);
    expect(suppliesError(e(403, { error: "feature_disabled", feature: "supply_programs" }))).toBe(SUPPLY_PROGRAMS_DISABLED);
  });
  it("o resto cai no pharmacyError", () => {
    const unknown = e(422, { error: "return_exceeds" });
    expect(suppliesError(unknown)).toBe(pharmacyError(unknown));
    const other = e(403, { error: "feature_disabled", feature: "pharmacy" });
    expect(suppliesError(other)).toBe(pharmacyError(other));
    expect(suppliesError(new Error("x"))).toBe(pharmacyError(new Error("x")));
  });
});

describe("suppliesRefusals", () => {
  it("com problems: cada um pela tabela daqui, com o código e o caminho", () => {
    const err = e(422, { error: "invalid_quantity", problems: [
      { error: "invalid_quantity", path: "items[0].quantity" }, { error: "item_not_in_program", path: "items[1].supply_catalog_item_id" },
      { error: "insufficient_balance", path: "items[2].quantity" }
    ] });
    const r = suppliesRefusals(err);
    expect(r.map((x) => x.code)).toEqual([ "invalid_quantity", "item_not_in_program", "insufficient_balance" ]);
    expect(r[0].text).toBe(SUPPLIES_ERRORS.invalid_quantity);
    expect(r[1].text).toBe(SUPPLIES_ERRORS.item_not_in_program);
    expect(r[2].text).toBe("o saldo do lote mudou — os lotes foram relidos; confira a quantidade");
    expect(r[1].path).toBe("items[1].supply_catalog_item_id");
  });
  it("sem problems: a recusa do topo, e o interruptor desligado pela frase daqui", () => {
    expect(suppliesRefusals(e(422, { error: "override_code_invalid", path: "override.code" })))
      .toEqual([ { path: "override.code", code: "override_code_invalid", text: SUPPLIES_ERRORS.override_code_invalid } ]);
    expect(suppliesRefusals(e(403, { error: "feature_disabled", feature: "supply_programs" }))[0].text).toBe(SUPPLY_PROGRAMS_DISABLED);
  });
});
