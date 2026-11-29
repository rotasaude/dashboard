// src/modules/consultation/SupplyProgramsField.tsx
// Seção "Programas de insumos" do rascunho da consulta (módulo 27; contrato §3; Q7, Q22; pré-voo B2, A1, A2, N2, N13). O médico ou o
// enfermeiro inscreve o paciente no programa do diabetes ou da estomia, renova, encerra ou reativa a inscrição e pode fixar a cota.
// Tudo vai no PATCH do rascunho (o autosave do editor); a inscrição só nasce na finalização (o api materializa). Uma linha por programa.
// A cota à vista é a do api (as `quotas` de cada linha na resposta do último PATCH), pelo programa da linha (A1).
import { useRef, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getSupplyEnrollment, listPatientSupplyEnrollments, type HealthUnit, type SupplyGroup, type SupplyProgram, type SupplyProgramView, type SupplyQuota
} from "../../lib/api";
import { NOMINAL_QUERY, PATIENT_SUPPLY_ENROLLMENTS_KEY, enrollmentStatusLabel, groupLabel, programLabel, quotaLine } from "../../lib/supplies";
import { PROGRAM_GROUPS, newProgramDraft, programDraftProblems, type SupplyProgramDraft } from "../../lib/supplyPrograms";
import { suppliesError } from "../../lib/suppliesErrors";
import { fmtDay } from "../../lib/audiencePhrase";
import { disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { ProfileFields } from "../supplies/ProfileFields";

const PROGRAMS: SupplyProgram[] = [ "diabetes", "ostomy" ];
const MONTHS = [ 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 ];

export const CLOSE_TEXT = "a inscrição será encerrada ao finalizar";
export const QUOTA_BEFORE_SAVE = "a cota aparece quando o rascunho salvar";
export const QUOTA_NO_RULE = "sem regra de cota da cidade para este perfil: a entrega fica bloqueada até a cidade preencher as regras ou você fixar a cota";
// B2 (Q22): o interruptor desligado com o bloco no rascunho trava o autosave; `[]` limpa o bloco.
export const SUPPLY_PROGRAMS_OFF_TEXT = "os programas de insumos foram desligados: remova o bloco para salvar o rascunho";
// A2: a recusa de uma linha derruba o PATCH inteiro.
export const LINE_REFUSED_TEXT = "o rascunho não salva enquanto esta linha for recusada: corrija ou remova a linha";

// A recusa do bloco pelo api, no autosave (`save`) ou na finalização (`finalize`); `program` sai do `path` `supply_programs[i]…`.
export type SupplyProgramsIssue = { program: string | null; text: string; stage: "save" | "finalize"; off: boolean };

// As cotas de cada linha da resposta, pelo programa (A1: a linha incompleta fica fora do corpo, então a posição não é a da tela).
export function quotasByProgram(views: SupplyProgramView[] | undefined): Record<string, SupplyQuota[]> {
  return Object.fromEntries((views ?? []).filter((v) => v.action !== "close").map((v) => [ v.program, v.quotas ?? [] ]));
}

export function SupplyProgramsOffNotice(props: { onRemove(): void }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <p style={alert}>{SUPPLY_PROGRAMS_OFF_TEXT}</p>
      <button type="button" style={secondaryButtonStyle} onClick={props.onRemove}>Remover o bloco</button>
    </div>
  );
}

// A frase da recusa e, quando veio do autosave, o aviso de que o rascunho não salva (A2). Na linha, no topo da seção e na região
// da seção oculta.
export function SupplyIssueText(props: { issue: SupplyProgramsIssue }) {
  return (
    <>
      <p style={alert}>{props.issue.text}</p>
      {props.issue.stage === "save" && <p style={alert}>{LINE_REFUSED_TEXT}</p>}
    </>
  );
}

