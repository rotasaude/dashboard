// RegulationOciQueue (módulo 26b, Task 10): fila nominal da OCI no formato do e-SUS Captação de Filas (plano B até o Ministério
// confirmar o canal). O api desta lista está parado (Task 14): 404/501 ou erro desconhecido mostram a frase genérica, sem quebrar.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createOciQueueExport, fetchOciQueueExportFile, listOciQueueExports } from "../lib/api";
import type { OciQueueExport } from "../lib/api";
import { competenceLabel, competenceOptions } from "../lib/competence";
import { cityIsoDate, fmtDateTime } from "../lib/format";
import { OCI_QUEUE_EXPORTS_KEY, STATIC_QUERY, regulationApacError } from "../lib/regulationApac";
import { Panel } from "../components/Panel";
import { DataTable } from "../components/DataTable";
import { SensitiveAction } from "../components/SensitiveAction";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../components/formStyles";
import { saveFile } from "./lab/saveFile";
import { alert, fieldLabel, muted, okText, row, stack } from "./exams/styles";
import { ApacGate } from "./regulation/apac/ApacGate";

export const OCI_QUEUE_NOTE = "Os pedidos de OCI já vão ao MIRA pelo envio à RNDS. Este arquivo, no formato do e-SUS Captação de Filas, é o plano B até o Ministério confirmar o canal. Ele sai sozinho no 1º dia útil; envie até o 5º dia útil.";
const GENERATED_TEXT = "Fila gerada.";
const EMPTY_TEXT = "nenhuma fila gerada ainda";

export function RegulationOciQueue({ today, onGoToSecurity }: { today?: string; onGoToSecurity?: () => void } = {}) {
  return (
    <ApacGate title="Fila nominal da OCI" sub="lista mensal da OCI para o Ministério" allow={(r) => r.admin}>
      {() => <Body today={today ?? cityIsoDate()} onGoToSecurity={onGoToSecurity} />}
    </ApacGate>
  );
}

function Body({ today, onGoToSecurity }: { today: string; onGoToSecurity?: () => void }) {
  const qc = useQueryClient();
  const competences = competenceOptions(today, null);
  const [ competence, setCompetence ] = useState(competences[0]);
  const [ generating, setGenerating ] = useState(false);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ failure, setFailure ] = useState<string | null>(null);
  const [ downloading, setDownloading ] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const exports = useQuery({ queryKey: [ OCI_QUEUE_EXPORTS_KEY ], queryFn: listOciQueueExports, ...STATIC_QUERY });
  const items = exports.data ?? [];

  async function download(x: OciQueueExport) {
    if (busy.current) return;
    busy.current = true;
    setDownloading(true);
    setFailure(null);
    try {
      const file = await fetchOciQueueExportFile(x.id);
      saveFile(file, file.filename ?? `fila-oci-${x.competence}.csv`);
    } catch (err) {
      if (alive.current) setFailure(regulationApacError(err));
    } finally {
      busy.current = false;
      if (alive.current) setDownloading(false);
    }
  }

  return (
    <Panel title="Fila nominal da OCI" sub="uma versão nova a cada geração">
      <div style={stack}>
        <p style={muted}>{OCI_QUEUE_NOTE}</p>
        <div style={row}>
          <label style={fieldLabel}>Competência a gerar
            <select value={competence} style={inputStyle} onChange={(e) => { setCompetence(e.target.value); setNotice(null); }}>
              {competences.map((c) => <option key={c} value={c}>{competenceLabel(c)}</option>)}
            </select>
          </label>
          <button type="button" disabled={generating} style={generating ? disabledButtonStyle : buttonStyle}
            onClick={() => { setNotice(null); setFailure(null); setGenerating(true); }}>Gerar agora</button>
        </div>
        {notice && <p role="status" style={okText}>{notice}</p>}
        {failure && <p role="alert" style={alert}>{failure}</p>}
        {exports.isError && <p role="alert" style={alert}>{regulationApacError(exports.error)}</p>}
        {generating && (
          <SensitiveAction
            key={competence}
            title={`Gerar a fila de ${competenceLabel(competence)}`}
            description="Gera agora a lista nominal das OCI desta competência. Confira antes de enviar."
            requiresStepUp
            run={async () => {
              await createOciQueueExport(competence);
              await qc.invalidateQueries({ queryKey: [ OCI_QUEUE_EXPORTS_KEY ] });
            }}
            onDone={() => { setGenerating(false); setNotice(GENERATED_TEXT); }}
            onCancel={() => setGenerating(false)}
            onGoToSecurity={onGoToSecurity}
            translateError={regulationApacError}
          />
        )}
        {exports.isPending ? <p className="mono" style={muted}>carregando…</p>
          : (
            <DataTable<OciQueueExport>
              cols={[
                { label: "Competência", w: "1fr", card: "title", render: (x) => competenceLabel(x.competence) },
                { label: "Versão", w: "0.6fr", render: (x) => String(x.version) },
                { label: "Gerada em", w: "1.2fr", render: (x) => fmtDateTime(x.generated_at) },
                { label: "Pedidos", w: "0.7fr", render: (x) => String(x.rows) },
                { label: "Conferência (SHA-256)", w: "1.6fr", render: (x) => <span className="mono" title={x.sha256}>{x.sha256.slice(0, 16)}</span> },
                { label: "", w: "auto", align: "right", card: "actions", render: (x) => (
                  <button type="button" disabled={downloading} style={downloading ? disabledButtonStyle : secondaryButtonStyle}
                    onClick={() => { void download(x); }}>Baixar</button>
                ) }
              ]}
              rows={items}
              rowKey={(x) => x.id}
              empty={EMPTY_TEXT}
            />
          )}
      </div>
    </Panel>
  );
}
