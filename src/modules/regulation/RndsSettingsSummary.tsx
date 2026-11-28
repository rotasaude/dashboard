// Resumo só de leitura das configurações do envio à RNDS (módulo 26c; Q13), para o regulador. Quem muda é o administrador da cidade, em
// "Prazos e lista do enfermeiro"; o admin vê o atalho em vez deste resumo. A leitura só pede `care_regulation` e não tem pessoa.
import { useQuery } from "@tanstack/react-query";
import { getRegulationRndsSettings } from "../../lib/api";
import { COLORS } from "../../lib/regulation";
import { DEFAULT_SIGTAP_TEXT, RNDS_SETTINGS_KEY, STATIC_QUERY, fmtSigtap, priorityLabel, regulationRndsError } from "../../lib/regulationRnds";
import { Panel } from "../../components/Panel";
import { alert, list, muted, stack } from "../exams/styles";
import { fieldBox } from "./styles";

const WHO_CHANGES = "Quem muda é o administrador da cidade, em Prazos e lista do enfermeiro.";

export function RndsSettingsSummary() {
  const settings = useQuery({
    queryKey: [ RNDS_SETTINGS_KEY ], queryFn: getRegulationRndsSettings, ...STATIC_QUERY, staleTime: 0, refetchOnMount: "always"
  });
  const s = settings.data;
  return (
    <Panel title="Como os pedidos vão à RNDS">
      <div style={{ ...stack, padding: 16 }}>
        {settings.isPending && <p className="mono" style={muted}>carregando…</p>}
        {settings.isError && <p role="alert" style={alert}>{regulationRndsError(settings.error)}</p>}
        {s && (
          <>
            <div style={fieldBox}>
              <span style={muted}>Caráter por cor</span>
              <ul style={list}>
                {COLORS.map((c) => <li key={c.key}>{`${c.label}: ${priorityLabel(s.priority_by_color[c.key])}`}</li>)}
              </ul>
            </div>
            <div style={fieldBox}>
              <span style={muted}>SIGTAP por especialidade</span>
              {Object.keys(s.specialty_sigtap).length > 0 && (
                <ul style={list}>
                  {Object.entries(s.specialty_sigtap).map(([ cbo, code ]) => <li key={cbo} className="mono">{`${cbo}: ${fmtSigtap(code)}`}</li>)}
                </ul>
              )}
              <p style={{ margin: 0, fontSize: 12.5 }}>{DEFAULT_SIGTAP_TEXT}</p>
            </div>
            <div style={fieldBox}>
              <span style={muted}>Pedidos regulados pelo estado</span>
              <span style={{ fontSize: 12.5 }}>{s.send_external ? "enviados" : "não enviados"}</span>
            </div>
            <p style={muted}>{WHO_CHANGES}</p>
          </>
        )}
      </div>
    </Panel>
  );
}
