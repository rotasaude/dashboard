// src/modules/regulation/apac/ProceduresField.tsx
// Módulo 26b: os procedimentos do pedido por laudo. O principal é o alvo, com a quantidade (padrão 1). Na OCI, os secundários
// previstos vêm da lista dos compatíveis com o principal na SIGTAP (Q28, `GET /regulation/targets/compatible`); o api confere de novo
// no envio (`incompatible_secondary`). As recusas usam o índice de `procedures[i]` do corpo: 0 é o principal (e o que vale para o pedido
// inteiro, como as regras da OCI, acima dos secundários); i ≥ 1 é a linha i dos secundários.
import { useRef, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { listCompatibleTargets, type AuthorizationKind, type RegulationTarget } from "../../../lib/api";
import { COMPATIBLE_TARGETS_KEY, fmtSigtap, regulationApacError, type ProcedureLine } from "../../../lib/regulationApac";
import { inputStyle, secondaryButtonStyle } from "../../../components/formStyles";
import { alert, legend, muted, row } from "../../exams/styles";
import { fieldProblem } from "./LaudoFields";

export function ProceduresField({ kind, principal, principalQty, lines, problems, onChange, onPrincipalQty, fieldRef }: {
  kind: AuthorizationKind; principal: { code: string; name: string }; principalQty: string; lines: ProcedureLine[];
  problems: { index: number; text: string }[];
  onChange(lines: ProcedureLine[]): void; onPrincipalQty(qty: string): void; fieldRef(index: number): (el: HTMLElement | null) => void;
}) {
  const [ adding, setAdding ] = useState(false);
  const seq = useRef(0);
  const compatible = useQuery({
    queryKey: [ COMPATIBLE_TARGETS_KEY, principal.code ], queryFn: () => listCompatibleTargets(principal.code), enabled: adding && kind === "oci",
    staleTime: 5 * 60_000, retry: false, refetchOnReconnect: false, refetchOnWindowFocus: false
  });
  const at = (index: number) => problems.filter((p) => p.index === index).map((p, i) => <p key={i} style={fieldProblem}>{p.text}</p>);
  const setLine = (i: number, quantity: string) => onChange(lines.map((l, j) => (j === i ? { ...l, quantity } : l)));
  const add = (t: RegulationTarget) => {
    seq.current += 1;
    onChange([ ...lines, { key: `${t.code}-${seq.current}`, code: t.code, name: t.name, quantity: "1" } ]);
    setAdding(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={row}>
        <span className="mono" style={muted}>{fmtSigtap(principal.code)}</span>
        <span style={{ fontSize: 13 }}>{principal.name}</span>
        <input aria-label="Quantidade do principal" ref={fieldRef(0)} value={principalQty} inputMode="numeric" style={qtyStyle}
          onChange={(e) => onPrincipalQty(e.target.value)} />
      </div>
      {at(0)}
      {kind === "oci" && (
        <>
          <strong style={legend}>Secundários previstos</strong>
          <p style={muted}>Pelo menos 2 secundários, um deles consulta ou teleconsulta. O regulador marca cada um como realizado.</p>
          {lines.length > 0 && (
            <ul style={listStyle}>
              {lines.map((l, i) => (
                <li key={l.key} aria-label={`secundário ${i + 1}`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={row}>
                    <span className="mono" style={muted}>{fmtSigtap(l.code)}</span>
                    <span style={{ fontSize: 13 }}>{l.name ?? "—"}</span>
                    <input aria-label={`Quantidade do secundário ${i + 1}`} ref={fieldRef(i + 1)} value={l.quantity} inputMode="numeric" style={qtyStyle}
                      onChange={(e) => setLine(i, e.target.value)} />
                    <button type="button" style={secondaryButtonStyle} onClick={() => onChange(lines.filter((_, j) => j !== i))}>Retirar</button>
                  </div>
                  {at(i + 1)}
                </li>
              ))}
            </ul>
          )}
          <div>
            <button type="button" style={secondaryButtonStyle} onClick={() => setAdding((v) => !v)}>Acrescentar secundário</button>
          </div>
          {adding && compatible.isPending && <p className="mono" style={muted}>buscando…</p>}
          {adding && compatible.isError && <p role="alert" style={alert}>{regulationApacError(compatible.error)}</p>}
          {adding && compatible.isSuccess && compatible.data.length === 0 && <p style={muted}>nenhum resultado</p>}
          {adding && compatible.isSuccess && compatible.data.length > 0 && (
            <ul aria-label="secundários compatíveis" style={listStyle}>
              {compatible.data.map((t) => (
                <li key={t.code}>
                  <button type="button" style={{ ...secondaryButtonStyle, width: "100%", textAlign: "left" }} onClick={() => add(t)}>
                    {`${fmtSigtap(t.code)} ${t.name}`}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

const qtyStyle: CSSProperties = { ...inputStyle, width: 64 };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 };
