// Módulo 27 insumos, Task 11: "Regras de cota" e "Modelos de aparelho" em "Locais e configurações". As regras vão como um conjunto, com
// expected_version e step-up; a recusa `rules[i].campo` vai à linha; o 409: a frase, UMA releitura; o rascunho é ressemeado com o relido (as edições caem) e a frase fica até a próxima edição; o PUT/PATCH leva sempre a versão da semeadura. O modelo só aceita tira
// `glucose_strip`. O código do step-up e o corpo não ficam no cache de mutações nem no storage.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(), stepUpMfa: vi.fn(),
  listAdminLocations: vi.fn(), createAdminLocation: vi.fn(), updateAdminLocation: vi.fn(), addLocationStaff: vi.fn(), removeLocationStaff: vi.fn(),
  getPharmacySettings: vi.fn(), updatePharmacySettings: vi.fn(), listAllUnits: vi.fn(), listMemberships: vi.fn(), searchPharmacyItems: vi.fn(),
  getSupplyQuotaRules: vi.fn(), putSupplyQuotaRules: vi.fn(), listAdminDeviceModels: vi.fn(), createDeviceModel: vi.fn(), updateDeviceModel: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { PharmacyAdmin } from "./PharmacyAdmin";
import { renderWithProviders } from "../test/campaignFixtures";
import { adminLocation, phSettings } from "../test/pharmacyFixtures";
import { LANCET, STRIP, deviceModel, quotaRules, supplyUser } from "../test/suppliesFixtures";
import { SUPPLIES_ERRORS } from "../lib/suppliesErrors";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const refusal = (status: number, error: string, path?: string) =>
  new ApiError(status, { error, ...(path ? { path, problems: [ { path, error } ] } : {}) }, String(status));
const mutationState = (client: { getMutationCache(): { getAll(): { state: unknown }[] } }) =>
  JSON.stringify(client.getMutationCache().getAll().map((m) => m.state));
const NOTE = "Não há padrão nacional: a cidade preenche pelo protocolo dela. A primeira regra que casa com o perfil vale. A cota fica gravada na inscrição e só muda na renovação.";
const EMPTY = "nenhuma regra: sem regra, a inscrição nasce sem cota e a entrega fica bloqueada";
const ADMIN = [ "municipal_admin" ];
const OLD = new Date(Date.now() - 3_600_000).toISOString();

const panel = (name: string) => screen.findByRole("region", { name });
const rule = (n: number) => screen.getByRole("region", { name: `Regra ${n}` });
const setIn = (scope: HTMLElement, label: string, value: string) => fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
const onlyRule = quotaRules({ rules: [] });
const stripRule = quotaRules({
  rules: [ { id: "r1", position: 1, group: "glucose_strip", profile_match: { insulin_type: [ "nph", "regular" ] }, kind: "per_prescription", quantity: null,
    factor_field: "measurements_per_day", period_days: 30, cap: 150 } ]
});

function setup(o: { roles?: string[]; features?: string[]; user?: Partial<ReturnType<typeof supplyUser>> } = {}) {
  const base = supplyUser(o.roles ?? ADMIN, o.features);
  mocked(api.fetchCurrentSession).mockResolvedValue({ ...base, ...(o.user ?? {}) });
  return renderWithProviders(<PharmacyAdmin />);
}

