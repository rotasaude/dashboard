// Formulário do aparelho em comodato (módulo 27, Task 10): o empréstimo (POST /pharmacy/device_loans) e a troca (POST …/:id/replace) pedem o
// mesmo: modelo ativo, número de série e o termo de comodato assinado pelo paciente (B3: a troca também leva `term_accepted: true`). Todo corpo
// leva o `location_id` do local escolhido. O envio não passa pelo useMutation (série e paciente não ficam no cache de mutações); as recusas do
// api casam pelo `path`. `device_loan_changed` não é do campo: quem chamou fecha o formulário e relê a lista (`onStale`). Nenhum reenvio sozinho.
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { createDeviceLoan, listDeviceModels, replaceDeviceLoan, type DeviceLoan, type PharmacyLocation } from "../../lib/api";
import { DEVICE_MODELS_KEY, STATIC_QUERY, serialProblem } from "../../lib/supplies";
import { SUPPLIES_ERRORS, suppliesError, suppliesRefusals } from "../../lib/suppliesErrors";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, checkLabel, fieldLabel, row } from "../exams/styles";

export const TERM_LABEL = "Termo de comodato assinado pelo paciente";
export const SERIAL_IN_USE_REPLACE = "este número de série já está em comodato: confira o número do aparelho novo";
export const PICK_MODEL = "escolha o modelo do aparelho";

export type DeviceLoanTarget = { kind: "lend"; patientId: string } | { kind: "replace"; loan: DeviceLoan };
type Msg = { key: string; text: string };
interface Refused { fields: Record<string, string>; general: Msg[] }
const NONE: Refused = { fields: {}, general: [] };

export function DeviceLoanForm({ target, location, onDone, onStale, onCancel }: {
  target: DeviceLoanTarget; location: PharmacyLocation; onDone(saved: DeviceLoan): void; onStale(): void; onCancel(): void;
}) {
  const ids = useId();
  const [ modelId, setModelId ] = useState("");
  const [ serial, setSerial ] = useState("");
  const [ term, setTerm ] = useState(false);
  const [ refused, setRefused ] = useState<Refused>(NONE);
  const [ pending, setPending ] = useState(false);
  const inFlight = useRef(false);
  const models = useQuery({ queryKey: [ DEVICE_MODELS_KEY ], queryFn: listDeviceModels, ...STATIC_QUERY });
  const active = (models.data ?? []).filter((m) => m.active);
  const replacing = target.kind === "replace";

  const touch = () => setRefused(NONE);
  const edited = <V,>(set: (v: V) => void) => (v: V) => { touch(); set(v); };

  function localProblems(): Refused {
    const out: Refused = { fields: {}, general: [] };
    if (!active.some((m) => m.id === modelId)) out.fields.device_model_id = PICK_MODEL;
    const s = serialProblem(serial);
    if (s) out.fields.serial_number = s;
    if (!term) out.fields.term_accepted = SUPPLIES_ERRORS.term_required;
    return out;
  }

  function fail(err: unknown) {
    const refusals = suppliesRefusals(err);
    if (refusals.some((r) => r.code === "device_loan_changed")) { onStale(); return; }
    const out: Refused = { fields: {}, general: [] };
    refusals.forEach((r, n) => {
      if (r.path === "serial_number") {
        // Na troca o aparelho em uso é o que já está com o paciente: a frase manda conferir o número do aparelho novo.
        out.fields.serial_number = serialProblem(serial) ?? (replacing && r.code === "serial_in_use" ? SERIAL_IN_USE_REPLACE : r.text);
      }
      else if (r.path === "device_model_id" || r.path === "term_accepted") out.fields[r.path] = r.text;
      else out.general.push({ key: `${n}-${r.path}-${r.code}`, text: r.text });
    });
    if (out.general.length === 0 && Object.keys(out.fields).length === 0) out.general.push({ key: "x", text: suppliesError(err) });
    setRefused(out);
  }

  async function send() {
    inFlight.current = true;
    setPending(true);
    const common = { location_id: location.id, device_model_id: modelId, serial_number: serial.trim(), term_accepted: true as const };
    let saved: DeviceLoan | null = null;
    let error: unknown = null;
    try {
      saved = target.kind === "lend"
        ? await createDeviceLoan({ ...common, patient_id: target.patientId })
        : await replaceDeviceLoan(target.loan.id, { ...common, expected_version: target.loan.version });
    } catch (err) { error = err; }
    inFlight.current = false;
    setPending(false);
    if (saved) onDone(saved); else fail(error);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const found = localProblems();
    if (Object.keys(found.fields).length > 0) { setRefused(found); return; }
    touch();
    void send();
  }

  const id = (slot: string) => `${ids}-${slot}`;
  const describedBy = (path: string) => (refused.fields[path] ? id(`m-${path}`) : undefined);
  const message = (path: string): ReactNode =>
    refused.fields[path] ? <small id={id(`m-${path}`)} role="alert" style={alert}>{refused.fields[path]}</small> : null;

  return (
    <form aria-label={replacing ? "Troca de aparelho" : "Empréstimo de aparelho"} style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 560 }}
      onSubmit={submit} noValidate>
      {models.isError && <p role="alert" style={alert}>{suppliesError(models.error)}</p>}
      <div style={fieldLabel}>
        <label htmlFor={id("model")}>Modelo</label>
        <select id={id("model")} value={modelId} style={inputStyle} aria-describedby={describedBy("device_model_id")} onChange={(e) => edited(setModelId)(e.target.value)}>
          <option value="">—</option>
          {active.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {message("device_model_id")}
      </div>
      <div style={fieldLabel}>
        <label htmlFor={id("serial")}>Número de série</label>
        <input id={id("serial")} value={serial} style={inputStyle} autoComplete="off" aria-describedby={describedBy("serial_number")}
          onChange={(e) => edited(setSerial)(e.target.value)} />
        {message("serial_number")}
      </div>
      <div style={fieldLabel}>
        <label style={checkLabel}>
          <input type="checkbox" checked={term} aria-describedby={describedBy("term_accepted")} onChange={(e) => edited(setTerm)(e.target.checked)} />
          {TERM_LABEL}
        </label>
        {message("term_accepted")}
      </div>
      {refused.general.length > 0 && (
        <ul role="alert" style={{ ...alert, paddingLeft: 18 }}>{refused.general.map((m) => <li key={m.key}>{m.text}</li>)}</ul>
      )}
      <div style={row}>
        <button type="submit" style={pending ? disabledButtonStyle : buttonStyle} disabled={pending}>{replacing ? "Confirmar troca" : "Registrar empréstimo"}</button>
        <button type="button" style={pending ? disabledButtonStyle : secondaryButtonStyle} disabled={pending} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
