// src/modules/consultation/ConsultationEditor.supplies.test.tsx
// Módulo 27 insumos, Task 5: a seção "Programas de insumos" no rascunho da consulta (contrato §3; Q7, Q22; pré-voo B2, A1–A3, N2, N7, N13).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("../../lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../lib/api")>();
  return { ...real, fetchCurrentSession: vi.fn(), saveConsultationDraft: vi.fn(), finalizeConsultation: vi.fn(), searchTerminology: vi.fn(),
    searchSigtap: vi.fn(), listPatientSupplyEnrollments: vi.fn(), getSupplyEnrollment: vi.fn(), getAttendanceRecord: vi.fn(),
    getConsultationOptions: vi.fn(), startConsultation: vi.fn(), getConsultation: vi.fn(), getConsultationProblems: vi.fn() };
});

import * as api from "../../lib/api";
import { ApiError, type Consultation, type ConsultationDraftInput, type SupplyProgramView } from "../../lib/api";
import { ConsultationEditor } from "./ConsultationEditor";
import { ConsultationWorkspace } from "./ConsultationWorkspace";
import { consultation, finalized, options, problem, record } from "../../test/consultationFixtures";
import { renderWithProviders, sessionWith } from "../../test/campaignFixtures";
import { NOW27S, SUPPLY_FEATURES, enrollmentDetail, enrollmentSummary, supplyUser } from "../../test/suppliesFixtures";
import { supplyProgramsSectionOn } from "../../lib/supplyPrograms";
import { SUPPLIES_ERRORS } from "../../lib/suppliesErrors";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const unit = { id: "u1", name: "UBS Centro", kind: "ubs" };
const units = [ unit, { id: "u2", name: "UBS Bairro Alto", kind: "ubs" } ];
const doctor = supplyUser([ "health_professional" ]);

const OFF_TEXT = "os programas de insumos foram desligados: remova o bloco para salvar o rascunho";
const REFUSED_LINE_TEXT = "o rascunho não salva enquanto esta linha for recusada: corrija ou remova a linha";
const BEFORE_SAVE = "a cota aparece quando o rascunho salvar";
const NO_RULE = "sem regra de cota da cidade para este perfil: a entrega fica bloqueada até a cidade preencher as regras ou você fixar a cota";
const STRIP_QUOTA = { rule_id: "r1", group: "glucose_strip", quantity: 120, period_days: 30 };

type Over = { consultation?: Consultation; section?: boolean; urgency?: boolean };
function renderEditor(over: Over = {}) {
  const onFinalized = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  render(<ConsultationEditor consultation={over.consultation ?? consultation()} record={record()} options={options()} unit={unit} units={units}
    supplyPrograms={over.section === false ? undefined : { patientId: "pa1" }} urgency={over.urgency}
    autosaveDelayMs={0} searchDelayMs={0} onFinalized={onFinalized} onLocked={vi.fn()} />, { wrapper });
  return { onFinalized };
}

const bodies = (): ConsultationDraftInput[] => mocked(api.saveConsultationDraft).mock.calls.map((c) => c[1] as ConsultationDraftInput);
const lastBody = (): ConsultationDraftInput => bodies()[bodies().length - 1];
const section = () => screen.getByRole("region", { name: "Programas de insumos" });
const group = (name: "Diabetes" | "Estomia") => within(section()).getByRole("group", { name });
const change = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const text = (label: string, value: string) => change(screen.getByLabelText(label), value);

async function enroll(name: "Diabetes" | "Estomia") {
  fireEvent.click(await within(section()).findByRole("button", { name: `Inscrever em ${name}` }));
}
function fillDiabetes(o: { applications?: string; measurements?: string } = {}) {
  const g = group("Diabetes");
  change(within(g).getByLabelText("CID-10"), "E11.9");
  change(within(g).getByLabelText("Tipo de insulina"), "nph");
  change(within(g).getByLabelText("Aplicações por dia"), o.applications ?? "2");
  change(within(g).getByLabelText("Medições por dia"), o.measurements ?? "4");
  change(within(g).getByLabelText("Unidade de retirada preferida"), "u1");
}
function fillOstomy() {
  const g = group("Estomia");
  change(within(g).getByLabelText("CID-10"), "Z93.3");
  change(within(g).getByLabelText("Tipo de estoma"), "colostomy");
  change(within(g).getByLabelText("Unidade de retirada preferida"), "u2");
}
function fillMinimum() {
  fireEvent.click(screen.getByRole("button", { name: "Avaliar T90" }));
  fireEvent.click(screen.getByLabelText("Retorno para consulta agendada"));
  text("Plano (P)", "Ajuste de dose; retorno em 30 dias.");
}

