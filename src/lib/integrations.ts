// Integrações da cidade (módulo 16; ADR 0028; spec §3; contratos §2 e §5.1).
// Modo, PEC e IBGE são do operador da plataforma; credenciais são da cidade;
// interruptores são do mantenedor. Aqui só se traduz o estado em português.
import { ApiError, type CityFeatureState, type CredentialCheckStatus, type IntegrationCredential } from "./api";
import { describeActionError } from "./actionErrors";
import { fmtDateTime } from "./format";
import { featureLabel } from "./features";
import { REGULATION_RNDS_ERRORS } from "./regulationRndsErrors";

export const INTEGRATIONS_KEY = [ "integrations" ] as const;

const RECORD_MODE_LABEL: Record<string, string> = {
  off: "desligado — o Rota Saúde não envia produção",
  integrated: "integrado — o PEC é o prontuário; o Rota Saúde envia o que registra",
  record: "prontuário — o Rota Saúde é o prontuário da cidade"
};

const CREDENTIAL_LABEL: Record<string, string> = {
  ledi: "e-SUS PEC (envio LEDI)", cadsus: "CADSUS", rnds: "RNDS — vacinação (certificado A1)", bnafar: "BNAFAR (SI-BNAFAR)",
  rnds_regulation: "RNDS — regulação (certificado A1)"
};

const CHECK_LABEL: Record<CredentialCheckStatus, string> = {
  ok: "conexão ok",
  unauthorized: "usuário ou senha recusados",
  unreachable: "serviço fora do ar ou endereço errado",
  error: "erro no teste"
};

const MESSAGES: Record<string, string> = {
  invalid_credential: "preencha usuário e senha",
  unknown_kind: "tipo de credencial desconhecido — recarregue a página",
  credential_missing: "cadastre a credencial antes de testar",
  // Módulo 29 (ADR 0047): certificado A1 da RNDS. Nada do segredo aparece na frase.
  invalid_certificate: "o certificado não abriu com essa senha — confira o arquivo .pfx e a senha",
  certificate_expired: "o certificado está vencido — use um certificado A1 válido",
  invalid_requester_cnes: "o CNES solicitante tem 7 dígitos",
  // Módulo 27b (Q9): a homologação só existe fora de produção; o ambiente é o da linha, sem escolha na tela.
  invalid_environment: "ambiente desconhecido — recarregue a página",
  environment_not_allowed: "este ambiente não está disponível nesta instalação",
  // Módulo 26c (Q13): as frases são as da regulação, uma fonte só.
  invalid_requester_id: REGULATION_RNDS_ERRORS.invalid_requester_id,
  invalid_responsible_cns: REGULATION_RNDS_ERRORS.invalid_responsible_cns
};

// invalid_credential da RNDS (forma, tamanho, senha fora de 1–200): nunca a frase de usuário e senha.
export const RNDS_INVALID_CREDENTIAL = "confira o certificado, a senha e o CNES";
export const RNDS_PASSWORD_MAX = 200;

export function rndsPasswordProblem(password: string): string | null {
  return password.length >= 1 && password.length <= RNDS_PASSWORD_MAX
    ? null : `a senha do certificado tem de 1 a ${RNDS_PASSWORD_MAX} caracteres`;
}

const PFX_MAX_BYTES = 100 * 1024;

// Conferência do arquivo antes de pedir a senha (o api confere de novo, abrindo o PFX).
export function pfxProblem(file: File | null): string | null {
  if (!file) return "escolha o arquivo do certificado (.pfx ou .p12)";
  if (!/\.(pfx|p12)$/i.test(file.name)) return "o certificado A1 é um arquivo .pfx ou .p12";
  if (file.size > PFX_MAX_BYTES) return "o arquivo passa de 100 KB — confira se é o certificado A1";
  return null;
}

export function cnesProblem(raw: string): string | null {
  return /^\d{7}$/.test(raw.trim()) ? null : "o CNES solicitante tem 7 dígitos";
}

export function recordModeLabel(mode: string): string {
  return RECORD_MODE_LABEL[mode] ?? mode;
}

