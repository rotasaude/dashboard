// src/modules/RegulationApacExports.test.tsx: Remessa APAC (módulo 26b, Task 10): lista, baixar e gerar com step-up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listAllUnits: vi.fn(), listApacExports: vi.fn(), createApacExport: vi.fn(), fetchApacExportFile: vi.fn() }));
vi.mock("./lab/saveFile", () => ({ saveFile: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { REGULATION_NO_ROLE } from "../lib/regulation";
import { REGULATION_APAC_ERRORS } from "../lib/regulationApacErrors";
import { RegulationApacExports } from "./RegulationApacExports";
import { saveFile } from "./lab/saveFile";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacExport, apacUser } from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const UNITS = [ { id: "u2", name: "Ambulatório de Especialidades", kind: "ambulatory", active: true } ];

function setup(roles: string[] = [ "billing_clerk" ]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser(roles));
  return renderWithProviders(<RegulationApacExports today={TODAY26B} />);
}

beforeEach(() => {
  for (const fn of [ api.listAllUnits, api.listApacExports, api.createApacExport, api.fetchApacExportFile, saveFile ]) mocked(fn).mockReset();
  mocked(api.listAllUnits).mockResolvedValue(UNITS);
  mocked(api.listApacExports).mockResolvedValue([ apacExport() ]);
  mocked(api.createApacExport).mockResolvedValue(apacExport({ id: "ae2", version: 2 }));
});

describe("RegulationApacExports", () => {
  it("lista e baixar: nome do api ou por competência", async () => {
    setup();
    expect(await screen.findByText("3")).not.toBeNull();
    expect(screen.getByText("Dr. Caio Regulador")).not.toBeNull();
    const sha = screen.getByText("a".repeat(16));
    expect(sha.getAttribute("title")).toBe("a".repeat(64));
    expect(mocked(api.listApacExports)).toHaveBeenCalledWith({ healthUnitId: "u2", competence: "202612" });
    const file = { filename: "APAC-u2.txt" };
    mocked(api.fetchApacExportFile).mockResolvedValue(file);
    fireEvent.click(screen.getByRole("button", { name: "Baixar versão 1" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(file, "APAC-u2.txt"));
    expect(api.fetchApacExportFile).toHaveBeenCalledWith("ae1");
    mocked(api.fetchApacExportFile).mockResolvedValue({ filename: null });
    fireEvent.click(screen.getByRole("button", { name: "Baixar versão 1" }));
    await waitFor(() => expect(saveFile).toHaveBeenLastCalledWith({ filename: null }, "apac-202612-v1.txt"));
  });

  it("competência: a corrente e as passadas, sem as seguintes", async () => {
    setup();
    await screen.findByText("3");
    const options = Array.from((screen.getByLabelText("Competência") as HTMLSelectElement).options).map((o) => o.value);
    expect(options[0]).toBe("202612");
    expect(options).toHaveLength(13);
  });

  it("gerar: step-up, um pedido e releitura", async () => {
    setup();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    expect(screen.getByText(/OCI concluídas/)).not.toBeNull();
    const confirm = await screen.findByRole("button", { name: "Confirmar" });
    const reads = mocked(api.listApacExports).mock.calls.length;
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(api.createApacExport).toHaveBeenCalledWith("u2", "202612"));
    expect(api.createApacExport).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocked(api.listApacExports).mock.calls.length).toBeGreaterThan(reads));
  });

  it.each([ [ "settings_missing" ], [ "nothing_to_export" ], [ "not_own_provider" ] ])("recusa %s: a frase", async (code) => {
    mocked(api.createApacExport).mockRejectedValue(new ApiError(409, { error: code }, "x"));
    setup();
    await screen.findByText("3");
    fireEvent.click(screen.getByRole("button", { name: "Gerar remessa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(REGULATION_APAC_ERRORS[code])).not.toBeNull();
  });

  it("o faturista gera; o regulador não chega aqui", async () => {
    setup([ "care_regulator" ]);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(api.listApacExports).not.toHaveBeenCalled();
    cleanup();
    setup([ "billing_clerk" ]);
    expect(await screen.findByRole("button", { name: "Gerar remessa" })).not.toBeNull();
  });
});