describe("PharmacyAdmin: insumos", () => {
  beforeEach(() => {
    for (const fn of [ api.fetchCurrentSession, api.stepUpMfa, api.listAdminLocations, api.listAllUnits, api.listMemberships, api.getPharmacySettings, api.searchPharmacyItems,
      api.getSupplyQuotaRules, api.putSupplyQuotaRules, api.listAdminDeviceModels, api.createDeviceModel, api.updateDeviceModel ]) mocked(fn).mockReset();
    window.localStorage.clear(); window.sessionStorage.clear();
    mocked(api.listAdminLocations).mockResolvedValue([ adminLocation() ]);
    mocked(api.listAllUnits).mockResolvedValue([]);
    mocked(api.listMemberships).mockResolvedValue([]);
    mocked(api.getPharmacySettings).mockResolvedValue(phSettings());
    mocked(api.searchPharmacyItems).mockResolvedValue([ LANCET, STRIP ]);
    mocked(api.stepUpMfa).mockResolvedValue(undefined);
    mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules());
    mocked(api.putSupplyQuotaRules).mockResolvedValue(quotaRules({ version: 4 }));
    mocked(api.listAdminDeviceModels).mockResolvedValue([ deviceModel(), deviceModel({ id: "dm2", name: "Leitor Libre 2", kind: "cgm_reader", supplier: null, compatible_supply_catalog_item_id: null, compatible_item: null, active: false, version: 2 }) ]);
    mocked(api.createDeviceModel).mockResolvedValue(deviceModel({ id: "dm3" }));
    mocked(api.updateDeviceModel).mockResolvedValue(deviceModel({ version: 2 }));
  });

  it("sem o supply_programs na sessão, nenhum dos dois painéis (e nenhuma leitura deles)", async () => {
    setup({ features: [ "pharmacy", "pharmacy_supplies", "clinical_record" ] });
    expect(await screen.findByRole("region", { name: "Configurações" })).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Regras de cota" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Modelos de aparelho" })).toBeNull();
    expect(api.getSupplyQuotaRules).not.toHaveBeenCalled();
    expect(api.listAdminDeviceModels).not.toHaveBeenCalled();
  });

  describe("Regras de cota", () => {
    it("o painel, a nota, o programa e as regras com 'vale para', o tipo, o fator, o teto e o período", async () => {
      setup();
      const p = await panel("Regras de cota");
      expect(within(p).getByText(NOTE)).not.toBeNull();
      expect(within(p).getByRole("tab", { name: "Diabetes", selected: true })).not.toBeNull();
      await within(p).findByRole("region", { name: "Regra 1" });
      expect(api.getSupplyQuotaRules).toHaveBeenCalledWith("diabetes");
      const r1 = rule(1);
      const who = within(r1).getByRole("group", { name: "vale para" });
      expect((within(who).getByLabelText("NPH") as HTMLInputElement).checked).toBe(true);
      expect((within(who).getByLabelText("sem insulina") as HTMLInputElement).checked).toBe(false);
      expect((within(r1).getByLabelText("Material") as HTMLSelectElement).value).toBe("glucose_strip");
      expect((within(r1).getByLabelText("Tipo de cota") as HTMLSelectElement).selectedOptions[0].textContent).toBe("pela prescrição");
      expect((within(r1).getByLabelText("Fator") as HTMLSelectElement).selectedOptions[0].textContent).toBe("medições por dia");
      expect((within(r1).getByLabelText("Teto (opcional)") as HTMLInputElement).value).toBe("150");
      expect((within(r1).getByLabelText("Período (dias)") as HTMLInputElement).value).toBe("30");
      const r2 = rule(2);
      expect((within(r2).getByLabelText("Tipo de cota") as HTMLSelectElement).selectedOptions[0].textContent).toBe("quantidade fixa");
      expect((within(r2).getByLabelText("Quantidade") as HTMLInputElement).value).toBe("100");
      expect(within(r2).queryByLabelText("Fator")).toBeNull();
      expect(within(p).getByRole("button", { name: "Salvar regras" })).not.toBeNull();
    });

    it("estomia: a leitura é do programa, a regra pela prescrição não é oferecida e 'vale para' lista os tipos de estoma", async () => {
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({ program: "ostomy", version: 0, rules: [] }));
      fireEvent.click(within(p).getByRole("tab", { name: "Estomia" }));
      await waitFor(() => expect(api.getSupplyQuotaRules).toHaveBeenCalledWith("ostomy"));
      expect(await within(p).findByText(EMPTY)).not.toBeNull();
      fireEvent.click(within(p).getByRole("button", { name: "Adicionar regra" }));
      const r = rule(1);
      expect(within(within(r).getByLabelText("Material")).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual([ "ostomy_bag", "ostomy_accessory" ]);
      expect(within(within(r).getByLabelText("Tipo de cota")).getAllByRole("option").map((o) => o.textContent)).toEqual([ "quantidade fixa" ]);
      expect(within(within(r).getByRole("group", { name: "vale para" })).getByLabelText("colostomia")).not.toBeNull();
    });

    it("lista vazia: a frase; o conjunto vazio também se grava", async () => {
      mocked(api.getSupplyQuotaRules).mockResolvedValue(onlyRule);
      setup();
      const p = await panel("Regras de cota");
      expect(await within(p).findByText(EMPTY)).not.toBeNull();
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledWith("diabetes", [], 3));
    });

    it("uma regra pela prescrição: o corpo, a versão e o step-up; depois a tela mostra o que o api devolveu", async () => {
      mocked(api.getSupplyQuotaRules).mockResolvedValue(onlyRule);
      mocked(api.putSupplyQuotaRules).mockResolvedValue(quotaRules({ version: 4, rules: stripRule.rules }));
      const { client } = setup({ user: { mfa_verified_at: OLD } });
      const p = await panel("Regras de cota");
      await within(p).findByText(EMPTY);
      fireEvent.click(within(p).getByRole("button", { name: "Adicionar regra" }));
      const r = rule(1);
      setIn(r, "Material", "glucose_strip");
      setIn(r, "Tipo de cota", "per_prescription");
      setIn(r, "Fator", "measurements_per_day");
      setIn(r, "Teto (opcional)", "150");
      fireEvent.click(within(r).getByLabelText("regular"));
      fireEvent.click(within(r).getByLabelText("NPH"));
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      expect(api.putSupplyQuotaRules).not.toHaveBeenCalled();
      fireEvent.change(await screen.findByLabelText("Código do autenticador"), { target: { value: "123456" } });
      fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      expect(api.stepUpMfa).toHaveBeenCalledWith("123456");
      expect(api.putSupplyQuotaRules).toHaveBeenCalledWith("diabetes", [
        { group: "glucose_strip", profile_match: { insulin_type: [ "nph", "regular" ] }, kind: "per_prescription", quantity: null, factor_field: "measurements_per_day",
          period_days: 30, cap: 150 }
      ], 3);
      expect(await screen.findByText("Regras salvas.")).not.toBeNull();
      expect(screen.queryByLabelText("Código do autenticador")).toBeNull();
      // O código e o corpo não ficam no cache de mutações nem no storage.
      expect(client.getMutationCache().getAll()).toHaveLength(0);
      expect(mutationState(client)).not.toContain("123456");
      expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain("123456");
    });

    it("o código do step-up não fica depois da falha: o campo volta vazio e nada entra no cache de mutações", async () => {
      mocked(api.getSupplyQuotaRules).mockResolvedValue(stripRule);
      mocked(api.putSupplyQuotaRules).mockRejectedValue(refusal(500, "boom"));
      const { client } = setup({ user: { mfa_verified_at: OLD } });
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.change(await screen.findByLabelText("Código do autenticador"), { target: { value: "654321" } });
      fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      await waitFor(() => expect((screen.getByLabelText("Código do autenticador") as HTMLInputElement).value).toBe(""));
      expect(client.getMutationCache().getAll()).toHaveLength(0);
      expect(mutationState(client)).not.toContain("654321");
      expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain("654321");
    });

    it("'subir' e 'descer' trocam a ordem, e a ordem vai no corpo", async () => {
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      expect((within(rule(1)).getByRole("button", { name: "subir" }) as HTMLButtonElement).disabled).toBe(true);
      expect((within(rule(2)).getByRole("button", { name: "descer" }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(within(rule(2)).getByRole("button", { name: "subir" }));
      expect((within(rule(1)).getByLabelText("Material") as HTMLSelectElement).value).toBe("lancet");
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      const sent = mocked(api.putSupplyQuotaRules).mock.calls[0][1] as { group: string }[];
      expect(sent.map((r) => r.group)).toEqual([ "lancet", "glucose_strip" ]);
      // 'descer' devolve a ordem.
      fireEvent.click(await within(p).findByRole("button", { name: "Adicionar regra" }));
      fireEvent.click(within(rule(1)).getByRole("button", { name: "descer" }));
      expect((within(rule(2)).getByLabelText("Material") as HTMLSelectElement).value).toBe("glucose_strip");
    });

    it("fixa sem quantidade é recusada antes, na linha, e nada abre o step-up", async () => {
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      setIn(rule(2), "Quantidade", "");
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      expect(within(rule(2)).getByRole("alert").textContent).toContain("a quantidade é um número inteiro de 1 a 9999");
      expect(within(rule(1)).queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
      expect(api.putSupplyQuotaRules).not.toHaveBeenCalled();
    });

    it("fixa que chega do api com teto: recusada antes, com a frase da regra", async () => {
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({
        rules: [ { group: "lancet", profile_match: {}, kind: "fixed", quantity: 100, factor_field: null, period_days: 30, cap: 50 } ]
      }));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      expect(within(rule(1)).getByRole("alert").textContent).toContain("a regra de quantidade fixa não tem fator nem teto");
      expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
      expect(api.putSupplyQuotaRules).not.toHaveBeenCalled();
    });

    it("trocar o tipo de cota limpa o que não é dele (fixa sem fator nem teto; pela prescrição sem quantidade)", async () => {
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      setIn(rule(1), "Tipo de cota", "fixed");
      setIn(rule(1), "Quantidade", "90");
      setIn(rule(2), "Tipo de cota", "per_prescription");
      setIn(rule(2), "Fator", "applications_per_day");
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      expect(mocked(api.putSupplyQuotaRules).mock.calls[0][1]).toEqual([
        { group: "glucose_strip", profile_match: { insulin_type: [ "nph", "regular", "analog" ] }, kind: "fixed", quantity: 90, factor_field: null, period_days: 30, cap: null },
        { group: "lancet", profile_match: {}, kind: "per_prescription", quantity: null, factor_field: "applications_per_day", period_days: 30, cap: null }
      ]);
    });

    it("valor do 'vale para' fora da lista: recusado antes; no limite de 100 regras: a frase e o botão parado", async () => {
      const many = Array.from({ length: 100 }, (_, i) => ({ id: `r${i}`, position: i + 1, group: "lancet" as const, profile_match: {}, kind: "fixed" as const, quantity: 1,
        factor_field: null, period_days: 30, cap: null }));
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({ rules: [ { ...many[0], profile_match: { insulin_type: [ "novo" ] } }, ...many.slice(1) ] }));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      expect((within(p).getByRole("button", { name: "Adicionar regra" }) as HTMLButtonElement).disabled).toBe(true);
      expect(within(p).getByText("o conjunto tem no máximo 100 regras")).not.toBeNull();
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      expect(within(rule(1)).getByRole("alert").textContent).toContain("confira para quem a regra vale: só tipos da lista do programa");
      expect(api.putSupplyQuotaRules).not.toHaveBeenCalled();
    });

    const PHRASE = SUPPLIES_ERRORS.supply_quota_rules_changed;
    const reread = (client: { invalidateQueries(f: { queryKey: unknown[] }): Promise<void>; isFetching(): number }) =>
      act(async () => { await client.invalidateQueries({ queryKey: [ "supplyQuotaRules", "diabetes" ] }); });

    it("409: a tela mostra as regras relidas (as edições caem), a frase fica até a próxima edição, e o reenvio leva a versão nova", async () => {
      mocked(api.putSupplyQuotaRules).mockRejectedValueOnce(refusal(409, "supply_quota_rules_changed"));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      setIn(rule(2), "Quantidade", "120");
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({ version: 4, rules: [ quotaRules().rules[1] ] }));
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Regra 2" })).toBeNull());
      expect(within(p).getByText(PHRASE)).not.toBeNull();
      expect(api.getSupplyQuotaRules).toHaveBeenCalledTimes(2);
      expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1);
      expect((within(rule(1)).getByLabelText("Material") as HTMLSelectElement).value).toBe("lancet");
      expect((within(rule(1)).getByLabelText("Quantidade") as HTMLInputElement).value).toBe("100");
      // A frase some na próxima edição; salvar de novo manda as regras relidas com a versão relida.
      setIn(rule(1), "Quantidade", "110");
      expect(within(p).queryByText(PHRASE)).toBeNull();
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(2));
      expect(mocked(api.putSupplyQuotaRules).mock.calls[1]).toEqual([ "diabetes", [
        { group: "lancet", profile_match: {}, kind: "fixed", quantity: 110, factor_field: null, period_days: 30, cap: null }
      ], 4 ]);
      expect(api.getSupplyQuotaRules).toHaveBeenCalledTimes(2);
    });

    it("sem 409: uma leitura nova com o rascunho editado não troca a versão base; o PUT leva a da semeadura", async () => {
      const { client } = setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      setIn(rule(2), "Quantidade", "120");
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({ version: 4, rules: [ quotaRules().rules[1] ] }));
      await reread(client);
      await waitFor(() => expect(api.getSupplyQuotaRules).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect((within(rule(2)).getByLabelText("Quantidade") as HTMLInputElement).value).toBe("120");
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      expect(mocked(api.putSupplyQuotaRules).mock.calls[0][2]).toBe(3);
      expect((mocked(api.putSupplyQuotaRules).mock.calls[0][1] as unknown[]).length).toBe(2);
    });

    it("sem 409: a mesma leitura nova com o rascunho intocado ressemeia calado, e o PUT leva a versão nova", async () => {
      const { client } = setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({ version: 4, rules: [ quotaRules().rules[1] ] }));
      await reread(client);
      await waitFor(() => expect(screen.queryByRole("region", { name: "Regra 2" })).toBeNull());
      expect(within(p).queryByText(PHRASE)).toBeNull();
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      expect(mocked(api.putSupplyQuotaRules).mock.calls[0][2]).toBe(4);
      expect((mocked(api.putSupplyQuotaRules).mock.calls[0][1] as unknown[]).length).toBe(1);
    });

    it("com o rascunho editado, a troca Diabetes/Estomia fica parada; 'Desfazer' a libera", async () => {
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      const tab = () => within(p).getByRole("tab", { name: "Estomia" }) as HTMLButtonElement;
      expect(tab().disabled).toBe(false);
      setIn(rule(2), "Quantidade", "120");
      expect(tab().disabled).toBe(true);
      fireEvent.click(tab());
      expect(api.getSupplyQuotaRules).toHaveBeenCalledTimes(1);
      fireEvent.click(within(p).getByRole("button", { name: "Desfazer" }));
      expect(tab().disabled).toBe(false);
    });

    it("recusa tardia do teto (invalid_quantity em rules[i].cap): a frase do teto, não a da quantidade", async () => {
      mocked(api.putSupplyQuotaRules).mockRejectedValueOnce(refusal(422, "invalid_quantity", "rules[0].cap"));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(within(rule(1)).getByRole("alert").textContent).toBe("o teto é um número inteiro de 1 a 9999"));
    });

    it("regra que chega do api com valores inteiros no 'vale para' por dia: salvar não quebra", async () => {
      mocked(api.getSupplyQuotaRules).mockResolvedValue(quotaRules({
        rules: [ { group: "lancet", profile_match: { measurements_per_day: [ 0, 10 ] }, kind: "fixed", quantity: 100, factor_field: null, period_days: 30, cap: null } ]
      }));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1));
      expect((mocked(api.putSupplyQuotaRules).mock.calls[0][1] as { profile_match: unknown }[])[0].profile_match).toEqual({ measurements_per_day: [ 0, 10 ] });
    });

    it("a recusa com path rules[i].campo vai à linha i; a frase do código vem da tabela", async () => {
      mocked(api.putSupplyQuotaRules).mockRejectedValueOnce(refusal(422, "invalid_period", "rules[1].period_days"));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
      await waitFor(() => expect(within(rule(2)).getByRole("alert").textContent).toContain("o período é de 1 a 365 dias"));
      expect(within(rule(1)).queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
    });

    it("duplo clique no Confirmar manda um pedido só", async () => {
      let release: (v: unknown) => void = () => undefined;
      mocked(api.putSupplyQuotaRules).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
      setup();
      const p = await panel("Regras de cota");
      await within(p).findByRole("region", { name: "Regra 1" });
      fireEvent.click(within(p).getByRole("button", { name: "Salvar regras" }));
      const confirm = await screen.findByRole("button", { name: "Confirmar" });
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      fireEvent.submit(confirm.closest("form") as HTMLFormElement);
      expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1);
      release(quotaRules({ version: 4 }));
      expect(await screen.findByText("Regras salvas.")).not.toBeNull();
      expect(api.putSupplyQuotaRules).toHaveBeenCalledTimes(1);
    });

    it("erro de leitura: a frase, sem editor", async () => {
      mocked(api.getSupplyQuotaRules).mockRejectedValue(refusal(403, "feature_disabled"));
      setup();
      const p = await panel("Regras de cota");
      expect((await within(p).findAllByRole("alert"))[0].textContent).toBeTruthy();
      expect(within(p).queryByRole("button", { name: "Salvar regras" })).toBeNull();
    });
  });

  describe("Modelos de aparelho", () => {
    const form = () => screen.getByRole("region", { name: /^(Novo modelo|Editar modelo)$/ });

    it("a lista: nome, tipo, fornecedor, tira compatível e situação", async () => {
      setup();
      const p = await panel("Modelos de aparelho");
      const row = await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      expect(row.textContent).toContain("glicosímetro");
      expect(row.textContent).toContain("Distribuidora Sul");
      expect(row.textContent).toContain("Tira reagente para glicemia capilar");
      expect(row.textContent).toContain("ativo");
      const other = within(p).getByRole("row", { name: /Leitor Libre 2/ });
      expect(other.textContent).toContain("leitor de sensor contínuo");
      expect(other.textContent).toContain("inativo");
    });

    it("novo modelo: nome curto recusado; só aceita tira de glicemia; o corpo tem o item do catálogo e o step-up", async () => {
      const { client } = setup();
      const p = await panel("Modelos de aparelho");
      await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      fireEvent.click(within(p).getByRole("button", { name: "Novo modelo" }));
      setIn(form(), "Nome", "Ab");
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      expect((await within(form()).findByRole("alert")).textContent).toBe("o nome do modelo tem de 3 a 120 caracteres");
      setIn(form(), "Nome", " Glicosímetro Novo ");
      setIn(form(), "Fornecedor", " Sul ");
      // Lanceta não é tira: a frase e nada guardado.
      fireEvent.change(within(form()).getByLabelText("Tira compatível"), { target: { value: "tira" } });
      fireEvent.click(await within(form()).findByRole("button", { name: /Lanceta para punção digital/ }));
      expect(within(form()).getByText("escolha uma tira de glicemia")).not.toBeNull();
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      expect(screen.queryByRole("button", { name: "Salvar modelo" })).toBeNull();
      expect(api.createDeviceModel).not.toHaveBeenCalled();
      // A tira certa.
      fireEvent.change(within(form()).getByLabelText("Tira compatível"), { target: { value: "tira" } });
      fireEvent.click(await within(form()).findByRole("button", { name: /Tira reagente para glicemia capilar/ }));
      expect(within(form()).queryByText("escolha uma tira de glicemia")).toBeNull();
      expect(within(form()).getByText(/Tira reagente para glicemia capilar/)).not.toBeNull();
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      fireEvent.click(await screen.findByRole("button", { name: "Salvar modelo" }));
      await waitFor(() => expect(api.createDeviceModel).toHaveBeenCalledTimes(1));
      expect(api.createDeviceModel).toHaveBeenCalledWith({
        name: "Glicosímetro Novo", kind: "glucometer", supplier: "Sul", compatible_supply_catalog_item_id: "sc1", active: true
      });
      expect(await screen.findByText("Modelo salvo.")).not.toBeNull();
      await waitFor(() => expect(api.listAdminDeviceModels).toHaveBeenCalledTimes(2));
      expect(client.getMutationCache().getAll()).toHaveLength(0);
    });

    it("sem fornecedor nem tira: vão como null", async () => {
      setup();
      const p = await panel("Modelos de aparelho");
      await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      fireEvent.click(within(p).getByRole("button", { name: "Novo modelo" }));
      setIn(form(), "Nome", "Leitor Libre 3");
      setIn(form(), "Tipo", "cgm_reader");
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      fireEvent.click(await screen.findByRole("button", { name: "Salvar modelo" }));
      await waitFor(() => expect(api.createDeviceModel).toHaveBeenCalledWith({
        name: "Leitor Libre 3", kind: "cgm_reader", supplier: null, compatible_supply_catalog_item_id: null, active: true
      }));
    });

    it("editar: manda o expected_version e só o que mudou; o nome repetido aparece na confirmação", async () => {
      mocked(api.updateDeviceModel).mockRejectedValueOnce(refusal(422, "device_model_name_taken", "name"));
      setup();
      const p = await panel("Modelos de aparelho");
      const row = await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      fireEvent.click(within(row).getByRole("button", { name: "Editar" }));
      expect((within(form()).getByLabelText("Nome") as HTMLInputElement).value).toBe("Glicosímetro G-100");
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      expect((await within(form()).findByRole("alert")).textContent).toBe("nenhuma alteração para salvar");
      setIn(form(), "Nome", "Glicosímetro G-200");
      fireEvent.click(within(form()).getByLabelText("Ativo"));
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      fireEvent.click(await screen.findByRole("button", { name: "Salvar modelo" }));
      expect(await screen.findByText("já existe um modelo com este nome")).not.toBeNull();
      expect(api.updateDeviceModel).toHaveBeenCalledWith("dm1", { name: "Glicosímetro G-200", active: false }, 1);
      expect(mocked(api.updateDeviceModel).mock.calls[0][1]).not.toHaveProperty("compatible_supply_catalog_item_id");
    });

    it("409: o formulário é refeito do modelo relido (as edições caem), a frase fica até a próxima edição, e o reenvio leva a versão nova", async () => {
      mocked(api.updateDeviceModel).mockRejectedValueOnce(refusal(409, "device_model_changed"));
      setup();
      const p = await panel("Modelos de aparelho");
      const row = await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      fireEvent.click(within(row).getByRole("button", { name: "Editar" }));
      setIn(form(), "Nome", "Glicosímetro G-200");
      mocked(api.listAdminDeviceModels).mockResolvedValue([ deviceModel({ version: 5, supplier: "Outra" }) ]);
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      fireEvent.click(await screen.findByRole("button", { name: "Salvar modelo" }));
      expect(await within(p).findByText(SUPPLIES_ERRORS.device_model_changed)).not.toBeNull();
      await waitFor(() => expect((within(form()).getByLabelText("Fornecedor") as HTMLInputElement).value).toBe("Outra"));
      expect((within(form()).getByLabelText("Nome") as HTMLInputElement).value).toBe("Glicosímetro G-100");
      expect(api.updateDeviceModel).toHaveBeenCalledTimes(1);
      expect(api.listAdminDeviceModels).toHaveBeenCalledTimes(2);
      fireEvent.click(within(form()).getByLabelText("Ativo"));
      expect(within(p).queryByText(SUPPLIES_ERRORS.device_model_changed)).toBeNull();
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      fireEvent.click(await screen.findByRole("button", { name: "Salvar modelo" }));
      await waitFor(() => expect(api.updateDeviceModel).toHaveBeenCalledTimes(2));
      expect(mocked(api.updateDeviceModel).mock.calls[1]).toEqual([ "dm1", { active: false }, 5 ]);
    });

    it("com o formulário editado, 'Novo modelo' e o 'Editar' de outro modelo ficam parados", async () => {
      setup();
      const p = await panel("Modelos de aparelho");
      const row = await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      fireEvent.click(within(row).getByRole("button", { name: "Editar" }));
      const other = within(within(p).getByRole("row", { name: /Leitor Libre 2/ })).getByRole("button", { name: "Editar" }) as HTMLButtonElement;
      const novo = within(p).getByRole("button", { name: "Novo modelo" }) as HTMLButtonElement;
      expect(other.disabled).toBe(false);
      setIn(form(), "Nome", "Glicosímetro G-200");
      expect(other.disabled).toBe(true);
      expect(novo.disabled).toBe(true);
      setIn(form(), "Nome", "Glicosímetro G-100");
      expect(other.disabled).toBe(false);
      expect(novo.disabled).toBe(false);
    });

    it("duplo clique no Salvar modelo manda um pedido só", async () => {
      let release: (v: unknown) => void = () => undefined;
      mocked(api.createDeviceModel).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
      setup();
      const p = await panel("Modelos de aparelho");
      await within(p).findByRole("row", { name: /Glicosímetro G-100/ });
      fireEvent.click(within(p).getByRole("button", { name: "Novo modelo" }));
      setIn(form(), "Nome", "Glicosímetro Novo");
      fireEvent.click(within(form()).getByRole("button", { name: "Revisar" }));
      const save = await screen.findByRole("button", { name: "Salvar modelo" });
      fireEvent.click(save);
      fireEvent.click(save);
      fireEvent.submit(save.closest("form") as HTMLFormElement);
      expect(api.createDeviceModel).toHaveBeenCalledTimes(1);
      release(deviceModel({ id: "dm3" }));
      expect(await screen.findByText("Modelo salvo.")).not.toBeNull();
      expect(api.createDeviceModel).toHaveBeenCalledTimes(1);
    });
  });
});
