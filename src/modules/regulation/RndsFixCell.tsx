// Atalhos de uma linha do envio à RNDS (módulo 26c): um botão por `FixAction` com alvo e o texto de quem corrige quando não há alvo.
// Os alvos vêm de `fixActions` (motivo e papel); nenhum leva dado de pessoa, só ids.
import type { RegulationRndsSync } from "../../lib/api";
import { fixActions, type FixTarget, type RndsRoles } from "../../lib/regulationRnds";
import { secondaryButtonStyle } from "../../components/formStyles";
import { muted } from "../exams/styles";

export function RndsFixCell({ item, roles, onGoTo }: { item: RegulationRndsSync; roles: RndsRoles; onGoTo?(t: FixTarget): void }) {
  const actions = fixActions(item, roles);
  if (actions.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      {actions.map((a) => "label" in a
        ? <button key={`${a.label}:${JSON.stringify(a.target)}`} type="button" style={secondaryButtonStyle} onClick={() => onGoTo?.(a.target)}>{a.label}</button>
        : <span key={a.text} style={muted}>{a.text}</span>)}
    </div>
  );
}
