import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  checkLabel, checkSummary, cnesProblem, credentialLabel, featureState, integrationsError, missingPhrase, pfxProblem, recordModeLabel, rndsPasswordProblem, setSummary
} from "./integrations";
import { credential } from "../test/recordModeFixtures";

const apiError = (status: number, body: unknown) => new ApiError(status, body, String(status));

describe("integrações — rótulos", () => {
  it("modo de prontuário e credencial em português; desconhecido sai cru", () => {
    expect(recordModeLabel("off")).toBe("desligado — o Rota Saúde não envia produção");
    expect(recordModeLabel("integrated")).toBe("integrado — o PEC é o prontuário; o Rota Saúde envia o que registra");
    expect(recordModeLabel("record")).toBe("prontuário — o Rota Saúde é o prontuário da cidade");
    expect(recordModeLabel("hybrid")).toBe("hybrid");
    expect(credentialLabel("ledi")).toBe("e-SUS PEC (envio LEDI)");
    expect(credentialLabel("cadsus")).toBe("CADSUS");
    expect(credentialLabel("rnds")).toBe("RNDS — vacinação (certificado A1)");
    expect(credentialLabel("outra")).toBe("outra");
  });

  it("cadastro: quando e por quem; não cadastrada", () => {
    expect(setSummary(credential())).toMatch(/^cadastrada em 01\/10\/2026.*10:00 por admin@curitiba\.demo$/);
    expect(setSummary(credential({ set_by: null }))).not.toContain(" por ");
    expect(setSummary(credential({ set: false, set_at: null, set_by: null }))).toBe("não cadastrada");
  });

  it("último teste: frase e tom por situação", () => {
    expect(checkSummary(credential({ set: false }))).toEqual({ text: "não cadastrada", tone: "neutral" });
    expect(checkSummary(credential({ last_check_status: null, last_check_at: null }))).toEqual({ text: "nunca testada", tone: "neutral" });
    expect(checkSummary(credential()).text).toMatch(/^conexão ok · 02\/10\/2026/);
    expect(checkSummary(credential()).tone).toBe("ok");
    expect(checkSummary(credential({ last_check_status: "unauthorized" })).tone).toBe("down");
    expect(checkSummary(credential({ last_check_status: "unreachable" })).tone).toBe("warn");
    expect(checkSummary(credential({ last_check_status: "error" })).tone).toBe("warn");
    expect(checkLabel(null)).toBe("nunca testada");
    expect(checkLabel("unauthorized")).toBe("usuário ou senha recusados");
  });
});

describe("integrações — o que falta (contratos §2)", () => {
  it("cada código em linguagem simples, dizendo quem resolve", () => {
    expect(missingPhrase("record_mode_off"))
      .toBe("o modo de prontuário da cidade ainda está desligado (quem define é o operador da plataforma)");
    expect(missingPhrase("pec_url_missing")).toBe("falta o endereço do PEC da cidade (quem cadastra é o operador da plataforma)");
    expect(missingPhrase("ibge_code_missing")).toBe("falta o código IBGE da cidade (quem cadastra é o operador da plataforma)");
    expect(missingPhrase("credential_missing:cadsus")).toBe("cadastre a credencial do CADSUS, no quadro Credenciais");
    expect(missingPhrase("credential_unauthorized:ledi"))
      .toBe("a credencial do e-SUS PEC (envio LEDI) foi recusada — troque o usuário e a senha e teste de novo");
  });

  it("código desconhecido nunca some", () => {
    expect(missingPhrase("rnds_certificate_missing")).toBe("pendência não reconhecida: rnds_certificate_missing");
    expect(missingPhrase("credential_missing:rnds")).toBe("cadastre a credencial do RNDS — vacinação (certificado A1), no quadro Credenciais");
  });

  it("estado da funcionalidade: ligada e funcionando, ligada e parada, desligada", () => {
    expect(featureState({ key: "ledi_export", enabled: true, usable: true, missing: [] }))
      .toEqual({ state: "on", label: "ligada e funcionando", tone: "ok" });
    expect(featureState({ key: "ledi_export", enabled: true, usable: false, missing: [ "pec_url_missing" ] }))
      .toEqual({ state: "blocked", label: "ligada, mas parada até resolver o que falta", tone: "warn" });
    expect(featureState({ key: "cadsus_lookup", enabled: false, usable: false, missing: [] }))
      .toEqual({ state: "off", label: "desligada", tone: "neutral" });
  });
});

describe("integrações — erros", () => {
  it("códigos da tela viram frase; o resto segue o padrão das ações", () => {
    expect(integrationsError(apiError(422, { error: "invalid_credential" }))).toBe("preencha usuário e senha");
    expect(integrationsError(apiError(422, { error: "unknown_kind" }))).toBe("tipo de credencial desconhecido — recarregue a página");
    expect(integrationsError(apiError(409, { error: "credential_missing" }))).toBe("cadastre a credencial antes de testar");
    expect(integrationsError(apiError(403, { error: "missing_role" }))).toBe("seu papel não permite esta ação");
    expect(integrationsError(apiError(401, ""))).toBe("sessão expirada — entre de novo");
    expect(integrationsError(new Error("x"))).toBe("não foi possível concluir — tente de novo");
  });
});

