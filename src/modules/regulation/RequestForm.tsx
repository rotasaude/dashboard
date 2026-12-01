// src/modules/regulation/RequestForm.tsx
// Formulário do pedido de regulação (módulo 26a): criar (consulta) e complementar (devolvido). As regras vêm de lib/regulation:
// quem pode pedir o quê (`allowedTypes`), CID-10 e/ou CIAP-2 pela regra do CBO (`diagnosisRule`), recusa antes de enviar
// (`requestProblem`) e o corpo (`requestBody`). A recusa do api aparece no formulário, que mantém o que foi digitado.
// Módulo 26b (`apac`): no tipo "Procedimento", o "Instrumento" (BPA, APAC, OCI, AIH). Por laudo, o rascunho do laudo e dos
// procedimentos fica num estado próprio (`ApacDraft`, B4), ao lado do `RequestDraft` do 26a, que não muda; o CID-10 vira o
// "CID-10 principal", obrigatório (Q6). Q34: só quem registra CID na consulta (`cid10Allowed`, o `cid10_allowed_for_cbo` do api) vê os
// instrumentos por laudo; o complemento segue o instrumento do pedido. Sem `apac`, ou na especialidade, o formulário é o do 26a.
// Q35: no complemento de um laudo já assinado (lido assim, ou recusado com `422 laudo_signed`) os campos do laudo e dos procedimentos
// saem, com a frase, e o envio leva só o que o 26a complementa (justificativa, CIAP-2, cor).
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, errorCode, getApacOptions, type AuthorizationKind, type RegulationRequestInput, type RegulationType, type RiskColor } from "../../lib/api";
import {
  COLORS, EMPTY_DRAFT, JUSTIFICATION_MAX, allowedTypes, cid10IsKept, diagnosisRule, regulationError, requestBody, requestProblem, typeLabel,
  type RequestDraft, type RequestField
} from "../../lib/regulation";
import {
  APAC_OPTIONS_KEY, EMPTY_APAC_DRAFT, INSTRUMENTS, STATIC_QUERY, isLaudoKind, kindLongLabel, laudoBody, laudoFieldOf, laudoProblems,
  procedureIndexOf, proceduresBody, proceduresProblems, quantityOf, regulationApacError, type ApacDraft, type LaudoField
} from "../../lib/regulationApac";
import { REGULATION_APAC_ERRORS } from "../../lib/regulationApacErrors";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, checkLabel, fieldLabel, fieldset, form, legend, muted, row } from "../exams/styles";
import { TargetSearch } from "./TargetSearch";
import { LaudoFields, fieldProblem } from "./apac/LaudoFields";
import { ProceduresField } from "./apac/ProceduresField";

const TYPE_RADIO: Record<RegulationType, string> = { specialty: "Especialidade", procedure: "Procedimento" };
const snapshot = (d: RequestDraft, a: ApacDraft) =>
  JSON.stringify([ d.type, d.target?.code ?? null, d.cid10, d.ciap2, d.justification, d.color, d.stateRegulated, a ]);
// Por laudo, o diagnóstico do pedido é o CID-10 principal, conferido por `laudoProblems`: o `requestProblem` do 26a confere o resto
// (alvo, formato do CIAP-2, justificativa, cor) com um CID válido no lugar, e o `requestBody` manda o CID digitado em todo CBO.
const CID_CHECKED_BY_LAUDO = "A00";
// Recusas do api que valem para a lista inteira: acima dos secundários (o `procedure_already_performed` sem índice também).
const OCI_WHOLE = [ "oci_needs_two_secondaries", "oci_needs_consultation", "oci_principal_not_group_09" ];
type LaudoProblems = Partial<Record<LaudoField | "cid10", string>>;
type RowProblem = { index: number; text: string };

function firstInDocument(els: (HTMLElement | null | undefined)[]): HTMLElement | null {
  return els.filter((e): e is HTMLElement => !!e)
    .reduce<HTMLElement | null>((a, b) => (a === null || (b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) ? b : a), null);
}

