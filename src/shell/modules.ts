// Catálogo de módulos do dashboard (tenant-scoped). Subconjunto operacional do
// admin — sem o grupo Setup (cross-tenant) nem ScopePicker. Inclui `health`
// porque o Overview navega para queues/health.
import { hasFeature } from "../lib/features";
import { canSeeSignatureOverview, canSign } from "../lib/signature";
import { canRequestSncr, canSeeSncrOverview } from "../lib/controlled";
import { canUseCareLines } from "../lib/careLines";
import { canUseTerritory } from "../lib/territoryRegistry";
import { canUseCollectiveActivities, canUseHomeVisits } from "../lib/homeVisits";
import { canUseSurveillance } from "../lib/surveillance";
import { canUseRegulation } from "../lib/regulation";
import { canUseRegulationRnds } from "../lib/regulationRnds";
import { apacRoles, canUseRegulationApac } from "../lib/regulationApac";
import { canUsePharmacy, canUseStockScreens } from "../lib/pharmacy";
import { canUseSupplyPrograms } from "../lib/supplies";
import { canUseDental, dentalRoles } from "../lib/dental";
import { canUseVaccination } from "../lib/vaccination";
import { canUseTransport, isDriverOnly, transportRoles } from "../lib/transport";
import { canUseTfd } from "../lib/tfd";
import { canUsePsychosocial, psychosocialRoles } from "../lib/psychosocial";
import { canUseOmbudsman, ombudsmanRoles } from "../lib/ombudsman";
import { canUseUrgency, canUseWaitingRoom } from "../lib/urgency";
import { canReadAnyVectorReport, canUseVectorControl, canUseVectorSupplies, vectorRoles } from "../lib/vectorControl";
import { canUseZooDemands, canUseZoonoses, zoonosesRoles } from "../lib/zoonoses";
export type ModuleId =
  | "overview" | "ingestion" | "conversations" | "consent"
  | "triages" | "classification" | "reports" | "protocols" | "events"
  | "queues" | "health" | "protocol-editor" | "security" | "team" | "attendance"
  | "professionals" | "my-profile" | "territory" | "campaigns" | "analytics"
  | "integrations" | "cnes" | "production" | "my-agenda" | "clinical-record" | "my-consultations" | "professional-consultations" | "open-drafts"
  | "signature" | "signature-pending" | "signature-overview" | "clinical-documents-admin" | "sncr" | "sncr-overview"
  | "exam-acknowledgements" | "exams-unit" | "exams-overdue" | "exam-regulation" | "exam-report" | "exams-admin" | "exam-provider"
  | "lab-requisitions" | "lab-collection" | "lab-shipments" | "lab-reception" | "lab-worklist" | "lab-entry" | "lab-release"
  | "lab-qc-runs" | "lab-qc-chart" | "lab-qc-blocks" | "lab-qc-setup" | "lab-eqa" | "lab-inventory" | "lab-traceability" | "lab-instruments"
  | "lab-admin" | "lab-reports"
  | "billing-procedures" | "billing-periods" | "billing-settings"
  | "care-lines-team" | "care-lines-preview" | "care-lines-admin"
  | "territory-team" | "territory-map" | "registry-status" | "territory-micro-areas"
  | "home-visit-day" | "home-visits-team" | "micro-area-assignments" | "who-to-visit" | "collective-activities" | "field-devices" | "field-devices-admin"
  | "surveillance-queue" | "surveillance-negatives" | "surveillance-reports" | "surveillance-panel" | "surveillance-diseases"
  | "regulation-queue" | "regulation-returned" | "regulation-offers" | "regulation-settings" | "regulation-rnds"
  | "regulation-apac-settings" | "regulation-fpo" | "regulation-oci" | "regulation-apac-review" | "regulation-apac-exports" | "regulation-oci-queue"
  | "pharmacy-dispensing" | "pharmacy-external" | "pharmacy-transfers" | "pharmacy-entries" | "pharmacy-stock" | "pharmacy-adjustments"
  | "pharmacy-alerts" | "pharmacy-urgency-shortfalls" | "pharmacy-admin"
  | "supply-withdrawal" | "supply-external-enrollment" | "device-loans" | "supply-enrollment-import"
  | "bnafar-status" | "bnafar-pending" | "external-exits" | "opening-import"
  | "vaccination-room" | "vaccination-pending" | "vaccination-stock" | "vaccination-cold-chain" | "vaccination-summary" | "vaccination-panel"
  | "vaccination-admin"
  | "dental-prosthesis" | "dental-ceo-goals" | "dental-indicators" | "dental-admin"
  | "transport-trips" | "transport-series" | "transport-pending" | "transport-fleet" | "transport-my-trips" | "transport-panel"
  | "transport-settings" | "tfd-queue" | "tfd-my-cases"
  | "caps-reception" | "caps-today" | "caps-enrollments" | "caps-groups" | "caps-beds" | "caps-matrix" | "caps-raas" | "caps-panel"
  | "caps-settings"
  | "ombudsman-manifestations" | "ombudsman-new" | "ombudsman-replies" | "ombudsman-panel" | "ombudsman-annual-report" | "ombudsman-settings" | "departments"
  | "urgency-panel" | "waiting-room-settings" | "urgency-beds"
  | "vector-blocks" | "vector-cycles" | "vector-ovitraps" | "vector-samples" | "vector-liraa" | "vector-transmission" | "vector-tasks"
  | "vector-reports" | "vector-settings" | "field-ovitraps" | "vector-stock-shortfalls"
  | "zoo-animals" | "zoo-campaigns" | "zoo-demands" | "zoo-observations" | "zoo-leish" | "zoo-shelter" | "zoo-reports" | "zoo-settings";

export interface NavItem { id: ModuleId; label: string; icon: string; }
export interface NavGroupDef { label: string; items: NavItem[]; }

