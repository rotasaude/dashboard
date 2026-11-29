// Módulo 27 insumos, Task 10: "Aparelhos em comodato" — a lista da unidade, o empréstimo, a devolução, a troca e a perda. Corpos como o api
// (B3): todo ato leva o `location_id`; o empréstimo e a troca, o termo. Nada do corpo na URL, no storage nem no cache de mutações.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listMyPharmacyLocations: vi.fn(), lookupPharmacyPerson: vi.fn(), findPharmacyDuplicates: vi.fn(), listDeviceLoans: vi.fn(), listDeviceModels: vi.fn(),
  createDeviceLoan: vi.fn(), returnDeviceLoan: vi.fn(), replaceDeviceLoan: vi.fn(), reportDeviceLoanLost: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { DeviceLoans } from "./DeviceLoans";
import { renderWithProviders } from "../test/campaignFixtures";
import { CENTRAL, UBS_FARM } from "../test/pharmacyFixtures";
import { TODAY27S, deviceLoan, deviceModel, supplyUser } from "../test/suppliesFixtures";
import { PHARMACY_NO_ROLE } from "../lib/pharmacy";
import { SUPPLIES_ERRORS } from "../lib/suppliesErrors";
import { SERIAL_IN_USE_REPLACE } from "./supplies/DeviceLoanForm";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const TERM = "Termo de comodato assinado pelo paciente";
const NEW_MODEL = deviceModel({ id: "m2", name: "Leitor Libre 2", kind: "cgm_reader" });
const refusal = (status: number, error: string, path?: string) =>
  new ApiError(status, { error, ...(path ? { path, problems: [ { path, error } ] } : {}) }, String(status));
const mutationState = (client: { getMutationCache(): { getAll(): { state: unknown }[] } }) =>
  JSON.stringify(client.getMutationCache().getAll().map((m) => m.state));

function setup(o: { roles?: string[]; locations?: typeof UBS_FARM[] } = {}) {
  mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser(o.roles ?? [ "pharmacist" ]));
  mocked(api.listMyPharmacyLocations).mockResolvedValue(o.locations ?? [ UBS_FARM ]);
  return renderWithProviders(<DeviceLoans today={TODAY27S} />);
}
async function choosePatient() {
  await screen.findByLabelText("CPF"); text("CPF", "123.456.789-09");
  fireEvent.click(screen.getByRole("button", { name: "Buscar pelo CPF" }));
  fireEvent.click(await screen.findByRole("button", { name: "Usar Joana Lima" }));
}
async function openLendForm() {
  fireEvent.click(await screen.findByRole("button", { name: "Emprestar aparelho" }));
  await choosePatient();
  await screen.findByRole("option", { name: "Glicosímetro Accu" });
}
const fillLend = (serial = " GL-0099 ") => { text("Modelo", "dm1"); text("Número de série", serial); };
const alerts = () => screen.queryAllByRole("alert").map((n) => n.textContent ?? "");

