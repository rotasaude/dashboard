// src/modules/regulation/apac/LaudoView.tsx
// Módulo 26b: o laudo no detalhe do pedido (Q13: só onde o api o manda, nunca na fila nem em lista). O CID principal é o `cid10`
// do pedido (Q6); na AIH, o caráter e a clínica. Os procedimentos em lista, com o que já foi realizado. Código novo aparece cru.
import type { CodeName, RegulationLaudo, RequestedProcedure } from "../../../lib/api";
import { characterLabel, fmtSigtap, namedCode, performedLabel } from "../../../lib/regulationApac";
import { KeyValue } from "../../../components/KeyValue";
import { grid, list, muted, stack, title } from "../../exams/styles";

const ROLE: Record<string, string> = { principal: "principal", secondary: "secundário" };
const roleLabel = (code: string): string => (Object.prototype.hasOwnProperty.call(ROLE, code) ? ROLE[code] : code);
const dash = (v: string | null | undefined) => (v && v.trim() !== "" ? v : "—");

// `clinics`: a lista do `tb_tipo_leito` (`apac_options.aih_clinics`); sem ela, a clínica aparece só pelo código.
export function LaudoView({ laudo, cid10, kind, procedures = [], clinics }: {
  laudo: RegulationLaudo; cid10: string | null; kind: string; procedures?: RequestedProcedure[]; clinics?: CodeName[];
}) {
  return (
    <section aria-label="Laudo" style={stack}>
      <h4 style={title}>Laudo</h4>
      <div style={grid}>
        <KeyValue k="CID-10 principal" v={dash(cid10)} />
        <KeyValue k="CID-10 secundário" v={dash(laudo.cid_secondary)} />
        {kind === "aih" && <KeyValue k="Caráter da internação" v={characterLabel(laudo.character)} mono={false} />}
        {kind === "aih" && <KeyValue k="Clínica" v={laudo.clinic ? namedCode(laudo.clinic, clinics) : "—"} mono={false} />}
      </div>
      <div>
        <p className="mono" style={muted}>Resumo clínico (laudo)</p>
        <p style={{ margin: 0, fontSize: 13, whiteSpace: "pre-wrap" }}>{laudo.clinical_summary}</p>
      </div>
      {laudo.findings && (
        <div>
          <p className="mono" style={muted}>Achados e exames</p>
          <p style={{ margin: 0, fontSize: 13, whiteSpace: "pre-wrap" }}>{laudo.findings}</p>
        </div>
      )}
      {procedures.length > 0 && (
        <div>
          <p className="mono" style={muted}>Procedimentos</p>
          <ol aria-label="Procedimentos" style={list}>
            {procedures.map((p) => (
              <li key={p.id}>
                <span className="mono">{fmtSigtap(p.sigtap_code)}</span>
                <span>{` ${p.name ?? "—"}`}</span>
                <span style={muted}>{` · ${roleLabel(p.role)} · quantidade ${p.quantity} · ${performedLabel(p)}`}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
