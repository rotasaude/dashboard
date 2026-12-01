// src/modules/RegulationOci.test.tsx: OCI em andamento (módulo 26b, Task 8): lista, secundários, encerramento e prazo da oncologia.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listOci: vi.fn(), getRegulationRequest: vi.fn(), markProcedurePerformed: vi.fn(), closeOci: vi.fn(), getApacOptions: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { REGULATION_NO_ROLE } from "../lib/regulation";
import { RegulationOci } from "./RegulationOci";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacOptions, apacUser, ociItem, ociRequest, procedures } from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const err = (status: number, body: object) => new ApiError(status, body, "");

function setup(roles: string[] = [ "care_regulator" ]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser(roles));
  return renderWithProviders(<RegulationOci today={TODAY26B} />);
}
async function openFirst() {
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Abrir" }));
  await screen.findByText("Procedimentos da OCI");
  await waitFor(() => expect(api.getRegulationRequest).toHaveBeenCalled());
}
const lastCall = (fn: unknown) => { const c = mocked(fn).mock.calls; return c[c.length - 1]; };

beforeEach(() => {
  for (const fn of [ api.listOci, api.getRegulationRequest, api.markProcedurePerformed, api.closeOci, api.getApacOptions ]) mocked(fn).mockReset();
  mocked(api.listOci).mockResolvedValue({ items: [ ociItem() ], next_before: null });
  mocked(api.getRegulationRequest).mockResolvedValue(ociRequest({ id: "rr1", version: 4 }));
  mocked(api.getApacOptions).mockResolvedValue(apacOptions());
  mocked(api.markProcedurePerformed).mockResolvedValue(ociRequest({ id: "rr1", version: 5 }));
  mocked(api.closeOci).mockResolvedValue(ociRequest({ id: "rr1", version: 5, oci: { outcome: "concluded", exit_reason: "1.1", closed_at: "2026-12-01T10:00:00-03:00" } }));
});