export const NAV_GROUPS: NavGroupDef[] = [
  { label: "Visão geral", items: [{ id: "overview", label: "Visão geral", icon: "▦" }] },
  { label: "Aquisição", items: [
    { id: "ingestion", label: "Ingestão", icon: "↘" },
    { id: "conversations", label: "Conversas", icon: "⇄" },
    { id: "consent", label: "Consentimento", icon: "✓" }
  ]},
  { label: "Triagem", items: [
    { id: "triages", label: "Triagens", icon: "≣" },
    { id: "classification", label: "Classificação", icon: "◔" },
    { id: "reports", label: "Relatórios", icon: "▤" }
  ]},
  { label: "Análise", items: [
    { id: "analytics", label: "Analytics", icon: "∿" }
  ]},
  { label: "Governança", items: [
    { id: "protocols", label: "Protocolos", icon: "❏" },
    { id: "protocol-editor", label: "Editor de protocolo", icon: "✎" },
    { id: "events", label: "Eventos & auditoria", icon: "❖" }
  ]},
  { label: "Operação", items: [
    { id: "queues", label: "Filas & jobs", icon: "≋" },
    { id: "health", label: "Saúde", icon: "◍" }
  ]},
  { label: "Atendimento", items: [
    { id: "attendance", label: "Atendimento", icon: "☑" },
    { id: "my-agenda", label: "Minha agenda", icon: "◷" },
    { id: "signature-pending", label: "Pendentes de assinatura", icon: "⧗" },
    { id: "clinical-record", label: "Prontuário", icon: "⚕" },
    { id: "my-consultations", label: "Minhas consultas", icon: "☰" },
    { id: "professional-consultations", label: "Consultas por profissional", icon: "☷" },
    { id: "open-drafts", label: "Rascunhos abertos", icon: "✎" }
  ]},
  { label: "Linhas de cuidado", items: [
    { id: "care-lines-team", label: "Acompanhamento da equipe", icon: "♡" },
    { id: "care-lines-preview", label: "Prévia dos indicadores", icon: "◑" },
    { id: "care-lines-admin", label: "Linhas da cidade", icon: "⚙" }
  ]},
  { label: "Cadastro territorial", items: [
    { id: "territory-team", label: "Território da equipe", icon: "⌂" },
    { id: "territory-map", label: "Mapa da microárea", icon: "⌖" },
    { id: "registry-status", label: "Validade dos cadastros", icon: "⏲" },
    { id: "territory-micro-areas", label: "Microáreas", icon: "⬡" }
  ]},
  { label: "Visita e atividade coletiva", items: [
    { id: "home-visit-day", label: "Folha do dia", icon: "✎" },
    { id: "who-to-visit", label: "Quem visitar", icon: "⚑" },
    { id: "home-visits-team", label: "Visitas da equipe", icon: "☷" },
    { id: "micro-area-assignments", label: "Atribuição de microáreas", icon: "⬡" },
    { id: "collective-activities", label: "Atividade coletiva", icon: "☰" },
    { id: "field-devices", label: "Aparelhos de campo", icon: "▭" },
    { id: "field-devices-admin", label: "Aparelhos de campo da cidade", icon: "▭" },
    { id: "field-ovitraps", label: "Ovitrampas de campo", icon: "◎" }
  ]},
  { label: "Vigilância", items: [
    { id: "surveillance-queue", label: "Fila da vigilância", icon: "⚠" },
    { id: "surveillance-negatives", label: "Notificação negativa", icon: "∅" },
    { id: "surveillance-reports", label: "Relatórios da vigilância", icon: "▤" },
    { id: "surveillance-panel", label: "Painel por bairro e semana", icon: "▦" },
    { id: "surveillance-diseases", label: "Doenças notificáveis", icon: "☰" }
  ]},
  { label: "Endemias", items: [
    { id: "vector-blocks", label: "Quarteirões e imóveis", icon: "▦" },
    { id: "vector-cycles", label: "Ciclos e cadência", icon: "↻" },
    { id: "vector-ovitraps", label: "Ovitrampas", icon: "◎" },
    { id: "vector-samples", label: "Amostras de larvas", icon: "⚗" },
    { id: "vector-liraa", label: "LIRAa", icon: "⚄" },
    { id: "vector-transmission", label: "Bloqueio de transmissão", icon: "⛨" },
    { id: "vector-tasks", label: "Tarefas de endemias", icon: "☑" },
    { id: "vector-reports", label: "Relatórios de endemias", icon: "▤" },
    { id: "vector-settings", label: "Produtos e parâmetros", icon: "⚙" }
  ]},
  { label: "Zoonoses", items: [
    { id: "zoo-animals", label: "Animais", icon: "◉" },
    { id: "zoo-campaigns", label: "Campanhas e vacinação", icon: "✚" },
    { id: "zoo-demands", label: "Demandas", icon: "⚑" },
    { id: "zoo-observations", label: "Observação do agressor", icon: "◎" },
    { id: "zoo-leish", label: "Leishmaniose", icon: "⚗" },
    { id: "zoo-shelter", label: "Canil e gatil", icon: "⌂" },
    { id: "zoo-reports", label: "Relatórios de zoonoses", icon: "▤" },
    { id: "zoo-settings", label: "Parâmetros de zoonoses", icon: "⚙" }
  ]},
  { label: "Regulação", items: [
    { id: "regulation-queue", label: "Fila regulada", icon: "⇉" },
    { id: "regulation-returned", label: "Encaminhamentos devolvidos", icon: "↩" },
    { id: "regulation-offers", label: "Prestadores e cotas", icon: "▣" },
    { id: "regulation-settings", label: "Prazos e lista do enfermeiro", icon: "⏲" },
    { id: "regulation-apac-settings", label: "Numeração e momento da autorização", icon: "№" },
    { id: "regulation-fpo", label: "Programação e teto (FPO)", icon: "$" },
    { id: "regulation-oci", label: "OCI em andamento", icon: "◔" },
    { id: "regulation-apac-review", label: "Revisão de APAC", icon: "✓" },
    { id: "regulation-apac-exports", label: "Remessa APAC", icon: "⇩" },
    { id: "regulation-oci-queue", label: "Fila nominal da OCI", icon: "☰" },
    { id: "regulation-rnds", label: "Envio à RNDS", icon: "⇪" }
  ]},
  { label: "Farmácia", items: [
    { id: "pharmacy-dispensing", label: "Dispensação", icon: "℞" },
    { id: "pharmacy-external", label: "Receita externa", icon: "✎" },
    { id: "supply-withdrawal", label: "Retirada de insumos", icon: "✚" },
    { id: "supply-external-enrollment", label: "Inscrição com laudo externo", icon: "✎" },
    { id: "device-loans", label: "Aparelhos em comodato", icon: "⌚" },
    { id: "pharmacy-transfers", label: "Transferências", icon: "⇄" },
    { id: "pharmacy-entries", label: "Entradas e abertura", icon: "⇲" },
    { id: "pharmacy-stock", label: "Posição e extrato", icon: "▦" },
    { id: "pharmacy-adjustments", label: "Inventário e ajustes", icon: "±" },
    { id: "external-exits", label: "Saída externa", icon: "⇱" },
    { id: "opening-import", label: "Saldo inicial", icon: "⇲" },
    { id: "pharmacy-alerts", label: "Alertas da farmácia", icon: "⚠" },
    { id: "pharmacy-urgency-shortfalls", label: "Faltas da UPA", icon: "⚠" },
    { id: "vector-stock-shortfalls", label: "Faltas de insumo de campo", icon: "⚠" },
    { id: "bnafar-status", label: "Envio à BNAFAR", icon: "⇪" },
    { id: "bnafar-pending", label: "Pendências do envio à BNAFAR", icon: "⚑" },
    { id: "supply-enrollment-import", label: "Importar pacientes dos programas", icon: "⇲" },
    { id: "pharmacy-admin", label: "Locais e configurações", icon: "⚙" }
  ]},
  { label: "Vacinação", items: [
    { id: "vaccination-room", label: "Sala de vacina", icon: "✚" },
    { id: "vaccination-pending", label: "Pendências do envio", icon: "⇪" },
    { id: "vaccination-stock", label: "Imunobiológicos e frascos", icon: "▣" },
    { id: "vaccination-cold-chain", label: "Cadeia de frio", icon: "❄" },
    { id: "vaccination-summary", label: "Resumo mensal", icon: "▤" },
    { id: "vaccination-panel", label: "Painel de vacinação", icon: "▦" },
    { id: "vaccination-admin", label: "Salas e rede de frio", icon: "⚙" }
  ]},
  { label: "Saúde bucal", items: [
    { id: "dental-prosthesis", label: "Próteses", icon: "⌓" },
    { id: "dental-ceo-goals", label: "Metas do CEO", icon: "◎" },
    { id: "dental-indicators", label: "Indicadores B1 e B2", icon: "◑" },
    { id: "dental-admin", label: "CEO e lista do TSB/ASB", icon: "⚙" }
  ]},
  { label: "Transporte", items: [
    { id: "transport-trips", label: "Viagens do dia", icon: "⇶" },
    { id: "transport-series", label: "Séries recorrentes", icon: "↻" },
    { id: "transport-pending", label: "Pendências e faltas", icon: "⚠" },
    { id: "transport-fleet", label: "Frota, motoristas e destinos", icon: "▣" },
    { id: "transport-my-trips", label: "Minhas viagens", icon: "☰" },
    { id: "transport-panel", label: "Painel de transporte e TFD", icon: "▦" },
    { id: "transport-settings", label: "Regras do TFD e do acompanhante", icon: "⚙" }
  ]},
  { label: "TFD", items: [
    { id: "tfd-queue", label: "Comissão de TFD", icon: "⚖" },
    { id: "tfd-my-cases", label: "Meus pedidos de TFD", icon: "✎" }
  ]},
  { label: "CAPS", items: [
    { id: "caps-reception", label: "Acolhimento", icon: "⇲" },
    { id: "caps-today", label: "Hoje no CAPS", icon: "◷" },
    { id: "caps-enrollments", label: "Usuários do CAPS", icon: "☰" },
    { id: "caps-groups", label: "Grupos e oficinas", icon: "◎" },
    { id: "caps-beds", label: "Leitos", icon: "▭" },
    { id: "caps-matrix", label: "Matriciamento", icon: "⇄" },
    { id: "caps-raas", label: "RAAS do mês", icon: "▤" },
    { id: "caps-panel", label: "Painel do CAPS", icon: "▦" },
    { id: "caps-settings", label: "CAPS: leitos e regras", icon: "⚙" }
  ]},
  { label: "Urgência", items: [
    { id: "urgency-panel", label: "Painel da urgência", icon: "▦" },
    { id: "waiting-room-settings", label: "Senhas, locais e TVs", icon: "▭" },
    { id: "urgency-beds", label: "Leitos de observação", icon: "▭" }
  ]},
  { label: "Ouvidoria", items: [
    { id: "ombudsman-manifestations", label: "Caixa da ouvidoria", icon: "☰" },
    { id: "ombudsman-new", label: "Nova manifestação", icon: "✎" },
    { id: "ombudsman-replies", label: "Respostas à ouvidoria", icon: "↩" },
    { id: "ombudsman-panel", label: "Painel da ouvidoria", icon: "▦" },
    { id: "ombudsman-annual-report", label: "Relatório anual", icon: "▤" },
    { id: "ombudsman-settings", label: "Configuração da ouvidoria", icon: "⚙" },
    { id: "departments", label: "Setores da secretaria", icon: "⌂" }
  ]},
  { label: "Exames", items: [
    { id: "exam-acknowledgements", label: "Resultados aguardando ciência", icon: "⚑" },
    { id: "exams-unit", label: "Exames da unidade", icon: "⚗" },
    { id: "exams-overdue", label: "Exames atrasados", icon: "⏱" },
    { id: "exam-regulation", label: "Fila de regulação", icon: "⚖" },
    { id: "exam-report", label: "Conferência de exames", icon: "▤" },
    { id: "exams-admin", label: "Catálogo e prestadores", icon: "⚙" },
    { id: "exam-provider", label: "Portal do prestador", icon: "⇆" }
  ]},
  { label: "Laboratório", items: [
    { id: "lab-requisitions", label: "Requisições e situação", icon: "☰" },
    { id: "lab-collection", label: "Coleta", icon: "⌁" },
    { id: "lab-shipments", label: "Remessas", icon: "⇢" },
    { id: "lab-reception", label: "Recebimento de amostras", icon: "⇲" },
    { id: "lab-worklist", label: "Mapa de trabalho", icon: "▦" },
    { id: "lab-entry", label: "Digitação de resultados", icon: "✎" },
    { id: "lab-release", label: "Liberação de laudos", icon: "✔" },
    { id: "lab-qc-runs", label: "Corridas de controle", icon: "↻" },
    { id: "lab-qc-chart", label: "Levey-Jennings", icon: "∿" },
    { id: "lab-qc-blocks", label: "Bloqueios e revisões do CIQ", icon: "⊘" },
    { id: "lab-qc-setup", label: "Controles e referências", icon: "◎" },
    { id: "lab-eqa", label: "Controle externo (CEQ)", icon: "◈" },
    { id: "lab-inventory", label: "Estoque do laboratório", icon: "▣" },
    { id: "lab-traceability", label: "Rastreio e consumo de reagentes", icon: "⇶" },
    { id: "lab-instruments", label: "Aparelhos", icon: "⌬" },
    { id: "lab-admin", label: "Exames e liberadores do laboratório", icon: "⚙" },
    { id: "lab-reports", label: "Relatórios do laboratório", icon: "▤" }
  ]},
  { label: "Faturamento", items: [
    { id: "billing-procedures", label: "Procedimentos realizados", icon: "✚" },
    { id: "billing-periods", label: "Competências e arquivo BPA", icon: "▥" },
    { id: "billing-settings", label: "Configuração do faturamento", icon: "⚙" }
  ]},
  { label: "Comunicação", items: [
    { id: "campaigns", label: "Campanhas", icon: "✉" }
  ]},
  { label: "Equipe", items: [
    { id: "team", label: "Equipe", icon: "☷" },
    { id: "professionals", label: "Profissionais", icon: "✚" },
    { id: "signature-overview", label: "Painel de assinatura", icon: "✍" },
    { id: "sncr-overview", label: "Painel do SNCR", icon: "№" }
  ]},
  { label: "Cidade", items: [
    { id: "territory", label: "Território", icon: "⌖" },
    { id: "clinical-documents-admin", label: "Documentos clínicos", icon: "℞" }
  ]},
  { label: "e-SUS", items: [
    { id: "integrations", label: "Integrações", icon: "⇌" },
    { id: "cnes", label: "CNES", icon: "⌗" },
    { id: "production", label: "Produção e-SUS", icon: "⇪" }
  ]},
  { label: "Conta", items: [
    { id: "security", label: "Segurança", icon: "⚿" },
    { id: "my-profile", label: "Meu perfil", icon: "☺" },
    { id: "signature", label: "Assinatura digital", icon: "✍" },
    { id: "sncr", label: "SNCR", icon: "№" }
  ]}
];

