// Módulo 27 insumos, Task 7: "Retirada de insumos" — a pessoa, as inscrições com o saldo do período, a entrega por lote e a exceção do
// farmacêutico. Recusas casadas pelo `error`, nunca pelo status (B5/Q24): o código errado é 422, o teto é 429, nunca 401 nem `auth.reload`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listMyPharmacyLocations: vi.fn(), lookupPharmacyPerson: vi.fn(), findPharmacyDuplicates: vi.fn(), searchPharmacyItems: vi.fn(),
  listPositions: vi.fn(), listSupplyEnrollments: vi.fn(), recordSupplyDispensation: vi.fn(), listLocationPharmacists: vi.fn(),
  listDispensations: vi.fn() }));
import * as api from "../lib/api";
import { ApiError, type PharmacySupplyEnrollment, type StockItem } from "../lib/api";
import { SupplyWithdrawal } from "./SupplyWithdrawal";
import { renderWithProviders } from "../test/campaignFixtures";
import { UBS_FARM, UBS_REF, lotBalance, position, stockLot } from "../test/pharmacyFixtures";
import { LANCET, OSTOMY_BAG, PHARMACISTS, STRIP, TODAY27S, ostomyEnrollment, pharmacyEnrollment, supplyDispensation, supplyUser } from "../test/suppliesFixtures";
import { CODE_TEXT, COLLECTOR_DOC_MISSING, PICK_PHARMACIST, REASON_TEXT } from "../lib/supplies";
import { OVERRIDE_RATE_LIMITED, READ_RATE_LIMITED, SUPPLIES_ERRORS, SUPPLY_PROGRAMS_DISABLED } from "../lib/suppliesErrors";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const text = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const T = "Tira reagente para glicemia capilar";
const B = "Bolsa de colostomia drenável 60 mm";
const ASSISTANT_AT_UBS = { ...UBS_FARM, roles: [ "pharmacy_assistant" ] };
const NO_ENROLLMENT = "esta pessoa não tem inscrição em programa de insumos: a inscrição nasce na consulta ou pelo laudo externo";
const DELIVERED = "Entrega registrada.";

const supplyPosition = (item: StockItem, lotId: string, lotNumber: string) => position({
  location: UBS_REF, item, balance: "200", minimum: null, below_minimum: false, expiring_soon: false,
  lots: [ lotBalance({ lot: stockLot({ id: lotId, item, lot_number: lotNumber, expires_on: "2027-06-30" }), balance: "200", expiring_soon: false }) ]
});
const refusal = (status: number, error: string, path?: string, extra: Record<string, unknown> = {}) =>
  new ApiError(status, { error, ...(path ? { path, problems: [ { path, error } ] } : {}), ...extra }, String(status));
// A exceção recusada sai SOZINHA, sem `problems` (dispense_supplies.rb code_invalid / override_requires_pharmacist; base_controller.rb render_failure).
const overrideRefusal = (status: number, error: string, path: string) => new ApiError(status, { error, path }, String(status));
function deferred<V>() {
  let resolve!: (v: V) => void;
  const promise = new Promise<V>((r) => { resolve = r; });
  return { promise, resolve };
}
// Nada do corpo enviado no cache de mutações (código, documento, justificativa).
const mutationState = (client: { getMutationCache(): { getAll(): { state: unknown }[] } }) =>
  JSON.stringify(client.getMutationCache().getAll().map((m) => m.state));

