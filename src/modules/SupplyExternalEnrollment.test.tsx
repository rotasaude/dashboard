// Módulo 27 insumos, Task 9: "Inscrição com laudo externo" — a pessoa (só o paciente que já existe), o programa, o perfil, a validade de 1 a 3
// meses e o laudo (CRM ou COREN). O corpo é o do api (POST /pharmacy/supply_enrollments): nada dele na URL, no storage nem no cache de mutações.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listMyPharmacyLocations: vi.fn(), lookupPharmacyPerson: vi.fn(), findPharmacyDuplicates: vi.fn(), listActiveUnits: vi.fn(),
  createExternalSupplyEnrollment: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { SupplyExternalEnrollment } from "./SupplyExternalEnrollment";
import { renderWithProviders } from "../test/campaignFixtures";
import { UBS_FARM } from "../test/pharmacyFixtures";
import { TODAY27S, enrollmentSummary, supplyUser } from "../test/suppliesFixtures";
import { PHARMACY_NO_ROLE } from "../lib/pharmacy";
import { SUPPLIES_ERRORS, SUPPLY_PROGRAMS_DISABLED } from "../lib/suppliesErrors";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const NEW_PATIENT_FIRST = "cadastre o paciente pela busca de CPF antes de inscrever";
const UNIT = { id: "u1", name: "UBS Centro", kind: "ubs" };
const refusal = (status: number, error: string, path: string) => new ApiError(status, { error, path, problems: [ { path, error } ] }, String(status));
const alerts = () => screen.queryAllByRole("alert").map((n) => n.textContent ?? "");
function fieldMessage(label: string): string {
  const id = screen.getByLabelText(label).getAttribute("aria-describedby");
  return id ? id.split(" ").map((i) => document.getElementById(i)?.textContent ?? "").join(" ") : "";
}
const mutationState = (client: { getMutationCache(): { getAll(): { state: unknown }[] } }) =>
  JSON.stringify(client.getMutationCache().getAll().map((m) => m.state));
function deferred<V>() {
  let resolve!: (v: V) => void;
  const promise = new Promise<V>((r) => { resolve = r; });
  return { promise, resolve };
}

