// src/lib/timeline.supplies.test.ts
// Módulo 27 insumos (Task 6; A4): a inscrição na linha do tempo chega com status "recorded", título e resumo prontos.
import { describe, expect, it } from "vitest";
import { TIMELINE_KINDS, statusLabel, timelineKindLabel, timelineKinds } from "./timeline";

describe("inscrição em programa de insumos na linha do tempo (módulo 27)", () => {
  it("o filtro só aparece com `supplies`; com tudo ligado, todos os tipos", () => {
    expect(timelineKinds(true, true, true, true, true, true, true, true, true).map((k) => k.key)).not.toContain("supply_enrollment");
    expect(timelineKinds(false, false, false, false, false, false, false, false, false, true).map((k) => k.key)).toContain("supply_enrollment");
    expect(timelineKinds(true, true, true, true, true, true, true, true, true, true)).toEqual(TIMELINE_KINDS);
  });

  it("o rótulo do tipo", () => {
    expect(timelineKindLabel("supply_enrollment")).toBe("Programa de insumos");
  });

  it("A4: o status do api é `recorded` (já traduzido); um status futuro volta cru", () => {
    expect(statusLabel("recorded")).toBe("registrado");
    expect(statusLabel("reopened")).toBe("reopened");
  });
});