export function labelFor(id: ModuleId): string {
  return NAV_GROUPS.flatMap(g => g.items).find(i => i.id === id)?.label ?? id;
}

// Módulo 19b (Divergência D3): o `return_to` que o dashboard manda ao api é
// "/<id do módulo>" — a navegação é por estado, não por URL. Só vale o
// caminho EXATO de um módulo do catálogo (sem subcaminho, query nem fragmento);
// qualquer outra coisa é null, e quem chama cai na visão geral.
export function moduleFromPath(path: string | null | undefined): ModuleId | null {
  const match = typeof path === "string" ? /^\/([a-z][a-z-]*)$/.exec(path) : null;
  if (!match) return null;
  const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === match[1]);
  return item ? item.id : null;
}

// D6: "Conta" (autenticador, senha) é de usuário de cidade — um operador
// entra por grant e não tem essas telas no servidor. Sem sessão ainda,
// mostra tudo: filtrar cedo demais esconderia o grupo por um instante para
// quem tem direito a ele.
//
// Fatia 2: "Equipe" é o contrário — só municipal_admin, e escondido enquanto
// não se sabe quem é. A API recusaria (403) para qualquer outro papel, então
// oferecer o item antes da sessão seria oferecer uma porta trancada.
// Módulo 21a: o usuário do prestador é só do portal; o shell também usa
// este predicado para não rodar alertas de infra nem oferecer o sino.
export function isExamProvider(user: { operator: boolean; memberships?: { role: string }[] } | null): boolean {
  return !!user && !user.operator && !!user.memberships?.some((m) => m.role === "exam_provider");
}

