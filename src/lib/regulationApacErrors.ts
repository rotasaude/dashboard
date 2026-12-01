// Módulo 26b (regulação por laudo: APAC, OCI e AIH): frases das recusas do api. Código desconhecido ou do 26a → null (quem chama cai no
// `regulationError`). Nenhuma frase repete valor enviado (CPF, CID, laudo, motivo e procedimentos do paciente não vão a log).
// Pré-voo da Task 2: nas frases novas " — " vira ": " (Q29).
export const REGULATION_APAC_DISABLED = "a regulação por laudo (APAC, OCI e AIH) está desligada nesta cidade ou ainda sem a SIGTAP completa";

export const REGULATION_APAC_ERRORS: Record<string, string> = {
  invalid_target: "este procedimento é autorizado por APAC ou AIH, e a regulação por laudo está desligada nesta cidade",
  incompatible_secondary: "este secundário não é compatível com o principal na SIGTAP: troque ou retire",
  oci_needs_two_secondaries: "a OCI precisa de pelo menos 2 procedimentos secundários",
  oci_needs_consultation: "um dos secundários da OCI precisa ser consulta ou teleconsulta",
  oci_principal_not_group_09: "o principal da OCI é um procedimento do grupo 09",
  authorizer_not_allowed:
    "você não pode autorizar este pedido: é preciso ser regulador de nível superior, com vínculo ativo numa unidade da cidade, e não ter feito o pedido",
  number_range_exhausted: "a faixa de numeração deste tipo acabou: o administrador da cidade cadastra a nova faixa recebida da SES",
  number_range_overlap: "esta faixa se sobrepõe a outra já cadastrada",
  ceiling_exhausted: "o teto do prestador nesta competência não cobre este procedimento",
  duplicate_fpo_line: "já existe linha da programação com este prestador, nível, código e financiamento nesta competência",
  apac_settings_changed: "o momento da autorização foi salvo por outra pessoa: foi relido; confira e salve de novo",
  fpo_line_changed: "esta linha da programação mudou enquanto você editava: foi relida; confira e salve de novo",
  fpo_import_changed: "a importação mudou enquanto a tela estava aberta: foi relida; confira e repita",
  expected_version_required: "a tela não mandou a versão: recarregue a página",
  nothing_to_export: "nenhuma APAC com procedimento realizado nem OCI concluída desta unidade nesta competência",
  settings_missing: "faltam os dados do órgão emissor em Configuração do faturamento: complete antes de gerar a remessa",
  not_own_provider: "esta unidade não é prestador da rede própria: a remessa APAC é só da rede própria",
  feature_disabled: REGULATION_APAC_DISABLED,
  // Planilha da FPO (as do 27b com "programação" no lugar de "saldo").
  invalid_file: "arquivo inválido: baixe o modelo e confira o cabeçalho e as colunas",
  file_too_large: "o arquivo passa de 5 MB: divida a planilha por competência",
  // Q35: o complemento não muda o laudo com a assinatura concluída.
  laudo_signed: "o laudo já foi assinado e não muda: para outro laudo, cancele e refaça o pedido",
  // O arquivo decifrado não bate com o SHA-256 gravado na geração (409 no download da remessa).
  integrity_mismatch: "o arquivo desta remessa não confere com o gravado na geração: não envie este arquivo, gere outra versão e avise o suporte",
  // Variantes por path ou por corpo (`código.variante`: nunca casam com um código do api; quem escolhe é `regulationApacError`).
  // `procedure_already_performed` no complemento: path `procedures` (um realizado saiu) e `procedures[i]` (o papel de um realizado mudou).
  "procedure_already_performed.removed": "um procedimento já realizado não sai do pedido: acrescente-o de novo à lista",
  "procedure_already_performed.role": "este procedimento já foi realizado: o papel dele no pedido não muda",
  // Q34: `cid10_not_allowed_for_cbo` com path `laudo.*` (quem não registra CID na consulta não pede por laudo).
  "cid10_not_allowed_for_cbo.laudo": "o pedido por laudo exige o CID-10, e sua ocupação não registra CID-10 na consulta",
  // 422 `nothing_to_export` com pendências listadas (Q47).
  "nothing_to_export.skipped": "nenhuma APAC desta competência entrou na remessa: corrija as pendências abaixo e gere outra versão"
};

export function regulationApacErrorText(code: string | null | undefined): string | null {
  return code && Object.prototype.hasOwnProperty.call(REGULATION_APAC_ERRORS, code) ? REGULATION_APAC_ERRORS[code] : null;
}
