// src/modules/RegulationQueue.apac.test.tsx
// Módulo 26b: o tipo do pedido na fila (sem o laudo) e, no detalhe, o laudo, os procedimentos e a autorização emitida (número,
// etapa, validade, financiamento, linha da FPO, reserva e as marcas). Código novo do api aparece cru.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listRegulationRequests: vi.fn(), countRegulationRequests: vi.fn(), getRegulationRequest: vi.fn(), searchRegulationTargets: vi.fn(),
  listCareOffers: vi.fn(), cancelRegulationRequest: vi.fn(), getAuthorizationPreview: vi.fn(), fetchRegulationLaudoPdf: vi.fn(),
  getApacOptions: vi.fn() }));
import * as api from "../lib/api";
import type { RegulationRequest } from "../lib/api";
import { RegulationQueue } from "./RegulationQueue";
import { renderWithProviders } from "../test/campaignFixtures";
import { regCounts, regRequest } from "../test/regulationFixtures";
import {
  TODAY26B, aihRequest, apacOptions, apacRequest, apacUser, issuedAuthorization, laudo, ociRequest, procedures
} from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const SUMMARY = "Opacidade do cristalino com baixa de acuidade.";
const OTHER = regRequest({ id: "rr2", patient: { id: "pa2", display_name: "Marcos Souza", has_cpf: true, cns_masked: null } });