export function navGroupsFor(
  user: { operator: boolean; memberships?: { role: string }[]; features?: unknown } | null
): NavGroupDef[] {
  const roles = user?.memberships?.map((m) => m.role) ?? [];
  // Módulo 21a (spec §6): o usuário do prestador vê só o portal e a
  // Segurança — nada de painel, atendimento ou prontuário. O api isola de
  // novo (403/404); aqui só não se oferece a porta.
  if (isExamProvider(user)) {
    return NAV_GROUPS.flatMap((group) => {
      const items = group.items.filter((item) =>
        item.id === "security" || (item.id === "exam-provider" && hasFeature(user, "exam_tracking")));
      return items.length > 0 ? [ { ...group, items } ] : [];
    });
  }
  // Módulo 30 (ADR 0048): quem só tem o papel de motorista vê as próprias viagens e a Segurança — nada de painel nem
  // de dado de outros. O api isola de novo (403 missing_role); aqui só não se oferece a porta.
  if (isDriverOnly(user)) {
    const trOnly = canUseTransport(user);
    return NAV_GROUPS.flatMap((group) => {
      const items = group.items.filter((item) => item.id === "security" || (item.id === "transport-my-trips" && trOnly));
      return items.length > 0 ? [ { ...group, items } ] : [];
    });
  }
  const isAdmin = roles.includes("municipal_admin");
  const canAttend = isAdmin || roles.includes("citizen_verifier") || roles.includes("health_professional");
  const isProfessional = roles.includes("health_professional");
  // Módulo 12: /campaigns é do campaign_manager; o municipal_admin sem o
  // papel entra para a chave de SMS da cidade (spec 2026-09-29 §7).
  const canCampaigns = isAdmin || roles.includes("campaign_manager");
  // Módulo 14 (ADR 0025, D6/D12): Analytics é do analyst e do municipal_admin
  // da cidade; o operador, com ou sem grant, nunca (a API responde 403).
  const canAnalytics = !user?.operator && (isAdmin || roles.includes("analyst"));
  // Módulo 16 (ADR 0028; contratos §1 e §5): Integrações e CNES são do
  // municipal_admin; Produção é também do analyst e só aparece com
  // `ledi_export` ligado na sessão. O operador nunca vê o grupo.
  const canIntegrations = !user?.operator && isAdmin;
  const canProduction = !user?.operator && (isAdmin || roles.includes("analyst")) && hasFeature(user, "ledi_export");
  // Módulo 19 (ADR 0031): abertura justificada do profissional e relatório do
  // municipal_admin, só com `clinical_record` ligado; a recepção nunca.
  // Módulo 20: com só `patient_timeline` (modo integrated), a abertura
  // justificada da linha do tempo, só do profissional.
  // O relatório das aberturas do admin também vale com só `patient_timeline`
  // (o api aceita um ou outro em /clinical_record/openings).
  const canClinicalRecord = !user?.operator && (isProfessional || isAdmin) && (
    hasFeature(user, "clinical_record") || hasFeature(user, "patient_timeline")
  );
  // Módulo 21a: tudo de exames só com `exam_tracking` ligado na sessão.
  // O administrador não é equipe de unidade (C4): sem "Exames da unidade".
  const examsOn = !user?.operator && hasFeature(user, "exam_tracking");
  const isRegulator = roles.includes("exam_regulator");
  const isReception = roles.includes("citizen_verifier");
  // Módulo 21b: tudo do laboratório só com `municipal_lab` ligado na sessão.
  // A UBS que coleta (health_professional) requisita, coleta e monta remessa;
  // o api confere a unidade (`unit_does_not_collect`, `not_unit_staff`).
  const labOn = !user?.operator && hasFeature(user, "municipal_lab");
  const isLabStaff = roles.includes("lab_staff");
  const isReleaser = roles.includes("lab_releaser");
  // Módulo 21c: CIQ/CEQ com `lab_quality_control`, estoque com `lab_inventory`
  // (independentes; os dois exigem municipal_lab). Aparelhos servem aos dois.
  const qcOn = labOn && hasFeature(user, "lab_quality_control");
  const invOn = labOn && hasFeature(user, "lab_inventory");
  // Módulo 22 (ADR 0039): faturamento com `procedure_billing`. O faturista
  // opera; o municipal_admin lê e configura. O profissional registra no
  // atendimento, não por este grupo.
  const billingOn = !user?.operator && hasFeature(user, "procedure_billing");
  const isBillingClerk = roles.includes("billing_clerk");
  // Módulo 23 (ADR 0040; P9): linhas de cuidado com `care_lines` E
  // `clinical_record` (regra única em canUseCareLines). O painel nominal é do
  // profissional (o api confere o vínculo na unidade da equipe); a prévia
  // agregada, do admin e do analyst; adotar e criar linhas, só do admin.
  const careOn = canUseCareLines(user);
  const isAnalyst = roles.includes("analyst");
  // Módulo 24a (ADR 0042): `territory_registry` E `clinical_record`; território e
  // validade do profissional — o api confere CBO e escopo —, microáreas do admin.
  const territoryOn = canUseTerritory(user);
  // Módulo 24b (ADR 0052): `home_visits` exige o cadastro territorial utilizável (canUseHomeVisits); `collective_activities`
  // só o prontuário. A sessão não traz o CBO: o contexto de cada tela diz quem registra, lê, atribui e cadastra aparelho (D-4).
  // Aparelhos de campo (Q75): só o papel, sem o interruptor — listar e revogar ficam abertos no api para que um aparelho
  // perdido sempre possa ser revogado; só o cadastro de aparelho novo depende de `home_visits` (a tela diz).
  const hvOn = canUseHomeVisits(user);
  const caOn = canUseCollectiveActivities(user);
  // Módulo 25 (ADR 0043): `surveillance`, sem exigir o prontuário; tudo do papel
  // surveillance, o painel agregado também do analyst.
  const survOn = canUseSurveillance(user);
  const isSurveillance = roles.includes("surveillance");
  // Módulo 26a: `care_regulation` E `clinical_record` (regra única em canUseRegulation).
  // A fila é só do regulador; devolvidos, do profissional; ofertas, do regulador e do
  // admin; prazos e lista do enfermeiro, do admin.
  const regOn = canUseRegulation(user);
  const isCareRegulator = roles.includes("care_regulator");
  // Módulo 26b: `care_regulation_apac` (sobre o 26a). A revisão entra aqui para o regulador; quem a esconde no modo `before`
  // é withApacReviewMode (o momento da autorização exige leitura, e esta função é pura).
  const apacOn = canUseRegulationApac(user);
  const apacClerk = apacRoles(user).clerk;
  // Módulo 27a (ADR 0045): `pharmacy`, sem exigir o prontuário; desde o 35a (Q21) as telas de estoque (transferências,
  // entradas, posição, ajustes e "Locais e configurações") abrem também com vector_control (stockOn). Dispensação e receita externa: farmacêutico e auxiliar; transferências,
  // posição e alertas: os três papéis; entradas: almoxarife e farmacêutico (a abertura é dele — P6 do plano do api);
  // ajustes: farmacêutico e almoxarife; administração: municipal_admin. O papel POR LOCAL é conferido na tela
  // (LocationPick) e no api.
  const phOn = canUsePharmacy(user);
  const isPharmacist = roles.includes("pharmacist");
  const isPharmacyAssistant = roles.includes("pharmacy_assistant");
  const isStockKeeper = roles.includes("stock_keeper");
  // Módulo 27 (insumos): retirada, inscrição, comodato e importação pedem pharmacy, pharmacy_supplies e supply_programs.
  const programsOn = canUseSupplyPrograms(user);
  // Módulo 35a (Q21): as cinco telas de estoque abrem também com vector_control sem pharmacy (StockGate do api).
  const stockOn = canUseStockScreens(user);
  // Módulo 29 (ADR 0047): vaccination, sem exigir pharmacy. Sala e pendências: profissional (o papel na sala vem de
  // /vaccination/my_locations); estoque, frio e resumo: profissional ou almoxarife; painel: admin e analyst; administração: admin.
  const vacOn = canUseVaccination(user);
  const bnafarReader = isAdmin || isStockKeeper || isPharmacist || (vacOn && isProfessional);
  // Módulo 28 (ADR 0046): dental_care E clinical_record (canUseDental). Próteses do profissional (o api confere o CBO 2232);
  // metas e B1/B2 do admin e do analyst; cadastro do CEO e lista do TSB/ASB do admin.
  const dentalOn = canUseDental(user);
  const dental = dentalRoles(user);
  // Módulo 30 (ADR 0048): `sanitary_transport` para Transporte; `tfd` (com sanitary_transport e clinical_record) para TFD.
  // A central nunca vê o TFD; o painel é do admin, da central e da comissão.
  const trOn = canUseTransport(user);
  const tfdOn = canUseTfd(user);
  const tr = transportRoles(user);
  // Módulo 31 (ADR 0049): `psychosocial_care` E `clinical_record` (canUsePsychosocial); a equipe trabalha, a coordenação também
  // fecha e vê o painel; faturista só baixa a RAAS; admin e analista veem o painel (P52); o cadastro (leitos e regras) é do admin.
  const psyOn = canUsePsychosocial(user);
  const psy = psychosocialRoles(user);
  // Módulo 32a (ADR 0050): `urgency_care` E `clinical_record` para o painel (admin e analista); a TV e os locais dependem só de
  // `waiting_room_display` e são do admin. A mesa da UPA fica dentro de Atendimento (contrato §14 Q15).
  const urgOn = canUseUrgency(user);
  const wrOn = canUseWaitingRoom(user);
  // Módulo 33 (ADR 0051): ombudsman na sessão; o respondente sem ombudsman_staff só responde (contrato §6)
  const ombOn = canUseOmbudsman(user);
  const omb = ombudsmanRoles(user);
  // Módulo 35a (ADR 0054): `vector_control` com a visita domiciliar utilizável (canUseVectorControl, nunca o operador). Os
  // papéis valem para a cidade inteira; cada item segue o controller do api (ab32775c): ovitrampas do bairro e amostras,
  // coordenação e laboratório; relatórios, quem lê algum (ReportsController#readable?: coordenação e admin os sete, o
  // laboratório os de LAB_REPORTS); o resto do grupo, só a coordenação. "Ovitrampas de campo" é do profissional: o api
  // confere o agente 515140 na microárea (Access.agent_refusal) e a tela, a equipe. "Faltas de insumo de campo" fica na
  // Farmácia, mas NÃO exige `pharmacy` (Q21, stock_shortfalls_controller.rb#readable_scope): a coordenação lê todas e o
  // almoxarife as dos seus locais vector_control (o vínculo por local é conferido no api). O grupo Farmácia não tem regra
  // de rótulo: some só quando fica vazio, então com pharmacy desligado ele aparece só com este item.
  const vcOn = canUseVectorControl(user);
  const suppliesOn = canUseVectorSupplies(user);
  const vc = vectorRoles(user);
  // Módulo 35b (ADR 0054): `zoonoses` com o cadastro territorial utilizável e um papel de leitura. Campanhas e relatórios: quem
  // lê (equipe, coordenação e municipal_admin); parâmetros: coordenação; o resto: equipe. "Demandas" exige também a ouvidoria (Q35).
  const zooOn = canUseZoonoses(user);
  const zoo = zoonosesRoles(user);
  const zooDemandsOn = canUseZooDemands(user);
  return NAV_GROUPS.filter((group) => {
    if (group.label === "Conta") return !user?.operator;
    if (group.label === "Equipe") return isAdmin;
    // Módulo 11: /territory recusa (403 missing_role) quem não é municipal_admin.
    if (group.label === "Cidade") return isAdmin;
    if (group.label === "Comunicação") return canCampaigns;
    if (group.label === "Análise") return canAnalytics;
    // 21b: o liberador só do laboratório (patologista, CRM) assina laudo ICP em Pendentes; módulo 31 (R10): a equipe do CAPS
    // assina ali o documento da ação de que é autora.
    if (group.label === "Atendimento") return canAttend || ((isReleaser || psy.staff) && canSign(user));
    return true;
  }).map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      // Módulo 10: "Meu perfil" é do profissional; sem sessão ainda, some
      // (a API responderia 404 no_profile para quem não é profissional).
      if (item.id === "my-profile") return isProfessional;
      if (item.id === "attendance") return canAttend;
      // Módulo 17: "Minha agenda" idem (GET /me/agenda responde 403/404 a quem não é).
      if (item.id === "my-agenda") return isProfessional;
      if (item.id === "clinical-record") return canClinicalRecord;
      // Task 17: leitura das próprias consultas, só do profissional.
      if (item.id === "my-consultations") return !user?.operator && isProfessional && hasFeature(user, "clinical_record");
      // Task 18: leitura administrativa, só do municipal_admin (não exige health_professional).
      if (item.id === "professional-consultations") return !user?.operator && isAdmin && hasFeature(user, "clinical_record");
      // fix51 (api#51): rascunhos abertos, só do municipal_admin.
      if (item.id === "open-drafts") return !user?.operator && isAdmin && hasFeature(user, "clinical_record");
      // Módulo 19b: certificado e sessão de assinatura são do profissional,
      // só com `digital_signature` ligado (o api recusaria com 403).
      if (item.id === "signature" || item.id === "signature-pending") return canSign(user);
      // F-19.14: painel só leitura do municipal_admin, com digital_signature.
      if (item.id === "signature-overview") return canSeeSignatureOverview(user);
      // Módulo 19d: estoque de números do SNCR, do profissional, com controlled_prescriptions.
      if (item.id === "sncr") return canRequestSncr(user);
      // F-19.29: painel só leitura do municipal_admin, com controlled_prescriptions.
      if (item.id === "sncr-overview") return canSeeSncrOverview(user);
      // Módulo 19c: CNPJ, REMUME e protocolos de enfermagem, só do municipal_admin, com clinical_documents.
      if (item.id === "clinical-documents-admin") return !user?.operator && isAdmin && hasFeature(user, "clinical_documents");
      if (item.id === "exam-acknowledgements") return examsOn && isProfessional;
      if (item.id === "exams-unit") return examsOn && (isProfessional || isReception);
      if (item.id === "exams-overdue" || item.id === "exam-regulation" || item.id === "exam-report") return examsOn && (isAdmin || isRegulator);
      if (item.id === "exams-admin") return examsOn && isAdmin;
      // O portal só aparece pelo ramo do prestador, acima.
      if (item.id === "exam-provider") return false;
      if (item.id === "lab-requisitions" || item.id === "lab-collection" || item.id === "lab-shipments") return labOn && (isLabStaff || isProfessional);
      if (item.id === "lab-reception" || item.id === "lab-entry") return labOn && isLabStaff;
      if (item.id === "lab-worklist") return labOn && (isLabStaff || isReleaser);
      if (item.id === "lab-release") return labOn && isReleaser;
      if (item.id === "billing-procedures" || item.id === "billing-periods") return billingOn && (isBillingClerk || isAdmin);
      if (item.id === "billing-settings") return billingOn && isAdmin;
      if (item.id === "lab-admin") return labOn && isAdmin;
      if (item.id === "lab-reports") return labOn && (isAdmin || isReleaser);
      if (item.id === "lab-qc-runs" || item.id === "lab-qc-blocks") return qcOn && (isLabStaff || isReleaser);
      // Levey-Jennings: admin e liberador/RT leem; lab_staff não (C-E41).
      if (item.id === "lab-qc-chart") return qcOn && (isAdmin || isReleaser);
      // Materiais, lotes, referências e regras: admin ou RT/substituto (a tela confere o RT pelo contexto).
      if (item.id === "lab-qc-setup" || item.id === "lab-eqa") return qcOn && (isAdmin || isReleaser);
      if (item.id === "lab-inventory") return invOn && (isAdmin || isLabStaff || isReleaser);
      // Rastreio e consumo: qualquer membro do laboratório e o admin (C-E41).
      if (item.id === "lab-traceability") return invOn && (isAdmin || isLabStaff || isReleaser);
      if (item.id === "lab-instruments") return (qcOn || invOn) && (isAdmin || isLabStaff || isReleaser);
      if (item.id === "care-lines-team") return careOn && isProfessional;
      if (item.id === "care-lines-preview") return careOn && (isAdmin || isAnalyst);
      if (item.id === "care-lines-admin") return careOn && isAdmin;
      if (item.id === "territory-team" || item.id === "territory-map" || item.id === "registry-status") return territoryOn && isProfessional;
      if (item.id === "territory-micro-areas") return territoryOn && isAdmin;
      if (item.id === "collective-activities") return caOn && isProfessional;
      if (item.id === "field-devices") return !user?.operator && isProfessional;
      if (item.id === "field-devices-admin") return !user?.operator && isAdmin;
      if (item.id === "home-visit-day" || item.id === "who-to-visit" || item.id === "home-visits-team" || item.id === "micro-area-assignments") {
        return hvOn && isProfessional;
      }
      if (item.id === "surveillance-panel") return survOn && (isSurveillance || isAnalyst);
      if (item.id.startsWith("surveillance-")) return survOn && isSurveillance;
      if (item.id === "regulation-queue") return regOn && isCareRegulator;
      if (item.id === "regulation-returned") return regOn && isProfessional && hasFeature(user, "clinical_record");
      if (item.id === "regulation-offers") return regOn && (isAdmin || isCareRegulator);
      if (item.id === "regulation-settings") return regOn && isAdmin;
      if (item.id === "regulation-apac-settings" || item.id === "regulation-oci-queue") return apacOn && isAdmin;
      if (item.id === "regulation-fpo") return apacOn && (isAdmin || isCareRegulator);
      if (item.id === "regulation-oci" || item.id === "regulation-apac-review") return apacOn && isCareRegulator;
      if (item.id === "regulation-apac-exports") return apacOn && (isAdmin || apacClerk);
      if (item.id === "regulation-rnds") return canUseRegulationRnds(user) && (isAdmin || isCareRegulator);
      if (item.id === "zoo-campaigns" || item.id === "zoo-reports") return zooOn && zoo.reader;
      if (item.id === "zoo-settings") return zooOn && zoo.coordinator;
      if (item.id === "zoo-demands") return zooDemandsOn && zoo.team;
      if (item.id.startsWith("zoo-")) return zooOn && zoo.team;
      if (item.id === "vector-ovitraps" || item.id === "vector-samples") return vcOn && (vc.coordinator || vc.lab);
      if (item.id === "vector-reports") return vcOn && canReadAnyVectorReport(vc);
      if (item.id === "field-ovitraps") return vcOn && isProfessional;
      // Módulo 35b: produtos, quarteirões e faltas são insumo do 35a e abrem também só com `zoonoses` (Q3, Q8, Q11).
      if (item.id === "vector-stock-shortfalls") return suppliesOn && (vc.coordinator || vc.stockKeeper);
      if (item.id === "vector-settings" || item.id === "vector-blocks") return suppliesOn && vc.coordinator;
      if (item.id.startsWith("vector-")) return vcOn && vc.coordinator;
      if (item.id === "pharmacy-dispensing" || item.id === "pharmacy-external") return phOn && (isPharmacist || isPharmacyAssistant);
      if (item.id === "supply-withdrawal" || item.id === "device-loans") return programsOn && (isPharmacist || isPharmacyAssistant);
      if (item.id === "supply-external-enrollment") return programsOn && isPharmacist;
      if (item.id === "supply-enrollment-import") return programsOn && isAdmin;
      if (item.id === "pharmacy-transfers" || item.id === "pharmacy-stock") return stockOn && (isPharmacist || isPharmacyAssistant || isStockKeeper);
      if (item.id === "pharmacy-alerts") return phOn && (isPharmacist || isPharmacyAssistant || isStockKeeper);
      // Módulo 32b: leitos da observação são do admin com urgency_care (D1); faltas da UPA, do farmacêutico e do almoxarife com
      // pharmacy, mesmo com a baixa desligada (contrato §7).
      if (item.id === "pharmacy-urgency-shortfalls") return phOn && (isPharmacist || isStockKeeper);
      if (item.id === "pharmacy-entries") return stockOn && (isStockKeeper || isPharmacist);
      if (item.id === "pharmacy-adjustments") return stockOn && (isPharmacist || isStockKeeper);
      if (item.id === "pharmacy-admin") return stockOn && isAdmin;
      // Módulo 27b (F-13–F-15): o `bnafar` ligado só vale para o status (Q40); pendências, saída externa e saldo inicial abrem com o
      // estoque de algum domínio (Q22, Q16, Q19/Q20). Leitores (Q32): admin, almoxarife, farmacêutico e o chefe de sala, que a sessão não traz
      // (profissional com a vacinação ligada; a tela trata o 403 missing_role). Saída externa e saldo inicial: admin e almoxarife.
      if (item.id === "bnafar-status") return !user?.operator && hasFeature(user, "bnafar") && (stockOn || vacOn) && bnafarReader;
      if (item.id === "bnafar-pending") return !user?.operator && (stockOn || vacOn) && bnafarReader;
      if (item.id === "opening-import") return !user?.operator && (stockOn || vacOn) && (isAdmin || isStockKeeper);
      // O chefe de sala grava saída da sala (o api o trata como almoxarife), mas a sessão não traz o papel: o profissional com a vacinação
      // ligada vê o item e a tela decide pelo local.
      if (item.id === "external-exits") return !user?.operator && (stockOn || vacOn) && (isAdmin || isStockKeeper || (vacOn && isProfessional));
      if (item.id === "vaccination-room" || item.id === "vaccination-pending") return vacOn && isProfessional;
      if (item.id === "vaccination-stock" || item.id === "vaccination-cold-chain" || item.id === "vaccination-summary") {
        return vacOn && (isProfessional || isStockKeeper);
      }
      if (item.id === "vaccination-panel") return vacOn && (isAdmin || isAnalyst);
      if (item.id === "vaccination-admin") return vacOn && isAdmin;
      if (item.id === "dental-prosthesis") return dentalOn && dental.professional;
      if (item.id === "dental-ceo-goals" || item.id === "dental-indicators") return dentalOn && (dental.admin || dental.analyst);
      if (item.id === "dental-admin") return dentalOn && dental.admin;
      if (item.id === "transport-trips" || item.id === "transport-series" || item.id === "transport-pending" || item.id === "transport-fleet") {
        return trOn && tr.dispatcher;
      }
      if (item.id === "transport-my-trips") return trOn && tr.driver;
      if (item.id === "transport-panel") return trOn && (isAdmin || tr.dispatcher || tr.committee);
      if (item.id === "transport-settings") return trOn && isAdmin;
      if (item.id === "tfd-queue") return tfdOn && tr.committee;
      // O api confere o CBO 225 (403 cbo_not_allowed, traduzido na tela): a sessão não traz o CBO.
      if (item.id === "tfd-my-cases") return tfdOn && isProfessional;
      if (item.id === "caps-raas") return psyOn && (psy.staff || psy.billing);
      if (item.id === "caps-panel") return psyOn && (psy.lead || psy.admin || psy.analyst);
      if (item.id === "caps-settings") return psyOn && psy.admin;
      if (item.id === "caps-reception" || item.id === "caps-today" || item.id === "caps-enrollments" || item.id === "caps-groups"
        || item.id === "caps-beds" || item.id === "caps-matrix") return psyOn && psy.staff;
      if (item.id === "urgency-panel") return urgOn && (isAdmin || isAnalyst);
      if (item.id === "waiting-room-settings") return wrOn && isAdmin;
      if (item.id === "urgency-beds") return urgOn && isAdmin;
      if (item.id === "ombudsman-manifestations" || item.id === "ombudsman-new" || item.id === "ombudsman-panel") return ombOn && omb.staff;
      if (item.id === "ombudsman-replies") return ombOn && omb.responder;
      if (item.id === "ombudsman-annual-report" || item.id === "ombudsman-settings") return ombOn && omb.lead;
      // Q12: /departments não tem o portão da ouvidoria — o admin cadastra os setores com o interruptor desligado também.
      if (item.id === "departments") return isAdmin;
      if (item.id === "integrations" || item.id === "cnes") return canIntegrations;
      if (item.id === "production") return canProduction;
      return true;
    })
  })).filter((group) => group.items.length > 0);
}