describe("DeviceLoans", () => {
  beforeEach(() => {
    for (const fn of [ api.fetchCurrentSession, api.listMyPharmacyLocations, api.lookupPharmacyPerson, api.findPharmacyDuplicates, api.listDeviceLoans,
      api.listDeviceModels, api.createDeviceLoan, api.returnDeviceLoan, api.replaceDeviceLoan, api.reportDeviceLoanLost ]) mocked(fn).mockReset();
    window.localStorage.clear(); window.sessionStorage.clear();
    mocked(api.lookupPharmacyPerson).mockResolvedValue({ patient_id: "pa1", citizen_id: null, display_name: "Joana Lima", registration_id: null, has_cpf: true, cns_masked: null });
    mocked(api.listDeviceLoans).mockResolvedValue({ items: [ deviceLoan() ], next_before: null });
    mocked(api.listDeviceModels).mockResolvedValue([ deviceModel({ name: "Glicosímetro Accu" }), NEW_MODEL ]);
    mocked(api.createDeviceLoan).mockResolvedValue(deviceLoan({ id: "dl2" }));
    mocked(api.returnDeviceLoan).mockResolvedValue(deviceLoan({ status: "returned", version: 2 }));
    mocked(api.replaceDeviceLoan).mockResolvedValue(deviceLoan({ id: "dl3" }));
    mocked(api.reportDeviceLoanLost).mockResolvedValue(deviceLoan({ status: "lost", version: 2 }));
  });

  it("título, subtítulo e papel: o auxiliar entra; sem papel de dispensação, a frase do papel", async () => {
    setup({ roles: [ "pharmacy_assistant" ] });
    expect(await screen.findByRole("heading", { name: "Aparelhos em comodato" })).not.toBeNull();
    expect(screen.getByText("glicosímetro e leitor emprestados, por unidade")).not.toBeNull();
    expect(await screen.findByRole("button", { name: "Emprestar aparelho" })).not.toBeNull();
    cleanup();
    setup({ roles: [] });
    expect(await screen.findByText(PHARMACY_NO_ROLE)).not.toBeNull();
  });

  it("o almoxarifado central não oferece o empréstimo: a frase da farmácia da unidade", async () => {
    setup({ locations: [ CENTRAL ] });
    expect(await screen.findByText("o comodato é registrado na farmácia da unidade")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Emprestar aparelho" })).toBeNull();
    expect(api.listDeviceLoans).not.toHaveBeenCalled();
  });

  it("lista da unidade: emprestados por padrão, colunas e filtro 'todos'; só o ativo tem ações", async () => {
    mocked(api.listDeviceLoans).mockResolvedValue({ items: [
      deviceLoan(), deviceLoan({ id: "dl9", status: "returned", serial_number: "GL-0001", closed_health_unit: { id: "u1", name: "UBS Centro" } }) ], next_before: null });
    setup();
    expect(await screen.findByText("GL-0042")).not.toBeNull();
    expect(api.listDeviceLoans).toHaveBeenCalledWith({ healthUnitId: "u1", status: "active", before: null });
    for (const c of [ "modelo", "nº de série", "desde", "situação" ]) expect(screen.getByText(c)).not.toBeNull();
    expect(screen.getAllByRole("button", { name: "Devolver" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Trocar" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Registrar perda" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("tab", { name: "todos" }));
    await waitFor(() => expect(api.listDeviceLoans).toHaveBeenCalledWith({ healthUnitId: "u1", status: null, before: null }));
  });

  it("'Carregar mais' repassa o cursor como veio", async () => {
    mocked(api.listDeviceLoans)
      .mockResolvedValueOnce({ items: [ deviceLoan() ], next_before: "cur1" })
      .mockResolvedValueOnce({ items: [ deviceLoan({ id: "dl8", serial_number: "GL-0008" }) ], next_before: null });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Carregar mais" }));
    expect(await screen.findByText("GL-0008")).not.toBeNull();
    expect(api.listDeviceLoans).toHaveBeenLastCalledWith({ healthUnitId: "u1", status: "active", before: "cur1" });
    expect(screen.queryByRole("button", { name: "Carregar mais" })).toBeNull();
  });

  it("empréstimo sem a marca do termo: nada sai; com ela, o corpo leva term_accepted e o location_id, e a lista é relida", async () => {
    const { client } = setup();
    await openLendForm();
    fillLend();
    fireEvent.click(screen.getByRole("button", { name: "Registrar empréstimo" }));
    expect(await screen.findByText(SUPPLIES_ERRORS.term_required)).not.toBeNull();
    expect(api.createDeviceLoan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(TERM));
    fireEvent.click(screen.getByRole("button", { name: "Registrar empréstimo" }));
    await waitFor(() => expect(api.createDeviceLoan).toHaveBeenCalledTimes(1));
    expect(api.createDeviceLoan).toHaveBeenCalledWith({ location_id: UBS_FARM.id, patient_id: "pa1", device_model_id: "dm1", serial_number: "GL-0099", term_accepted: true });
    await waitFor(() => expect(api.listDeviceLoans).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Aparelho emprestado.")).not.toBeNull();
    expect(mutationState(client)).not.toContain("GL-0099");
    expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain("GL-0099");
  });

  it("série fora do formato: recusada antes; serial_in_use: a frase no campo da série", async () => {
    setup();
    await openLendForm();
    fillLend("GL 99!"); fireEvent.click(screen.getByLabelText(TERM));
    fireEvent.click(screen.getByRole("button", { name: "Registrar empréstimo" }));
    expect(await screen.findByText("número de série: até 40 letras, números, ponto, barra ou hífen")).not.toBeNull();
    expect(api.createDeviceLoan).not.toHaveBeenCalled();
    fillLend("GL-0042");
    mocked(api.createDeviceLoan).mockRejectedValueOnce(refusal(409, "serial_in_use", "serial_number"));
    fireEvent.click(screen.getByRole("button", { name: "Registrar empréstimo" }));
    await waitFor(() => expect(screen.getByLabelText("Número de série").getAttribute("aria-describedby")).toBeTruthy());
    const id = screen.getByLabelText("Número de série").getAttribute("aria-describedby")!;
    expect(document.getElementById(id)?.textContent).toBe(SUPPLIES_ERRORS.serial_in_use);
    expect(api.createDeviceLoan).toHaveBeenCalledTimes(1);
  });

  it("devolver: confirma e manda location_id e expected_version; relê a lista", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Devolver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.returnDeviceLoan).toHaveBeenCalledWith("dl1", { location_id: UBS_FARM.id, expected_version: 1 }));
    await waitFor(() => expect(api.listDeviceLoans).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Aparelho devolvido.")).not.toBeNull();
  });

  it("trocar sem a marca do termo não sai; com ela, manda location_id, expected_version, modelo, série e term_accepted, e relê a lista", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Trocar" }));
    await screen.findByRole("option", { name: "Leitor Libre 2" });
    text("Modelo", "m2"); text("Número de série", " LB-77 ");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar troca" }));
    expect(await screen.findByText(SUPPLIES_ERRORS.term_required)).not.toBeNull();
    expect(api.replaceDeviceLoan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(TERM));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar troca" }));
    await waitFor(() => expect(api.replaceDeviceLoan).toHaveBeenCalledWith("dl1",
      { location_id: UBS_FARM.id, expected_version: 1, device_model_id: "m2", serial_number: "LB-77", term_accepted: true }));
    await waitFor(() => expect(api.listDeviceLoans).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Aparelho trocado.")).not.toBeNull();
    expect(screen.queryByLabelText("Número de série")).toBeNull();
  });

  it("perda sem boletim: recusada antes; com ele, o número vai só no corpo (nunca no cache, URL ou storage)", async () => {
    const { client } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Registrar perda" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar perda" }));
    expect(await screen.findByText("informe o número do boletim de ocorrência")).not.toBeNull();
    expect(api.reportDeviceLoanLost).not.toHaveBeenCalled();
    text("Número do boletim de ocorrência", " BO-2026/123 ");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar perda" }));
    await waitFor(() => expect(api.reportDeviceLoanLost).toHaveBeenCalledWith("dl1", { location_id: UBS_FARM.id, expected_version: 1, police_report_number: "BO-2026/123" }));
    expect(await screen.findByText("Perda registrada.")).not.toBeNull();
    expect(mutationState(client)).not.toContain("BO-2026");
    expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage) + window.location.href).not.toContain("BO-2026");
    expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage) + window.location.href).not.toContain("GL-0042");
  });

  it("device_loan_changed num ato sobre empréstimo encerrado: a frase, uma releitura e nenhum reenvio", async () => {
    mocked(api.returnDeviceLoan).mockRejectedValue(refusal(409, "device_loan_changed"));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Devolver" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(SUPPLIES_ERRORS.device_loan_changed)).not.toBeNull();
    await waitFor(() => expect(api.listDeviceLoans).toHaveBeenCalledTimes(2));
    expect(api.returnDeviceLoan).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 30));
    expect(api.listDeviceLoans).toHaveBeenCalledTimes(2);
    expect(alerts().join(" ")).toContain(SUPPLIES_ERRORS.device_loan_changed);
  });

  it("device_loan_changed na troca e na perda: a mesma frase, o formulário fecha e relê uma vez", async () => {
    mocked(api.replaceDeviceLoan).mockRejectedValue(refusal(409, "device_loan_changed"));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Trocar" }));
    await screen.findByRole("option", { name: "Leitor Libre 2" });
    text("Modelo", "m2"); text("Número de série", "LB-77"); fireEvent.click(screen.getByLabelText(TERM));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar troca" }));
    expect(await screen.findByText(SUPPLIES_ERRORS.device_loan_changed)).not.toBeNull();
    await waitFor(() => expect(api.listDeviceLoans).toHaveBeenCalledTimes(2));
    expect(api.replaceDeviceLoan).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("Número de série")).toBeNull();
  });

  it("serial_in_use na troca: a frase da troca no campo da série; no empréstimo novo segue a frase de empréstimo", async () => {
    mocked(api.replaceDeviceLoan).mockRejectedValue(refusal(409, "serial_in_use", "serial_number"));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Trocar" }));
    await screen.findByRole("option", { name: "Leitor Libre 2" });
    text("Modelo", "m2"); text("Número de série", "LB-77"); fireEvent.click(screen.getByLabelText(TERM));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar troca" }));
    await waitFor(() => expect(screen.getByLabelText("Número de série").getAttribute("aria-describedby")).toBeTruthy());
    const id = screen.getByLabelText("Número de série").getAttribute("aria-describedby")!;
    expect(document.getElementById(id)?.textContent).toBe("este número de série já está em comodato: confira o número do aparelho novo");
    expect(SERIAL_IN_USE_REPLACE).toBe("este número de série já está em comodato: confira o número do aparelho novo");
    expect(SUPPLIES_ERRORS.serial_in_use).toBe("este número de série já está emprestado a outro paciente");
    expect(api.replaceDeviceLoan).toHaveBeenCalledTimes(1);
  });

  it("duplo clique em emprestar, trocar e perda: um pedido só", async () => {
    const never = () => new Promise<never>(() => {});
    mocked(api.createDeviceLoan).mockImplementation(never);
    setup();
    await openLendForm();
    fillLend(); fireEvent.click(screen.getByLabelText(TERM));
    const lend = screen.getByRole("button", { name: "Registrar empréstimo" });
    fireEvent.click(lend); fireEvent.click(lend);
    await waitFor(() => expect(api.createDeviceLoan).toHaveBeenCalledTimes(1));
    cleanup();
    mocked(api.replaceDeviceLoan).mockImplementation(never);
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Trocar" }));
    await screen.findByRole("option", { name: "Leitor Libre 2" });
    text("Modelo", "m2"); text("Número de série", "LB-77"); fireEvent.click(screen.getByLabelText(TERM));
    const swap = screen.getByRole("button", { name: "Confirmar troca" });
    fireEvent.click(swap); fireEvent.click(swap);
    await waitFor(() => expect(api.replaceDeviceLoan).toHaveBeenCalledTimes(1));
    cleanup();
    mocked(api.reportDeviceLoanLost).mockImplementation(never);
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Registrar perda" }));
    text("Número do boletim de ocorrência", "BO-1");
    const lost = screen.getByRole("button", { name: "Confirmar perda" });
    fireEvent.click(lost); fireEvent.click(lost);
    await waitFor(() => expect(api.reportDeviceLoanLost).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(api.reportDeviceLoanLost).toHaveBeenCalledTimes(1);
    expect(api.replaceDeviceLoan).toHaveBeenCalledTimes(1);
    expect(api.createDeviceLoan).toHaveBeenCalledTimes(1);
  });
});