describe("RegulationQueue — pedido por laudo (26b)", () => {
  beforeEach(() => {
    for (const fn of [ api.listRegulationRequests, api.countRegulationRequests, api.getRegulationRequest, api.cancelRegulationRequest,
      api.getAuthorizationPreview, api.fetchRegulationLaudoPdf, api.getApacOptions ]) mocked(fn).mockReset();
    mocked(api.getApacOptions).mockResolvedValue(apacOptions());
    mocked(api.fetchCurrentSession).mockResolvedValue(apacUser());
    mocked(api.countRegulationRequests).mockResolvedValue(regCounts({ overdue: 0 }));
    mocked(api.listRegulationRequests).mockResolvedValue({ requests: [ apacRequest({ laudo: laudo() }), OTHER ], next_before: null });
    mocked(api.getRegulationRequest).mockResolvedValue(apacRequest());
  });
  const openDetail = async (detail: RegulationRequest) => {
    mocked(api.listRegulationRequests).mockResolvedValue({ requests: [ detail ], next_before: null });
    mocked(api.getRegulationRequest).mockResolvedValue(detail);
    const out = renderWithProviders(<RegulationQueue today={TODAY26B} />);
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`Abrir pedido de ${detail.target.name}`) }));
    await screen.findByRole("region", { name: detail.target.name });
    return out;
  };
  const pair = (label: string) => within(screen.getByText(label).parentElement as HTMLElement);

  it("fila: tipo na linha e nenhum laudo", async () => {
    const { client } = renderWithProviders(<RegulationQueue today={TODAY26B} />);
    const row = await screen.findByRole("row", { name: /Joana Lima/ });
    expect(within(row).getByText("APAC")).not.toBeNull();
    const bpa = screen.getByRole("row", { name: /Marcos Souza/ });
    expect(within(bpa).queryByText("BPA")).toBeNull();
    expect(document.body.textContent?.includes(SUMMARY)).toBe(false);
    expect(document.body.textContent?.includes("H251")).toBe(false);
    const keys = JSON.stringify(client.getQueryCache().getAll().map((q) => q.queryKey));
    expect(keys.includes("H251")).toBe(false);
    expect(keys.includes("Opacidade")).toBe(false);
    expect(mocked(api.getAuthorizationPreview)).not.toHaveBeenCalled();
  });

  it("Q62/Q72: item apac/oci/aih da fila com CID-10, CIAP-2 e justificativa nulos (forma do api): nada quebra, nada mostra 'null'", async () => {
    // A forma da fila (list_item): sem andamento, laudo nem procedimentos; os três campos clínicos nulos no pedido por laudo.
    const queueItem = (r: RegulationRequest): RegulationRequest => {
      const { events: _e, laudo: _l, procedures: _p, oci: _o, ...rest } = r;
      return { ...rest, cid10: null, ciap2: null, justification: null };
    };
    mocked(api.listRegulationRequests).mockResolvedValue({ requests: [
      queueItem(apacRequest({ id: "ra1" })), queueItem(ociRequest({ id: "ra2" })), queueItem(aihRequest({ id: "ra3" })), OTHER ], next_before: null });
    renderWithProviders(<RegulationQueue today={TODAY26B} />);
    await screen.findByRole("row", { name: /Marcos Souza/ });
    for (const k of [ "APAC", "OCI", "AIH" ]) expect(screen.getByText(k)).not.toBeNull();
    expect(document.body.textContent?.includes("null")).toBe(false);
  });

  it("Q38: o motivo da negativa da revisão aparece no andamento do detalhe do regulador", async () => {
    await openDetail(apacRequest({ status: "authorized",
      authorization: issuedAuthorization({ number: null, stage: "review_denied" }),
      events: [ { status: "pending", at: "2026-12-01T09:00:00-03:00", by: null, reason: null },
        { status: "review_denied", at: "2026-12-20T09:00:00-03:00", by: { name: "Dr. Caio Regulador" }, reason: "O prestador não comprovou o atendimento." } ] }));
    const item = within(screen.getByRole("list", { name: "Andamento" })).getByText("negada na revisão").closest("li") as HTMLElement;
    expect(within(item).getByText(/O prestador não comprovou o atendimento\./)).not.toBeNull();
  });

  it("procedimento sem nome na SIGTAP de hoje: o traço, nunca 'null'", async () => {
    await openDetail(apacRequest({ procedures: [ { ...procedures()[0], sigtap_code: "0405050372", name: null } ] }));
    const list = within(screen.getByRole("region", { name: "Laudo" })).getByRole("list", { name: "Procedimentos" });
    expect(list.textContent?.includes("null")).toBe(false);
    expect(list.textContent).toContain("—");
  });

  it("detalhe: laudo, procedimentos e autorização emitida", async () => {
    await openDetail(apacRequest({
      status: "authorized", authorization: issuedAuthorization(),
      laudo: laudo({ cid_secondary: "E119", findings: "Acuidade 20/200 no olho direito." }),
      procedures: [ { ...procedures()[0], sigtap_code: "0405050372", name: "Facoemulsificação" },
        { ...procedures()[1], performed_at: "2026-12-10", performed_source: "manual" } ]
    }));
    expect(pair("Número").getByText("4126200000015")).not.toBeNull();
    expect(pair("Etapa").getByText("número emitido")).not.toBeNull();
    expect(pair("Validade").getByText("12/2026 a 01/2027")).not.toBeNull();
    expect(pair("Financiamento").getByText("MAC (teto do prestador)")).not.toBeNull();
    expect(pair("Linha da FPO").getByText("procedimento 04.05.05.037-2")).not.toBeNull();
    expect(pair("Reservado").getByText("R$ 771,34")).not.toBeNull();
    expect(screen.queryByText("acima do teto")).toBeNull();
    expect(screen.queryByText("reserva na competência antiga")).toBeNull();

    const view = screen.getByRole("region", { name: "Laudo" });
    expect(within(view).getByText("H251")).not.toBeNull();
    expect(within(view).getByText(SUMMARY)).not.toBeNull();
    expect(within(view).getByText("E119")).not.toBeNull();
    expect(within(view).getByText("Acuidade 20/200 no olho direito.")).not.toBeNull();
    expect(within(view).queryByText("Caráter da internação")).toBeNull();
    const list = within(view).getByRole("list", { name: "Procedimentos" });
    const items = within(list).getAllByRole("listitem");
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain("04.05.05.037-2");
    expect(items[0].textContent).toContain("Facoemulsificação");
    expect(items[0].textContent).toContain("principal");
    expect(items[0].textContent).toContain("a fazer");
    expect(items[1].textContent).toContain("03.01.01.007-2");
    expect(items[1].textContent).toContain("secundário");
    expect(items[1].textContent).toContain("marcado pela regulação em 10/12/2026");
    expect(screen.getByRole("button", { name: "Laudo em PDF" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Guia em PDF" })).not.toBeNull();
  });

  it("AIH: caráter e clínica no laudo; créditos com a fonte orçamentária", async () => {
    await openDetail(aihRequest({ status: "authorized",
      authorization: issuedAuthorization({ authorization_kind: "aih", number: "4126100000012", financing: "credits", budget_source: "02",
        fpo_line: null, reserved_cents: null }) }));
    const view = screen.getByRole("region", { name: "Laudo" });
    expect(within(view).getByText("eletivo")).not.toBeNull();
    expect(await within(view).findByText("Cirúrgico (01)")).not.toBeNull();
    expect(pair("Financiamento").getByText("créditos do programa federal (fora do teto)")).not.toBeNull();
    expect(pair("Fonte orçamentária").getByText("Estadual (02)")).not.toBeNull();
    expect(screen.queryByText("Linha da FPO")).toBeNull();
    expect(screen.queryByText("Reservado")).toBeNull();
    expect(mocked(api.getApacOptions)).toHaveBeenCalledTimes(1);
  });

  it("opções sem nome ou com erro: só o código; o pedido sem fonte nem AIH não lê as opções", async () => {
    mocked(api.getApacOptions).mockRejectedValue(new api.ApiError(500, { error: "internal" }, "500"));
    await openDetail(aihRequest({ status: "authorized", laudo: laudo({ character: "elective", clinic: "09" }),
      authorization: issuedAuthorization({ authorization_kind: "aih", financing: "credits", budget_source: "07", fpo_line: null }) }));
    await waitFor(() => expect(mocked(api.getApacOptions)).toHaveBeenCalled());
    expect(within(screen.getByRole("region", { name: "Laudo" })).getByText("09")).not.toBeNull();
    expect(pair("Fonte orçamentária").getByText("07")).not.toBeNull();
    cleanup();

    mocked(api.getApacOptions).mockClear();
    await openDetail(apacRequest({ status: "authorized", authorization: issuedAuthorization() }));
    expect(mocked(api.getApacOptions)).not.toHaveBeenCalled();
  });

  it("modo depois: sem número, a frase da revisão; negada na revisão no andamento", async () => {
    await openDetail(apacRequest({ status: "authorized",
      authorization: issuedAuthorization({ number: null, stage: "review_denied" }),
      events: [ { status: "pending", at: "2026-12-01T09:00:00-03:00", by: null, reason: null },
        { status: "review_denied", at: "2026-12-20T09:00:00-03:00", by: { name: "Dr. Caio Regulador" }, reason: null } ] }));
    expect(pair("Etapa").getByText("negada na revisão")).not.toBeNull();
    expect(screen.queryByText("Número")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Andamento" })).getByText("negada na revisão")).not.toBeNull();
    cleanup();

    await openDetail(apacRequest({ status: "authorized", authorization: issuedAuthorization({ number: null, stage: "awaiting_review" }) }));
    expect(pair("Número").getByText("o número sai na revisão, depois do atendimento comprovado")).not.toBeNull();
    expect(pair("Etapa").getByText("aguardando a revisão")).not.toBeNull();
  });

  it("tipo, etapa e financiamento desconhecidos aparecem crus", async () => {
    mocked(api.listRegulationRequests).mockResolvedValue({ requests: [ apacRequest({ authorization_kind: "sih_novo" }) ], next_before: null });
    renderWithProviders(<RegulationQueue today={TODAY26B} />);
    const row = await screen.findByRole("row", { name: /Joana Lima/ });
    expect(within(row).getByText("sih_novo")).not.toBeNull();
    cleanup();

    await openDetail(apacRequest({ status: "authorized", authorization_kind: "sih_novo",
      authorization: issuedAuthorization({ stage: "parked", financing: "fundo_x", fpo_line: { id: "fl9", level: "bloco", code: "77", amount_cents: 0, balance_cents: 0 } }),
      events: [ { status: "evento_novo", at: "2026-12-01T09:00:00-03:00", by: null, reason: null } ] }));
    expect(pair("Etapa").getByText("parked")).not.toBeNull();
    expect(pair("Financiamento").getByText("fundo_x")).not.toBeNull();
    expect(pair("Linha da FPO").getByText("bloco 77")).not.toBeNull();
    expect(within(screen.getByRole("list", { name: "Andamento" })).getByText("evento_novo")).not.toBeNull();
  });

  it("reserva na competência antiga: a marca", async () => {
    await openDetail(apacRequest({ status: "authorized", authorization: issuedAuthorization({ reservation_mismatch: true, ceiling_overridden: true }) }));
    expect(screen.getByText("reserva na competência antiga")).not.toBeNull();
    expect(screen.getByText("acima do teto")).not.toBeNull();
  });

  it("cancelar com reserva: a frase da reserva", async () => {
    mocked(api.cancelRegulationRequest).mockResolvedValue(apacRequest({ status: "cancelled" }));
    await openDetail(apacRequest({ status: "authorized", authorization: issuedAuthorization() }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar o pedido" }));
    fireEvent.change(screen.getByLabelText("Motivo do cancelamento"), { target: { value: "O paciente mudou de cidade" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar pedido" }));
    await waitFor(() => expect(mocked(api.cancelRegulationRequest)).toHaveBeenCalledWith("rr1", "O paciente mudou de cidade", 3));
    expect(await screen.findByText("Pedido cancelado; a vaga volta para a cota do mês e a reserva volta ao teto do prestador.")).not.toBeNull();
  });
});