// Módulo 19b: contador de pendentes de assinatura no item do menu (a lista
// vem até 200 itens; dali em diante, "200+"). Só o rótulo muda; o NavDropdown
// continua o mesmo.
export function withPendingCount(groups: NavGroupDef[], count: number): NavGroupDef[] {
  if (count <= 0) return groups;
  const shown = count >= 200 ? "200+" : String(count);
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => item.id === "signature-pending" ? { ...item, label: `${item.label} (${shown})` } : item)
  }));
}

// Módulo 21a: contador de resultados aguardando ciência no item do menu.
// O número vem da rota de contagem (A46), que é exato: sem "+".
export function withExamPendingCount(groups: NavGroupDef[], count: number): NavGroupDef[] {
  if (count <= 0) return groups;
  const shown = String(count);
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => item.id === "exam-acknowledgements" ? { ...item, label: `${item.label} (${shown})` } : item)
  }));
}

// Módulo 21b: críticos liberados sem registro de aviso, no item da liberação.
// O número vem da rota de contagem (sem trilha, D11).
export function withLabCriticalCount(groups: NavGroupDef[], count: number): NavGroupDef[] {
  if (count <= 0) return groups;
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => item.id === "lab-release" ? { ...item, label: `${item.label} (${count} sem aviso)` } : item)
  }));
}