export function credentialLabel(kind: string, environment?: string | null): string {
  const label = CREDENTIAL_LABEL[kind] ?? kind;
  return kind === "bnafar" && environment === "homologation" ? `${label} — homologação` : label;
}

export function checkLabel(status: CredentialCheckStatus | null, kind?: string): string {
  if (status === "unauthorized" && (kind === "rnds" || kind === "rnds_regulation")) return "certificado recusado";
  return status ? CHECK_LABEL[status] ?? status : "nunca testada";
}

export function setSummary(c: IntegrationCredential): string {
  if (!c.set) return "não cadastrada";
  return `cadastrada em ${fmtDateTime(c.set_at)}${c.set_by ? ` por ${c.set_by}` : ""}`;
}

export function checkSummary(c: IntegrationCredential): { text: string; tone: "ok" | "warn" | "down" | "neutral" } {
  if (!c.set) return { text: "não cadastrada", tone: "neutral" };
  if (!c.last_check_status) return { text: "nunca testada", tone: "neutral" };
  const tone = c.last_check_status === "ok" ? "ok" : c.last_check_status === "unauthorized" ? "down" : "warn";
  return { text: `${checkLabel(c.last_check_status, c.kind)} · ${fmtDateTime(c.last_check_at)}`, tone };
}

// Pré-requisito que falta (contratos §2), dizendo quem resolve. Código novo
// do api aparece cru, nunca some: esconder um motivo deixaria a cidade sem
// saber por que a funcionalidade não anda.
export function missingPhrase(code: string): string {
  const [ head, kind = "" ] = code.split(":");
  switch (head) {
    case "record_mode_off":
      return "o modo de prontuário da cidade ainda está desligado (quem define é o operador da plataforma)";
    case "pec_url_missing":
      return "falta o endereço do PEC da cidade (quem cadastra é o operador da plataforma)";
    case "ibge_code_missing":
      return "falta o código IBGE da cidade (quem cadastra é o operador da plataforma)";
    case "credential_missing":
      return `cadastre a credencial do ${credentialLabel(kind)}, no quadro Credenciais`;
    case "record_mode_not_record":
      return "o modo de prontuário da cidade não é o prontuário do Rota Saúde (quem define é o operador da plataforma)";
    case "vaccination_catalog_under_review":
      return "o catálogo de imunobiológicos ainda está em revisão (a equipe do Rota Saúde libera)";
    case "credential_unauthorized":
      if (kind === "rnds") return "a RNDS recusou o certificado — troque o certificado A1 e teste de novo";
      if (kind === "rnds_regulation") return "a RNDS recusou o certificado da regulação — troque o certificado A1 e teste de novo";
      return `a credencial do ${credentialLabel(kind)} foi recusada — troque o usuário e a senha e teste de novo`;
    case "rnds_sending_disabled":
      return "ligue antes um dos envios à RNDS (vacina ou regulação)";
    case "uf_missing":
      return "falta a UF da cidade (quem cadastra é o operador da plataforma)";
    case "vector_supplies_disabled":
      return "ligue antes: Vigilância ambiental (endemias) ou Centro de zoonoses";
    default:
      if (head.endsWith("_disabled")) return `ligue antes: ${featureLabel(head.slice(0, -"_disabled".length))}`;
      return `pendência não reconhecida: ${code}`;
  }
}

export function featureState(f: CityFeatureState): { state: "on" | "blocked" | "off"; label: string; tone: "ok" | "warn" | "neutral" } {
  if (f.enabled && f.usable) return { state: "on", label: "ligada e funcionando", tone: "ok" };
  if (f.enabled) return { state: "blocked", label: "ligada, mas parada até resolver o que falta", tone: "warn" };
  return { state: "off", label: "desligada", tone: "neutral" };
}

export function integrationsError(err: unknown): string {
  const code = err instanceof ApiError ? (err.body as { error?: unknown } | null)?.error : null;
  if (typeof code === "string" && MESSAGES[code]) return MESSAGES[code];
  const actionErr = describeActionError(err);
  return "message" in actionErr ? actionErr.message : "não foi possível concluir — tente de novo";
}
