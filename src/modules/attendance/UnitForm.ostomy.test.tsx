import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supplyUser } from "../../test/suppliesFixtures";

vi.mock("../../lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../lib/api")>();
  return {
    ...real, fetchCurrentSession: vi.fn(), listAllUnits: vi.fn(), createUnit: vi.fn(), updateUnit: vi.fn(), setUnitActive: vi.fn(),
    listNeighborhoods: vi.fn(), listProfessionals: vi.fn()
  };
});

import * as api from "../../lib/api";
import { ApiError } from "../../lib/api";
import { SUPPLIES_ERRORS } from "../../lib/suppliesErrors";
import { EMPTY_ADDRESS } from "../../lib/unitAddress";
import { Units } from "./Units";

afterEach(cleanup);
const m = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

const MARK = "Ponto de atenção à pessoa estomizada (entrega e faturamento da bolsa)";
const RESPONSIBLE = "Responsável pelo serviço (o CBO dele vai no BPA-I)";
const NEEDS_CNES = "o ponto de estomia precisa do CNES da unidade";
const SAVE_FIRST = "salve a unidade antes de escolher o responsável";

const POLY = { id: "u2", name: "Policlínica Sul", kind: "polyclinic", cnes: "1234567", active: true };
const UBS = { id: "u1", name: "UBS Centro", kind: "ubs", cnes: "7654321", active: true };
const NO_CNES = { id: "u3", name: "Policlínica Norte", kind: "polyclinic", cnes: null, active: true };
const link = (unit: string, cbo: string, ended: string | null = null) =>
  ({ id: `l-${unit}-${cbo}`, health_unit_id: unit, unit_name: unit, cbo_code: cbo, cbo_title: null, started_at: "2026-01-01", started_by: "x", ended_at: ended, ended_by: null });
const prof = (id: string, name: string, links: ReturnType<typeof link>[]) =>
  ({ id, user_id: `us-${id}`, email_address: `${id}@x`, professional_name: name, council: null, council_state: null, registration_number: null, cns_masked: "", links });
const PROFESSIONALS = [
  prof("pr1", "Ana Souza", [ link("u2", "225125"), link("u1", "225125") ]),
  prof("pr2", "Bia Lima", [ link("u2", "223505", "2026-05-01") ]),
  prof("pr3", "Caio Reis", [ link("u1", "225125") ]),
  prof("pr4", "Davi Melo", [ link("u2", "223565") ])
];

function renderUnits(ostomyOn = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Units ostomyOn={ostomyOn} /></QueryClientProvider>);
}
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
const editRow = async (name: string) => {
  const row = (await screen.findByText(name)).closest("[role=row]") as HTMLElement;
  fireEvent.click(within(row).getByRole("button", { name: /Editar/ }));
};

