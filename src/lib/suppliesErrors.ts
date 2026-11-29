// Frases do módulo 27 (insumos): os códigos do api (Valor 4 e Tasks 8 a 16 do plano do api) em pt-BR. Aprovadas na Q34 (docs 24d371e);
// o " — " entre problema e ação virou ": " (A10). Nenhuma frase leva dado de pessoa.
import { errorCode } from "./api";
import { featureDisabledKey } from "./features";
import { pharmacyError, pharmacyRefusals, type Refusal } from "./pharmacy";

export const SUPPLIES_DISABLED = "os insumos na farmácia estão desligados nesta cidade";
export const SUPPLY_PROGRAMS_DISABLED = "os programas de insumos estão desligados nesta cidade";

// Q36: o 429 `too_many_requests` depende da rota, nunca só do status. Aqui não há frase para ele; quem sabe a rota passa a opção.
// Retirada com `override.code` (10 em 3 minutos):
export const OVERRIDE_RATE_LIMITED = "muitas tentativas com o código do farmacêutico: espere alguns minutos e tente de novo";
// Leitura nominal das inscrições da farmácia e dos empréstimos (30 por minuto):
export const READ_RATE_LIMITED = "muitas consultas seguidas: espere um minuto e tente de novo";
export type SuppliesErrorOptions = { override?: boolean; read?: boolean };
function rateLimited(code: string | undefined, o: SuppliesErrorOptions | undefined): string | null {
  if (code !== "too_many_requests") return null;
  if (o?.override) return OVERRIDE_RATE_LIMITED;
  return o?.read ? READ_RATE_LIMITED : null;
}

// B5 (Q24): `override_code_invalid` é 422 (path `override.code`), `override_requires_pharmacist` é 403 e o teto de 10 tentativas em 3 minutos
// é 429 `too_many_requests`; o dashboard casa pelo código, nunca pelo status.
// As frases de formato do comodato (a tela confere antes; o api confere de novo e a corrida cai aqui).
export const SERIAL_FORMAT_TEXT = "número de série: até 40 letras, números, ponto, barra ou hífen";
export const POLICE_REPORT_FORMAT_TEXT = "boletim de ocorrência: até 40 letras, números, ponto, barra ou hífen";
export const SUPPLIES_ERRORS: Record<string, string> = {
  quota_exceeded: "passa da cota do período: a entrega acima da cota pede a liberação do farmacêutico, com justificativa",
  ostomy_return_not_allowed: "bolsa de estomia entregue não é devolvida",
  not_ostomy_service: "esta unidade não é ponto de atenção à pessoa estomizada: a bolsa só sai num ponto marcado pela cidade",
  patient_without_cns: "paciente sem CNS: a bolsa não sai sem o CNS, que vai no BPA-I; atualize o cadastro",
  sigtap_max_quantity: "passa da quantidade máxima do SIGTAP para este paciente no mês",
  supply_without_sigtap: "a bolsa ainda não tem código SIGTAP válido nesta cidade: a entrega espera a revisão do catálogo ou a carga da SIGTAP",
  enrollment_exists: "o paciente já tem inscrição ativa neste programa: renove ou encerre a que existe",
  enrollment_not_active: "inscrição inativa ou encerrada: a reativação é na consulta ou pela inscrição com laudo",
  enrollment_expired: "inscrição vencida: renove na consulta",
  supply_enrollment_changed: "a inscrição mudou enquanto a tela estava aberta: ela foi relida; confira e repita",
  supply_quota_rules_changed: "as regras de cota foram salvas por outra pessoa: elas foram relidas; confira antes de salvar",
  device_loan_changed: "o empréstimo mudou enquanto a tela estava aberta: a lista foi relida",
  device_model_changed: "o modelo foi salvo por outra pessoa: ele foi relido; confira antes de salvar",
  supply_enrollment_import_changed: "a importação mudou enquanto a tela estava aberta: ela foi relida; confira e repita",
  serial_in_use: "este número de série já está emprestado a outro paciente",
  invalid_serial: SERIAL_FORMAT_TEXT,
  invalid_police_report: POLICE_REPORT_FORMAT_TEXT,
  term_required: "marque o termo de comodato assinado pelo paciente",
  item_not_in_program: "este material não está na cota da inscrição",
  invalid_profile: "confira o perfil: tipo de insulina, aplicações e medições por dia (0 a 10)",
  invalid_cid10: "CID-10 inválido",
  cid_not_in_program: "CID fora da lista do programa (diabetes: E10 a E14 ou O24)",
  invalid_validity: "validade fora do prazo do programa",
  invalid_quantity: "quantidade inteira maior que zero",
  enroller_not_allowed: "só médico (CBO 225) ou enfermeiro (CBO 2235) inscreve no programa",
  override_requires_pharmacist: "a entrega acima da cota pede a liberação de um farmacêutico deste local",
  override_code_invalid: "o código do farmacêutico não confere: peça o código atual do autenticador",
  invalid_file: "o arquivo não pôde ser lido: confira se é o CSV UTF-8 da planilha padrão",
  file_too_large: "o arquivo passa de 2 MB ou de 5.000 linhas: divida a planilha",
  ostomy_service_not_allowed_in_ubs: "UBS não é ponto de atenção à pessoa estomizada",
  ostomy_service_requires_cnes: "o ponto de estomia precisa do CNES da unidade",
  ostomy_responsible_not_linked: "o responsável precisa ter vínculo ativo nesta unidade",
  expected_version_required: "a tela está desatualizada: recarregue e repita",
  device_model_inactive: "este modelo foi desativado: escolha outro"
};

const has = (code: string | undefined): code is string => !!code && Object.prototype.hasOwnProperty.call(SUPPLIES_ERRORS, code);

// 403 `feature_disabled` de um dos dois interruptores do módulo, ou null.
function supplyFeatureText(err: unknown): string | null {
  const key = featureDisabledKey(err);
  if (key === "pharmacy_supplies") return SUPPLIES_DISABLED;
  if (key === "supply_programs") return SUPPLY_PROGRAMS_DISABLED;
  return null;
}

// A tabela daqui primeiro; o interruptor do módulo; o resto é o `pharmacyError`.
export function suppliesError(err: unknown, o?: SuppliesErrorOptions): string {
  const code = errorCode(err);
  const rate = rateLimited(code, o);
  if (rate !== null) return rate;
  if (has(code)) return SUPPLIES_ERRORS[code];
  return supplyFeatureText(err) ?? pharmacyError(err);
}

// Como `pharmacyRefusals`, com a tabela daqui primeiro (cada problema pelo próprio código) e o interruptor do módulo na recusa do topo.
export function suppliesRefusals(err: unknown, o?: SuppliesErrorOptions): Refusal[] {
  const feature = supplyFeatureText(err);
  return pharmacyRefusals(err).map((r) => {
    const rate = rateLimited(r.code, o);
    if (rate !== null) return { ...r, text: rate };
    if (has(r.code)) return { ...r, text: SUPPLIES_ERRORS[r.code] };
    if (feature !== null && r.code === "feature_disabled") return { ...r, text: feature };
    return r;
  });
}