function setup(o: { roles?: string[]; enrollments?: PharmacySupplyEnrollment[] } = {}) {
  const roles = o.roles ?? [ "pharmacy_assistant" ];
  mocked(api.fetchCurrentSession).mockResolvedValue(supplyUser(roles));
  mocked(api.listMyPharmacyLocations).mockResolvedValue([ roles.includes("pharmacist") ? UBS_FARM : ASSISTANT_AT_UBS ]);
  if (o.enrollments) mocked(api.listSupplyEnrollments).mockResolvedValue(o.enrollments);
  return renderWithProviders(<SupplyWithdrawal today={TODAY27S} delayMs={0} />);
}
async function choosePatient() {
  await screen.findByLabelText("CPF"); text("CPF", "123.456.789-09");
  fireEvent.click(screen.getByRole("button", { name: "Buscar pelo CPF" }));
  fireEvent.click(await screen.findByRole("button", { name: "Usar Joana Lima" }));
}
async function openDelivery() {
  await choosePatient();
  fireEvent.click(await screen.findByRole("button", { name: "Entregar" }));
  await screen.findByRole("form", { name: "Registrar entrega de insumos" });
}
// Escolhe o material na linha `index` (ainda sem material), espera o lote sugerido e digita a quantidade.
async function addLine(name: string, term: string, quantity: string, lotId: string) {
  // Só a linha sem material tem a busca.
  fireEvent.change(screen.getAllByLabelText("Buscar material")[0], { target: { value: term } });
  fireEvent.click(await screen.findByRole("button", { name: `${name} · unidade` }));
  const lots = screen.getAllByLabelText(`Lote — ${name}`) as HTMLSelectElement[];
  await waitFor(() => expect(lots[lots.length - 1].value).toBe(lotId));
  const qty = screen.getAllByLabelText(`Quantidade — ${name} (unidade)`);
  fireEvent.change(qty[qty.length - 1], { target: { value: quantity } });
}
const deliver = () => fireEvent.click(screen.getByRole("button", { name: "Registrar entrega" }));
const alerts = () => screen.queryAllByRole("alert").map((n) => n.textContent ?? "");
// A frase presa ao campo (aria-describedby), não solta na tela.
function fieldMessage(label: string): string {
  const id = screen.getByLabelText(label).getAttribute("aria-describedby");
  return id ? document.getElementById(id)?.textContent ?? "" : "";
}