describe("integrações — certificado A1 da RNDS", () => {
  it("pfxProblem e cnesProblem", () => {
    expect(pfxProblem(null)).toBe("escolha o arquivo do certificado (.pfx ou .p12)");
    expect(pfxProblem(new File([ "x" ], "a.pdf"))).toBe("o certificado A1 é um arquivo .pfx ou .p12");
    expect(pfxProblem(new File([ new Uint8Array(102_401) ], "a.pfx"))).toBe("o arquivo passa de 100 KB — confira se é o certificado A1");
    expect(pfxProblem(new File([ "x" ], "A.P12"))).toBeNull();
    expect(cnesProblem(" 2001234 ")).toBeNull();
    expect(cnesProblem("20012")).toBe("o CNES solicitante tem 7 dígitos");
  });

  it("recusas do api viram frase", () => {
    expect(integrationsError(apiError(422, { error: "invalid_certificate" }))).toMatch(/não abriu com essa senha/);
    expect(integrationsError(apiError(422, { error: "certificate_expired" }))).toMatch(/vencido/);
    expect(integrationsError(apiError(422, { error: "invalid_requester_cnes" }))).toBe("o CNES solicitante tem 7 dígitos");
  });

  it("pendências dos interruptores", () => {
    expect(missingPhrase("rnds_immunization_disabled")).toBe("ligue antes: Envio das vacinas à RNDS");
    expect(missingPhrase("vaccination_catalog_under_review")).toMatch(/em revisão/);
    expect(missingPhrase("credential_unauthorized:rnds")).toMatch(/RNDS recusou o certificado/);
    expect(missingPhrase("credential_missing:rnds")).toMatch(/RNDS — vacinação/);
  });
});

describe("integrações — recusa da RNDS fala em certificado", () => {
  it("checkLabel por tipo; senha de 1 a 200", () => {
    expect(checkLabel("unauthorized", "rnds")).toBe("certificado recusado");
    expect(checkLabel("unauthorized", "ledi")).toBe("usuário ou senha recusados");
    expect(checkLabel("unauthorized")).toBe("usuário ou senha recusados");
    expect(rndsPasswordProblem("")).not.toBeNull();
    expect(rndsPasswordProblem("x".repeat(200))).toBeNull();
    expect(rndsPasswordProblem("x".repeat(201))).not.toBeNull();
  });
});

describe("integrações — BNAFAR (27b)", () => {
  it("rótulo com o ambiente e pendências", () => {
    expect(credentialLabel("bnafar")).toBe("BNAFAR (SI-BNAFAR)");
    expect(credentialLabel("bnafar", "production")).toBe("BNAFAR (SI-BNAFAR)");
    expect(credentialLabel("bnafar", "homologation")).toBe("BNAFAR (SI-BNAFAR) — homologação");
    expect(credentialLabel("ledi", "homologation")).toBe("e-SUS PEC (envio LEDI)");
    expect(missingPhrase("bnafar_disabled")).toBe("ligue antes: Envio à BNAFAR");
    expect(missingPhrase("vector_supplies_disabled")).toBe("ligue antes: Vigilância ambiental (endemias) ou Centro de zoonoses");
    expect(missingPhrase("credential_missing:bnafar")).toBe("cadastre a credencial do BNAFAR (SI-BNAFAR), no quadro Credenciais");
    expect(missingPhrase("credential_unauthorized:bnafar")).toMatch(/BNAFAR \(SI-BNAFAR\) foi recusada/);
  });

  it("frases de ambiente", () => {
    expect(integrationsError(apiError(422, { error: "invalid_environment" }))).toBe("ambiente desconhecido — recarregue a página");
    expect(integrationsError(apiError(422, { error: "environment_not_allowed" }))).toBe("este ambiente não está disponível nesta instalação");
  });
});

describe("integrações — certificado da regulação (26c)", () => {
  it("rótulo e tag de certificado", () => {
    expect(credentialLabel("rnds_regulation")).toBe("RNDS — regulação (certificado A1)");
    expect(checkLabel("unauthorized", "rnds_regulation")).toBe("certificado recusado");
  });
  it("pendências do envio da regulação", () => {
    expect(missingPhrase("credential_unauthorized:rnds_regulation")).toBe("a RNDS recusou o certificado da regulação — troque o certificado A1 e teste de novo");
    expect(missingPhrase("rnds_sending_disabled")).toBe("ligue antes um dos envios à RNDS (vacina ou regulação)");
    expect(missingPhrase("uf_missing")).toBe("falta a UF da cidade (quem cadastra é o operador da plataforma)");
    expect(missingPhrase("care_regulation_disabled")).toBe("ligue antes: Regulação municipal");
    expect(missingPhrase("credential_missing:rnds_regulation")).toBe("cadastre a credencial do RNDS — regulação (certificado A1), no quadro Credenciais");
  });
  it("erros do api com a frase única", () => {
    const err = (error: string) => new ApiError(422, { error }, "422");
    expect(integrationsError(err("invalid_requester_id"))).toBe("o identificador do solicitante tem só dígitos, como o DATASUS informou");
    expect(integrationsError(err("invalid_responsible_cns"))).toBe("o CNS do responsável tem 15 dígitos e precisa ser válido");
  });
});
