// RegulationApacExports (módulo 26b, Task 10): arquivo da APAC da rede própria por unidade e competência. Lista as versões geradas,
// baixa uma (o api grava a trilha) e gera nova (step-up). Só entram as APAC com procedimento realizado e as OCI concluídas (Q23).
// Nada de laudo ou CID: a lista traz só contagem e conferência (SHA-256). Q46/Q47: as APAC deixadas fora do arquivo (o `skipped` do POST,
// ou do 422 `nothing_to_export`) aparecem em "APAC fora desta remessa", uma linha por autorização com a frase do motivo (código novo cru).
// Q74: a linha mostra a referência do pedido e o principal (SIGTAP formatado), nunca dado do paciente; item de api sem a Q74 (só a
// autorização e o motivo) mostra o id da autorização.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createApacExport, fetchApacExportFile, listAllUnits, listApacExports } from "../lib/api";
import type { ApacExport, ApacExportSkipped } from "../lib/api";
import { competenceLabel, competenceOptions } from "../lib/competence";
import { cityIsoDate, fmtDateTime } from "../lib/format";
import { APAC_EXPORTS_KEY, STATIC_QUERY, apacExportError, fmtSigtap, regulationApacError, skippedOf, skippedReasonText } from "../lib/regulationApac";
import { Panel } from "../components/Panel";
import { DataTable } from "../components/DataTable";
import { SensitiveAction } from "../components/SensitiveAction";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../components/formStyles";
import { saveFile } from "./lab/saveFile";
import { alert, box, fieldLabel, muted, okText, row, stack, title } from "./exams/styles";
import { ApacGate } from "./regulation/apac/ApacGate";

const UNITS_KEY = "regulationExportUnits";
export const APAC_GENERATE_NOTE = "Gera o arquivo das APAC emitidas para esta unidade com procedimento realizado nesta competência e das OCI concluídas nela. Confira no VERSIA antes de usar.";
const GENERATED_TEXT = "Remessa gerada.";
const EMPTY_TEXT = "nenhuma remessa gerada para esta unidade nesta competência";
export const SKIPPED_TITLE = "APAC fora desta remessa";
const CHOOSE_UNIT_TEXT = "escolha a unidade";

export function RegulationApacExports({ today, onGoToSecurity }: { today?: string; onGoToSecurity?: () => void } = {}) {
  return (
    <ApacGate title="Remessa APAC" sub="arquivo da APAC da rede própria por competência" allow={(r) => r.admin || r.clerk}>
      {() => <Body today={today ?? cityIsoDate()} onGoToSecurity={onGoToSecurity} />}
    </ApacGate>
  );
}

