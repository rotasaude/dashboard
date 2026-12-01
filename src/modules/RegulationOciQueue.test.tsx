// src/modules/RegulationOciQueue.test.tsx: Fila nominal da OCI (módulo 26b, Task 10): lista, baixar e gerar agora.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listOciQueueExports: vi.fn(), createOciQueueExport: vi.fn(), fetchOciQueueExportFile: vi.fn() }));
vi.mock("./lab/saveFile", () => ({ saveFile: vi.fn() }));
import * as api from "../lib/api";
import { ApiError } from "../lib/api";
import { REGULATION_NO_ROLE, regulationError } from "../lib/regulation";
import { RegulationOciQueue } from "./RegulationOciQueue";
import { saveFile } from "./lab/saveFile";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26B, apacUser, ociQueueExport } from "../test/regulationApacFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

function setup(roles: string[] = [ "municipal_admin" ]) {
  mocked(api.fetchCurrentSession).mockResolvedValue(apacUser(roles));
  return renderWithProviders(<RegulationOciQueue today={TODAY26B} />);
}

beforeEach(() => {
  for (const fn of [ api.listOciQueueExports, api.createOciQueueExport, api.fetchOciQueueExportFile, saveFile ]) mocked(fn).mockReset();
  mocked(api.listOciQueueExports).mockResolvedValue([ ociQueueExport() ]);
  mocked(api.createOciQueueExport).mockResolvedValue(ociQueueExport({ id: "oq2", version: 2 }));
});

describe("RegulationOciQueue", () => {
  it("lista e baixar: nome do api ou por competência", async () => {
    setup();
    expect(await screen.findByText("b".repeat(16))).not.toBeNull();
    expect(screen.getByText(/e-SUS Captação de Filas/)).not.toBeNull();
    expect(screen.getByText("b".repeat(16)).getAttribute("title")).toBe("b".repeat(64));
    const file = { filename: "fila.csv" };
    mocked(api.fetchOciQueueExportFile).mockResolvedValue(file);
    fireEvent.click(screen.getByRole("button", { name: "Baixar" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(file, "fila.csv"));
    expect(api.fetchOciQueueExportFile).toHaveBeenCalledWith("oq1");
    mocked(api.fetchOciQueueExportFile).mockResolvedValue({ filename: null });
    fireEvent.click(screen.getByRole("button", { name: "Baixar" }));
    await waitFor(() => expect(saveFile).toHaveBeenLastCalledWith({ filename: null }, "fila-oci-202612.csv"));
  });

  it("gerar agora: step-up e um pedido; a lista é relida", async () => {
    setup();
    await screen.findByText("b".repeat(16));
    fireEvent.click(screen.getByRole("button", { name: "Gerar agora" }));
    const confirm = await screen.findByRole("button", { name: "Confirmar" });
    const reads = mocked(api.listOciQueueExports).mock.calls.length;
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(api.createOciQueueExport).toHaveBeenCalledWith("202612"));
    expect(api.createOciQueueExport).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocked(api.listOciQueueExports).mock.calls.length).toBeGreaterThan(reads));
  });

  it("api sem o recurso (404/501): a frase, sem quebrar a tela", async () => {
    const e = new ApiError(501, { error: "not_implemented" }, "x");
    mocked(api.listOciQueueExports).mockRejectedValue(e);
    setup();
    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(screen.getByText(regulationError(e))).not.toBeNull();
    expect(screen.getByRole("button", { name: "Gerar agora" })).not.toBeNull();
  });

  it("a competência do select é a que vai gerar", async () => {
    setup();
    await screen.findByText("b".repeat(16));
    fireEvent.change(screen.getByLabelText("Competência a gerar"), { target: { value: "202611" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerar agora" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.createOciQueueExport).toHaveBeenCalledWith("202611"));
  });

  it("só o admin", async () => {
    setup([ "billing_clerk" ]);
    expect(await screen.findByText(REGULATION_NO_ROLE)).not.toBeNull();
    expect(api.listOciQueueExports).not.toHaveBeenCalled();
  });
});
