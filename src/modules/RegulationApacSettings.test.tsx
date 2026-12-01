import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listNumberRanges: vi.fn(), createNumberRange: vi.fn(), setNumberRangeActive: vi.fn(), getApacSettings: vi.fn(), updateApacSettings: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { RegulationApacSettings } from "./RegulationApacSettings";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacSettings, apacUser, numberRange } from "../test/regulationApacFixtures";
import { REGULATION_NO_ROLE } from "../lib/regulation";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const RANGES = [
  numberRange(),
  numberRange({ id: "nr2", kind: "aih", fifth_digit: "1", first_number: 1, last_number: 50, next_number: 1, remaining: 50, active: false,
    first_authorization_number: "4126100000015", last_authorization_number: "4126100000503", next_authorization_number: "4126100000015" })
];
const fill = (first: string, last: string) => { type("Primeiro sequencial", first); type("Último sequencial", last); };
const review = () => fireEvent.click(screen.getByRole("button", { name: "Revisar faixa" }));

describe("RegulationApacSettings", () => {
  beforeEach(() => {
    for (const fn of [ api.listNumberRanges, api.createNumberRange, api.setNumberRangeActive, api.getApacSettings, api.updateApacSettings ]) mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(apacUser([ "municipal_admin" ]));
    mocked(api.listNumberRanges).mockResolvedValue(RANGES);
    mocked(api.getApacSettings).mockResolvedValue(apacSettings());
    mocked(api.createNumberRange).mockResolvedValue(numberRange());
    mocked(api.setNumberRangeActive).mockResolvedValue(numberRange());
    mocked(api.updateApacSettings).mockResolvedValue(apacSettings({ authorization_moment: "after", version: 2 }));
  });
  const open = async () => { const out = renderWithProviders(<RegulationApacSettings today={TODAY26B} />); await screen.findByRole("row", { name: /4126200000015/ }); return out; };

  it("faixas: lista com o número inteiro e o que resta", async () => {
    await open();
    const apac = screen.getByRole("row", { name: /4126200000015/ });
    for (const t of [ "4126200000015", "4126200090009", "4126200000160", "8985", "ativa", "APAC geral (2)" ]) expect(within(apac).getByText(t)).not.toBeNull();
    const aih = screen.getByRole("row", { name: /4126100000503/ });
    expect(within(aih).getByText("inativa")).not.toBeNull();
    expect(within(aih).getByRole("button", { name: "Ativar" })).not.toBeNull();
    expect(within(apac).getByRole("button", { name: "Desativar" })).not.toBeNull();
  });

  it("faixa esgotada e faixa sem números: o null vira o traço, sem quebrar", async () => {
    mocked(api.listNumberRanges).mockResolvedValue([
      numberRange({ id: "nr3", next_number: 9001, remaining: 0, next_authorization_number: null }),
      numberRange({ id: "nr4", kind: "aih", fifth_digit: "1", remaining: 7, first_authorization_number: null, last_authorization_number: null, next_authorization_number: null })
    ]);
    renderWithProviders(<RegulationApacSettings today={TODAY26B} />);
    const exhausted = await screen.findByRole("row", { name: /4126200090009/ });
    expect(within(exhausted).getByText("4126200000015")).not.toBeNull();
    expect(within(exhausted).getAllByText("—")).toHaveLength(1);
    expect(within(exhausted).getByText("0")).not.toBeNull();
    const empty = screen.getAllByRole("row").find((r) => r.textContent?.includes("AIH geral (1)"))!;
    expect(within(empty).getAllByText("—")).toHaveLength(3);
    expect(within(empty).getByText("7")).not.toBeNull();
  });

  it("faixa: número inteiro colado, ordem, 5º dígito do tipo e sobreposição", async () => {
    await open();
    fill("4126200000015", "10");
    review();
    expect(await screen.findByText("digite só o sequencial (até 7 dígitos, depois do 5º dígito): o número inteiro do ofício da SES tem 13 dígitos")).not.toBeNull();
    expect(mocked(api.createNumberRange)).not.toHaveBeenCalled();
    type("Tipo", "aih");
    expect(Array.from((screen.getByLabelText("5º dígito") as HTMLSelectElement).options).map((o) => o.value)).toEqual([ "1", "5", "8" ]);
    fill("200", "100");
    review();
    expect(await screen.findByText("a faixa precisa de primeiro e último números de 1 a 9999999, com o primeiro menor ou igual ao último")).not.toBeNull();
    expect(mocked(api.createNumberRange)).not.toHaveBeenCalled();
    mocked(api.createNumberRange).mockRejectedValue(new ApiError(409, { error: "number_range_overlap" }, "x"));
    fill("1", "100");
    review();
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("esta faixa se sobrepõe a outra já cadastrada")).not.toBeNull();
    expect((screen.getByLabelText("Primeiro sequencial") as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText("Último sequencial") as HTMLInputElement).value).toBe("100");
    expect((screen.getByLabelText("Tipo") as HTMLSelectElement).value).toBe("aih");
  });

  it("cadastrar: step-up e um pedido; a faixa é relida", async () => {
    await open();
    fill("1", "10000");
    review();
    expect(await screen.findByText("Faixa APAC geral (2)/2026, do 1 ao 10000: 10000 números.")).not.toBeNull();
    const confirm = await screen.findByRole("button", { name: "Confirmar" });
    const reads = mocked(api.listNumberRanges).mock.calls.length;
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(mocked(api.createNumberRange)).toHaveBeenCalledWith({ kind: "apac", fifth_digit: "2", year: 2026, first_number: 1, last_number: 10000 }));
    expect(mocked(api.createNumberRange)).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Faixa cadastrada.")).not.toBeNull();
    await waitFor(() => expect(mocked(api.listNumberRanges).mock.calls.length).toBeGreaterThan(reads));
  });

  it("422 com path: a frase fica no campo e o digitado fica", async () => {
    mocked(api.createNumberRange).mockRejectedValue(new ApiError(422, { error: "invalid_request", path: "last_number" }, "x"));
    await open();
    fill("1", "10");
    review();
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("confira o campo: último sequencial")).not.toBeNull();
    expect((screen.getByLabelText("Último sequencial") as HTMLInputElement).value).toBe("10");
    expect(screen.queryByText("Faixa cadastrada.")).toBeNull();
  });

  it("desativar com step-up", async () => {
    await open();
    fireEvent.click(within(screen.getByRole("row", { name: /4126200000015/ })).getByRole("button", { name: "Desativar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mocked(api.setNumberRangeActive)).toHaveBeenCalledWith("nr1", false));
  });

  // Q75: o menu não depende mais do momento; a tela relê o momento salvo.
  it("momento: salva com a versão lida e relê o momento", async () => {
    renderWithProviders(<RegulationApacSettings today={TODAY26B} />);
    await screen.findByRole("row", { name: /4126200000015/ });
    expect((screen.getByRole("radio", { name: "antes do atendimento" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Antes: o número sai quando o regulador libera o acesso (modelo nacional).")).not.toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "depois do atendimento comprovado" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar momento" }));
    mocked(api.getApacSettings).mockResolvedValue(apacSettings({ authorization_moment: "after", version: 2 }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mocked(api.updateApacSettings)).toHaveBeenCalledWith({ authorization_moment: "after", expected_version: 1 }));
    expect(await screen.findByText("Momento salvo.")).not.toBeNull();
    await waitFor(() => expect((screen.getByRole("radio", { name: "depois do atendimento comprovado" }) as HTMLInputElement).checked).toBe(true));
    expect((screen.getByRole("button", { name: "Salvar momento" }) as HTMLButtonElement).disabled).toBe(true);
    // A próxima escolha tira o aviso (ele não fica ao lado de uma mudança ainda não salva).
    fireEvent.click(screen.getByRole("radio", { name: "antes do atendimento" }));
    expect(screen.queryByText("Momento salvo.")).toBeNull();
  });

  it("os radios do momento têm rótulo associado", async () => {
    renderWithProviders(<RegulationApacSettings today={TODAY26B} />);
    for (const name of [ "antes do atendimento", "depois do atendimento comprovado" ]) {
      const radio = await screen.findByRole("radio", { name }) as HTMLInputElement;
      expect(radio.id).not.toBe("");
      expect(document.querySelector(`label[for="${radio.id}"]`)?.textContent).toBe(name);
    }
  });

  it("momento: 409 relê uma vez, mantém a escolha e reenvia com a versão nova", async () => {
    await open();
    mocked(api.updateApacSettings).mockRejectedValueOnce(new ApiError(409, { error: "apac_settings_changed" }, "x"));
    mocked(api.getApacSettings).mockResolvedValue(apacSettings({ authorization_moment: "before", version: 5 }));
    fireEvent.click(screen.getByRole("radio", { name: "depois do atendimento comprovado" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar momento" }));
    const reads = mocked(api.getApacSettings).mock.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("o momento da autorização foi salvo por outra pessoa: foi relido; confira e salve de novo")).not.toBeNull();
    await waitFor(() => expect(mocked(api.getApacSettings).mock.calls.length).toBe(reads + 1));
    expect((screen.getByRole("radio", { name: "depois do atendimento comprovado" }) as HTMLInputElement).checked).toBe(true);
    expect(mocked(api.getApacSettings).mock.calls.length).toBe(reads + 1);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mocked(api.updateApacSettings)).toHaveBeenLastCalledWith({ authorization_moment: "after", expected_version: 5 }));
  });

  it("o regulador não chega aqui", async () => {
    mocked(api.fetchCurrentSession).mockResolvedValue(apacUser([ "care_regulator" ]));
    renderWithProviders(<RegulationApacSettings today={TODAY26B} />);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(mocked(api.listNumberRanges)).not.toHaveBeenCalled();
    expect(mocked(api.getApacSettings)).not.toHaveBeenCalled();
  });
});