// O que o api devolve no PATCH: as linhas enviadas, cada uma com a cota calculada.
function echo(quotas: (program: string) => SupplyProgramView["quotas"]) {
  return async (_id: string, input: ConsultationDraftInput) => consultation({
    supply_programs: input.supply_programs?.map((l) => (l.action === "close" ? l : { ...l, quotas: quotas(l.program) }))
  });
}

const OPEN_OSTOMY = {
  action: "open", program: "ostomy", cid10: "Z933", profile: { stoma_type: "colostomy" }, valid_until: "2027-05-26", preferred_unit_id: "u2"
};
const OPEN_DIABETES = {
  action: "open", program: "diabetes", cid10: "E119", profile: { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 4 },
  valid_until: "2027-11-26", preferred_unit_id: "u1"
};

beforeEach(() => {
  for (const fn of [ api.saveConsultationDraft, api.finalizeConsultation, api.listPatientSupplyEnrollments, api.getSupplyEnrollment ]) mocked(fn).mockReset();
  vi.useFakeTimers({ toFake: [ "Date" ] });
  vi.setSystemTime(new Date(NOW27S));
  mocked(api.fetchCurrentSession).mockResolvedValue(doctor);
  mocked(api.saveConsultationDraft).mockImplementation(echo(() => [ STRIP_QUOTA ]));
  mocked(api.finalizeConsultation).mockResolvedValue(finalized());
  mocked(api.listPatientSupplyEnrollments).mockResolvedValue([]);
  mocked(api.getSupplyEnrollment).mockResolvedValue(enrollmentDetail());
});

