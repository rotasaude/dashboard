import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import type { ConsentData, EventsData, HealthData, QueuesData, Suppressed, TriagesData } from "../lib/types";
import { SUPPRESSED_HINT } from "../lib/smallCount";
import { kpiRow, renderPanel, STAMP, stubResizeObserver, stubRoutes } from "../test/panelHarness";
import { Consent } from "./Consent";
import { Triages } from "./Triages";
import { Queues } from "./Queues";
import { Events } from "./Events";
import { Health } from "./Health";

// Módulo 05 — telas de leitura: cada painel busca o seu endpoint, mostra os
// números da resposta e carimba a linha de KPIs e cada agregado com o as_of
// (F-05.3, ADR 0022).

beforeEach(() => stubResizeObserver());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const consent: ConsentData = {
  given: 12, revoked: 3, declined: null,
  byVersion: [ { version: "v2", given: 9, share: 75 }, { version: "v1", given: 3, share: 25 } ],
  revocationsSeries: [ 0, 1, 2 ]
};

const triages: TriagesData = {
  series: [ 1, 2, 3 ], started: 8, completed: 6, completionRate: 75,
  byProtocol: [ { version: "resp · 2", count: 6, share: 75, status: "active" } ]
};

const queues: QueuesData = {
  queues: [
    { name: "urgent", urgent: true, depth: 2, oldestS: 90, running: 0, scheduled: 0, failed: 0, tone: "down" },
    { name: "reports", urgent: false, depth: 3, oldestS: 5, running: 1, scheduled: 0, failed: 1, tone: "warn" }
  ],
  oldestPendingS: 90,
  failedExecutions: [ { jobClass: "GenerateReportJob", queue: "reports", error: "boom", attempts: null, at: "10:00", ref: null } ],
  recurring: []
};

const events: EventsData = {
  total: 4, retentionMonths: 12, replayAnchor: { seq: "evt_id=1", at: "2026-09-01T00:00:00Z" },
  byType: [ { name: "triage.completed", count: 4 } ],
  stream: [ { at: "2026-09-27T11:00:00Z", name: "triage.completed", actor: "sistema", ref: "triage_id=t-1", muni: null } ],
  filters: [ "todos", "triage.*" ]
};

const health: HealthData = {
  projections: [ { name: "dashboard_metrics", updatedAt: "2026-09-27T11:50:00Z", driftMin: 10, thresholdMin: 30, status: "ok" } ],
  recurring: [], driftOverall: 10
};

describe("Consent (F-05.7)", () => {
  it("mostra concedidos e revogados, recusa sem registro na web, e carimba os KPIs", async () => {
    stubRoutes({ "/consent": consent });
    renderPanel(<Consent />);

    const row = await kpiRow();
    expect(row.getByText("12")).toBeTruthy();
    expect(row.getByText("3")).toBeTruthy();
    expect(row.getByText("sem registro na web")).toBeTruthy();
    expect(row.getByText(STAMP)).toBeTruthy();
    expect(screen.getByText("v2")).toBeTruthy();
  });
});

describe("Triages (F-05.8)", () => {
  it("mostra iniciadas, concluídas e taxa, com a quebra por versão e o carimbo", async () => {
    const fetchMock = stubRoutes({ "/triages": triages });
    renderPanel(<Triages />);

    const row = await kpiRow();
    expect(row.getByText("8")).toBeTruthy();
    expect(row.getByText("6")).toBeTruthy();
    expect(row.getByText(STAMP)).toBeTruthy();
    expect(screen.getByText("resp · 2")).toBeTruthy();
    const url = fetchMock.mock.calls.map((c) => new URL(String((c as unknown[])[0]))).find((u) => u.pathname === "/admin/api/triages")!;
    expect(url.searchParams.get("period")).toBe("7d");
  });

  it("com bairro: contagem e taxa suprimidas aparecem como '< 5' com a dica", async () => {
    const s: Suppressed = { suppressed: true };
    stubRoutes({ "/triages": { ...triages, started: s, completed: 0, completionRate: s, series: [ 0, s, 7 ],
      byProtocol: [ { version: "resp · 2", count: s, share: s, status: "active" } ] } });
    renderPanel(<Triages />);

    const row = await kpiRow();
    expect(row.getAllByText("< 5")).toHaveLength(1);
    expect(row.getAllByText("oculto")).toHaveLength(1);
    expect(row.getAllByTitle(SUPPRESSED_HINT)).toHaveLength(2);
    expect(row.getByText("0")).toBeTruthy();
    expect(row.queryByText("%")).toBeNull();
    const table = within(screen.getByRole("region", { name: "Por protocolo / versão" }));
    expect(table.getAllByText("< 5")).toHaveLength(1);
    expect(table.getAllByText("oculto")).toHaveLength(1);
  });

  it("started visível e taxa suprimida (numerador 1-4): taxa 'oculto', sem NaN/undefined", async () => {
    const s: Suppressed = { suppressed: true };
    stubRoutes({ "/triages": { ...triages, started: 12, completed: s, completionRate: s } });
    const { container } = renderPanel(<Triages />);

    const row = await kpiRow();
    expect(row.getByText("12")).toBeTruthy();
    expect(row.getAllByText("< 5")).toHaveLength(1);
    expect(row.getAllByText("oculto")).toHaveLength(1);
    expect(container.textContent).not.toMatch(/NaN|undefined/);
  });

  it("mostra o erro da API sem quebrar a tela", async () => {
    stubRoutes({ "/triages": 500 });
    renderPanel(<Triages />);

    expect(await screen.findByRole("button", { name: /tentar/i })).toBeTruthy();
  });
});