function Body({ today, onGoToSecurity }: { today: string; onGoToSecurity?: () => void }) {
  const qc = useQueryClient();
  const competences = competenceOptions(today, null);
  const [ competence, setCompetence ] = useState(competences[0]);
  const [ chosen, setChosen ] = useState("");
  const [ generating, setGenerating ] = useState(false);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ failure, setFailure ] = useState<string | null>(null);
  const [ downloading, setDownloading ] = useState(false);
  // As deixadas de fora na última geração (desta unidade e competência); trocar uma das duas as tira.
  const [ skipped, setSkipped ] = useState<ApacExportSkipped[]>([]);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const units = useQuery({ queryKey: [ UNITS_KEY ], queryFn: listAllUnits, ...STATIC_QUERY });
  const list = (units.data ?? []).filter((u) => u.active);
  const unitId = list.some((u) => u.id === chosen) ? chosen : "";
  const unitName = list.find((u) => u.id === unitId)?.name ?? "";
  const exports = useQuery({
    queryKey: [ APAC_EXPORTS_KEY, unitId, competence ],
    queryFn: () => listApacExports({ healthUnitId: unitId, competence }),
    enabled: unitId !== "", ...STATIC_QUERY
  });
  const items = exports.data ?? [];

  async function download(x: ApacExport) {
    if (busy.current) return;
    busy.current = true;
    setDownloading(true);
    setFailure(null);
    try {
      const file = await fetchApacExportFile(x.id);
      saveFile(file, file.filename ?? `apac-${x.competence}-v${x.version}.txt`);
    } catch (err) {
      if (alive.current) setFailure(regulationApacError(err));
    } finally {
      busy.current = false;
      if (alive.current) setDownloading(false);
    }
  }

  return (
    <Panel title="Remessa APAC" sub="uma versão nova a cada geração">
      <div style={stack}>
        <div style={row}>
          <label style={fieldLabel}>Unidade
            <select value={unitId} style={inputStyle} onChange={(e) => { setChosen(e.target.value); setNotice(null); setSkipped([]); }}>
              <option value="">escolha…</option>
              {list.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label style={fieldLabel}>Competência
            <select value={competence} style={inputStyle} onChange={(e) => { setCompetence(e.target.value); setNotice(null); setSkipped([]); }}>
              {competences.map((c) => <option key={c} value={c}>{competenceLabel(c)}</option>)}
            </select>
          </label>
        </div>
        {units.isError && <p role="alert" style={alert}>{regulationApacError(units.error)}</p>}
        {notice && <p role="status" style={okText}>{notice}</p>}
        {failure && <p role="alert" style={alert}>{failure}</p>}
        {exports.isError && <p role="alert" style={alert}>{regulationApacError(exports.error)}</p>}
        <div style={row}>
          <button type="button" disabled={generating || unitId === ""} style={generating || unitId === "" ? disabledButtonStyle : buttonStyle}
            onClick={() => { setNotice(null); setFailure(null); setSkipped([]); setGenerating(true); }}>Gerar remessa</button>
        </div>
        {generating && (
          <SensitiveAction
            key={`${unitId}-${competence}`}
            title={`Gerar remessa de ${competenceLabel(competence)} para ${unitName}`}
            description={APAC_GENERATE_NOTE}
            requiresStepUp
            run={async () => {
              setSkipped([]);
              try {
                const created = await createApacExport(unitId, competence);
                if (alive.current) setSkipped(created.skipped ?? []);
              } catch (err) {
                if (alive.current) setSkipped(skippedOf(err));
                throw err;
              }
              await qc.invalidateQueries({ queryKey: [ APAC_EXPORTS_KEY ] });
            }}
            onDone={() => { setGenerating(false); setNotice(GENERATED_TEXT); }}
            onCancel={() => setGenerating(false)}
            onGoToSecurity={onGoToSecurity}
            translateError={apacExportError}
          />
        )}
        {skipped.length > 0 && (
          <section aria-label={SKIPPED_TITLE} style={box}>
            <h4 style={title}>{SKIPPED_TITLE}</h4>
            <DataTable<ApacExportSkipped>
              label={SKIPPED_TITLE}
              cols={[
                { label: "Pedido", w: "1fr", card: "title", render: (x) => (
                  <span className="mono" style={{ wordBreak: "break-all" }}>{x.request_ref ?? x.authorization_id}</span>
                ) },
                { label: "Procedimento principal", w: "1fr", render: (x) => <span className="mono">{x.sigtap_code ? fmtSigtap(x.sigtap_code) : "—"}</span> },
                { label: "Motivo", w: "2fr", render: (x) => skippedReasonText(x.reason) }
              ]}
              rows={skipped} rowKey={(x) => `${x.authorization_id}-${x.reason}`} empty=""
            />
          </section>
        )}
        {exports.isPending && unitId !== "" ? <p className="mono" style={muted}>carregando…</p>
          : (
            <DataTable<ApacExport>
              cols={[
                { label: "Versão", w: "0.6fr", card: "title", render: (x) => String(x.version) },
                { label: "Gerada em", w: "1.2fr", render: (x) => fmtDateTime(x.generated_at) },
                { label: "Por", w: "1.2fr", render: (x) => x.generated_by?.name ?? "—" },
                { label: "APAC", w: "0.6fr", render: (x) => String(x.apacs) },
                { label: "Conferência (SHA-256)", w: "1.6fr", render: (x) => <span className="mono" title={x.sha256}>{x.sha256.slice(0, 16)}</span> },
                { label: "", w: "auto", align: "right", card: "actions", render: (x) => (
                  <button type="button" disabled={downloading} style={downloading ? disabledButtonStyle : secondaryButtonStyle}
                    onClick={() => { void download(x); }}>{`Baixar versão ${x.version}`}</button>
                ) }
              ]}
              rows={items}
              rowKey={(x) => x.id}
              empty={unitId === "" ? CHOOSE_UNIT_TEXT : EMPTY_TEXT}
            />
          )}
      </div>
    </Panel>
  );
}