describe("SupplyWithdrawal", () => {
  beforeEach(() => {
    for (const fn of [ api.lookupPharmacyPerson, api.findPharmacyDuplicates, api.searchPharmacyItems, api.listPositions, api.listSupplyEnrollments,
      api.recordSupplyDispensation, api.listLocationPharmacists, api.listDispensations, api.fetchCurrentSession ]) mocked(fn).mockReset();
    window.localStorage.clear(); window.sessionStorage.clear();
    mocked(api.lookupPharmacyPerson).mockResolvedValue({ patient_id: "pa1", citizen_id: null, display_name: "Joana Lima", registration_id: null, has_cpf: true, cns_masked: null });
    mocked(api.searchPharmacyItems).mockImplementation(async (q: string) => (q.startsWith("bolsa") ? [ OSTOMY_BAG ] : q.startsWith("lanc") ? [ LANCET ] : [ STRIP ]));
    mocked(api.listPositions).mockImplementation(async (q: { supplyCatalogItemId?: string }) => ({
      positions: [ q.supplyCatalogItemId === "sc3" ? supplyPosition(OSTOMY_BAG, "lt3", "BC2611") : q.supplyCatalogItemId === "sc2"
        ? supplyPosition(LANCET, "lt2", "LN2611") : supplyPosition(STRIP, "lt9", "TR2611") ], next_before: null
    }));
    mocked(api.listSupplyEnrollments).mockResolvedValue([ pharmacyEnrollment() ]);
    mocked(api.listLocationPharmacists).mockResolvedValue(PHARMACISTS);
    mocked(api.recordSupplyDispensation).mockResolvedValue(supplyDispensation());
    mocked(api.listDispensations).mockResolvedValue({ dispensations: [], next_before: null });
  });

  it("inscrição e saldo à vista; tira compatível do aparelho", async () => {
    setup({ enrollments: [ pharmacyEnrollment({ devices: [
      ...pharmacyEnrollment().devices, { loan_id: "dl2", model: { id: "dm2", name: "Leitor L-1", kind: "cgm_reader" }, serial_number: "LT-7", compatible_item: null } ] }) ] });
    expect(await screen.findByRole("heading", { name: "Retirada de insumos" })).not.toBeNull();
    expect(screen.getByText("inscrição, saldo do período, lote e retirada")).not.toBeNull();
    await choosePatient();
    expect(await screen.findByText(/restam 40 de 90 · período até 09\/12\/2026/)).not.toBeNull();
    // Q23 (A9): ciclo sem retirada.
    expect(screen.getByText(/restam 100 de 100 · sem retirada no período/)).not.toBeNull();
    expect(screen.getByText("o paciente retira em qualquer unidade; a cota é somada entre elas")).not.toBeNull();
    // Q34: a linha do comodato com " · "; sem tira compatível, sem a parte da tira.
    expect(screen.getByText(`Aparelho em comodato: Glicosímetro G-100 · nº GL-0042 · tira compatível: ${T}`)).not.toBeNull();
    expect(screen.getByText("Aparelho em comodato: Leitor L-1 · nº LT-7")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Histórico de retiradas" })).not.toBeNull();
    expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(1);
    expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledWith("pa1");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("sem inscrição: a frase; o 429 da leitura nominal tem a frase da leitura", async () => {
    setup({ enrollments: [] });
    await choosePatient();
    expect(await screen.findByText(NO_ENROLLMENT)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Entregar" })).toBeNull();
    cleanup();
    mocked(api.listSupplyEnrollments).mockReset();
    mocked(api.listSupplyEnrollments).mockRejectedValue(new ApiError(429, { error: "too_many_requests" }, "429"));
    setup();
    await choosePatient();
    expect(await screen.findByText(READ_RATE_LIMITED)).not.toBeNull();
  });

  it("entrega dentro da cota", async () => {
    setup();
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    expect(screen.queryByText("Acima da cota")).toBeNull();
    const positionsBefore = mocked(api.listPositions).mock.calls.length;
    const held = deferred<ReturnType<typeof supplyDispensation>>();
    mocked(api.recordSupplyDispensation).mockReturnValueOnce(held.promise);
    // O segundo envio vai pelo submit do formulário (o botão desabilitado não o barraria): só a trava do voo segura.
    fireEvent.click(screen.getByRole("button", { name: "Registrar entrega" }));
    fireEvent.submit(screen.getByRole("form", { name: "Registrar entrega de insumos" }));
    await waitFor(() => expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1));
    expect(alerts()).toEqual([]);
    // Em voo, a troca de paciente fica travada.
    expect((screen.getByRole("button", { name: "Trocar paciente" }) as HTMLButtonElement).disabled).toBe(true);
    held.resolve(supplyDispensation());
    expect(mocked(api.recordSupplyDispensation).mock.calls[0][0]).toEqual({
      location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "30" } ] });
    expect(await screen.findByText(DELIVERED)).not.toBeNull();
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "Trocar paciente" }) as HTMLButtonElement).disabled).toBe(false);
    await waitFor(() => expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("form", { name: "Registrar entrega de insumos" })).toBeNull();
    // As posições ficam velhas depois da saída: a próxima abertura relê.
    fireEvent.click(await screen.findByRole("button", { name: "Entregar" }));
    await addLine(T, "tira", "1", "lt9");
    expect(mocked(api.listPositions).mock.calls.length).toBeGreaterThan(positionsBefore);
    expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(2);
  });

  it("exceção do auxiliar: farmacêutico e código, um pedido, código limpo, recusa no campo", async () => {
    const { client } = setup();
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(overrideRefusal(422, "override_code_invalid", "override.code"));
    await openDelivery();
    await addLine(T, "tira", "50", "lt9");
    expect(await screen.findByText("Acima da cota")).not.toBeNull();
    deliver();
    expect(alerts().join(" ")).toContain(REASON_TEXT);
    expect(alerts().join(" ")).toContain(PICK_PHARMACIST);
    expect(alerts().join(" ")).toContain(CODE_TEXT);
    expect(mocked(api.recordSupplyDispensation)).not.toHaveBeenCalled();

    text("Justificativa", "  paciente em ajuste de insulina  ");
    await screen.findByRole("option", { name: "Ana Farmacêutica" });
    text("Farmacêutico que libera", "u-ph1");
    const code = screen.getByLabelText("Código do autenticador do farmacêutico") as HTMLInputElement;
    expect(code.getAttribute("inputmode")).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    text("Código do autenticador do farmacêutico", "123456");
    const send = screen.getByRole("button", { name: "Registrar entrega" });
    fireEvent.click(send); fireEvent.click(send);
    await waitFor(() => expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1));
    expect(mocked(api.recordSupplyDispensation).mock.calls[0][0]).toEqual({
      location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "50" } ],
      override: { reason: "paciente em ajuste de insulina", pharmacist_user_id: "u-ph1", code: "123456" } });
    expect(code.value).toBe("");
    await waitFor(() => expect(fieldMessage("Código do autenticador do farmacêutico")).toBe(SUPPLIES_ERRORS.override_code_invalid));
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1);
    // 422 não é sessão vencida: nada de `auth.reload` (que relê a sessão).
    expect(mocked(api.fetchCurrentSession)).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("form", { name: "Registrar entrega de insumos" })).not.toBeNull();
    // "código nunca no cache" vale também aqui: nem nas chaves de leitura, nem no cache de mutações depois da recusa.
    expect(JSON.stringify(client.getQueryCache().getAll().map((q) => q.queryKey))).not.toContain("123456");
    expect(mutationState(client)).not.toContain("123456");
    expect(mutationState(client)).not.toContain("ajuste de insulina");
  });

  it("teto de tentativas do código (429): a frase no campo do código, sem reenvio", async () => {
    setup();
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(new ApiError(429, { error: "too_many_requests" }, "429"));
    await openDelivery();
    await addLine(T, "tira", "50", "lt9");
    text("Justificativa", "paciente em ajuste de insulina");
    await screen.findByRole("option", { name: "Ana Farmacêutica" });
    text("Farmacêutico que libera", "u-ph1");
    text("Código do autenticador do farmacêutico", "654321");
    deliver();
    await waitFor(() => expect(fieldMessage("Código do autenticador do farmacêutico")).toBe(OVERRIDE_RATE_LIMITED));
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1);
    expect(mocked(api.fetchCurrentSession)).toHaveBeenCalledTimes(1);
  });

  it("sem farmacêutico (403 override_requires_pharmacist): a frase no select", async () => {
    setup();
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(overrideRefusal(403, "override_requires_pharmacist", "override.pharmacist_user_id"));
    await openDelivery();
    await addLine(T, "tira", "50", "lt9");
    text("Justificativa", "paciente em ajuste de insulina");
    await screen.findByRole("option", { name: "Ana Farmacêutica" });
    text("Farmacêutico que libera", "u-ph1");
    text("Código do autenticador do farmacêutico", "123456");
    deliver();
    await waitFor(() => expect(fieldMessage("Farmacêutico que libera")).toBe(SUPPLIES_ERRORS.override_requires_pharmacist));
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1);
  });

  it("exceção do farmacêutico: só a justificativa", async () => {
    setup({ roles: [ "pharmacist" ] });
    await openDelivery();
    await addLine(T, "tira", "50", "lt9");
    expect(await screen.findByText("Acima da cota")).not.toBeNull();
    expect(screen.queryByLabelText("Farmacêutico que libera")).toBeNull();
    expect(screen.queryByLabelText("Código do autenticador do farmacêutico")).toBeNull();
    text("Justificativa", "paciente em ajuste de insulina");
    deliver();
    await waitFor(() => expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1));
    expect(mocked(api.recordSupplyDispensation).mock.calls[0][0]).toEqual({
      location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "50" } ],
      override: { reason: "paciente em ajuste de insulina" } });
    expect(mocked(api.listLocationPharmacists)).not.toHaveBeenCalled();
  });

  it("corrida de saldo: quota_exceeded abre a exceção e relê", async () => {
    setup();
    // A releitura traz o saldo que outra unidade já consumiu: 20 restantes.
    mocked(api.listSupplyEnrollments).mockResolvedValueOnce([ pharmacyEnrollment() ]).mockResolvedValue([ pharmacyEnrollment({ quotas: [
      { group: "glucose_strip", quantity: 90, period_days: 30, available: 20, period_start: "2026-11-10", period_end: "2026-12-09" },
      { group: "lancet", quantity: 100, period_days: 30, available: 100, period_start: null, period_end: null } ] }) ]);
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(refusal(422, "quota_exceeded", "items[0].quantity"));
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    expect(screen.queryByText("Acima da cota")).toBeNull();
    deliver();
    await waitFor(() => expect(fieldMessage(`Quantidade — ${T} (unidade)`)).toBe(SUPPLIES_ERRORS.quota_exceeded));
    await waitFor(() => expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Acima da cota")).not.toBeNull();
    expect(screen.getByLabelText("Justificativa")).not.toBeNull();
    expect(screen.getByText(/restam 20 de 90/)).not.toBeNull();
    expect((screen.getByLabelText(`Quantidade — ${T} (unidade)`) as HTMLInputElement).value).toBe("30");
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1);
    // A exceção que abriu segue até o reenvio: o corpo leva `override`.
    text("Justificativa", "paciente em ajuste de insulina");
    await screen.findByRole("option", { name: "Ana Farmacêutica" });
    text("Farmacêutico que libera", "u-ph1");
    text("Código do autenticador do farmacêutico", "123456");
    deliver();
    await waitFor(() => expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(2));
    expect(mocked(api.recordSupplyDispensation).mock.calls[1][0]).toEqual({
      location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "30" } ],
      override: { reason: "paciente em ajuste de insulina", pharmacist_user_id: "u-ph1", code: "123456" } });
    expect(await screen.findByText(DELIVERED)).not.toBeNull();
  });

  it("corrida de saldo com a releitura recusada (429): a frase da leitura e o formulário segue usável", async () => {
    setup();
    mocked(api.listSupplyEnrollments).mockResolvedValueOnce([ pharmacyEnrollment() ])
      .mockRejectedValueOnce(new ApiError(429, { error: "too_many_requests" }, "429"))
      .mockResolvedValue([ pharmacyEnrollment() ]);
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(refusal(422, "quota_exceeded", "items[0].quantity"));
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    deliver();
    expect(await screen.findByText(READ_RATE_LIMITED)).not.toBeNull();
    expect(fieldMessage(`Quantidade — ${T} (unidade)`)).toBe(SUPPLIES_ERRORS.quota_exceeded);
    expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(2);
    // Não trava: o formulário segue aberto e o envio volta a sair no clique da pessoa.
    const send = screen.getByRole("button", { name: "Registrar entrega" }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    deliver();
    await waitFor(() => expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(DELIVERED)).not.toBeNull();
    await waitFor(() => expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(READ_RATE_LIMITED)).toBeNull();
  });

  it("a inscrição aberta some na releitura: o formulário sai com a frase", async () => {
    setup();
    mocked(api.listSupplyEnrollments).mockResolvedValueOnce([ pharmacyEnrollment() ]).mockResolvedValue([]);
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(refusal(422, "quota_exceeded", "items[0].quantity"));
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    deliver();
    expect(await screen.findByText(SUPPLIES_ERRORS.enrollment_not_active)).not.toBeNull();
    expect(screen.queryByRole("form", { name: "Registrar entrega de insumos" })).toBeNull();
    expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(2);
  });

  it("pessoa sem paciente: a frase, sem leitura de inscrições", async () => {
    mocked(api.lookupPharmacyPerson).mockResolvedValue({ patient_id: null, citizen_id: "c1", display_name: "Joana Lima", registration_id: null, has_cpf: true, cns_masked: null });
    setup();
    await choosePatient();
    expect(await screen.findByText(NO_ENROLLMENT)).not.toBeNull();
    expect(mocked(api.listSupplyEnrollments)).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Entregar" })).toBeNull();
  });

  it("terceiro: os dois ou nenhum", async () => {
    setup();
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    fireEvent.click(screen.getByLabelText("Retirada por outra pessoa"));
    text("Nome de quem retira", "Maria Lima");
    deliver();
    expect(alerts().join(" ")).toContain(COLLECTOR_DOC_MISSING);
    expect(mocked(api.recordSupplyDispensation)).not.toHaveBeenCalled();
    text("Nome de quem retira", "  Maria Lima  ");
    text("Documento de quem retira", "  12.345.678-9 ");
    deliver();
    await waitFor(() => expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1));
    expect(mocked(api.recordSupplyDispensation).mock.calls[0][0]).toEqual({
      location_id: "l2", enrollment_id: "se1", items: [ { supply_catalog_item_id: "sc1", lot_id: "lt9", quantity: "30" } ],
      collector: { name: "Maria Lima", document: "12.345.678-9" } });
  });

  it("quantidade fracionária recusada antes", async () => {
    setup();
    await openDelivery();
    await addLine(T, "tira", "2,5", "lt9");
    deliver();
    expect(alerts().join(" ")).toContain(SUPPLIES_ERRORS.invalid_quantity);
    expect(mocked(api.recordSupplyDispensation)).not.toHaveBeenCalled();
  });

  it("inscrição inativa não entrega; a vencida também não", async () => {
    setup({ enrollments: [ pharmacyEnrollment({ status: "inactive" }), ostomyEnrollment({ expired: true, valid_until: "2026-11-20" }) ] });
    await choosePatient();
    expect(await screen.findByText(SUPPLIES_ERRORS.enrollment_not_active)).not.toBeNull();
    expect(screen.getByText(SUPPLIES_ERRORS.enrollment_expired)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Entregar" })).toBeNull();
  });

  it("inscrição que venceu enquanto a tela estava aberta: o formulário fecha, relê e deixa a frase", async () => {
    setup();
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(refusal(422, "enrollment_expired", "enrollment_id"));
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    deliver();
    expect(await screen.findByText(SUPPLIES_ERRORS.enrollment_expired)).not.toBeNull();
    expect(screen.queryByRole("form", { name: "Registrar entrega de insumos" })).toBeNull();
    await waitFor(() => expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(2));
  });

  it("saldo do lote mudou: relê os lotes; item fora do programa fica na linha", async () => {
    setup();
    mocked(api.recordSupplyDispensation)
      .mockRejectedValueOnce(refusal(422, "insufficient_balance", "items[0].quantity"))
      .mockRejectedValueOnce(refusal(422, "item_not_in_program", "items[0].supply_catalog_item_id"));
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    const before = mocked(api.listPositions).mock.calls.length;
    deliver();
    await waitFor(() => expect(mocked(api.listPositions).mock.calls.length).toBeGreaterThan(before));
    const after = mocked(api.listPositions).mock.calls.length;
    deliver();
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Material 1" })).queryByText(SUPPLIES_ERRORS.item_not_in_program)).not.toBeNull());
    expect(mocked(api.listPositions).mock.calls.length).toBe(after);
  });

  it("bolsa fora do ponto de estomia", async () => {
    setup({ enrollments: [ ostomyEnrollment() ] });
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(refusal(422, "not_ostomy_service", "location_id"));
    await openDelivery();
    await addLine(B, "bolsa", "10", "lt3");
    const positions = mocked(api.listPositions).mock.calls.length;
    deliver();
    expect(await screen.findByText(SUPPLIES_ERRORS.not_ostomy_service)).not.toBeNull();
    expect(mocked(api.listSupplyEnrollments)).toHaveBeenCalledTimes(1);
    expect(mocked(api.listPositions).mock.calls.length).toBe(positions);
  });

  it("programas desligados no meio (403 feature_disabled supply_programs): a frase, sem reenvio", async () => {
    setup();
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(new ApiError(403, { error: "feature_disabled", feature: "supply_programs" }, "403"));
    await openDelivery();
    await addLine(T, "tira", "30", "lt9");
    deliver();
    expect(await screen.findByText(SUPPLY_PROGRAMS_DISABLED)).not.toBeNull();
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(1);
    expect(mocked(api.fetchCurrentSession)).toHaveBeenCalledTimes(1);
  });

  it("código nunca no cache", async () => {
    const { client } = setup();
    mocked(api.recordSupplyDispensation).mockRejectedValueOnce(overrideRefusal(422, "override_code_invalid", "override.code"));
    await openDelivery();
    await addLine(T, "tira", "50", "lt9");
    text("Justificativa", "paciente em ajuste de insulina");
    await screen.findByRole("option", { name: "Ana Farmacêutica" });
    text("Farmacêutico que libera", "u-ph1");
    text("Código do autenticador do farmacêutico", "987654");
    fireEvent.click(screen.getByLabelText("Retirada por outra pessoa"));
    text("Nome de quem retira", "Maria Lima");
    text("Documento de quem retira", "RG-445566");
    deliver();
    // Depois da recusa, o formulário segue montado: nada do corpo no cache de mutações.
    await waitFor(() => expect(fieldMessage("Código do autenticador do farmacêutico")).toBe(SUPPLIES_ERRORS.override_code_invalid));
    for (const secret of [ "987654", "RG-445566", "ajuste de insulina" ]) expect(mutationState(client)).not.toContain(secret);
    text("Código do autenticador do farmacêutico", "246810");
    deliver();
    expect(await screen.findByText(DELIVERED)).not.toBeNull();
    expect(mocked(api.recordSupplyDispensation)).toHaveBeenCalledTimes(2);
    for (const secret of [ "987654", "246810", "RG-445566", "ajuste de insulina" ]) expect(mutationState(client)).not.toContain(secret);
    const keys = JSON.stringify(client.getQueryCache().getAll().map((q) => q.queryKey));
    expect(keys).not.toContain("987654");
    expect(keys).not.toContain("246810");
    expect(keys).not.toContain("RG-445566");
    expect(keys).not.toContain("Maria Lima");
    expect(keys).not.toContain("123.456.789-09");
    expect(keys).not.toContain("12345678909");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