describe("RegulationOci", () => {
  it("lista: andamento, alarme da oncologia e da vencida, sem laudo", async () => {
    mocked(api.listOci).mockResolvedValue({ items: [
      ociItem({ oncology_alert: true, days_open: 27, secondaries: [
        { id: "rp2", sigtap_code: "0301010072", name: "Consulta médica", performed_at: "2026-11-20" },
        { id: "rp3", sigtap_code: "0211020036", name: "Eletrocardiograma", performed_at: null } ] }),
      ociItem({ id: "rr2", request_ref: "ffee0011", expired: true })
    ], next_before: null });
    setup();
    await screen.findByText("a1b2c3d4");
    expect(screen.getByText("2 OCI com alarme: oncologia perto dos 30 dias ou validade vencida.")).not.toBeNull();
    expect(screen.getByText("oncologia: 27 dias")).not.toBeNull();
    expect(screen.getByText("vencida")).not.toBeNull();
    expect(screen.getByText("1 de 2 secundários")).not.toBeNull();
    expect(screen.getAllByText("4126200000023")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/Opacidade|I209|CID/);
  });

  it("oncologia sem contagem (days_open nulo): a marca sem número, nada de 'null'", async () => {
    mocked(api.listOci).mockResolvedValue({ items: [ ociItem({ oncology_alert: true, days_open: null }) ], next_before: null });
    setup();
    await screen.findByText("a1b2c3d4");
    expect(screen.getByText("oncologia")).not.toBeNull();
    expect(document.body.textContent?.includes("null")).toBe(false);
  });

  it("sem alarme: sem a faixa", async () => {
    setup();
    await screen.findByText("a1b2c3d4");
    expect(screen.queryByText(/OCI com alarme/)).toBeNull();
  });

  it("marcar realizado: data e versão do pedido lido, um pedido", async () => {
    await openFirst();
    expect(api.getRegulationRequest).toHaveBeenCalledTimes(1);
    expect(api.getRegulationRequest).toHaveBeenCalledWith("rr1");
    const [ first ] = await screen.findAllByRole("button", { name: "Marcar realizado" });
    fireEvent.click(first);
    fireEvent.change(screen.getByLabelText("Data do atendimento"), { target: { value: "2026-12-02" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("a data do atendimento fica dentro da validade e não passa de hoje");
    expect(api.markProcedurePerformed).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Data do atendimento"), { target: { value: "2026-12-01" } });
    const confirm = screen.getByRole("button", { name: "Confirmar" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(api.markProcedurePerformed).toHaveBeenCalledTimes(1));
    expect(api.markProcedurePerformed).toHaveBeenCalledWith("rr1", "rp2", { performed_at: "2026-12-01", version: 4 });
    await waitFor(() => expect(api.listOci).toHaveBeenCalledTimes(2));
  });

  it("marcar realizado: data vazia pede a data; o campo tem rótulo associado", async () => {
    await openFirst();
    fireEvent.click((await screen.findAllByRole("button", { name: "Marcar realizado" }))[0]);
    const date = screen.getByLabelText("Data do atendimento") as HTMLInputElement;
    expect(date.id).not.toBe("");
    expect(document.querySelector(`label[for="${date.id}"]`)?.textContent).toBe("Data do atendimento");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("informe a data do atendimento");
    expect(api.markProcedurePerformed).not.toHaveBeenCalled();
  });

  it("os radios do resultado têm rótulo associado", async () => {
    await openFirst();
    for (const name of [ "concluída", "não concluída" ]) {
      const radio = await screen.findByRole("radio", { name }) as HTMLInputElement;
      expect(radio.id).not.toBe("");
      expect(document.querySelector(`label[for="${radio.id}"]`)?.textContent).toBe(name);
    }
  });

  it("marcar realizado: 422 invalid_request em performed_at diz a frase no campo", async () => {
    mocked(api.markProcedurePerformed).mockRejectedValue(err(422, { error: "invalid_request", path: "performed_at" }));
    await openFirst();
    fireEvent.click((await screen.findAllByRole("button", { name: "Marcar realizado" }))[0]);
    fireEvent.change(screen.getByLabelText("Data do atendimento"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("a data do atendimento fica dentro da validade e não passa de hoje");
  });

  it("o realizado pelo prontuário não tem botão", async () => {
    mocked(api.getRegulationRequest).mockResolvedValue(ociRequest({ id: "rr1", version: 4,
      procedures: procedures([ {}, { performed_at: "2026-11-20", performed_source: "performed_procedure" } ]) }));
    await openFirst();
    await screen.findByText(/realizado \(prontuário\) em 20\/11\/2026/);
    expect(screen.getAllByRole("button", { name: "Marcar realizado" })).toHaveLength(1);
  });

  it("encerrar concluída exige o motivo", async () => {
    await openFirst();
    fireEvent.click(await screen.findByRole("radio", { name: "concluída" }));
    expect(screen.getByText("escolha o motivo de saída da lista oficial")).not.toBeNull();
    fireEvent.change(screen.getByLabelText("Motivo de saída"), { target: { value: "1.1" } });
    fireEvent.click(screen.getByRole("button", { name: "Encerrar a OCI" }));
    const group = screen.getByRole("group", { name: "Encerrar a OCI como concluída?" });
    expect(within(group).queryByText(/BPA-I/)).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.closeOci).toHaveBeenCalledTimes(1));
    expect(api.closeOci).toHaveBeenCalledWith("rr1", { outcome: "concluded", exit_reason: "1.1", version: 4 });
    expect(await screen.findByText("OCI encerrada.")).not.toBeNull();
    await waitFor(() => expect(api.listOci).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("radio", { name: "concluída" })).toBeNull();
  });

  it("não concluída: a frase do BPA-I e o motivo (óbito 4.1) seguem na chamada", async () => {
    await openFirst();
    fireEvent.click(await screen.findByRole("radio", { name: "não concluída" }));
    fireEvent.change(screen.getByLabelText("Motivo de saída"), { target: { value: "4.1" } });
    fireEvent.click(screen.getByRole("button", { name: "Encerrar a OCI" }));
    const group = screen.getByRole("group", { name: /Encerrar a OCI como não concluída\?/ });
    expect(within(group).getByText(/Os secundários feitos vão para o BPA-I, e a reserva volta ao teto\./)).not.toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.closeOci).toHaveBeenCalledTimes(1));
    expect(lastCall(api.closeOci)).toEqual([ "rr1", { outcome: "not_concluded", exit_reason: "4.1", version: 4 } ]);
  });

  async function closeWith(e: unknown) {
    mocked(api.closeOci).mockRejectedValue(e);
    await openFirst();
    fireEvent.click(await screen.findByRole("radio", { name: "concluída" }));
    fireEvent.change(screen.getByLabelText("Motivo de saída"), { target: { value: "1.1" } });
    fireEvent.click(screen.getByRole("button", { name: "Encerrar a OCI" }));
    fireEvent.click(within(screen.getByRole("group", { name: /Encerrar a OCI como/ })).getByRole("button", { name: "Confirmar" }));
  }

  it("422 invalid_request em exit_reason e em outcome diz a frase", async () => {
    await closeWith(err(422, { error: "invalid_request", path: "exit_reason" }));
    expect(await screen.findByText("escolha o motivo de saída da lista oficial", { selector: "span[role=alert]" })).not.toBeNull();
    cleanup(); vi.clearAllMocks();
    mocked(api.listOci).mockResolvedValue({ items: [ ociItem() ], next_before: null });
    mocked(api.getRegulationRequest).mockResolvedValue(ociRequest({ id: "rr1", version: 4 }));
    mocked(api.getApacOptions).mockResolvedValue(apacOptions());
    await closeWith(err(422, { error: "invalid_request", path: "outcome" }));
    expect(await screen.findByText("para concluir, os secundários e a consulta precisam estar realizados")).not.toBeNull();
  });

  it("oci_needs_two_secondaries diz o que falta", async () => {
    await closeWith(err(422, { error: "oci_needs_two_secondaries" }));
    expect(await screen.findByText("para concluir a OCI, pelo menos 2 secundários precisam estar realizados")).not.toBeNull();
  });

  it("stale_version: a frase e o Recarregar relê pedido e lista", async () => {
    await closeWith(err(409, { error: "stale_version" }));
    fireEvent.click(await screen.findByRole("button", { name: "Recarregar" }));
    await waitFor(() => expect(api.getRegulationRequest).toHaveBeenCalledTimes(2));
    expect(api.listOci).toHaveBeenCalledTimes(2);
  });

  it("estado mudado: invalid_transition relê a lista uma vez", async () => {
    await closeWith(err(409, { error: "invalid_transition" }));
    expect(await screen.findByText("este pedido mudou de situação — recarregue")).not.toBeNull();
    await waitFor(() => expect(api.listOci).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(api.listOci).toHaveBeenCalledTimes(2);
  });

  it("Carregar mais traz a página seguinte", async () => {
    mocked(api.listOci).mockResolvedValueOnce({ items: [ ociItem() ], next_before: "c1" })
      .mockResolvedValueOnce({ items: [ ociItem({ id: "rr9", request_ref: "99887766" }) ], next_before: null });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Carregar mais" }));
    await screen.findByText("99887766");
    expect(lastCall(api.listOci)).toEqual([ "c1" ]);
  });

  it("o admin não chega aqui", async () => {
    setup([ "municipal_admin" ]);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(api.listOci).not.toHaveBeenCalled();
  });
});
