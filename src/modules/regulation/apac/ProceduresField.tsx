// src/modules/regulation/apac/ProceduresField.tsx
// Módulo 26b: os procedimentos do pedido por laudo. O principal é o alvo, com a quantidade (padrão 1). Em todo pedido por laudo (Q32),
// os secundários previstos vêm da lista dos compatíveis com o principal na SIGTAP (Q28/Q33, `GET /regulation/targets/compatible`, até 50);
// quando a resposta vem cheia, um campo de busca relê com `q`. O principal e os já escolhidos não voltam na lista. O api confere de novo
// no envio (`incompatible_secondary`). A regra de 2 secundários e a sua frase são só da OCI. As recusas usam o índice de `procedures[i]`
// do corpo: 0 é o principal (e o que vale para o pedido inteiro, como as regras da OCI, acima dos secundários); i ≥ 1 é a linha i.
import { useRef, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { listCompatibleTargets, type AuthorizationKind, type RegulationTarget } from "../../../lib/api";
import { targetTermProblem } from "../../../lib/regulation";
import { COMPATIBLE_TARGETS_KEY, fmtSigtap, regulationApacError, type ProcedureLine } from "../../../lib/regulationApac";
import { useDebouncedValue } from "../../../lib/useDebouncedValue";
import { inputStyle, secondaryButtonStyle } from "../../../components/formStyles";
import { alert, fieldLabel, legend, muted, row } from "../../exams/styles";
import { fieldProblem } from "./LaudoFields";

// Q33: a tela pede 50; resposta com 50 = pode haver mais, e aparece a busca.
export const COMPATIBLE_LIMIT = 50;
const QUERY = { retry: false, refetchOnReconnect: false, refetchOnWindowFocus: false } as const;

export function ProceduresField({ kind, principal, principalQty, lines, problems, delayMs = 300, onChange, onPrincipalQty, fieldRef }: {
  kind: AuthorizationKind; principal: { code: string; name: string }; principalQty: string; lines: ProcedureLine[];
  problems: { index: number; text: string }[]; delayMs?: number;
  onChange(lines: ProcedureLine[]): void; onPrincipalQty(qty: string): void; fieldRef(index: number): (el: HTMLElement | null) => void;
}) {
  const [ adding, setAdding ] = useState(false);
  const [ text, setText ] = useState("");
  const seq = useRef(0);
  const typed = text.trim();
  const term = useDebouncedValue(typed, delayMs);
  const searching = typed !== "" && term === typed && targetTermProblem(term) === null;
  const base = useQuery({
    queryKey: [ COMPATIBLE_TARGETS_KEY, principal.code ], queryFn: () => listCompatibleTargets(principal.code, null, COMPATIBLE_LIMIT),
    enabled: adding, staleTime: 5 * 60_000, ...QUERY
  });
  // O termo é código ou nome de procedimento (nunca dado de pessoa); sem cache, como a busca de alvo.
  const search = useQuery({
    queryKey: [ COMPATIBLE_TARGETS_KEY, principal.code, term ], queryFn: () => listCompatibleTargets(principal.code, term, COMPATIBLE_LIMIT),
    enabled: adding && searching, gcTime: 0, ...QUERY
  });
  const full = base.isSuccess && base.data.length >= COMPATIBLE_LIMIT;
  const shown = full && searching ? search : base;
  const chosen = new Set([ principal.code, ...lines.map((l) => l.code) ]);
  const offered = shown.isSuccess ? shown.data.filter((t) => !chosen.has(t.code)) : [];

  const at = (index: number) => problems.filter((p) => p.index === index).map((p, i) => <p key={i} style={fieldProblem}>{p.text}</p>);
  const setLine = (i: number, quantity: string) => onChange(lines.map((l, j) => (j === i ? { ...l, quantity } : l)));
  const add = (t: RegulationTarget) => {
    seq.current += 1;
    onChange([ ...lines, { key: `${t.code}-${seq.current}`, code: t.code, name: t.name, quantity: "1" } ]);
    setAdding(false);
    setText("");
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
      <strong style={legend}>Secundários previstos</strong>
      {kind === "oci" && <p style={muted}>Pelo menos 2 secundários, um deles consulta ou teleconsulta. O regulador marca cada um como realizado.</p>}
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
      {adding && full && (
        <label style={fieldLabel}>
          Buscar secundário
          <input value={text} style={inputStyle} autoComplete="off" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
        </label>
      )}
      {adding && full && typed !== "" && targetTermProblem(typed) && <p style={muted}>{targetTermProblem(typed)}</p>}
      {adding && shown.isPending && <p className="mono" style={muted}>buscando…</p>}
      {adding && shown.isError && <p role="alert" style={alert}>{regulationApacError(shown.error)}</p>}
      {adding && shown.isSuccess && offered.length === 0 && <p style={muted}>nenhum resultado</p>}
      {adding && offered.length > 0 && (
        <ul aria-label="secundários compatíveis" style={listStyle}>
          {offered.map((t) => (
            <li key={t.code}>
              <button type="button" style={{ ...secondaryButtonStyle, width: "100%", textAlign: "left" }} onClick={() => add(t)}>
                {`${fmtSigtap(t.code)} ${t.name}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const qtyStyle: CSSProperties = { ...inputStyle, width: 64 };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 };