describe("Units: ponto de estomia (módulo 27)", () => {
  beforeEach(() => {
    for (const fn of [ api.fetchCurrentSession, api.listAllUnits, api.createUnit, api.updateUnit, api.setUnitActive, api.listNeighborhoods, api.listProfessionals ]) m(fn).mockReset();
    m(api.fetchCurrentSession).mockResolvedValue(supplyUser([ "municipal_admin" ]));
    m(api.listAllUnits).mockResolvedValue([ UBS, POLY, NO_CNES ]);
    m(api.listNeighborhoods).mockResolvedValue([]);
    m(api.listProfessionals).mockResolvedValue(PROFESSIONALS);
  });

  it("sem ostomyOn: nenhum campo, o corpo é o de hoje e os profissionais nem são lidos", async () => {
    m(api.updateUnit).mockResolvedValue(POLY);
    renderUnits(false);
    await editRow("Policlínica Sul");
    expect(screen.queryByLabelText(MARK)).toBeNull();
    expect(screen.queryByLabelText(RESPONSIBLE)).toBeNull();
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0]).toHaveLength(6);
    expect(api.listProfessionals).not.toHaveBeenCalled();
  });

  it("policlínica com CNES: marca e responsável vão no 9º argumento; o select lista só o vínculo ativo da unidade", async () => {
    m(api.updateUnit).mockResolvedValue(POLY);
    renderUnits();
    await editRow("Policlínica Sul");
    fireEvent.click(screen.getByLabelText(MARK));
    const select = await screen.findByLabelText(RESPONSIBLE);
    await waitFor(() => expect(within(select).getAllByRole("option").length).toBeGreaterThan(1));
    const labels = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(labels).toEqual([ "—", "Ana Souza · CBO 225125", "Davi Melo · CBO 223565" ]);
    pick(RESPONSIBLE, "pr1");
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0][8]).toEqual({ ostomy_service: true, ostomy_responsible_professional_id: "pr1" });
  });

  it("edição: o responsável só vai quando muda; trocar para nenhum manda null", async () => {
    m(api.listAllUnits).mockResolvedValue([ { ...POLY, ostomy_service: true, ostomy_responsible: { id: "pr1", name: "Ana Souza" } } ]);
    m(api.updateUnit).mockResolvedValue(POLY);
    renderUnits();
    await editRow("Policlínica Sul");
    const select = await screen.findByLabelText(RESPONSIBLE);
    await waitFor(() => expect((select as HTMLSelectElement).value).toBe("pr1"));
    pick("Nome", "Policlínica Sul 2");
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0]).toHaveLength(6);
    await screen.findByText("Policlínica Sul");
    await editRow("Policlínica Sul");
    pick(RESPONSIBLE, "");
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(2));
    expect(m(api.updateUnit).mock.calls[1][8]).toEqual({ ostomy_responsible_professional_id: null });
  });

  it("sem CNES: a frase e nenhuma marca", async () => {
    renderUnits();
    await editRow("Policlínica Norte");
    expect(screen.getByText(NEEDS_CNES)).not.toBeNull();
    expect(screen.queryByLabelText(MARK)).toBeNull();
  });

  it("UBS: nenhum campo; a unidade com a marca que vira UBS manda ostomy_service false", async () => {
    m(api.listAllUnits).mockResolvedValue([ UBS, { ...POLY, ostomy_service: true, ostomy_responsible: { id: "pr1", name: "Ana Souza" } } ]);
    m(api.updateUnit).mockResolvedValue(UBS);
    renderUnits();
    await editRow("UBS Centro");
    expect(screen.queryByLabelText(MARK)).toBeNull();
    expect(screen.queryByText(NEEDS_CNES)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await editRow("Policlínica Sul");
    pick("Tipo", "ubs");
    expect(screen.queryByLabelText(MARK)).toBeNull();
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0][8]).toEqual({ ostomy_service: false });
  });

  it("unidade nova: a marca liga, o select fica desabilitado com a frase e o corpo não leva o responsável", async () => {
    m(api.createUnit).mockResolvedValue(POLY);
    renderUnits();
    fireEvent.click(await screen.findByRole("button", { name: "Nova unidade" }));
    pick("Nome", "Policlínica Leste");
    pick("Tipo", "hospital");
    pick("CNES (opcional)", "1111111");
    fireEvent.click(screen.getByLabelText(MARK));
    expect((screen.getByLabelText(RESPONSIBLE) as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText(SAVE_FIRST)).not.toBeNull();
    save();
    await waitFor(() => expect(api.createUnit).toHaveBeenCalledWith("Policlínica Leste", "hospital", EMPTY_ADDRESS, "1111111", { ostomy_service: true }));
  });

  it("unidade nova sem tocar na marca: o corpo é o de hoje", async () => {
    m(api.createUnit).mockResolvedValue(POLY);
    renderUnits();
    fireEvent.click(await screen.findByRole("button", { name: "Nova unidade" }));
    pick("Nome", "UBS Nova");
    save();
    await waitFor(() => expect(api.createUnit).toHaveBeenCalledWith("UBS Nova", "ubs", EMPTY_ADDRESS));
  });

  it.each([
    [ "ostomy_responsible_not_linked" ], [ "ostomy_service_requires_cnes" ], [ "ostomy_service_not_allowed_in_ubs" ]
  ])("422 %s vira a frase", async (code) => {
    m(api.updateUnit).mockRejectedValue(new ApiError(422, { error: code }, "x"));
    renderUnits();
    await editRow("Policlínica Sul");
    save();
    expect((await screen.findByRole("alert")).textContent).toBe(SUPPLIES_ERRORS[code]);
  });
  it("marca ligada e CNES apagado: a caixa segue visível com a frase; desmarcar manda ostomy_service false", async () => {
    m(api.listAllUnits).mockResolvedValue([ { ...POLY, ostomy_service: true, ostomy_responsible: null } ]);
    m(api.updateUnit).mockResolvedValue(POLY);
    renderUnits();
    await editRow("Policlínica Sul");
    pick("CNES (opcional)", "");
    const box = screen.getByLabelText(MARK) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(false);
    expect(screen.getByText(NEEDS_CNES)).not.toBeNull();
    fireEvent.click(box);
    expect(screen.queryByLabelText(MARK)).toBeNull();
    expect(screen.getByText(NEEDS_CNES)).not.toBeNull();
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0][8]).toEqual({ ostomy_service: false });
    expect(m(api.updateUnit).mock.calls[0][7]).toBeNull();
  });

  it("unidade nova: apagar o CNES com a marca ligada mantém a caixa; desmarcar não leva a marca no corpo", async () => {
    m(api.createUnit).mockResolvedValue(POLY);
    renderUnits();
    fireEvent.click(await screen.findByRole("button", { name: "Nova unidade" }));
    pick("Nome", "Hospital Novo");
    pick("Tipo", "hospital");
    pick("CNES (opcional)", "1111111");
    fireEvent.click(screen.getByLabelText(MARK));
    pick("CNES (opcional)", "");
    const box = screen.getByLabelText(MARK) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.getByText(NEEDS_CNES)).not.toBeNull();
    fireEvent.click(box);
    save();
    await waitFor(() => expect(api.createUnit).toHaveBeenCalledWith("Hospital Novo", "hospital", EMPTY_ADDRESS));
  });

  it("responsável com vínculo encerrado aparece pelo nome e não é reenviado ao salvar outro campo", async () => {
    m(api.listAllUnits).mockResolvedValue([ { ...POLY, ostomy_service: true, ostomy_responsible: { id: "pr2", name: "Bia Lima" } } ]);
    m(api.updateUnit).mockResolvedValue(POLY);
    renderUnits();
    await editRow("Policlínica Sul");
    const select = await screen.findByLabelText(RESPONSIBLE) as HTMLSelectElement;
    await waitFor(() => expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("Bia Lima"));
    expect(select.value).toBe("pr2");
    pick("Nome", "Policlínica Sul 3");
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0]).toHaveLength(6);
  });

  it("422 ostomy_service_requires_cnes pelo fluxo: liga a marca na edição, salva e mostra a frase", async () => {
    m(api.updateUnit).mockRejectedValue(new ApiError(422, { error: "ostomy_service_requires_cnes" }, "x"));
    renderUnits();
    await editRow("Policlínica Sul");
    fireEvent.click(screen.getByLabelText(MARK));
    save();
    await waitFor(() => expect(api.updateUnit).toHaveBeenCalledTimes(1));
    expect(m(api.updateUnit).mock.calls[0][8]).toEqual({ ostomy_service: true });
    expect((await screen.findByRole("alert")).textContent).toBe(NEEDS_CNES);
  });

  it("422 ostomy_responsible_not_linked pelo fluxo: escolhe o responsável, salva e mostra a frase", async () => {
    m(api.listAllUnits).mockResolvedValue([ { ...POLY, ostomy_service: true, ostomy_responsible: null } ]);
    m(api.updateUnit).mockRejectedValue(new ApiError(422, { error: "ostomy_responsible_not_linked" }, "x"));
    renderUnits();
    await editRow("Policlínica Sul");
    await waitFor(() => expect(within(screen.getByLabelText(RESPONSIBLE)).getAllByRole("option").length).toBeGreaterThan(1));
    pick(RESPONSIBLE, "pr4");
    save();
    await waitFor(() => expect(m(api.updateUnit).mock.calls[0][8]).toEqual({ ostomy_responsible_professional_id: "pr4" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SUPPLIES_ERRORS.ostomy_responsible_not_linked);
  });
});