// Módulo 21c: bloqueios ativos do CIQ no item da tela. O número vem da rota
// de contagem (sem trilha, Divergência C11).
export function withQcBlockCount(groups: NavGroupDef[], count: number): NavGroupDef[] {
  if (count <= 0) return groups;
  const shown = count === 1 ? "1 ativo" : `${count} ativos`;
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => item.id === "lab-qc-blocks" ? { ...item, label: `${item.label} (${shown})` } : item)
  }));
}

// Módulo 25: notificações imediatas abertas no item da fila. O número vem da
// rota de contagem (sem lista, sem trilha); um item por papel `surveillance`.
export function withSurveillanceCount(groups: NavGroupDef[], count: number): NavGroupDef[] {
  if (count <= 0) return groups;
  const shown = count === 1 ? "1 imediata" : `${count} imediatas`;
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => item.id === "surveillance-queue" ? { ...item, label: `${item.label} (${shown})` } : item)
  }));
}

// Módulo 26a: pedidos vencidos no item da fila regulada. O número vem da rota
// de contagem (sem lista, sem trilha); um item por papel `care_regulator`.
export function withRegulationCount(groups: NavGroupDef[], overdue: number): NavGroupDef[] {
  if (overdue <= 0) return groups;
  const shown = overdue === 1 ? "1 vencido" : `${overdue} vencidos`;
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => item.id === "regulation-queue" ? { ...item, label: `${item.label} (${shown})` } : item)
  }));
}

// Módulo 26b (A8): a revisão de APAC só existe quando a cidade autoriza depois do atendimento. O momento vem de leitura
// (useApacMoment). Enquanto a leitura pende ("loading") o item fica, para a rota direta sobreviver ao recarregamento; some
// no modo `before` ou com a leitura recusada (null).
export function withApacReviewMode(groups: NavGroupDef[], moment: string | null): NavGroupDef[] {
  if (moment === "after" || moment === "loading") return groups;
  if (!groups.some((g) => g.items.some((i) => i.id === "regulation-apac-review"))) return groups;
  return groups.map((group) => ({ ...group, items: group.items.filter((i) => i.id !== "regulation-apac-review") }));
}