describe("ConsultationEditor — Programas de insumos (módulo 27)", () => {
  it("seção só para médico e enfermeiro, só na consulta comum", async () => {
    expect(supplyProgramsSectionOn(doctor, consultation({ cbo_code: "225142" }), false)).toBe(true);
    expect(supplyProgramsSectionOn(doctor, consultation({ cbo_code: "223505" }), false)).toBe(true);
    expect(supplyProgramsSectionOn(doctor, consultation({ cbo_code: "223208" }), false)).toBe(false);
    expect(supplyProgramsSectionOn(doctor, consultation({ cbo_code: "225142", kind: "dental" }), false)).toBe(false);
    expect(supplyProgramsSectionOn(doctor, consultation({ cbo_code: "225142", kind: "urgency" }), true)).toBe(false);
    expect(supplyProgramsSectionOn(doctor, consultation({ cbo_code: "225142" }), true)).toBe(false);
    expect(supplyProgramsSectionOn(supplyUser([ "health_professional" ], [ "pharmacy", "pharmacy_supplies", "clinical_record" ]), consultation(), false)).toBe(false);

    // Na Workspace: o médico na consulta comum vê a seção; na urgência, não.
    vi.useRealTimers();
    mocked(api.fetchCurrentSession).mockResolvedValue(sessionWith([ "health_professional" ], { id: "us1", features: SUPPLY_FEATURES }));
    mocked(api.getAttendanceRecord).mockResolvedValue(record());
    mocked(api.getConsultationOptions).mockResolvedValue(options({ kinds: [ "general", "urgency" ] }));
    mocked(api.getConsultationProblems).mockResolvedValue([ problem() ]);
    mocked(api.startConsultation).mockResolvedValue(consultation());
    renderWithProviders(<ConsultationWorkspace attendanceId="a1" unit={unit} units={units} autosaveDelayMs={0} searchDelayMs={0}
      onClose={vi.fn()} onFinalized={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Iniciar consulta" }));
    expect(await screen.findByRole("region", { name: "Programas de insumos" })).not.toBeNull();
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalledWith("pa1"));
    cleanup();
    mocked(api.startConsultation).mockResolvedValue(consultation({ kind: "urgency" }));
    renderWithProviders(<ConsultationWorkspace attendanceId="a1" unit={unit} units={units} autosaveDelayMs={0} searchDelayMs={0} urgency
      onClose={vi.fn()} onFinalized={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Iniciar atendimento de urgência" }));
    expect(await screen.findByRole("region", { name: "Consulta" })).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull();
  });

  it("inscrever: PATCH com o bloco, cota do api à vista", async () => {
    renderEditor();
    expect(within(section()).getByRole("heading", { name: "Programas de insumos" })).not.toBeNull();
    await enroll("Diabetes");
    expect(within(group("Diabetes")).getByText("E10 a E14 ou O24")).not.toBeNull();
    expect(within(group("Diabetes")).getByText(BEFORE_SAVE)).not.toBeNull();
    // A linha ainda incompleta não muda o corpo do rascunho aberto: nenhum PATCH.
    expect(api.saveConsultationDraft).not.toHaveBeenCalled();
    fillDiabetes();
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ OPEN_DIABETES ]));
    // Um corpo só: abrir o rascunho e a linha incompleta não salvaram nada.
    expect(bodies()).toHaveLength(1);
    expect(await within(group("Diabetes")).findByText("120 · tira de glicemia a cada 30 dias")).not.toBeNull();
    // Uma ação por programa: o diabetes já tem a linha, a estomia ainda oferece a inscrição.
    expect(within(group("Diabetes")).queryByRole("button", { name: "Inscrever em Diabetes" })).toBeNull();
    expect(within(group("Estomia")).getByRole("button", { name: "Inscrever em Estomia" })).not.toBeNull();
  });

  it("a cota segue o programa da linha, não a posição (A1); lista vazia diz que não há regra", async () => {
    mocked(api.saveConsultationDraft).mockImplementation(echo(() => []));
    renderEditor();
    await enroll("Diabetes");
    await enroll("Estomia");
    fillOstomy();
    // O diabetes incompleto fica fora do corpo: a única linha enviada (posição 0) é a estomia.
    await waitFor(() => expect(lastBody()?.supply_programs).toMatchObject([ { action: "open", program: "ostomy", profile: { stoma_type: "colostomy" } } ]));
    expect(await within(group("Estomia")).findByText(NO_RULE)).not.toBeNull();
    expect(within(group("Diabetes")).getByText(BEFORE_SAVE)).not.toBeNull();
  });

  it("incompleto fica fora do PATCH e trava a finalização; inscrição aberta ao mesmo tempo relê", async () => {
    mocked(api.finalizeConsultation).mockRejectedValue(new ApiError(409, { error: "enrollment_exists", path: "supply_programs[0].program" }, "409"));
    const { onFinalized } = renderEditor();
    await enroll("Diabetes");
    fillDiabetes({ applications: "11" });
    text("Subjetivo (S)", "Refere sede.");
    // B2: a chave vai sempre, sem a linha incompleta.
    await waitFor(() => expect(lastBody()).toMatchObject({ subjective: "Refere sede.", supply_programs: [] }));
    expect(within(group("Diabetes")).getByText(SUPPLIES_ERRORS.invalid_profile)).not.toBeNull();
    fillMinimum();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar consulta" }));
    const finalize = screen.getByRole("region", { name: "Finalizar consulta" });
    expect(within(finalize).getByRole("list", { name: "o que falta para finalizar" }).textContent)
      .toContain(`Programas de insumos: ${SUPPLIES_ERRORS.invalid_profile}`);
    expect((within(finalize).getByRole("button", { name: "Confirmar finalização" }) as HTMLButtonElement).disabled).toBe(true);

    change(within(group("Diabetes")).getByLabelText("Aplicações por dia"), "2");
    expect(within(finalize).queryByRole("list", { name: "o que falta para finalizar" })).toBeNull();
    expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(1);
    fireEvent.click(within(finalize).getByRole("button", { name: "Confirmar finalização" }));
    expect((await within(finalize).findByRole("alert")).textContent).toBe(SUPPLIES_ERRORS.enrollment_exists);
    expect(lastBody().supply_programs).toEqual([ OPEN_DIABETES ]);
    expect(within(group("Diabetes")).getByText(SUPPLIES_ERRORS.enrollment_exists)).not.toBeNull();
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(2));
    expect(api.finalizeConsultation).toHaveBeenCalledTimes(1);
    expect(onFinalized).not.toHaveBeenCalled();
  });

  it("renovar e encerrar a ativa; reativar a inativa; a encerrada não conta (N2)", async () => {
    mocked(api.listPatientSupplyEnrollments).mockResolvedValue([ enrollmentSummary(), enrollmentSummary({ id: "se2", program: "ostomy", status: "closed" }) ]);
    renderEditor();
    const diabetes = () => group("Diabetes");
    await within(diabetes()).findByRole("button", { name: "Renovar" });
    expect(within(diabetes()).getByRole("button", { name: "Encerrar" })).not.toBeNull();
    fireEvent.click(within(diabetes()).getByRole("button", { name: "Renovar" }));
    await waitFor(() => expect(api.getSupplyEnrollment).toHaveBeenCalledWith("se1"));
    expect((await within(diabetes()).findByLabelText("CID-10") as HTMLInputElement).value).toBe("E119");
    expect(api.getSupplyEnrollment).toHaveBeenCalledTimes(1);
    expect(within(diabetes()).queryByRole("button", { name: "Encerrar" })).toBeNull();
    expect((within(diabetes()).getByLabelText("Tipo de insulina") as HTMLSelectElement).value).toBe("nph");
    expect((within(diabetes()).getByLabelText("Medições por dia") as HTMLInputElement).value).toBe("3");
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ {
      action: "renew", program: "diabetes", enrollment_id: "se1", cid10: "E119", profile: { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 3 },
      valid_until: "2027-11-26", preferred_unit_id: "u1"
    } ]));
    // A encerrada da estomia não conta: a estomia oferece a inscrição nova.
    expect(within(group("Estomia")).getByRole("button", { name: "Inscrever em Estomia" })).not.toBeNull();

    // Desfazer a última linha manda `[]` (B2): o api apaga o bloco gravado.
    fireEvent.click(within(diabetes()).getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(lastBody().supply_programs).toEqual([]));

    fireEvent.click(within(diabetes()).getByRole("button", { name: "Encerrar" }));
    expect(within(diabetes()).getByText("a inscrição será encerrada ao finalizar")).not.toBeNull();
    await waitFor(() => expect(lastBody().supply_programs).toEqual([ { action: "close", program: "diabetes", enrollment_id: "se1" } ]));

    cleanup();
    mocked(api.getSupplyEnrollment).mockReset();
    mocked(api.getSupplyEnrollment).mockResolvedValue(enrollmentDetail({ status: "inactive" }));
    mocked(api.listPatientSupplyEnrollments).mockResolvedValue([ enrollmentSummary({ status: "inactive" }) ]);
    renderEditor();
    fireEvent.click(await within(diabetes()).findByRole("button", { name: "Reativar" }));
    expect(within(diabetes()).queryByRole("button", { name: "Renovar" })).toBeNull();
    await waitFor(() => expect(lastBody()?.supply_programs).toMatchObject([ { action: "renew", enrollment_id: "se1" } ]));
    expect(api.getSupplyEnrollment).toHaveBeenCalledTimes(1);
  });

  it("cota acima da regra exige justificativa", async () => {
    renderEditor();
    await enroll("Diabetes");
    fillDiabetes();
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ OPEN_DIABETES ]));
    const g = group("Diabetes");
    fireEvent.click(within(g).getByLabelText("Fixar cota acima da regra"));
    change(within(g).getByLabelText("tira de glicemia"), "200");
    // Marcada sem justificativa: a linha sai do corpo.
    await waitFor(() => expect(lastBody().supply_programs).toEqual([]));
    expect(within(g).getByText("a justificativa tem de 10 a 500 caracteres")).not.toBeNull();
    change(within(g).getByLabelText("Justificativa"), "  hipoglicemias frequentes à noite  ");
    await waitFor(() => expect(lastBody().supply_programs).toEqual([ {
      ...OPEN_DIABETES, quota_overrides: [ { group: "glucose_strip", quantity: 200 } ], override_reason: "hipoglicemias frequentes à noite"
    } ]));
  });

  it("rascunho salvo volta igual; a validade lida fica até mexer nos meses (N13)", async () => {
    const saved = consultation({ supply_programs: [ { ...OPEN_DIABETES, valid_until: "2027-05-26", quotas: [ STRIP_QUOTA ] } as SupplyProgramView ] });
    renderEditor({ consultation: saved });
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalled());
    const g = group("Diabetes");
    expect((within(g).getByLabelText("CID-10") as HTMLInputElement).value).toBe("E119");
    expect((within(g).getByLabelText("Validade (meses)") as HTMLSelectElement).value).toBe("6");
    expect(within(g).getByText("120 · tira de glicemia a cada 30 dias")).not.toBeNull();
    expect(api.saveConsultationDraft).not.toHaveBeenCalled();

    text("Subjetivo (S)", "Refere sede.");
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ { ...OPEN_DIABETES, valid_until: "2027-05-26" } ]));
    expect(bodies()).toHaveLength(1);
    change(within(g).getByLabelText("Validade (meses)"), "12");
    await waitFor(() => expect(lastBody().supply_programs).toEqual([ OPEN_DIABETES ]));
  });

  it("sem a seção, o corpo é o de hoje", async () => {
    renderEditor({ section: false });
    expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull();
    text("Subjetivo (S)", "Refere sede.");
    await waitFor(() => expect(api.saveConsultationDraft).toHaveBeenCalled());
    expect(Object.keys(lastBody())).not.toContain("supply_programs");
    expect(api.listPatientSupplyEnrollments).not.toHaveBeenCalled();
  });

  it("sem a seção, o bloco já gravado segue no corpo (B2); na urgência a chave não vai", async () => {
    const saved = consultation({ supply_programs: [ { ...OPEN_DIABETES, quotas: [ STRIP_QUOTA ] } as SupplyProgramView ] });
    renderEditor({ consultation: saved, section: false });
    text("Subjetivo (S)", "Refere sede.");
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ OPEN_DIABETES ]));
    expect(bodies()).toHaveLength(1);
    cleanup();
    mocked(api.saveConsultationDraft).mockClear();
    renderEditor({ consultation: { ...saved, kind: "urgency" }, section: false, urgency: true });
    text("Subjetivo (S)", "Refere sede.");
    await waitFor(() => expect(api.saveConsultationDraft).toHaveBeenCalled());
    expect(Object.keys(lastBody())).not.toContain("supply_programs");
  });

  it("a linha que fica incompleta sai do corpo e as outras continuam (B2)", async () => {
    renderEditor();
    await enroll("Diabetes");
    await enroll("Estomia");
    fillDiabetes();
    fillOstomy();
    await waitFor(() => expect(lastBody()?.supply_programs?.map((l) => l.program)).toEqual([ "diabetes", "ostomy" ]));
    change(within(group("Estomia")).getByLabelText("CID-10"), "");
    await waitFor(() => expect(lastBody().supply_programs).toEqual([ OPEN_DIABETES ]));
    expect(within(group("Estomia")).getByText("informe o CID-10")).not.toBeNull();
  });

  it("o 403 do interruptor oferece a remoção, e a remoção manda [] (B2, Q22)", async () => {
    mocked(api.saveConsultationDraft).mockImplementation(async (_id: string, input: ConsultationDraftInput) => {
      if ((input.supply_programs ?? []).length > 0) throw new ApiError(403, { error: "feature_disabled", feature: "supply_programs" }, "403");
      return consultation({ supply_programs: [] });
    });
    renderEditor();
    await enroll("Diabetes");
    fillDiabetes();
    expect(await within(section()).findByText(OFF_TEXT)).not.toBeNull();
    fireEvent.click(within(section()).getByRole("button", { name: "Remover o bloco" }));
    await waitFor(() => expect(lastBody().supply_programs).toEqual([]));
    await waitFor(() => expect(within(section()).queryByText(OFF_TEXT)).toBeNull());
    expect(screen.getByRole("status").textContent).toBe("salvo às 10:00");
  });

  it("o 403 do interruptor na finalização também oferece a remoção", async () => {
    mocked(api.finalizeConsultation).mockRejectedValue(new ApiError(403, { error: "feature_disabled", feature: "supply_programs" }, "403"));
    renderEditor();
    await enroll("Diabetes");
    fillDiabetes();
    fillMinimum();
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ OPEN_DIABETES ]));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar consulta" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    expect(await within(section()).findByText(OFF_TEXT)).not.toBeNull();
    fireEvent.click(within(section()).getByRole("button", { name: "Remover o bloco" }));
    await waitFor(() => expect(lastBody().supply_programs).toEqual([]));
  });

  it("409 no PATCH: a frase na linha, uma releitura e nenhum PATCH em laço (A2)", async () => {
    mocked(api.saveConsultationDraft).mockImplementation(async (_id: string, input: ConsultationDraftInput) => {
      if ((input.supply_programs ?? []).length > 0) throw new ApiError(409, { error: "enrollment_exists", path: "supply_programs[0].program" }, "409");
      return consultation({ supply_programs: [] });
    });
    renderEditor();
    await enroll("Diabetes");
    await enroll("Estomia");
    fillOstomy();
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(2));
    // O caminho `supply_programs[0]` é a estomia: o diabetes incompleto não foi no corpo.
    const ostomy = group("Estomia");
    expect(await within(ostomy).findByText(SUPPLIES_ERRORS.enrollment_exists)).not.toBeNull();
    expect(within(ostomy).getByText(REFUSED_LINE_TEXT)).not.toBeNull();
    expect(within(group("Diabetes")).queryByText(SUPPLIES_ERRORS.enrollment_exists)).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(`não salvo — ${SUPPLIES_ERRORS.enrollment_exists}`);
    expect(api.saveConsultationDraft).toHaveBeenCalledTimes(1);

    // Removida a linha, o rascunho volta a salvar (com o SOAP pendente) e o aviso some.
    text("Subjetivo (S)", "Refere sede.");
    fireEvent.click(within(ostomy).getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(lastBody()).toMatchObject({ subjective: "Refere sede.", supply_programs: [] }));
    await waitFor(() => expect(screen.queryByText(REFUSED_LINE_TEXT)).toBeNull());
    expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(2);
  });

  it("invalid_validity na finalização mostra a frase na linha (N13)", async () => {
    mocked(api.finalizeConsultation).mockRejectedValue(new ApiError(422, { error: "invalid_validity", path: "supply_programs[0].valid_until" }, "422"));
    renderEditor();
    await enroll("Diabetes");
    fillDiabetes();
    fillMinimum();
    await waitFor(() => expect(lastBody()?.supply_programs).toEqual([ OPEN_DIABETES ]));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar consulta" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    expect(await within(group("Diabetes")).findByText(SUPPLIES_ERRORS.invalid_validity)).not.toBeNull();
    expect(within(group("Diabetes")).queryByText(REFUSED_LINE_TEXT)).toBeNull();
    // Nenhuma releitura das inscrições fora do 409 (A3).
    expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(1);
  });
  it("rascunho reaberto e finalizado sem edição: a recusa cai na linha do bloco gravado (Important 1)", async () => {
    const reopened = consultation({
      plan: "Ajuste de dose; retorno em 30 dias.", conducts: [ "9" ],
      evaluated_problems: [ { problem_id: "pp1", terminology: "ciap2", code: "T90", label: "Diabetes não insulino-dependente", action: "evaluate" } ],
      supply_programs: [ { ...OPEN_OSTOMY, quotas: [] }, { ...OPEN_DIABETES, valid_until: "2027-05-26", quotas: [ STRIP_QUOTA ] } ] as SupplyProgramView[]
    });
    mocked(api.finalizeConsultation).mockRejectedValueOnce(new ApiError(409, { error: "enrollment_exists", path: "supply_programs[1].program" }, "409"));
    renderEditor({ consultation: reopened });
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar consulta" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    expect(await within(group("Diabetes")).findByText(SUPPLIES_ERRORS.enrollment_exists)).not.toBeNull();
    expect(within(group("Estomia")).queryByText(SUPPLIES_ERRORS.enrollment_exists)).toBeNull();
    await waitFor(() => expect(api.listPatientSupplyEnrollments).toHaveBeenCalledTimes(2));

    mocked(api.finalizeConsultation).mockRejectedValueOnce(new ApiError(422, { error: "invalid_validity", path: "supply_programs[0].valid_until" }, "422"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    expect(await within(group("Estomia")).findByText(SUPPLIES_ERRORS.invalid_validity)).not.toBeNull();
    expect(within(group("Diabetes")).queryByText(SUPPLIES_ERRORS.invalid_validity)).toBeNull();
    // Nenhuma edição: nenhum PATCH, e a consulta segue rascunho.
    expect(api.saveConsultationDraft).not.toHaveBeenCalled();
    expect(api.finalizeConsultation).toHaveBeenCalledTimes(2);
  });

  it("seção oculta com linha salva fora do prazo: o aviso aparece de saída, a remoção manda [] e a finalização não trava (Important 2)", async () => {
    // Validade de 2 meses a partir de hoje: fora da janela de 3 a 12 meses (a tela a recusaria).
    const stale = consultation({ supply_programs: [ { ...OPEN_DIABETES, valid_until: "2027-01-26", quotas: [ STRIP_QUOTA ] } as SupplyProgramView ] });
    const { onFinalized } = renderEditor({ consultation: stale, section: false });
    const region = screen.getByRole("region", { name: "Programas de insumos" });
    expect(within(region).getByText(OFF_TEXT)).not.toBeNull();
    expect(api.listPatientSupplyEnrollments).not.toHaveBeenCalled();
    fireEvent.click(within(region).getByRole("button", { name: "Remover o bloco" }));
    await waitFor(() => expect(api.saveConsultationDraft).toHaveBeenCalled());
    // O primeiro corpo é a remoção: abrir não salvou nada.
    expect(bodies()).toHaveLength(1);
    expect(lastBody().supply_programs).toEqual([]);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull());
    fillMinimum();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar consulta" }));
    const finalize = screen.getByRole("region", { name: "Finalizar consulta" });
    expect(within(finalize).queryByRole("list", { name: "o que falta para finalizar" })).toBeNull();
    fireEvent.click(within(finalize).getByRole("button", { name: "Confirmar finalização" }));
    await waitFor(() => expect(onFinalized).toHaveBeenCalled());
  });

  it("seção oculta: as linhas ocultas não travam a finalização, e o 403 do interruptor mantém a remoção (Minor 1)", async () => {
    mocked(api.saveConsultationDraft).mockImplementation(async (_id: string, input: ConsultationDraftInput) => {
      if ((input.supply_programs ?? []).length > 0) throw new ApiError(403, { error: "feature_disabled", feature: "supply_programs" }, "403");
      return consultation({ supply_programs: [] });
    });
    const stale = consultation({ supply_programs: [ { ...OPEN_DIABETES, valid_until: "2027-01-26", quotas: [ STRIP_QUOTA ] } as SupplyProgramView ] });
    renderEditor({ consultation: stale, section: false });
    text("Subjetivo (S)", "Refere sede.");
    // A linha oculta vai como gravada (sem o filtro da tela); o api desligado recusa.
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("não salvo — os programas de insumos estão desligados nesta cidade"));
    expect(bodies()).toHaveLength(1);
    expect(lastBody().supply_programs).toEqual([ { ...OPEN_DIABETES, valid_until: "2027-01-26" } ]);
    fillMinimum();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar consulta" }));
    expect(screen.queryByRole("list", { name: "o que falta para finalizar" })).toBeNull();
    const region = screen.getByRole("region", { name: "Programas de insumos" });
    fireEvent.click(within(region).getByRole("button", { name: "Remover o bloco" }));
    await waitFor(() => expect(lastBody().supply_programs).toEqual([]));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("salvo às 10:00"));
    expect(screen.queryByRole("region", { name: "Programas de insumos" })).toBeNull();
  });

  it("M13: a seção some no meio do rascunho (sessão sem o recurso): o aviso e o \"Remover o bloco\" aparecem, e a remoção manda []", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const lines = consultation({ supply_programs: [ { ...OPEN_DIABETES, quotas: [ STRIP_QUOTA ] } as SupplyProgramView ] });
    const el = (sectionOn: boolean) => (
      <ConsultationEditor consultation={lines} record={record()} options={options()} unit={unit} units={units}
        supplyPrograms={sectionOn ? { patientId: "pa1" } : undefined} autosaveDelayMs={0} searchDelayMs={0} onFinalized={vi.fn()} onLocked={vi.fn()} />
    );
    const { rerender } = render(el(true), { wrapper });
    await within(section()).findByRole("group", { name: "Diabetes" });
    expect(screen.queryByText(OFF_TEXT)).toBeNull();
    rerender(el(false));
    const region = await screen.findByRole("region", { name: "Programas de insumos" });
    expect(within(region).getByText(OFF_TEXT)).not.toBeNull();
    fireEvent.click(within(region).getByRole("button", { name: "Remover o bloco" }));
    await waitFor(() => expect(lastBody().supply_programs).toEqual([]));
  });
});
