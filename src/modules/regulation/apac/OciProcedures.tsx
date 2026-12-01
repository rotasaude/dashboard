// Procedimentos de uma OCI aberta (módulo 26b, Task 8): marcar secundário realizado e encerrar a OCI. O api decide o que conclui
// (dois secundários e a consulta) e o alarme da oncologia; a tela só manda a data, o resultado e o motivo, com a versão do pedido lido.
import { useId, useRef, useState } from "react";
import { closeOci, markProcedurePerformed } from "../../../lib/api";
import type { ApacOptions, OciOutcome, RegulationRequest, RequestedProcedure } from "../../../lib/api";
import { errorCode } from "../../../lib/api";
import {
  apacFieldText, fmtSigtap, namedCode, ociCloseError, outcomeLabel, performedLabel, regulationApacError, isStale
} from "../../../lib/regulationApac";
import { ActionButton } from "../../../components/ActionButton";
import { ConfirmButton } from "../../../components/ConfirmButton";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../../components/formStyles";
import { alert, fieldLabel, muted, row, stack } from "../../exams/styles";
import { fieldBox, fieldsetStyle, statusStyle } from "../styles";

const OUTCOMES: OciOutcome[] = [ "concluded", "not_concluded" ];
const BPA_I = "Os secundários feitos vão para o BPA-I, e a reserva volta ao teto.";
const DATE_MISSING = "informe a data do atendimento";
const pathOf = (err: unknown): string | null => {
  const body = ((err as { body?: unknown } | null)?.body ?? {}) as { path?: unknown };
  return typeof body.path === "string" ? body.path : null;
};

export function OciProcedures({ request, options, today, readOnly, onChanged, onStale }: {
  request: RegulationRequest; options: ApacOptions | undefined; today: string; readOnly?: boolean;
  onChanged(next: RegulationRequest): void; onStale(): void;
}) {
  const secondaries = (request.procedures ?? []).filter((p) => p.role === "secondary");
  const closed = !!request.oci?.closed_at;
  const [ marking, setMarking ] = useState<string | null>(null);
  const [ date, setDate ] = useState("");
  const [ dateError, setDateError ] = useState<string | null>(null);
  const [ outcome, setOutcome ] = useState<OciOutcome | null>(null);
  const [ reason, setReason ] = useState("");
  const [ outcomeError, setOutcomeError ] = useState<string | null>(null);
  const [ reasonError, setReasonError ] = useState<string | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ failure, setFailure ] = useState<string | null>(null);
  const [ stale, setStale ] = useState(false);
  const busy = useRef(false);
  const ids = useId();

  function settle(err: unknown, text: string) {
    setFailure(text);
    if (isStale(err)) {
      setStale(true);
      // O estado do pedido mudou: relê uma vez; no `stale_version` quem relê é o "Recarregar".
      if (errorCode(err) === "invalid_transition") { setStale(false); onStale(); }
    }
  }

  async function mark(p: RequestedProcedure) {
    if (busy.current) return;
    setDateError(null); setFailure(null);
    if (!date) { setDateError(DATE_MISSING); return; }
    if (date > today) { setDateError(apacFieldText("performed_at")); return; }
    busy.current = true;
    try {
      const next = await markProcedurePerformed(request.id, p.id, { performed_at: date, version: request.version });
      setMarking(null); setDate(""); setNotice(null);
      onChanged(next);
    } catch (err) {
      if (pathOf(err) === "performed_at") setDateError(regulationApacError(err));
      else settle(err, regulationApacError(err));
    } finally { busy.current = false; }
  }

  async function close() {
    if (!outcome || !reason) return;
    setOutcomeError(null); setReasonError(null); setFailure(null);
    try {
      const next = await closeOci(request.id, { outcome, exit_reason: reason, version: request.version });
      setNotice("OCI encerrada.");
      onChanged(next);
    } catch (err) {
      const path = pathOf(err);
      if (errorCode(err) === "invalid_request" && path === "exit_reason") setReasonError(regulationApacError(err));
      else if (errorCode(err) === "invalid_request" && path === "outcome") setOutcomeError(regulationApacError(err));
      else settle(err, ociCloseError(err));
    }
  }

  const reasons = options?.oci_exit_reasons ?? [];
  const question = outcome ? `Encerrar a OCI como ${outcomeLabel(outcome)}?${outcome === "not_concluded" ? ` ${BPA_I}` : ""}` : "";

  return (
    <div style={stack}>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {secondaries.map((p) => (
          <li key={p.id} style={{ marginBottom: 6 }}>
            <span className="mono">{fmtSigtap(p.sigtap_code)}</span> {p.name}: {performedLabel(p)}
            {!readOnly && !closed && !p.performed_at && marking !== p.id && (
              <> <button type="button" style={secondaryButtonStyle} onClick={() => { setMarking(p.id); setDate(""); setDateError(null); }}>Marcar realizado</button></>
            )}
            {marking === p.id && (
              <div style={row}>
                <span style={fieldLabel}>
                  <label htmlFor={`${ids}-date`}>Data do atendimento</label>
                  <input id={`${ids}-date`} type="date" value={date} max={today} style={inputStyle}
                    onChange={(e) => { setDateError(null); setDate(e.target.value); }} />
                </span>
                <ActionButton onClick={() => mark(p)}>Confirmar</ActionButton>
                <button type="button" style={secondaryButtonStyle} onClick={() => { setMarking(null); setDateError(null); }}>Cancelar</button>
                {dateError && <span role="alert" style={alert}>{dateError}</span>}
              </div>
            )}
          </li>
        ))}
        {secondaries.length === 0 && <li style={muted}>nenhum procedimento secundário</li>}
      </ul>

      {!readOnly && !closed && (
        <fieldset style={fieldsetStyle}>
          <legend style={{ fontWeight: 600 }}>Encerrar a OCI</legend>
          <div style={stack}>
            <div role="radiogroup" aria-label="Resultado" style={row}>
              <span style={fieldLabel}>Resultado</span>
              {OUTCOMES.map((o) => (
                <span key={o} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                  <input id={`${ids}-${o}`} type="radio" name="oci-outcome" checked={outcome === o} onChange={() => { setOutcome(o); setOutcomeError(null); }} />
                  <label htmlFor={`${ids}-${o}`}>{outcomeLabel(o)}</label>
                </span>
              ))}
            </div>
            {outcomeError && <span role="alert" style={alert}>{outcomeError}</span>}
            {outcome && (
              <div style={fieldBox}>
                <label style={fieldLabel}>Motivo de saída
                  <select value={reason} style={inputStyle} onChange={(e) => { setReason(e.target.value); setReasonError(null); }}>
                    <option value="">escolha</option>
                    {reasons.map((r) => <option key={r.code} value={r.code}>{namedCode(r.code, reasons)}</option>)}
                  </select>
                </label>
                {reasonError && <span role="alert" style={alert}>{reasonError}</span>}
              </div>
            )}
            {outcome && (
              <div>
                <ConfirmButton label="Encerrar a OCI" question={question} onConfirm={close}
                  disabledReason={reason ? null : apacFieldText("exit_reason")} />
              </div>
            )}
          </div>
        </fieldset>
      )}

      {notice && <p role="status" style={statusStyle}>{notice}</p>}
      {failure && <p role="alert" style={alert}>{failure}</p>}
      {stale && <div><button type="button" style={buttonStyle} onClick={() => { setStale(false); setFailure(null); onStale(); }}>Recarregar</button></div>}
    </div>
  );
}
