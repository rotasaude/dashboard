// src/modules/consultation/RegulationRequestsField.laudo.test.tsx
// Módulo 26b: o pedido por laudo na lista da consulta (tipo, laudo em PDF, marcador da assinatura) e o rascunho por laudo em "Editar".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

vi.mock("../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/api")>()), fetchCurrentSession: vi.fn(),
  searchRegulationTargets: vi.fn(), listConsultationRegulationRequests: vi.fn(), createRegulationRequest: vi.fn(), updateRegulationRequest: vi.fn(),
  deleteRegulationRequest: vi.fn(), fetchRegulationLaudoPdf: vi.fn(), getApacOptions: vi.fn(), listCompatibleTargets: vi.fn() }));
import * as api from "../../lib/api";
import { ApiError, type SignatureFile } from "../../lib/api";
import { RegulationRequestsField } from "./RegulationRequestsField";
import { LAUDO_POPUP_BLOCKED } from "../regulation/openGuide";
import { renderWithProviders } from "../../test/campaignFixtures";
import { regRequest } from "../../test/regulationFixtures";
import { apacOptions, apacRequest, apacUser, laudo, ociRequest, procedures } from "../../test/regulationApacFixtures";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const fakeWindow = () => ({ opener: {}, location: { href: "" }, close: vi.fn() }) as unknown as Window;

