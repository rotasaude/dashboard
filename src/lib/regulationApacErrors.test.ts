// src/lib/regulationApacErrors.test.ts
import { describe, expect, it } from "vitest";
import { REGULATION_APAC_DISABLED, REGULATION_APAC_ERRORS, regulationApacErrorText } from "./regulationApacErrors";

const CODES = [
  "invalid_target", "incompatible_secondary", "oci_needs_two_secondaries", "oci_needs_consultation", "oci_principal_not_group_09",
  "authorizer_not_allowed", "number_range_exhausted", "number_range_overlap", "ceiling_exhausted", "duplicate_fpo_line",
  "apac_settings_changed", "fpo_line_changed", "fpo_import_changed", "expected_version_required", "nothing_to_export",
  "settings_missing", "not_own_provider", "feature_disabled", "invalid_file", "file_too_large", "laudo_signed", "integrity_mismatch",
  // Variantes por path ou por corpo (chave `código.variante`; nunca casam com um código do api).
  "procedure_already_performed.removed", "procedure_already_performed.role", "nothing_to_export.skipped", "cid10_not_allowed_for_cbo.laudo"
];

describe("frases do 26b", () => {
  it("cada código tem frase, distinta, sem _ e sem dado de pessoa", () => {
    for (const c of CODES) expect(regulationApacErrorText(c), c).not.toBeNull();
    const texts = CODES.map((c) => regulationApacErrorText(c) as string);
    expect(new Set(texts).size).toBe(texts.length);
    for (const t of texts) expect(t).not.toContain("_");
    expect(Object.keys(REGULATION_APAC_ERRORS).sort()).toEqual([ ...CODES ].sort());
  });

  it("usa ': ' no lugar do travessão e o texto aprovado do desligado", () => {
    expect(regulationApacErrorText("feature_disabled")).toBe(REGULATION_APAC_DISABLED);
    expect(REGULATION_APAC_DISABLED).toBe("a regulação por laudo (APAC, OCI e AIH) está desligada nesta cidade ou ainda sem a SIGTAP completa");
    expect(regulationApacErrorText("incompatible_secondary")).toBe("este secundário não é compatível com o principal na SIGTAP: troque ou retire");
    expect(regulationApacErrorText("nothing_to_export")).toBe("nenhuma APAC com procedimento realizado nem OCI concluída desta unidade nesta competência");
    for (const t of Object.values(REGULATION_APAC_ERRORS)) expect(t).not.toContain(" — ");
  });

  it("código ausente, e os do 26a, voltam null", () => {
    expect(regulationApacErrorText("outro")).toBeNull();
    for (const c of [ "stale_version", "invalid_transition", "quota_exhausted", "invalid_request", "toString" ]) expect(regulationApacErrorText(c)).toBeNull();
  });
});
