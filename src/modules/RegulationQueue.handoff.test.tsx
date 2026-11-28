import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), fetchCurrentSession: vi.fn(),
  listRegulationRequests: vi.fn(), countRegulationRequests: vi.fn(), getRegulationRequest: vi.fn() }));
import * as api from "../lib/api";
import { RegulationQueue } from "./RegulationQueue";
import { renderWithProviders } from "../test/campaignFixtures";
import { TODAY26, regCounts, regRequest, regUser } from "../test/regulationFixtures";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

describe("RegulationQueue — atalho até o pedido (26c)", () => {
  beforeEach(() => {
    for (const fn of [ api.listRegulationRequests, api.countRegulationRequests, api.getRegulationRequest ]) mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(regUser());
    mocked(api.countRegulationRequests).mockResolvedValue(regCounts());
    mocked(api.listRegulationRequests).mockResolvedValue({ requests: [ regRequest() ], next_before: null });
    mocked(api.getRegulationRequest).mockResolvedValue(regRequest({ id: "rr1" }));
  });

  it("com openRequestId, lê o pedido uma vez e mostra o detalhe", async () => {
    renderWithProviders(<RegulationQueue today={TODAY26} openRequestId="rr1" />);
    expect(await screen.findByRole("button", { name: /voltar/i })).not.toBeNull();
    expect(api.getRegulationRequest).toHaveBeenCalledTimes(1);
    expect(mocked(api.getRegulationRequest).mock.calls[0][0]).toBe("rr1");
  });

  it("sem openRequestId, nenhuma leitura de detalhe", async () => {
    renderWithProviders(<RegulationQueue today={TODAY26} />);
    await screen.findByRole("tab", { name: /Aguardando/ });
    expect(api.getRegulationRequest).not.toHaveBeenCalled();
  });
});
