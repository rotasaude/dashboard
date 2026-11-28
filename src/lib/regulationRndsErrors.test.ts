// src/lib/regulationRndsErrors.test.ts
import { describe, expect, it } from "vitest";
import {
  REGULATION_RNDS_DISABLED, REGULATION_RNDS_ERRORS, REJECTED_WITHOUT_CODE, blockReasonText, lastRefusalText, regulationRndsErrorText
} from "./regulationRndsErrors";

const CODES = [
  "missing_diagnosis", "requester_unit_without_cnes", "performer_without_cnes", "patient_without_cpf_or_cns", "performer_cbo_missing",
  "specialty_without_sigtap", "missing_priority", "external_absence_without_schedule", "EHR-ERR906", "EHR-ERR881", "EDS-MSG009",
  "feature_disabled", "rnds_settings_changed", "not_retryable", "invalid_priority", "invalid_cbo", "invalid_sigtap", "invalid_requester_id",
  "invalid_responsible_cns", "expected_version_required"
];

describe("frases da regulação à RNDS", () => {
  it("cada código tem frase; as frases são distintas e sem `_`", () => {
    for (const code of CODES) expect(regulationRndsErrorText(code), code).toBe(REGULATION_RNDS_ERRORS[code]);
    const phrases = [ ...Object.values(REGULATION_RNDS_ERRORS), REJECTED_WITHOUT_CODE ];
    expect(new Set(phrases).size).toBe(phrases.length);
    expect(Object.keys(REGULATION_RNDS_ERRORS).sort()).toEqual([ ...CODES ].sort());
    for (const p of phrases) expect(p.includes("_"), p).toBe(false);
    expect(REGULATION_RNDS_ERRORS.feature_disabled).toBe(REGULATION_RNDS_DISABLED);
  });
  it("frases fixas e decididas pelo coordenador", () => {
    expect(REGULATION_RNDS_ERRORS.missing_priority).toBe("falta a cor do pedido: o regulador ainda não decidiu e não há cor sugerida");
    expect(REGULATION_RNDS_ERRORS.external_absence_without_schedule).toBe("falta antiga, registrada sem o horário e o prestador: não pode ser enviada à RNDS");
    expect(REGULATION_RNDS_ERRORS.invalid_sigtap).toBe("o código SIGTAP é inválido, não é regulável ou não vale na competência atual: troque o código");
  });
  it("Q33: o problema e a ação se juntam com dois-pontos; o SIGTAP e a edição concorrente têm a frase nova", () => {
    const e = REGULATION_RNDS_ERRORS;
    expect(e.missing_diagnosis).toBe("pedido sem CID-10 nem CIAP-2: a regulação devolve o pedido à unidade para completar");
    expect(e.requester_unit_without_cnes).toBe("unidade solicitante sem CNES: confira a unidade na importação do CNES");
    expect(e.performer_without_cnes).toBe("executante sem CNES: confira o prestador ou a unidade da rede própria");
    expect(e.patient_without_cpf_or_cns).toBe("paciente sem CPF e sem CNS no cadastro: a unidade completa o cadastro do cidadão");
    expect(e.performer_cbo_missing).toBe("falta o CBO do executante: informe na oferta ou no prestador");
    expect(e.specialty_without_sigtap).toBe("o SIGTAP desta especialidade (o configurado ou o padrão) não é regulável ou não vale na competência atual: troque em Prazos e lista do enfermeiro, na seção Envio à RNDS");
    expect(e["EHR-ERR906"]).toBe("a RNDS não aceitou o CNS do responsável pelo envio: ele precisa ter vínculo num CNES da credencial");
    expect(e["EHR-ERR881"]).toBe("a RNDS não reconheceu o identificador do solicitante: confira a credencial em Integrações");
    expect(e["EDS-MSG009"]).toBe("a RNDS já tinha substituído este documento: o pedido é conferido antes de reenviar");
    expect(regulationRndsErrorText("skeleton:Composition.title")).toBe("o documento não passou na conferência do padrão da RNDS (Composition.title): avise a equipe do Rota Saúde");
    expect(e.not_retryable).toBe("este pedido não está mais recusado nem com falha: a lista foi relida");
    expect(e.expected_version_required).toBe("a tela não mandou a versão das configurações: recarregue a página");
    expect(e.rnds_settings_changed).toBe("outra pessoa salvou as configurações antes. Elas foram relidas: confira e salve de novo.");
  });
  it("Q33 item 29: EHR-ERR825 não tem frase (a 825 no DELETE conta como sucesso, Q25); se chegar, volta como recusa crua", () => {
    expect(Object.hasOwn(REGULATION_RNDS_ERRORS, "EHR-ERR825")).toBe(false);
    expect(regulationRndsErrorText("EHR-ERR825")).toBe("recusa da RNDS: EHR-ERR825");
  });
  it("Q32: última recusa com código conhecido leva a frase; com desconhecido, o código cru, sem prefixo dobrado", () => {
    expect(lastRefusalText("EDS-MSG009")).toBe(`última recusa: ${REGULATION_RNDS_ERRORS["EDS-MSG009"]}`);
    expect(lastRefusalText("EHR-ERR999")).toBe("última recusa da RNDS: EHR-ERR999");
    expect(lastRefusalText("skeleton:Composition.title")).toBe(`última recusa: ${regulationRndsErrorText("skeleton:Composition.title")}`);
  });
  it("o esqueleto cita o caminho inteiro, com a chave, e serve a valor errado", () => {
    expect(regulationRndsErrorText("skeleton:Appointment.start[app-2]")).toContain("(Appointment.start[app-2])");
    expect(regulationRndsErrorText("skeleton:Composition.title")).toContain("(Composition.title)");
    expect(regulationRndsErrorText("skeleton:Composition.title")).not.toContain("sem um campo");
  });
  it("código desconhecido volta cru", () => {
    expect(regulationRndsErrorText("EHR-ERR999")).toBe("recusa da RNDS: EHR-ERR999");
  });
  it("motivo de bloqueio: o conhecido e o esqueleto delegam; o desconhecido é local, nunca recusa da RNDS", () => {
    expect(blockReasonText("missing_diagnosis")).toBe(REGULATION_RNDS_ERRORS.missing_diagnosis);
    expect(blockReasonText("skeleton:Appointment.start[app-2]")).toBe(regulationRndsErrorText("skeleton:Appointment.start[app-2]"));
    expect(blockReasonText("performer_on_vacation")).toBe("parado antes do envio: motivo não reconhecido por esta versão (performer_on_vacation)");
  });
});
