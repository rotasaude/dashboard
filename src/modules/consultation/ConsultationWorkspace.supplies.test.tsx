// src/modules/consultation/ConsultationWorkspace.supplies.test.tsx
// Módulo 27 insumos (Task 6): o cartão "Programas de insumos" no Resumo do painel do paciente. Leitura nominal pelo prontuário
// (/attendance): sem CID nem perfil; 403 e sem inscrição, o cartão some; depois de finalizar, nenhuma releitura (A3).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Consultation } from "../../lib/api";

vi.mock("../../lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../lib/api")>();
  return { ...real, fetchCurrentSession: vi.fn(), getAttendanceRecord: vi.fn(), getConsultationOptions: vi.fn(),
    startConsultation: vi.fn(), getConsultation: vi.fn(), listPatientSupplyEnrollments: vi.fn() };
});
vi.mock("./ConsultationEditor", () => ({
  ConsultationEditor: (p: { consultation: Consultation; onFinalized(c: Consultation): void }) => (
    <button type="button" onClick={() => p.onFinalized({ ...p.consultation, status: "finalized" })}>finalizar (dublê)</button>
  )
}));
vi.mock("./ConsultationView", () => ({
  ConsultationView: (p: { consultation: Consultation }) => <span>{`consulta finalizada ${p.consultation.id}`}</span>,
  ConsultationLoader: (p: { id: string }) => <span>{`consulta anterior ${p.id}`}</span>
}));

import * as api from "../../lib/api";
import { ApiError } from "../../lib/api";
import { ConsultationWorkspace } from "./ConsultationWorkspace";
import { renderWithProviders } from "../../test/campaignFixtures";
import { consultation, options, record } from "../../test/consultationFixtures";
import { SUPPLY_FEATURES, enrollmentSummary, supplyUser } from "../../test/suppliesFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const unit = { id: "u1", name: "UBS Centro", kind: "ubs" };
const doctor = (features = SUPPLY_FEATURES) => supplyUser([ "health_professional" ], features);

function renderIt() {
  renderWithProviders(<ConsultationWorkspace attendanceId="a1" unit={unit} units={[ unit ]} onClose={vi.fn()} onFinalized={vi.fn()} />);
}

describe("ConsultationWorkspace — inscrições em programas de insumos (módulo 27)", () => {
  beforeEach(() => {
    for (const fn of [ api.fetchCurrentSession, api.getAttendanceRecord, api.getConsultationOptions, api.startConsultation, api.getConsultation,
      api.listPatientSupplyEnrollments ]) mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(doctor());
    mocked(api.getAttendanceRecord).mockResolvedValue(record());
    mocked(api.getConsultationOptions).mockResolvedValue(options());
    mocked(api.startConsultation).mockResolvedValue(consultation());
    mocked(api.listPatientSupplyEnrollments).mockResolvedValue([ enrollmentSummary() ]);
  });

  it("A14: o cartão ignora chaves extras da lista (CID e perfil), mesmo se o api as mandasse", async () => {
    mocked(api.listPatientSupplyEnrollments).mockResolvedValue([ { ...enrollmentSummary(), cid10: "E119", profile: { insulin_type: "nph" } } ]);
    renderIt();
    const card = await screen.findByRole("region", { name: "Programas de insumos" });
    expect(card.textContent).toContain("Diabetes");
    expect(card.textContent).not.toContain("E119");
    expect(card.textContent).not.toMatch(/NPH|nph/);
  });

  it("o cartão mostra o programa, a situação, a validade, a unidade e a cota; nunca o CID", async () => {
    renderIt();
    const card = await screen.findByRole("region", { name: "Programas de insumos" });
    expect(card.textContent).toContain("Diabetes");
    expect(card.textContent).toContain("ativa");
    expect(card.textContent).toContain("válida até 28/02/2027");
    expect(card.textContent).toContain("UBS Centro");
    expect(card.textContent).toContain("90 · tira de glicemia a cada 30 dias");
    expect(card.textContent).not.toMatch(/E119|CID/);
    expect(api.listPatientSupplyEnrollments).toHaveBeenCalledWith("pa1");
  });

  it("N2: a inscrição inativa aparece; a encerrada, não", async () => {
    mocked(api.listPatientSupplyEnrollments).mockResolvedValue([
      enrollmentSummary({ id: "se1", program: "diabetes", status: "inactive" }),
      enrollmentSummary({ id: "se2", program: "ostomy", status: "closed" })
    ]);
    renderIt();
    const card = await screen.findByRole("region", { name: "Programas de insumos" });
    expect(card.textContent).toContain("inativa");
    expect(card.textContent).not.toContain("Estomia");
    expect(card.textContent).not.toContain("encerrada");
  });

  it("só inscrições encerradas, ou nenhuma: o cartão não aparece", async () => {
    mocked(api.listPatientSupplyEnrollments).mockResolvedValue([ enrollmentSummary({ status: "closed" }) ]);
    renderIt();
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalled());
    expect(await screen.findByText("Joana Lima")).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull();
  });

  it("sem supply_programs na sessão, não lê nem aparece", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(doctor([ "pharmacy", "pharmacy_supplies", "clinical_record" ]));
    renderIt();
    expect(await screen.findByText("Joana Lima")).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull();
    expect(api.listPatientSupplyEnrollments).not.toHaveBeenCalled();
  });

  it("403 → sem cartão, sem frase, e o resto do painel segue", async () => {
    mocked(api.listPatientSupplyEnrollments).mockRejectedValue(new ApiError(403, { error: "out_of_context" }, "403"));
    renderIt();
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalled());
    expect(await screen.findByText("Joana Lima")).not.toBeNull();
    expect(screen.getByText("Problemas ativos")).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("429 diz a frase de leitura", async () => {
    mocked(api.listPatientSupplyEnrollments).mockRejectedValue(new ApiError(429, { error: "too_many_requests" }, "429"));
    renderIt();
    expect((await screen.findByRole("alert")).textContent).toContain("muitas consultas seguidas");
  });

  it("A3: depois de finalizar o cartão sai da tela e a lista não é lida de novo", async () => {
    renderIt();
    expect(await screen.findByRole("region", { name: "Programas de insumos" })).not.toBeNull();
    expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Iniciar consulta" }));
    fireEvent.click(await screen.findByRole("button", { name: "finalizar (dublê)" }));
    await screen.findByText(/^consulta finalizada cs1/);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull());
    expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(1);
  });
});
