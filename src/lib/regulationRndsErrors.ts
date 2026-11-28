// Módulo 26c (envio da regulação à RNDS): frases por código. Uma frase por código, todas distintas, sem `_` e sem dado de pessoa.
// Código desconhecido volta cru, nunca some. Os motivos de bloqueio e os códigos de recusa da RNDS vêm do contrato §3 e §6.
export const REGULATION_RNDS_DISABLED = "o envio da regulação à RNDS está desligado nesta cidade";

// Recusado sem código (Q25): `last_error_codes` vazio. Fica fora do mapa porque não há código.
export const REJECTED_WITHOUT_CODE = "a RNDS recusou sem informar o código";

export const REGULATION_RNDS_ERRORS: Record<string, string> = {
  missing_diagnosis: "pedido sem CID-10 nem CIAP-2 — a regulação devolve o pedido à unidade para completar",
  requester_unit_without_cnes: "unidade solicitante sem CNES — confira a unidade na importação do CNES",
  performer_without_cnes: "executante sem CNES — confira o prestador ou a unidade da rede própria",
  patient_without_cpf_or_cns: "paciente sem CPF e sem CNS no cadastro — a unidade completa o cadastro do cidadão",
  performer_cbo_missing: "falta o CBO do executante — informe na oferta ou no prestador",
  specialty_without_sigtap:
    "o SIGTAP desta especialidade (o configurado ou o padrão) não é regulável ou não está vigente — troque em Prazos e lista do enfermeiro, na seção Envio à RNDS",
  missing_priority: "falta a cor do pedido: o regulador ainda não decidiu e não há cor sugerida",
  external_absence_without_schedule: "falta antiga, registrada sem o horário e o prestador: não pode ser enviada à RNDS",
  "EHR-ERR906": "a RNDS não aceitou o CNS do responsável pelo envio — ele precisa ter vínculo num CNES da credencial",
  "EHR-ERR881": "a RNDS não reconheceu o identificador do solicitante — confira a credencial em Integrações",
  "EDS-MSG009": "a RNDS já tinha substituído este documento — o pedido é conferido antes de reenviar",
  "EHR-ERR825": "a RNDS não achou o documento duplicado a remover",
  feature_disabled: REGULATION_RNDS_DISABLED,
  rnds_settings_changed: "as configurações foram salvas por outra pessoa — foram relidas; confira e salve de novo",
  not_retryable: "este pedido não está mais recusado nem com falha — a lista foi relida",
  invalid_priority: "o caráter de cada cor é urgência ou eletivo",
  invalid_cbo: "o CBO tem 6 dígitos",
  invalid_sigtap: "o código SIGTAP tem 10 dígitos e precisa ser um procedimento regulável vigente",
  invalid_requester_id: "o identificador do solicitante tem só dígitos, como o DATASUS informou",
  invalid_responsible_cns: "o CNS do responsável tem 15 dígitos e precisa ser válido",
  expected_version_required: "a tela não mandou a versão das configurações — recarregue a página"
};

// `skeleton:<caminho>` e `skeleton:<caminho>[<chave>]`: o esqueleto marca campo ausente ou valor fora da invariante.
export function regulationRndsErrorText(code: string): string {
  if (code.startsWith("skeleton:")) {
    return `o documento não passou na conferência do padrão da RNDS (${code.slice("skeleton:".length)}) — avise a equipe do Rota Saúde`;
  }
  return Object.hasOwn(REGULATION_RNDS_ERRORS, code) ? REGULATION_RNDS_ERRORS[code] : `recusa da RNDS: ${code}`;
}

// Motivo de bloqueio é local (o dado parou antes do envio), não da RNDS: o desconhecido nunca vira "recusa da RNDS". O código volta cru.
// Frase decidida pelo coordenador (2026-11-28).
export function blockReasonText(code: string): string {
  if (code.startsWith("skeleton:") || Object.hasOwn(REGULATION_RNDS_ERRORS, code)) return regulationRndsErrorText(code);
  return `parado antes do envio: motivo não reconhecido por esta versão (${code})`;
}