interface Props {
  patientId: string;
  value: SupplyProgramDraft[];
  onChange(next: SupplyProgramDraft[]): void;
  units: HealthUnit[];
  quotasFromApi: Record<string, SupplyQuota[]>;
  today: string;
  issue: SupplyProgramsIssue | null;
  onRemoveBlock(): void;
}

export function SupplyProgramsField(props: Props) {
  const { patientId, value, issue } = props;
  const list = useQuery({
    queryKey: [ PATIENT_SUPPLY_ENROLLMENTS_KEY, patientId ], queryFn: () => listPatientSupplyEnrollments(patientId), ...NOMINAL_QUERY
  });
  // O valor mais novo: a leitura do detalhe volta depois de a pessoa talvez ter mexido na outra linha.
  const latest = useRef(value);
  latest.current = value;
  const [ reading, setReading ] = useState<string | null>(null);
  const [ readError, setReadError ] = useState<{ program: SupplyProgram; text: string } | null>(null);

  const add = (line: SupplyProgramDraft) => props.onChange([ ...latest.current.filter((l) => l.program !== line.program), line ]);
  const update = (key: string, patch: Partial<SupplyProgramDraft>) =>
    props.onChange(latest.current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => props.onChange(latest.current.filter((l) => l.key !== key));

  // "Renovar" e "Reativar": o CID e o perfil só vêm no detalhe (Q7), lido uma vez por clique.
  async function renew(program: SupplyProgram, id: string) {
    if (reading) return;
    setReading(id); setReadError(null);
    try {
      add(newProgramDraft(program, await getSupplyEnrollment(id)));
    } catch (err) {
      setReadError({ program, text: suppliesError(err) });
    } finally {
      setReading(null);
    }
  }

  function actions(program: SupplyProgram) {
    if (list.isPending) return <p style={muted}>carregando…</p>;
    if (list.isError) return <p style={alert}>{suppliesError(list.error)}</p>;
    // N2: a encerrada não conta (o painel lista também as `closed`).
    const mine = list.data.filter((e) => e.program === program && e.status !== "closed");
    const current = mine.find((e) => e.status === "active") ?? mine.find((e) => e.status === "inactive");
    const button = (label: string, onClick: () => void) => (
      <button type="button" disabled={reading !== null} style={reading !== null ? disabledButtonStyle : secondaryButtonStyle} onClick={onClick}>
        {label}
      </button>
    );
    if (!current) return <div style={buttons}>{button(`Inscrever em ${programLabel(program)}`, () => add(newProgramDraft(program)))}</div>;
    return (
      <>
        <p style={muted}>{`${enrollmentStatusLabel(current.status)} · válida até ${fmtDay(current.valid_until)}`}</p>
        <div style={buttons}>
          {current.status === "active" ? (
            <>
              {button("Renovar", () => void renew(program, current.id))}
              {button("Encerrar", () => add({ ...newProgramDraft(program), action: "close", enrollmentId: current.id }))}
            </>
          ) : button("Reativar", () => void renew(program, current.id))}
        </div>
      </>
    );
  }

  const refusal = (program: SupplyProgram) => (issue && !issue.off && issue.program === program ? <SupplyIssueText issue={issue} /> : null);

  function line(l: SupplyProgramDraft) {
    const undo = <button type="button" style={secondaryButtonStyle} onClick={() => remove(l.key)}>Desfazer</button>;
    if (l.action === "close") {
      return (
        <>
          <p style={muted}>{CLOSE_TEXT}</p>
          {refusal(l.program)}
          <div style={buttons}>{undo}</div>
        </>
      );
    }
    const id = (name: string) => `sp-${l.program}-${name}`;
    const problems = programDraftProblems(l, props.today);
    const quotas = props.quotasFromApi[l.program];
    return (
      <>
        <ProfileFields program={l.program} value={l} idPrefix={id("")} onChange={(patch) => update(l.key, patch)} />
        <div style={row}>
          <label htmlFor={id("unit")} style={labelStyle}>
            Unidade de retirada preferida
            <select id={id("unit")} value={l.unitId} style={inputStyle} onChange={(e) => update(l.key, { unitId: e.target.value })}>
              <option value="">—</option>
              {props.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label htmlFor={id("months")} style={labelStyle}>
            Validade (meses)
            {/* N13: mexer nos meses recalcula a validade (hoje + meses); sem mexer, fica a lida do rascunho. */}
            <select id={id("months")} value={l.months} style={inputStyle} onChange={(e) => update(l.key, { months: e.target.value, validUntil: null })}>
              {MONTHS.map((m) => <option key={m} value={String(m)}>{m}</option>)}
            </select>
          </label>
        </div>
        <label style={checkLabel}>
          <input type="checkbox" checked={l.override} onChange={(e) => update(l.key, { override: e.target.checked })} />
          Fixar cota acima da regra
        </label>
        {l.override && (
          <div style={row}>
            {PROGRAM_GROUPS[l.program].map((g: SupplyGroup) => (
              <label key={g} htmlFor={id(`quota-${g}`)} style={labelStyle}>
                {groupLabel(g)}
                <input id={id(`quota-${g}`)} inputMode="numeric" value={l.overrideQuotas[g] ?? ""} style={inputStyle}
                  onChange={(e) => update(l.key, { overrideQuotas: { ...l.overrideQuotas, [g]: e.target.value } })} />
              </label>
            ))}
            <label htmlFor={id("reason")} style={{ ...labelStyle, flexBasis: "100%" }}>
              Justificativa
              <textarea id={id("reason")} rows={2} value={l.overrideReason} style={inputStyle}
                onChange={(e) => update(l.key, { overrideReason: e.target.value })} />
            </label>
          </div>
        )}
        {quotas === undefined ? <p style={muted}>{QUOTA_BEFORE_SAVE}</p>
          : quotas.length === 0 ? <p style={warn}>{QUOTA_NO_RULE}</p>
          : <ul style={list_}>{quotas.map((q) => <li key={`${q.group}-${q.rule_id ?? ""}`}>{quotaLine(q)}</li>)}</ul>}
        {problems.length > 0 && <ul style={{ ...list_, color: "var(--down)" }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {refusal(l.program)}
        <div style={buttons}>{undo}</div>
      </>
    );
  }

  return (
    <section aria-label="Programas de insumos" style={box}>
      <h4 style={{ margin: 0, fontSize: 13 }}>Programas de insumos</h4>
      {issue?.off && <SupplyProgramsOffNotice onRemove={props.onRemoveBlock} />}
      {issue && !issue.off && issue.program === null && <SupplyIssueText issue={issue} />}
      {PROGRAMS.map((program) => {
        const l = value.find((d) => d.program === program);
        return (
          <div key={program} role="group" aria-label={programLabel(program)} style={card}>
            <strong style={{ fontSize: 12.5 }}>{programLabel(program)}</strong>
            {l ? line(l) : actions(program)}
            {readError?.program === program && <p style={alert}>{readError.text}</p>}
          </div>
        );
      })}
    </section>
  );
}

const box: CSSProperties = { display: "flex", flexDirection: "column", gap: 10, padding: 12, border: "1px solid var(--rule2)", borderRadius: 8 };
const card: CSSProperties = { display: "flex", flexDirection: "column", gap: 8, padding: 10, border: "1px solid var(--rule)", borderRadius: 6, minWidth: 0 };
const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };
const buttons: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };
const labelStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink2)", flex: "1 1 140px", minWidth: 0 };
const checkLabel: CSSProperties = { display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "var(--ink2)" };
const list_: CSSProperties = { margin: 0, paddingLeft: 18, fontSize: 12.5 };
const muted: CSSProperties = { margin: 0, fontSize: 12, color: "var(--ink3)" };
const warn: CSSProperties = { margin: 0, fontSize: 12.5, color: "var(--warn)" };
const alert: CSSProperties = { margin: 0, fontSize: 12.5, color: "var(--down)" };