function setup(o: { roles?: string[]; features?: string[] } = {}) {
  const roles = o.roles ?? [ "pharmacist" ];
  mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser(roles, o.features));
  mocked(api.listMyPharmacyLocations).mockResolvedValue([ UBS_FARM ]);
  return renderWithProviders(<SupplyExternalEnrollment today={TODAY27S} />);
}
async function choosePatient() {
  await screen.findByLabelText("CPF"); text("CPF", "123.456.789-09");
  fireEvent.click(screen.getByRole("button", { name: "Buscar pelo CPF" }));
  fireEvent.click(await screen.findByRole("button", { name: "Usar Joana Lima" }));
}
async function openForm() {
  await choosePatient();
  return screen.findByRole("form", { name: "Inscrição com laudo externo" });
}
// Estomia com colostomia e o laudo de COREN, tudo válido.
async function fillOstomy() {
  fireEvent.click(await screen.findByRole("tab", { name: "Estomia" }));
  text("CID-10", "z93.3");
  text("Tipo de estoma", "colostomy");
  await screen.findByRole("option", { name: "UBS Centro" });
  text("Unidade de retirada preferida", "u1");
  text("Profissional", "  Carla   Souza ");
  text("Conselho", "COREN"); text("UF do conselho", "PR"); text("Número no conselho", "123456"); text("Data do laudo", "2026-11-20");
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Registrar inscrição" }));

describe("SupplyExternalEnrollment", () => {
  beforeEach(() => {
    for (const fn of [ api.fetchCurrentSession, api.listMyPharmacyLocations, api.lookupPharmacyPerson, api.findPharmacyDuplicates, api.listActiveUnits,
      api.createExternalSupplyEnrollment ]) mocked(fn).mockReset();
    window.localStorage.clear(); window.sessionStorage.clear();
    mocked(api.lookupPharmacyPerson).mockResolvedValue({ patient_id: "pa1", citizen_id: null, display_name: "Joana Lima", registration_id: null, has_cpf: true, cns_masked: null });
    mocked(api.listActiveUnits).mockResolvedValue([ UNIT ] as never);
    mocked(api.createExternalSupplyEnrollment).mockResolvedValue(enrollmentSummary({ program: "ostomy", valid_until: "2027-02-26" }));
  });

  it("só o farmacêutico: o auxiliar vê a frase do papel; o interruptor desligado, a do módulo", async () => {
    setup({ roles: [ "pharmacy_assistant" ] });
    expect(await screen.findByRole("heading", { name: "Inscrição com laudo externo" })).not.toBeNull();
    expect(screen.getByText("laudo de fora da rede, válido por até 3 meses")).not.toBeNull();
    expect(await screen.findByText(PHARMACY_NO_ROLE)).not.toBeNull();
    expect(screen.queryByLabelText("CPF")).toBeNull();
    cleanup();
    setup({ features: [ "pharmacy", "pharmacy_supplies" ] });
    expect(await screen.findByText(SUPPLY_PROGRAMS_DISABLED)).not.toBeNull();
  });

  it("estomia com colostomia e laudo de COREN: o corpo do api, nada na URL, no storage nem no cache de mutações", async () => {
    const { client } = setup();
    const href = window.location.href;
    await openForm();
    await fillOstomy();
    submit();
    expect(await screen.findByText("Inscrição registrada. A cota vale até 26/02/2027; a renovação é na consulta.")).not.toBeNull();
    expect(mocked(api.createExternalSupplyEnrollment)).toHaveBeenCalledTimes(1);
    expect(mocked(api.createExternalSupplyEnrollment)).toHaveBeenCalledWith({
      location_id: UBS_FARM.id, patient_id: "pa1", program: "ostomy", cid10: "Z933", profile: { stoma_type: "colostomy" }, preferred_unit_id: "u1",
      valid_until: "2027-02-26",
      external_report: { professional_name: "Carla Souza", council: "COREN", council_state: "PR", council_number: "123456", issued_on: "2026-11-20" }
    });
    expect(window.location.href).toBe(href);
    expect(window.location.href).not.toMatch(/Carla|123456|Z933|COREN/);
    expect(JSON.stringify({ ...window.localStorage })).not.toMatch(/Carla|123456|Z933/);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toMatch(/Carla|123456|Z933/);
    expect(mutationState(client)).not.toMatch(/Carla|123456|Z933|COREN/);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    // Volta à busca da pessoa para a próxima inscrição.
    expect(screen.queryByRole("form", { name: "Inscrição com laudo externo" })).toBeNull();
    expect(screen.getByLabelText("CPF")).not.toBeNull();
  });

  it("diabetes: o perfil vai no corpo; a validade de 3 meses é o padrão", async () => {
    setup();
    await openForm();
    text("CID-10", "e11.9");
    text("Tipo de insulina", "nph"); text("Aplicações por dia", "2"); text("Medições por dia", "3");
    await screen.findByRole("option", { name: "UBS Centro" });
    text("Unidade de retirada preferida", "u1");
    text("Profissional", "Dr. Paulo Reis"); text("Conselho", "CRM"); text("UF do conselho", "SP"); text("Número no conselho", "98765"); text("Data do laudo", "2026-11-26");
    text("Validade", "1");
    submit();
    await waitFor(() => expect(mocked(api.createExternalSupplyEnrollment)).toHaveBeenCalledTimes(1));
    expect(mocked(api.createExternalSupplyEnrollment).mock.calls[0][0]).toMatchObject({
      program: "diabetes", cid10: "E119", profile: { insulin_type: "nph", applications_per_day: 2, measurements_per_day: 3 }, valid_until: "2026-12-26"
    });
  });

  it("a validade só oferece de 1 a 3 meses (padrão 3) e o conselho só CRM e COREN", async () => {
    setup();
    await openForm();
    const months = Array.from((screen.getByLabelText("Validade") as HTMLSelectElement).options).map((o) => o.value);
    expect(months).toEqual([ "1", "2", "3" ]);
    expect((screen.getByLabelText("Validade") as HTMLSelectElement).value).toBe("3");
    const councils = Array.from((screen.getByLabelText("Conselho") as HTMLSelectElement).options).map((o) => o.value).filter((v) => v !== "");
    expect(councils).toEqual([ "CRM", "COREN" ]);
  });

  it("laudo com data futura é recusado antes de enviar, com a frase presa ao campo", async () => {
    setup();
    await openForm();
    await fillOstomy();
    text("Data do laudo", "2026-11-27");
    submit();
    expect(alerts().join(" ")).toContain("a data do laudo não pode ser depois de hoje");
    expect(fieldMessage("Data do laudo")).toContain("a data do laudo não pode ser depois de hoje");
    expect(mocked(api.createExternalSupplyEnrollment)).not.toHaveBeenCalled();
  });

  it("campos faltando: lista as frases e nada sai", async () => {
    setup();
    await openForm();
    submit();
    const found = alerts().join(" | ");
    expect(found).toContain("informe o CID-10");
    expect(found).toContain("escolha a unidade de retirada preferida");
    expect(found).toContain("o nome do profissional tem de 3 a 120 caracteres");
    expect(found).toContain("escolha o conselho (CRM ou COREN)");
    expect(found).toContain("escolha a UF do conselho");
    expect(found).toContain("o número no conselho tem só dígitos (até 10)");
    expect(found).toContain("informe a data do laudo");
    expect(mocked(api.createExternalSupplyEnrollment)).not.toHaveBeenCalled();
  });

  it("pessoa nova ou cidadão sem paciente não chega ao formulário", async () => {
    mocked(api.lookupPharmacyPerson).mockResolvedValue({ patient_id: null, citizen_id: "c1", display_name: "Joana Lima", registration_id: null, has_cpf: true, cns_masked: null });
    setup();
    await choosePatient();
    expect(await screen.findByText(NEW_PATIENT_FIRST)).not.toBeNull();
    expect(screen.queryByRole("form", { name: "Inscrição com laudo externo" })).toBeNull();
    expect(mocked(api.createExternalSupplyEnrollment)).not.toHaveBeenCalled();
  });

  it("409 enrollment_exists mostra a frase, sem reenvio", async () => {
    mocked(api.createExternalSupplyEnrollment).mockRejectedValue(refusal(409, "enrollment_exists", "program"));
    setup();
    await openForm();
    await fillOstomy();
    submit();
    expect(await screen.findByText(SUPPLIES_ERRORS.enrollment_exists)).not.toBeNull();
    expect(mocked(api.createExternalSupplyEnrollment)).toHaveBeenCalledTimes(1);
    // O formulário fica, com o que a pessoa digitou.
    expect((screen.getByLabelText("Número no conselho") as HTMLInputElement).value).toBe("123456");
  });

  it("recusas do api no campo pelo path: invalid_validity, cid_not_in_program, invalid_cid10 e external_report.<campo>", async () => {
    mocked(api.createExternalSupplyEnrollment).mockRejectedValue(new ApiError(422, { error: "invalid_cid10", path: "cid10", problems: [
      { path: "cid10", error: "invalid_cid10" }, { path: "valid_until", error: "invalid_validity" }, { path: "external_report.council_number", error: "invalid_request" },
      { path: "external_report.issued_on", error: "invalid_request" }
    ] }, "422"));
    setup();
    await openForm();
    await fillOstomy();
    submit();
    expect(await screen.findByText(SUPPLIES_ERRORS.invalid_cid10)).not.toBeNull();
    expect(fieldMessage("Validade")).toContain(SUPPLIES_ERRORS.invalid_validity);
    expect(fieldMessage("Número no conselho")).toContain("o número no conselho tem só dígitos (até 10)");
    expect(fieldMessage("Data do laudo")).toContain("informe a data do laudo, até hoje");
    cleanup();
    mocked(api.createExternalSupplyEnrollment).mockRejectedValue(refusal(422, "cid_not_in_program", "cid10"));
    setup();
    await openForm();
    await fillOstomy();
    submit();
    expect(await screen.findByText(SUPPLIES_ERRORS.cid_not_in_program)).not.toBeNull();
  });

  it("duplo clique: um envio só; o botão trava até a resposta", async () => {
    const d = deferred<ReturnType<typeof enrollmentSummary>>();
    mocked(api.createExternalSupplyEnrollment).mockReturnValue(d.promise);
    setup();
    await openForm();
    await fillOstomy();
    submit(); submit();
    expect(mocked(api.createExternalSupplyEnrollment)).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "Registrar inscrição" }) as HTMLButtonElement).disabled).toBe(true);
    d.resolve(enrollmentSummary({ valid_until: "2027-02-26" }));
    expect(await screen.findByText(/Inscrição registrada\./)).not.toBeNull();
  });

  it("trocar de paciente volta à busca", async () => {
    setup();
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Trocar paciente" }));
    expect(await screen.findByLabelText("CPF")).not.toBeNull();
    expect(screen.queryByRole("form", { name: "Inscrição com laudo externo" })).toBeNull();
  });
});