export function RequestForm({
  cbo, cid10Allowed, initial, submitLabel, mode, delayMs, clearMessageKey, onSubmit, onCancel, onDirty, apac = false, initialApac, laudoSigned = false
}: {
  cbo: string | null; cid10Allowed: boolean; initial?: RequestDraft; submitLabel: string; mode: "create" | "complement"; delayMs?: number;
  // Muda → apaga a frase de recusa que está na tela, mantendo o que foi digitado (ex.: depois de recarregar a versão).
  clearMessageKey?: number;
  onSubmit(body: RegulationRequestInput): Promise<void>; onCancel(): void; onDirty?(dirty: boolean): void;
  // 26b: o interruptor `care_regulation_apac` (`canUseRegulationApac`), o laudo e os procedimentos lidos (editar, complementar) e,
  // no complemento (Q35), `laudoSigned` quando o laudo lido já tem a assinatura concluída.
  apac?: boolean; initialApac?: ApacDraft; laudoSigned?: boolean;
}) {
  const types = allowedTypes(cbo);
  const start = useRef<RequestDraft>(initial ?? EMPTY_DRAFT(types[0] ?? "specialty")).current;
  const startApac = useRef<ApacDraft>(initialApac ?? EMPTY_APAC_DRAFT).current;
  const [ draft, setDraft ] = useState<RequestDraft>(start);
  const [ apacDraft, setApacDraft ] = useState<ApacDraft>(startApac);
  const [ message, setMessage ] = useState<string | null>(null);
  const [ laudoErrors, setLaudoErrors ] = useState<LaudoProblems>({});
  const [ rowErrors, setRowErrors ] = useState<RowProblem[]>([]);
  const [ busy, setBusy ] = useState(false);
  // Q35: "read" = o laudo lido já veio assinado (derivado do prop: o "Recarregar" que traz o `signed_at` chega aqui); "refused" = o api
  // recusou com `laudo_signed` (api sem a Q74 ou assinatura concluída entre a leitura e o envio).
  const [ refusedSigned, setRefusedSigned ] = useState(false);
  const signed: "read" | "refused" | null = refusedSigned ? "refused" : laudoSigned ? "read" : null;
  const refs = useRef<Partial<Record<RequestField, HTMLElement | null>>>({});
  const laudoRefs = useRef<Partial<Record<LaudoField, HTMLElement | null>>>({});
  const rowRefs = useRef<Record<number, HTMLElement | null>>({});
  const rule = diagnosisRule(cbo, cid10Allowed);
  const complement = mode === "complement";
  // G12: no complemento, o CID-10 que já estava no pedido conta; quem não é médico só o vê.
  const kept = complement && start.cid10.trim() !== "";
  const keptReadOnly = cid10IsKept(rule, kept);

  const apacProcedure = apac && draft.type === "procedure" && (complement || cid10Allowed);
  const kind: AuthorizationKind = apacProcedure ? apacDraft.kind : "bpa";
  const byLaudo = isLaudoKind(kind);
  const withLaudo = byLaudo && signed === null;
  // Q6: o complemento não troca o CID do laudo já assinado.
  const cidReadOnly = byLaudo && complement;
  const options = useQuery({ queryKey: [ APAC_OPTIONS_KEY ], queryFn: getApacOptions, enabled: withLaudo && kind === "aih", ...STATIC_QUERY });

  useEffect(() => { setMessage(null); setLaudoErrors({}); setRowErrors([]); }, [ clearMessageKey ]);

  const dirty = snapshot(draft, apacDraft) !== snapshot(start, startApac);
  const onDirtyRef = useRef(onDirty);
  onDirtyRef.current = onDirty;
  useEffect(() => { onDirtyRef.current?.(dirty); }, [ dirty ]);

  const set = <K extends keyof RequestDraft>(key: K, value: RequestDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setApac = <K extends keyof ApacDraft>(key: K, value: ApacDraft[K]) => setApacDraft((a) => ({ ...a, [key]: value }));
  const field = (name: RequestField) => (el: HTMLElement | null) => { refs.current[name] = el; };
  const laudoField = (name: LaudoField) => (el: HTMLElement | null) => { laudoRefs.current[name] = el; };
  const rowField = (index: number) => (el: HTMLElement | null) => { rowRefs.current[index] = el; };
  const clearProblems = () => { setMessage(null); setLaudoErrors({}); setRowErrors([]); };

  // Trocar o instrumento limpa o alvo, o laudo e os secundários (Q6: o alvo depende do instrumento).
  function chooseKind(k: AuthorizationKind) {
    if (k === apacDraft.kind) return;
    setDraft((d) => ({ ...d, target: null }));
    setApacDraft({ ...EMPTY_APAC_DRAFT, kind: k });
    clearProblems();
  }

  function laudoCheck(): { first: HTMLElement | null; found: boolean } {
    const lp = withLaudo ? laudoProblems(apacDraft.laudo, kind, cidReadOnly ? start.cid10 : draft.cid10) : [];
    const principal = draft.target?.code ?? "";
    const pp: RowProblem[] = withLaudo ? proceduresProblems(kind, principal, apacDraft.procedures) : [];
    if (withLaudo && quantityOf(apacDraft.principalQty) === null) pp.unshift({ index: 0, text: "quantidade inteira de 1 a 999" });
    const byField: LaudoProblems = {};
    for (const p of lp) byField[p.field] ??= p.text;
    setLaudoErrors(byField);
    setRowErrors(pp);
    const els = [ ...lp.map((p) => (p.field === "cid10" ? refs.current.cid10 : laudoRefs.current[p.field])), ...pp.map((p) => rowRefs.current[p.index]) ];
    return { first: firstInDocument(els), found: lp.length + pp.length > 0 };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = byLaudo
      ? requestProblem({ ...draft, cid10: CID_CHECKED_BY_LAUDO }, cbo, true, false)
      : requestProblem(draft, cbo, cid10Allowed, kept);
    const laudo = byLaudo ? laudoCheck() : { first: null, found: false };
    if (!byLaudo) { setLaudoErrors({}); setRowErrors([]); }
    if (problem || laudo.found) {
      setMessage(problem?.text ?? null);
      // A primeira recusa, na ordem da tela, recebe o foco.
      firstInDocument([ problem ? refs.current[problem.field] : null, laudo.first ])?.focus();
      return;
    }
    setMessage(null);
    setBusy(true);
    try {
      // Em `complement` o "regulado pelo estado" não aparece nem vai: o pedido já nasceu assim ou não.
      const base = { ...draft, stateRegulated: complement ? false : draft.stateRegulated };
      if (!byLaudo) {
        await onSubmit(requestBody(base, cbo, cid10Allowed, kept));
      } else {
        const body = requestBody(base, cbo, true, false);
        if (cidReadOnly) delete body.cid10;
        const target = draft.target?.code ?? "";
        await onSubmit({
          ...body, authorization_kind: kind,
          ...(withLaudo && {
            laudo: laudoBody(apacDraft.laudo, kind),
            // Q32: a lista inteira, em todo pedido por laudo (editar e complementar nunca mandam menos do que leram).
            procedures: proceduresBody(target, apacDraft.principalQty, apacDraft.procedures)
          })
        });
      }
    } catch (err) {
      showRefusal(err);
    } finally {
      setBusy(false);
    }
  }

  // A recusa do api cai no campo ou na linha certa; o resto, na frase de baixo. O digitado fica.
  function showRefusal(err: unknown) {
    if (!apacProcedure) { setMessage(regulationError(err)); return; }
    const text = regulationApacError(err);
    const code = errorCode(err);
    const index = procedureIndexOf(err);
    const where = laudoFieldOf(err);
    if (complement && byLaudo && code === "laudo_signed") { setRefusedSigned(true); setLaudoErrors({}); setRowErrors([]); setMessage(null); return; }
    const path = err instanceof ApiError ? (err.body as { path?: unknown } | null)?.path : null;
    const whole = code !== undefined && (OCI_WHOLE.includes(code) || (code === "procedure_already_performed" && path === "procedures"));
    if (withLaudo && whole) setRowErrors([ { index: 0, text } ]);
    else if (withLaudo && index !== null) setRowErrors([ { index, text } ]);
    else if (withLaudo && where !== null && !(where === "cid10" && cidReadOnly)) setLaudoErrors({ [where]: text });
    else setMessage(text);
  }

  const cidLabel = byLaudo ? "CID-10 principal" : "CID-10";
  const showCid = byLaudo ? !cidReadOnly : rule !== "ciap2" && !keptReadOnly;

  return (
    <form onSubmit={submit} noValidate style={form}>
      {!complement && types.length > 1 && (
        <fieldset style={fieldset}>
          <legend style={legend}>Tipo</legend>
          <div style={row}>
            {types.map((t) => (
              <label key={t} style={checkLabel}>
                <input type="radio" name="regulation-type" checked={draft.type === t}
                  onChange={() => setDraft((d) => (d.type === t ? d : { ...d, type: t, target: null }))} />
                {TYPE_RADIO[t]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {apacProcedure && !complement && (
        <fieldset style={fieldset}>
          <legend style={legend}>Instrumento</legend>
          <div style={row}>
            {INSTRUMENTS.map((i) => (
              <label key={i.kind} style={checkLabel}>
                <input type="radio" name="regulation-kind" checked={apacDraft.kind === i.kind} onChange={() => chooseKind(i.kind)} />
                {i.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {apacProcedure && complement && byLaudo && <p style={muted}>{`Instrumento: ${kindLongLabel(kind)}`}</p>}
      {byLaudo && <p style={muted}>Pedido por laudo: o regulador autoriza com o número de APAC ou AIH e reserva o valor no teto do prestador.</p>}
      {draft.target ? (
        <div style={row}>
          <span style={{ fontSize: 13 }}>
            {typeLabel(draft.type)}: <strong>{draft.target.name}</strong> <span className="mono" style={muted}>{draft.target.code}</span>
          </span>
          {!complement && (
            <button type="button" style={secondaryButtonStyle} onClick={() => { set("target", null); setApac("procedures", []); }}>Trocar</button>
          )}
        </div>
      ) : (
        <TargetSearch type={draft.type} kind={apacProcedure ? apacDraft.kind : undefined} cbo={cbo} delayMs={delayMs} inputRef={field("target")}
          onPick={(t) => set("target", t)} />
      )}
      {keptReadOnly && !byLaudo && <p className="mono" style={muted}>{`CID-10 do pedido: ${start.cid10}`}</p>}
      {cidReadOnly && <p className="mono" style={muted}>{`CID-10 principal: ${start.cid10}`}</p>}
      {showCid && (
        <label style={fieldLabel}>
          {cidLabel}
          <input ref={field("cid10")} value={draft.cid10} style={inputStyle} autoComplete="off" onChange={(e) => set("cid10", e.target.value)} />
        </label>
      )}
      {showCid && laudoErrors.cid10 && <p style={fieldProblem}>{laudoErrors.cid10}</p>}
      <label style={fieldLabel}>
        {rule === "cid10" || byLaudo ? "CIAP-2 (opcional)" : "CIAP-2"}
        <input ref={field("ciap2")} value={draft.ciap2} style={inputStyle} autoComplete="off" onChange={(e) => set("ciap2", e.target.value)} />
      </label>
      {withLaudo && (
        <LaudoFields kind={kind} draft={apacDraft.laudo} options={options.data} optionsError={options.isError ? regulationApacError(options.error) : null}
          problems={laudoErrors} onChange={(l) => setApac("laudo", l)} fieldRef={laudoField} />
      )}
      {byLaudo && signed !== null && (signed === "refused"
        ? <p role="alert" style={alert}>{REGULATION_APAC_ERRORS.laudo_signed}</p>
        : <p style={muted}>{REGULATION_APAC_ERRORS.laudo_signed}</p>)}
      {withLaudo && draft.target && (
        <ProceduresField kind={kind} principal={draft.target} principalQty={apacDraft.principalQty} lines={apacDraft.procedures} problems={rowErrors}
          delayMs={delayMs} onChange={(l) => setApac("procedures", l)} onPrincipalQty={(q) => setApac("principalQty", q)} fieldRef={rowField} />
      )}
      <label style={fieldLabel}>
        Justificativa
        <textarea ref={field("justification")} value={draft.justification} rows={5} style={inputStyle}
          onChange={(e) => set("justification", e.target.value)} />
      </label>
      <p className="mono" style={muted}>{`${draft.justification.length} de ${JUSTIFICATION_MAX}`}</p>
      <label style={fieldLabel}>
        Cor de risco sugerida
        <select ref={field("color")} value={draft.color} style={inputStyle} onChange={(e) => set("color", e.target.value as RiskColor | "")}>
          <option value="">escolha…</option>
          {COLORS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      {!complement && (
        <label style={checkLabel}>
          <input type="checkbox" checked={draft.stateRegulated} onChange={(e) => set("stateRegulated", e.target.checked)} />
          Regulado pelo estado (SISREG, CARE, CROSS)
        </label>
      )}
      {message && <p role="alert" style={alert}>{message}</p>}
      <div style={row}>
        <button type="submit" style={busy ? disabledButtonStyle : buttonStyle} disabled={busy}>{submitLabel}</button>
        <button type="button" style={secondaryButtonStyle} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
