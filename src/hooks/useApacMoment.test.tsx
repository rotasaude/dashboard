import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/api")>()), getApacSettings: vi.fn() }));
import * as api from "../lib/api";
import { useApacMoment } from "./useApacMoment";

afterEach(cleanup);
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const wrapper = ({ children }: { children: ReactNode }) =>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

describe("useApacMoment", () => {
  it("lê o momento da autorização", async () => {
    mocked(api.getApacSettings).mockReset().mockResolvedValue({ authorization_moment: "after", version: 2 });
    const { result } = renderHook(() => useApacMoment(true, "u-1"), { wrapper });
    await waitFor(() => expect(result.current).toBe("after"));
  });
  it("enquanto a leitura pende, devolve loading", async () => {
    mocked(api.getApacSettings).mockReset().mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useApacMoment(true, "u-1"), { wrapper });
    await waitFor(() => expect(mocked(api.getApacSettings)).toHaveBeenCalled());
    expect(result.current).toBe("loading");
  });
  it("leitura recusada dá null", async () => {
    mocked(api.getApacSettings).mockReset().mockRejectedValue(new Error("403"));
    const { result } = renderHook(() => useApacMoment(true, "u-1"), { wrapper });
    await waitFor(() => expect(mocked(api.getApacSettings)).toHaveBeenCalled());
    await waitFor(() => expect(result.current).toBeNull());
  });
  it("desligado não lê", () => {
    mocked(api.getApacSettings).mockReset();
    const { result } = renderHook(() => useApacMoment(false, "u-1"), { wrapper });
    expect(mocked(api.getApacSettings)).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });
});