describe("RegulationRequestsField — pedido por laudo (26b)", () => {
  beforeEach(() => {
    for (const fn of [ api.listConsultationRegulationRequests, api.updateRegulationRequest, api.fetchRegulationLaudoPdf, api.listCompatibleTargets ])
      mocked(fn).mockReset();
    mocked(api.fetchCurrentSession).mockResolvedValue(apacUser([ "health_professional" ]));
    mocked(api.getApacOptions).mockResolvedValue(apacOptions());
    mocked(api.listCompatibleTargets).mockResolvedValue([]);
  });
  const mount = (over: Partial<Parameters<typeof RegulationRequestsField>[0]> = {}) => renderWithProviders(
    <RegulationRequestsField consultationId="cs1" cbo="225142" cid10Allowed mode="addendum" searchDelayMs={0} onOpenGuide={vi.fn()} apac {...over} />);

  it("a linha mostra a Tag do tipo quando não é BPA", async () => {
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([ ociRequest({ status: "pending" }), regRequest({ id: "rr2", status: "pending" }) ]);
    mount();
    const oci = await screen.findByRole("listitem", { name: "OCI avaliação diagnóstica de cardiopatia" });
    expect(within(oci).getByText("OCI (cuidado integrado)")).not.toBeNull();
    const bpa = screen.getByRole("listitem", { name: "Cardiologia" });
    expect(within(bpa).queryByText(/BPA/)).toBeNull();
    expect(within(bpa).queryByRole("button", { name: "Laudo em PDF" })).toBeNull();
  });

  it("Laudo em PDF abre o laudo numa janela só, mesmo no duplo clique", async () => {
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([ ociRequest({ status: "authorized" }) ]);
    const open = vi.spyOn(window, "open").mockImplementation(() => fakeWindow());
    class FakeURL extends URL {}
    Object.assign(FakeURL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
    vi.stubGlobal("URL", FakeURL);
    let resolve: (f: SignatureFile) => void = () => undefined;
    mocked(api.fetchRegulationLaudoPdf).mockReturnValue(new Promise<SignatureFile>((r) => { resolve = r; }));
    mount();
    const button = await screen.findByRole("button", { name: "Laudo em PDF" });
    expect(screen.getByRole("button", { name: "Guia em PDF" })).not.toBeNull();
    fireEvent.click(button);
    fireEvent.click(button);
    resolve({ blob: new Blob([ "%PDF" ]), filename: null });
    await waitFor(() => expect(mocked(api.fetchRegulationLaudoPdf)).toHaveBeenCalledWith("rr1"));
    expect(mocked(api.fetchRegulationLaudoPdf)).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("404 → laudo não encontrado", async () => {
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([ ociRequest({ status: "authorized" }) ]);
    vi.spyOn(window, "open").mockImplementation(() => fakeWindow());
    mocked(api.fetchRegulationLaudoPdf).mockRejectedValue(new ApiError(404, { error: "not_found" }, "x"));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Laudo em PDF" }));
    expect((await screen.findByRole("alert")).textContent).toBe("laudo não encontrado");
  });

  it("janela bloqueada: a frase do pop-up do laudo, sem buscar o PDF", async () => {
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([ ociRequest({ status: "authorized" }) ]);
    vi.spyOn(window, "open").mockReturnValue(null);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Laudo em PDF" }));
    expect((await screen.findByRole("alert")).textContent).toBe(LAUDO_POPUP_BLOCKED);
    expect(mocked(api.fetchRegulationLaudoPdf)).not.toHaveBeenCalled();
  });

  it("marcador da assinatura do laudo; no papel, a frase de imprimir e assinar à mão", async () => {
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([
      ociRequest({ status: "pending", laudo: laudo({ signature: { mode: "manual" } }) }),
      ociRequest({ id: "rr2", status: "pending", target: { code: "0901010022", name: "OCI de oftalmologia" },
        laudo: laudo({ signature: { mode: "digital", verification: "valid", signer_name: "Dra. Helena Prado" } }) })
    ]);
    mount();
    const paper = await screen.findByRole("listitem", { name: "OCI avaliação diagnóstica de cardiopatia" });
    expect(within(paper).getByText("assinatura à mão (papel)")).not.toBeNull();
    expect(within(paper).getByText("sem certificado ou sem CPF do paciente: imprima o laudo e assine à mão")).not.toBeNull();
    const digital = screen.getByRole("listitem", { name: "OCI de oftalmologia" });
    expect(within(digital).getByText("assinada digitalmente")).not.toBeNull();
    expect(within(digital).queryByText(/imprima o laudo/)).toBeNull();
  });

  it("o rascunho por laudo abre em Editar com o instrumento, o laudo e os secundários", async () => {
    const draft = ociRequest({ status: "draft", requested_at: null, due_on: null, laudo: laudo({ findings: "ECG com alteração de ST" }) });
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([ draft ]);
    mocked(api.updateRegulationRequest).mockResolvedValue(draft);
    mount({ mode: "draft", onOpenGuide: undefined });
    fireEvent.click(await screen.findByRole("button", { name: "Editar o pedido de OCI avaliação diagnóstica de cardiopatia" }));
    expect((screen.getByLabelText("OCI (cuidado integrado)") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("CID-10 principal") as HTMLInputElement).value).toBe("I209");
    expect((screen.getByLabelText("Resumo clínico (laudo)") as HTMLTextAreaElement).value).toBe(laudo().clinical_summary);
    expect((screen.getByLabelText("Achados e exames (opcional)") as HTMLTextAreaElement).value).toBe("ECG com alteração de ST");
    expect(within(screen.getByRole("listitem", { name: "secundário 1" })).getByText(/Consulta médica/)).not.toBeNull();
    expect(within(screen.getByRole("listitem", { name: "secundário 2" })).getByText(/Eletrocardiograma/)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar pedido" }));
    await waitFor(() => expect(mocked(api.updateRegulationRequest)).toHaveBeenCalledWith("cs1", "rr1", expect.objectContaining({
      authorization_kind: "oci", laudo: { clinical_summary: laudo().clinical_summary, findings: "ECG com alteração de ST" },
      procedures: [ { sigtap_code: "0901010014", role: "principal", quantity: 1 }, { sigtap_code: "0301010072", role: "secondary", quantity: 1 },
        { sigtap_code: "0211020036", role: "secondary", quantity: 1 } ]
    })));
  });

  it("Q32: o rascunho APAC com 1 secundário, editado, mantém o secundário", async () => {
    const principal = { ...procedures()[0], sigtap_code: "0405050372", name: "Facoemulsificação com implante de lente intra-ocular dobrável" };
    const draft = apacRequest({ status: "draft", requested_at: null, due_on: null,
      procedures: [ principal, { ...procedures()[2], id: "rp9", sigtap_code: "0211060011", name: "Biometria ultrassônica" } ] });
    mocked(api.listConsultationRegulationRequests).mockResolvedValue([ draft ]);
    mocked(api.updateRegulationRequest).mockResolvedValue(draft);
    mount({ mode: "draft", onOpenGuide: undefined });
    fireEvent.click(await screen.findByRole("button", { name: /^Editar o pedido de Facoemulsificação/ }));
    expect((screen.getByLabelText("APAC (laudo)") as HTMLInputElement).checked).toBe(true);
    expect(within(screen.getByRole("listitem", { name: "secundário 1" })).getByText("Biometria ultrassônica")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar pedido" }));
    await waitFor(() => expect(mocked(api.updateRegulationRequest)).toHaveBeenCalledWith("cs1", "rr1", expect.objectContaining({
      authorization_kind: "apac",
      procedures: [ { sigtap_code: "0405050372", role: "principal", quantity: 1 }, { sigtap_code: "0211060011", role: "secondary", quantity: 1 } ]
    })));
  });
});
