// src/modules/Integrations.rndsRegulation.test.tsx
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders, sessionWith } from "../test/campaignFixtures";
import { rndsRegulationCredential } from "../test/regulationRndsFixtures";
import * as api from "../lib/api";
import { Integrations } from "./Integrations";

vi.mock("../lib/api", async (orig) => ({ ...(await orig<typeof api>()), fetchCurrentSession: vi.fn(), getIntegrations: vi.fn(),
  setRndsRegulationCredential: vi.fn(), checkIntegrationCredential: vi.fn() }));
const ROW = "RNDS — regulação (certificado A1)";
const pfx = (name = "secretaria.pfx", size = 3000) => new File([ new Uint8Array(size) ], name, { type: "application/x-pkcs12" });
const feature = (missing: string[]) => ({ key: "rnds_regulation", enabled: true, usable: false, missing });

function mockIntegrations(credential = rndsRegulationCredential(), missing: string[] = []) {
  vi.mocked(api.getIntegrations).mockResolvedValue({ record_mode: "record", pec_url_set: true, ibge_code_set: true,
    credentials: [ credential ], features: [ feature(missing) ] });
}

beforeEach(() => {
  vi.mocked(api.fetchCurrentSession).mockResolvedValue(sessionWith([ "municipal_admin" ], { features: [ "care_regulation" ] }));
  mockIntegrations();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function fill(o: { file?: File; cnes?: string; requester?: string; cns?: string } = {}) {
  fireEvent.change(screen.getByLabelText("Certificado A1"), { target: { files: [ o.file ?? pfx() ] } });
  fireEvent.change(screen.getByLabelText("CNES solicitante"), { target: { value: o.cnes ?? "2384310" } });
  fireEvent.change(screen.getByLabelText("Identificador do solicitante (DATASUS)"), { target: { value: o.requester ?? "12345" } });
  fireEvent.change(screen.getByLabelText("CNS do responsável pelo envio"), { target: { value: o.cns ?? "898 0011 6066 0761" } });
}
async function openStep2(o = {}) {
  renderWithProviders(<Integrations />);
  fireEvent.click(await screen.findByRole("button", { name: `Cadastrar — ${ROW}` }));
  fill(o);
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  return await screen.findByLabelText("Senha do certificado");
}

describe("credencial RNDS da regulação (26c)", () => {
  it("a linha aparece com Cadastrar", async () => {
    renderWithProviders(<Integrations />);
    expect(await screen.findByText(ROW)).not.toBeNull();
    expect(screen.getByRole("button", { name: `Cadastrar — ${ROW}` })).not.toBeNull();
  });

  it("os quatro campos recusam antes do step-up", async () => {
    renderWithProviders(<Integrations />);
    fireEvent.click(await screen.findByRole("button", { name: `Cadastrar — ${ROW}` }));
    expect(screen.getByText(/Pode ser o mesmo certificado da vacina/)).not.toBeNull();
    fill({ file: pfx("certificado.cer"), cnes: "238431", requester: "BRRNDS-12345", cns: "898001160660760" });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByText("o certificado A1 é um arquivo .pfx ou .p12")).not.toBeNull();
    expect(screen.getByText("o CNES solicitante tem 7 dígitos")).not.toBeNull();
    expect(screen.getByText("o identificador do solicitante tem só dígitos, como o DATASUS informou")).not.toBeNull();
    expect(screen.getByText("o CNS do responsável tem 15 dígitos e precisa ser válido")).not.toBeNull();
    expect(screen.queryByLabelText("Senha do certificado")).toBeNull();
  });

  it("com tudo certo, a senha vai no step-up e o CNS vai só com dígitos", async () => {
    vi.mocked(api.setRndsRegulationCredential).mockResolvedValue(rndsRegulationCredential({ set: true, set_at: "2026-11-26T10:00:00-03:00", set_by: "admin" }));
    const file = pfx();
    fireEvent.change(await openStep2({ file }), { target: { value: " s3nh@ " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar certificado" }));
    await waitFor(() => expect(api.setRndsRegulationCredential).toHaveBeenCalledWith(file, " s3nh@ ", "2384310", "12345", "898001160660761"));
    expect(await screen.findByText(/Certificado da regulação salvo\. Teste a conexão/)).not.toBeNull();
    expect(screen.queryByText(/s3nh@/)).toBeNull();
    expect(screen.queryByText(/secretaria\.pfx/)).toBeNull();
  });

  it("nenhuma chave do queryClient carrega a senha, o identificador ou o CNS", async () => {
    vi.mocked(api.setRndsRegulationCredential).mockResolvedValue(rndsRegulationCredential({ set: true }));
    const { client } = renderWithProviders(<Integrations />);
    fireEvent.click(await screen.findByRole("button", { name: `Cadastrar — ${ROW}` }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.change(await screen.findByLabelText("Senha do certificado"), { target: { value: "s3nh@" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar certificado" }));
    await waitFor(() => expect(api.setRndsRegulationCredential).toHaveBeenCalled());
    const keys = JSON.stringify(client.getQueryCache().getAll().map((q) => q.queryKey));
    expect(keys).not.toMatch(/s3nh@|12345|898001160660761|898 0011/);
  });

  it("Testar conexão chama o teste genérico da regulação", async () => {
    mockIntegrations(rndsRegulationCredential({ set: true, set_at: "2026-11-26T10:00:00-03:00" }));
    vi.mocked(api.checkIntegrationCredential).mockResolvedValue(rndsRegulationCredential({ set: true, last_check_status: "ok", last_check_at: "2026-11-26T11:00:00-03:00" }));
    renderWithProviders(<Integrations />);
    fireEvent.click(await screen.findByRole("button", { name: `Testar conexão — ${ROW}` }));
    await waitFor(() => expect(api.checkIntegrationCredential).toHaveBeenCalledWith("rnds_regulation"));
  });

  it("a linha não abre o formulário de usuário e senha", async () => {
    renderWithProviders(<Integrations />);
    fireEvent.click(await screen.findByRole("button", { name: `Cadastrar — ${ROW}` }));
    expect(screen.queryByLabelText("Usuário")).toBeNull();
    expect(screen.getByLabelText("Certificado A1")).not.toBeNull();
  });

  it("pendências em português", async () => {
    mockIntegrations(rndsRegulationCredential(), [ "credential_missing:rnds_regulation", "rnds_sending_disabled", "uf_missing" ]);
    renderWithProviders(<Integrations />);
    expect(await screen.findByText(`cadastre a credencial do ${ROW}, no quadro Credenciais`)).not.toBeNull();
    expect(screen.getByText("ligue antes um dos envios à RNDS (vacina ou regulação)")).not.toBeNull();
    expect(screen.getByText("falta a UF da cidade (quem cadastra é o operador da plataforma)")).not.toBeNull();
  });

  it("422 invalid_requester_id do api aparece no step-up com a frase", async () => {
    vi.mocked(api.setRndsRegulationCredential).mockRejectedValue(new api.ApiError(422, { error: "invalid_requester_id" }, "422"));
    fireEvent.change(await openStep2(), { target: { value: "s3nh@" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar certificado" }));
    expect(await screen.findByText("o identificador do solicitante tem só dígitos, como o DATASUS informou")).not.toBeNull();
  });
});
