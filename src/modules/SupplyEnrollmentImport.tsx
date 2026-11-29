// "Importar pacientes dos programas" (módulo 27, Task 12; contrato §3; D14, Q12, Q28–Q32): o administrador municipal envia a planilha dos
// pacientes atuais dos programas, o api a confere (sem criar ninguém) e a tela mostra o relatório; depois ele aplica (step-up) ou descarta.
// O api não tem lista de importações: a tela abre a que acabou de enviar, e recarregar a página volta ao envio. O arquivo é conferido no
// navegador (extensão, 2 MB antes de ler, cabeçalho) e vai como JSON `{ file_base64 }`, sem o nome, chamando o api direto (nada no cache de
// mutações); depois do envio ele sai do estado. Sem polling, sem CPF, CNS ou CID na tela, na URL, no storage ou no console.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchSupplyEnrollmentImportTemplate, uploadSupplyEnrollmentImport } from "../lib/api";
import { PATIENT_SUPPLY_ENROLLMENTS_KEY, SUPPLY_ENROLLMENTS_KEY } from "../lib/supplies";
import { SUPPLIES_ERRORS, suppliesError } from "../lib/suppliesErrors";
import {
  SUPPLY_IMPORT_EXPIRY_NOTE, SUPPLY_IMPORT_NOTE, SUPPLY_IMPORT_VALUES_NOTE, fileProblem, headerProblem, readFirstLine
} from "../lib/supplyImport";
import { ActionButton } from "../components/ActionButton";
import { ConfirmButton } from "../components/ConfirmButton";
import { alert, box, fieldLabel, muted, row, stack, title } from "./exams/styles";
import { SuppliesGate } from "./supplies/SuppliesGate";
import { ImportReport } from "./supplies/ImportReport";
import { saveFile } from "./lab/saveFile";

const TEMPLATE_NAME = "pacientes-programas.csv";

export function SupplyEnrollmentImport({ onGoToSecurity }: { onGoToSecurity?(): void } = {}) {
  return (
    <SuppliesGate title="Importar pacientes dos programas" sub="planilha dos pacientes atuais, conferência e aplicação" allow={(r) => r.admin}>
      {() => <ImportBody onGoToSecurity={onGoToSecurity} />}
    </SuppliesGate>
  );
}

function ImportBody({ onGoToSecurity }: { onGoToSecurity?(): void }) {
  const client = useQueryClient();
  const [ openId, setOpenId ] = useState<string | null>(null);
  // A aplicação abre inscrições: as listas que estiverem em cache são relidas.
  const changed = () => {
    void client.invalidateQueries({ queryKey: [ SUPPLY_ENROLLMENTS_KEY ] });
    void client.invalidateQueries({ queryKey: [ PATIENT_SUPPLY_ENROLLMENTS_KEY ] });
  };
  return (
    <div style={stack}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink2)" }}>{SUPPLY_IMPORT_NOTE}</p>
        <p style={muted}>{SUPPLY_IMPORT_VALUES_NOTE}</p>
        <p style={muted}>{SUPPLY_IMPORT_EXPIRY_NOTE}</p>
      </div>
      <TemplateButton />
      <UploadForm onUploaded={setOpenId} />
      {openId && <ImportReport key={openId} importId={openId} onGoToSecurity={onGoToSecurity} onChanged={changed} />}
    </div>
  );
}

function TemplateButton() {
  const [ error, setError ] = useState<string | null>(null);
  async function download() {
    setError(null);
    try {
      const file = await fetchSupplyEnrollmentImportTemplate();
      saveFile(file, file.filename ?? TEMPLATE_NAME);
    } catch (err) {
      setError(suppliesError(err));
    }
  }
  return (
    <div style={row}>
      <ActionButton variant="secondary" onClick={download}>Baixar o modelo</ActionButton>
      {error && <p role="alert" style={alert}>{error}</p>}
    </div>
  );
}

// A planilha só vive aqui: conferida antes (nada sai se recusada), enviada no "enviar e conferir" e solta depois do envio.
function UploadForm({ onUploaded }: { onUploaded(id: string): void }) {
  const [ file, setFile ] = useState<File | null>(null);
  const [ problem, setProblem ] = useState<string | null>(null);
  const [ error, setError ] = useState<string | null>(null);
  const [ inputKey, setInputKey ] = useState(0);
  const [ sending, setSending ] = useState(false);
  const checking = useRef(0);
  // Um envio por vez: o duplo clique não manda a planilha duas vezes.
  const inFlight = useRef(false);

  async function choose(chosen: File | null) {
    const seq = ++checking.current;
    setFile(null); setError(null);
    // O tamanho antes de ler: acima do teto nada é lido.
    let found = fileProblem(chosen);
    if (!found && chosen) {
      try { found = headerProblem(await readFirstLine(chosen)); } catch { found = SUPPLIES_ERRORS.invalid_file; }
    }
    if (seq !== checking.current) return;
    setProblem(found);
    if (!found) setFile(chosen);
  }

  async function send() {
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setSending(true);
    try {
      const sent = await uploadSupplyEnrollmentImport(file);
      setFile(null); setProblem(null); setInputKey((k) => k + 1);
      onUploaded(sent.id);
    } catch (err) {
      // Nada é reenviado sozinho.
      setError(suppliesError(err));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <section aria-label="Enviar a planilha" style={box}>
      <h3 style={title}>Enviar a planilha</h3>
      <label style={fieldLabel}>
        Planilha (.csv separado por ponto e vírgula, até 2 MB)
        <input key={inputKey} type="file" accept=".csv,text/csv" aria-label="Planilha dos pacientes dos programas" disabled={sending}
          onChange={(e) => void choose(e.target.files?.[0] ?? null)} />
      </label>
      {problem && <p role="alert" style={alert}>{problem}</p>}
      {error && <p role="alert" style={alert}>{error}</p>}
      {file && (
        <div style={row}>
          <ConfirmButton label="enviar e conferir" variant="primary"
            question="Enviar a planilha para a conferência? Nenhuma inscrição é criada antes de aplicar." onConfirm={send} />
        </div>
      )}
    </section>
  );
}