describe("Queues (F-05.11)", () => {
  it("soma profundidade e falhas das filas e carimba os KPIs", async () => {
    stubRoutes({ "/queues": queues });
    renderPanel(<Queues />);

    const row = await kpiRow();
    expect(row.getByText("5")).toBeTruthy();
    expect(row.getByText("1")).toBeTruthy();
    expect(row.getByText(STAMP)).toBeTruthy();
    expect(screen.getByText("GenerateReportJob")).toBeTruthy();
  });
});

// J9 — catálogo de jobs: "código · nome" em destaque, a chave ou a classe
// em letra menor para quem depura, e a agenda em português.
const catalogued: QueuesData = {
  ...queues,
  failedExecutions: [
    { jobClass: "Ombudsman::MailJob", queue: "mailers", error: "Net::SMTPFatalError: 550", attempts: null, at: "10:00", ref: null,
      code: "OUV-03", label: "Enviar os e-mails da ouvidoria", group: "Ouvidoria" }
  ],
  recurring: [
    { key: "care_lines_suggest", name: "Gerar as sugestões diárias das linhas de cuidado",
      schedule: "every day at 6:45am America/Sao_Paulo", scheduleLabel: "todo dia às 6h45", lastAgo: "há 3 min",
      delayedMin: 0, status: "ok", adr: null,
      code: "LC-02", label: "Gerar as sugestões diárias das linhas de cuidado", group: "Linhas de cuidado" }
  ]
};

describe("Queues — nomes do catálogo de jobs (J9)", () => {
  it("mostra código e nome do job falhado, com a classe em letra menor", async () => {
    stubRoutes({ "/queues": catalogued });
    renderPanel(<Queues />);

    const panel = await screen.findByRole("region", { name: "Execuções falhadas" });
    expect(within(panel).getByText("OUV-03")).toBeTruthy();
    expect(within(panel).getByText("Enviar os e-mails da ouvidoria")).toBeTruthy();
    expect(within(panel).getByText("Ombudsman::MailJob")).toBeTruthy();
  });

  it("mostra código, nome e agenda em português da tarefa recorrente, com a chave e a agenda crua à mão", async () => {
    stubRoutes({ "/queues": catalogued });
    renderPanel(<Queues />);

    const panel = await screen.findByRole("region", { name: "Recurring tasks" });
    expect(within(panel).getByText("LC-02")).toBeTruthy();
    expect(within(panel).getByText("Gerar as sugestões diárias das linhas de cuidado")).toBeTruthy();
    expect(within(panel).getByText("care_lines_suggest")).toBeTruthy();
    expect(within(panel).getByText("todo dia às 6h45").getAttribute("title")).toBe("every day at 6:45am America/Sao_Paulo");
  });

  it("sem código (api antiga ou job fora do catálogo), segue com o nome técnico", async () => {
    stubRoutes({ "/queues": { ...queues, recurring: [
      { key: "ad_hoc", name: "ad_hoc", schedule: "every minute", lastAgo: "há 1 min", delayedMin: 0, status: "ok", adr: null }
    ] } });
    renderPanel(<Queues />);

    expect(await screen.findByText("GenerateReportJob")).toBeTruthy();
    const panel = screen.getByRole("region", { name: "Recurring tasks" });
    expect(within(panel).getByText("ad_hoc")).toBeTruthy();
    expect(within(panel).getByText("every minute")).toBeTruthy();
  });
});

describe("Events (F-05.12)", () => {
  it("mostra o total, a retenção e o stream só com referências, com o carimbo", async () => {
    stubRoutes({ "/events": events });
    renderPanel(<Events />);

    const row = await kpiRow();
    expect(row.getByText("4")).toBeTruthy();
    expect(row.getByText("12")).toBeTruthy();
    expect(row.getByText(STAMP)).toBeTruthy();
    expect(screen.getByText("triage_id=t-1")).toBeTruthy();
  });
});

describe("Health", () => {
  it("mostra as tarefas recorrentes com código, nome e agenda em português", async () => {
    stubRoutes({ "/health": { ...health, recurring: catalogued.recurring } });
    renderPanel(<Health />);

    expect(await screen.findByText("LC-02")).toBeTruthy();
    expect(screen.getByText("Gerar as sugestões diárias das linhas de cuidado")).toBeTruthy();
    expect(screen.getByText("care_lines_suggest")).toBeTruthy();
    expect(screen.getByText("todo dia às 6h45")).toBeTruthy();
  });

  it("mostra o drift da projeção e carimba os KPIs", async () => {
    stubRoutes({ "/health": health });
    renderPanel(<Health />);

    const row = await kpiRow();
    expect(row.getByText("10")).toBeTruthy();
    expect(row.getByText(STAMP)).toBeTruthy();
    expect(screen.getByText("dashboard_metrics")).toBeTruthy();
  });
});
