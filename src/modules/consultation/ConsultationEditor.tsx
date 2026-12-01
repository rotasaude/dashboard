// src/modules/consultation/ConsultationEditor.tsx
// Rascunho da consulta (módulo 19; spec §4 e §7; contratos §4): S, O, A, P em
// texto, sinais vitais (o componente do acolhimento), tipo de atendimento,
// problemas, condutas e exames estruturados. O rascunho se salva sozinho e só
// a autora o vê. "Finalizar" pede o desfecho com a mesma tela do "Encerrar",
// espera o salvamento em curso e manda; a consulta finalizada não muda mais.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ApiError, errorCode, finalizeConsultation, saveConsultationDraft,
  type ClinicalRecord, type Consultation, type ConsultationOptions, type DentalPlan, type DentalRole, type HealthUnit, type Sex,
  type SupplyProgramAction
} from "../../lib/api";
import {
  SOAP_FIELDS, TEXT_MAX_LABEL, blockedReason, checkDraft, consultationError, consultationMessage, draftFrom, finalizeProblems, supplyProgramsKeyOn,
  type ConsultationDraft, type DraftCheck
} from "../../lib/consultation";
import { featureDisabledKey } from "../../lib/features";
import { PATIENT_SUPPLY_ENROLLMENTS_KEY } from "../../lib/supplies";
import { supplyProgramsFinalizeError, supplyProgramsMissing } from "../../lib/supplyPrograms";
import { dentalApiProblems, dentalError, dentalFinalizeProblems, isCancelPlanPath, linkPlanItem, planCancelPathIndex, planItemPathIndex, withoutPlanChange } from "../../lib/dental";
import { DentalEditor } from "../dental/DentalEditor";
import { EMPTY_OUTCOME, outcomeBody, outcomeProblem, outcomeView, type OutcomeDraft } from "../../lib/outcome";
import { bmiOf } from "../../lib/screening";
import { todayInCity } from "../../lib/campaigns";
import { saveStatusLabel, useAutosave } from "../../lib/useAutosave";
import { useLeaveGuard } from "../../lib/useLeaveGuard";
import { useReveal } from "../../lib/useReveal";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { VitalSignsFields } from "../attendance/VitalSignsFields";
import { OutcomeFields } from "../attendance/OutcomeFields";
import { ProblemsEditor } from "./ProblemsEditor";
import { ConductsField } from "./ConductsField";
import { ExamRequestsField } from "./ExamRequestsField";
import { NotificationSuggestions } from "./NotificationSuggestions";
import { RegulationRequestsField } from "./RegulationRequestsField";
import { REGULATION_REQUIRED_CODE, REGULATION_REQUIRED_TEXT, regulationFinalizeError } from "../../lib/regulation";
import { SupplyIssueText, SupplyProgramsField, SupplyProgramsOffNotice, quotasByProgram, type SupplyProgramsIssue } from "./SupplyProgramsField";

export interface ConsultationEditorProps {
  // Módulo 21a: prioridade de cada exame (com exam_tracking ligado).
  examPriority?: boolean;
  // Módulo 25 (ADR 0043): a peça de notificação de doença ou agravo (médico/enfermeiro, vigilância ligada).
  notifications?: boolean;
  // Módulo 26a (F-26.2): a peça "Pedir regulação" (rascunhos que vão para a regulação ao finalizar). Nunca bloqueia.
  regulation?: boolean;
  // Módulo 26b: o pedido por laudo no formulário de regulação (`canUseRegulationApac`).
  regulationApac?: boolean;
  consultation: Consultation;
  record: ClinicalRecord;
  options: ConsultationOptions;
  referenceUnitIds?: string[];
  unit: HealthUnit;
  units: HealthUnit[];
  autosaveDelayMs?: number;
  searchDelayMs?: number;
  // Módulo 28: consulta odontológica — some o tipo de atendimento do 19a e as condutas; entra o bloco odontológico.
  dental?: { role: DentalRole; baseline: boolean; sex: Sex };
  // Módulo 32a (contrato §7, §14 Q10): a consulta de urgência — sem tipo de atendimento (o api recusa `care_type`), sem o desfecho
  // do 13, finaliza com `{}` e não encerra o atendimento; o exame sem prioridade nasce urgente no api.
  urgency?: boolean;
  // Módulo 27 insumos (Task 5): a seção "Programas de insumos" (médico ou enfermeiro, consulta `general`, com `supply_programs`).
  supplyPrograms?: { patientId: string };
  onFinalized(c: Consultation): void;
  onLocked(message: string): void;
}

// A consulta mudou de dono ou de estado fora desta tela: o editor para.
const LOCKING = new Set([ "not_draft", "not_author" ]);
// Módulo 28 (Ruling 8, Carry Task 7): o encaminhamento ao CEO sem pedido segue o caminho do `regulation_request_required` do 26a.
const REGULATION_REFUSALS = new Set([ "regulation_request_required", "dental_referral_request_required" ]);

interface Refusal { code: string; path: string | null; text: string }

// A recusa da finalização com `problems` (27a §13 H8): todas, traduzidas; código desconhecido aparece cru.
function finalizeRefusals(err: unknown): Refusal[] {
  const body = err instanceof ApiError ? ((err.body ?? {}) as { problems?: unknown }) : null;
  if (!body || !Array.isArray(body.problems) || body.problems.length === 0) return [];
  return dentalApiProblems(err).map((p) => (p.text !== p.code ? p : { ...p, text: consultationMessage(p.code) ?? (p.code === REGULATION_REQUIRED_CODE ? REGULATION_REQUIRED_TEXT : p.code) }));
}

export const URGENCY_OUTCOME_LATER = "O desfecho da urgência vem depois de finalizar.";
const UNSAVED_DRAFT_TEXT = "o rascunho não foi salvo — veja o aviso no topo da consulta e tente de novo";

// Na urgência, o rascunho vai sem `care_type` (o api recusaria o PATCH inteiro).
// Com a seção de insumos oculta (`hiddenSupply`), as linhas salvas vão como o api as gravou, sem o filtro da tela (ninguém as edita
// aqui; quem decide é o api), até "Remover o bloco" mandar `[]`.
function checkFor(d: ConsultationDraft, urgency: boolean, today: string, hiddenSupply: SupplyProgramAction[] | null): DraftCheck {
  const checked = checkDraft(d, today);
  const check = hiddenSupply && checked.input.supply_programs
    ? { ...checked, input: { ...checked.input, supply_programs: (d.supplyPrograms ?? []).length > 0 ? hiddenSupply : [] } }
    : checked;
  if (!urgency) return check;
  const { care_type: _careType, ...input } = check.input;
  return { ...check, input };
}

export function ConsultationEditor(props: ConsultationEditorProps) {
  const { consultation, record, options, unit, units } = props;
  const urgency = !!props.urgency;
  const queryClient = useQueryClient();
  const today = todayInCity();
  // B2: a chave `supply_programs` vai (sempre, mesmo `[]`) ou nunca, decidido ao abrir o rascunho. Fixo na montagem: a sessão que
  // ganha `supply_programs` no meio do rascunho só vê a seção ao reabrir (seguro: a chave nunca some de um rascunho que a tinha).
  const [ supplyKey ] = useState(() => supplyProgramsKeyOn(consultation, { section: !!props.supplyPrograms, urgency }));
  // Seção oculta (interruptor desligado ou sem permissão) com linhas salvas: elas seguem como gravadas, e o aviso de remoção aparece já.
  const [ hiddenSupply ] = useState<SupplyProgramAction[] | null>(() => (supplyKey && !props.supplyPrograms
    ? (consultation.supply_programs ?? []).map(({ quotas: _quotas, ...line }) => line as SupplyProgramAction)
    : null));
  const [ draft, setDraft ] = useState<ConsultationDraft>(() => draftFrom(consultation, { supplyPrograms: supplyKey, today }));
  // Mesma forma (e ordem de chaves) do `value` do autosave: abrir o rascunho não dispara PATCH.
  const [ initialKey ] = useState(() =>
    JSON.stringify(checkFor(draftFrom(consultation, { supplyPrograms: supplyKey, today }), urgency, today, hiddenSupply).input));
  // Módulo 27 insumos: a cota calculada pelo api (a do rascunho lido, depois a de cada PATCH), pelo programa da linha (A1);
  // a recusa do bloco (A2, B2) e os programas do último corpo enviado, para ler o `path` `supply_programs[i]`.
  const [ supplyQuotas, setSupplyQuotas ] = useState(() => quotasByProgram(consultation.supply_programs));
  const [ supplyIssue, setSupplyIssue ] = useState<SupplyProgramsIssue | null>(null);
  // Começa pelo bloco gravado: é o que o api indexa numa finalização sem edição nesta sessão.
  const sentPrograms = useRef<string[]>((consultation.supply_programs ?? []).map((l) => l.program));
  const reread = useRef<string | null>(null);
  const [ locked, setLocked ] = useState(false);
  const lockedRef = useRef(false);
  // Selado: o rascunho já foi salvo e a finalização está a caminho; nada mais se edita nem se salva.
  const [ sealing, setSealing ] = useState(false);
  const [ finalizing, setFinalizing ] = useState(false);
  const [ outcome, setOutcome ] = useState<OutcomeDraft>(EMPTY_OUTCOME);
  const [ busy, setBusy ] = useState(false);
  const [ error, setError ] = useState<string | null>(null);
  // Módulo 28: as recusas do api de uma vez e a releitura do plano depois de `plan_item_not_open`.
  const [ refusals, setRefusals ] = useState<Refusal[]>([]);
  const [ planRefreshKey, setPlanRefreshKey ] = useState(0);
  const dental = props.dental;
  const [ dentalPlan, setDentalPlan ] = useState<DentalPlan | null>(null);
  const mode = !dental ? "general" : dental.baseline ? "baseline" : "dental";

  function lock(err: unknown): boolean {
    const code = errorCode(err);
    if (!code || !LOCKING.has(code)) return false;
    lockedRef.current = true;
    setLocked(true);
    props.onLocked(consultationError(err));
    return true;
  }

  // A recusa do bloco de insumos (no PATCH ou na finalização): a frase, a linha pelo `path` e, no 409 de inscrição, UMA releitura
  // das inscrições do paciente por recusa nova (A2, A3: só com a consulta ainda em rascunho). Nada é reenviado sozinho.
  function supplyRefused(err: unknown, stage: SupplyProgramsIssue["stage"]): string | null {
    if (!supplyKey) return null;
    const text = supplyProgramsFinalizeError(err);
    if (text === null) return null;
    const path = err instanceof ApiError ? (err.body as { path?: unknown } | null)?.path : undefined;
    const index = typeof path === "string" ? /^supply_programs\[(\d+)\]/.exec(path) : null;
    const program = index ? sentPrograms.current[Number(index[1])] ?? null : null;
    setSupplyIssue({ program, text, stage, off: featureDisabledKey(err) === "supply_programs" });
    const code = errorCode(err);
    if (code === "enrollment_exists" || code === "enrollment_not_active") {
      const key = `${code}:${program ?? ""}`;
      if (reread.current !== key) {
        reread.current = key;
        void queryClient.invalidateQueries({ queryKey: [ PATIENT_SUPPLY_ENROLLMENTS_KEY ] });
      }
    }
    return text;
  }

  const check = checkFor(draft, urgency, today, hiddenSupply);
  const blocked = blockedReason(check);
  const autosave = useAutosave({
    value: check.input, initialKey, blockedReason: blocked, enabled: !locked && !sealing, delayMs: props.autosaveDelayMs ?? 1500,
    save: async (input) => {
      sentPrograms.current = (input.supply_programs ?? []).map((l) => l.program);
      const saved = await saveConsultationDraft(consultation.id, input);
      if (input.supply_programs) {
        setSupplyQuotas(quotasByProgram(saved.supply_programs));
        setSupplyIssue(null);
        reread.current = null;
      }
      return saved;
    },
    // A2: a recusa do bloco de insumos antes da frase da consulta.
    describe: (err) => (supplyKey ? supplyProgramsFinalizeError(err) : null) ?? (dental ? dentalError : consultationError)(err),
    onError: (err) => { if (!lock(err)) supplyRefused(err, "save"); }
  });

  // Módulo 25: o api lê o rascunho SALVO, então as sugestões só são relidas quando o autosave assenta.
  const addedKey = check.input.evaluated_problems.filter((p) => p.action === "add").map((p) => `${p.terminology}:${p.code}`).sort().join(",");
  const [ problemsKey, setProblemsKey ] = useState(addedKey);
  useEffect(() => {
    if (!autosave.pending && autosave.status.kind !== "saving") setProblemsKey(addedKey);
  }, [ addedKey, autosave.pending, autosave.status.kind ]);
  // Onde o aviso "notificação pendente" aparece ao finalizar: dentro da caixa de finalizar.
  const [ noteHost, setNoteHost ] = useState<HTMLElement | null>(null);
  // Módulo 26a: a finalização recusada pela regra da regulação pede que a peça releia a lista.
  const [ regulationKey, setRegulationKey ] = useState(0);
  // Quantos pedidos a peça leu (rascunho ou enviado): com algum, "encaminhado" não exige unidade nem descrição (G12 #4).
  const [ regulationCount, setRegulationCount ] = useState(0);

  // Sair com texto ainda não salvo pede confirmação do navegador (AT-04).
  useLeaveGuard(autosave.pending && !locked && !sealing);
  // Abre à vista, com o foco no título (AT-07).
  const revealRef = useReveal<HTMLElement>(true);

  const { referralUnitId } = outcomeView(outcome, props.referenceUnitIds, unit, units);
  const outcomeIssue = urgency ? null : outcomeProblem(outcome, referralUnitId, !!props.regulation && regulationCount > 0);
  // O problema da FAO (problem_required) já sai do finalizeProblems: uma frase só por falta.
  const dentalMissing = dental && draft.dental
    ? dentalFinalizeProblems(draft.dental, { ...dental, problemsCount: draft.problems.length, plan: dentalPlan })
      .filter((p) => p.code !== "problem_required").map((p) => p.text)
    : [];
  const missing = [ ...new Set([
    ...finalizeProblems(check, mode), ...dentalMissing, ...(props.supplyPrograms ? supplyProgramsMissing(draft.supplyPrograms ?? [], today) : []), ...(outcomeIssue ? [ outcomeIssue ] : [])
  ]) ];
  const set = (patch: Partial<ConsultationDraft>) => setDraft((d) => ({ ...d, ...patch }));

  // Um salvamento que dá certo depois da falha apaga o aviso velho de "rascunho não salvo".
  useEffect(() => {
    if (autosave.status.kind === "saved") setError((e) => (e === UNSAVED_DRAFT_TEXT ? null : e));
  }, [ autosave.status ]);

  async function confirm() {
    if (busy || locked || missing.length > 0) return;
    setBusy(true); setError(null); setRefusals([]);
    setSupplyIssue((i) => (i?.stage === "finalize" ? null : i));
    try {
      if (!(await autosave.flush())) {
        if (!lockedRef.current) setError(UNSAVED_DRAFT_TEXT);
        return;
      }
      setSealing(true);
      props.onFinalized(await finalizeConsultation(consultation.id, urgency ? null : outcomeBody(outcome, referralUnitId)));
    } catch (err) {
      if (!lock(err)) {
        // A recusa do bloco de insumos (Materialize desfaz tudo; a consulta segue rascunho) antes da frase da consulta.
        const supplyText = supplyRefused(err, "finalize");
        if (supplyText) setError(supplyText);
        else if (dental) dentalRefused(err);
        else {
          const regulationText = regulationFinalizeError(err);
          if (regulationText) setRegulationKey((k) => k + 1);
          setError(regulationText ?? consultationError(err));
        }
        setSealing(false);
      }
    } finally {
      setBusy(false);
    }
  }

  // Nada é reenviado sozinho: o vínculo desfeito vai no autosave e a finalização espera o próximo clique.
  function dentalRefused(err: unknown) {
    const list = finalizeRefusals(err);
    const codes = list.length > 0 ? list.map((p) => p.code) : [ errorCode(err) ?? "" ];
    if (codes.some((c) => REGULATION_REFUSALS.has(c))) setRegulationKey((k) => k + 1);
    if (list.length === 0) { setError(regulationFinalizeError(err) ?? dentalError(err)); return; }
    setRefusals(list);
    const notOpen = list.filter((p) => p.code === "plan_item_not_open");
    const stale = notOpen.map((p) => planItemPathIndex(p.path)).filter((i): i is number => i !== null);
    // Cancelamentos velhos saem do fim para o começo, para os índices continuarem valendo.
    const staleCancels = notOpen.map((p) => planCancelPathIndex(p.path)).filter((i): i is number => i !== null).sort((a, b) => b - a);
    const staleCancelPlan = notOpen.some((p) => isCancelPlanPath(p.path));
    if (stale.length > 0 || staleCancels.length > 0 || staleCancelPlan) {
      setDraft((d) => {
        if (!d.dental) return d;
        let f = stale.reduce((acc, i) => linkPlanItem(acc, i, null), d.dental);
        f = staleCancels.reduce((acc, i) => withoutPlanChange(acc, "cancel", i), f);
        if (staleCancelPlan) f = withoutPlanChange(f, "cancel_plan");
        return { ...d, dental: f };
      });
      setPlanRefreshKey((k) => k + 1);
    }
  }

  const blockedFinal = busy || locked || sealing || missing.length > 0;

  return (
    <section ref={revealRef} aria-label="Consulta" style={panel}>
      <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 14 }}>Consulta — rascunho</h3>
        <span role="status" style={muted}>{saveStatusLabel(autosave.status, blocked, autosave.pending)}</span>
      </div>
      <p style={muted}>
        O rascunho é salvo sozinho e só você o vê. Finalizada, a consulta não muda mais: correção é por adendo.
      </p>

      <fieldset disabled={locked || sealing} style={fieldset} onBlur={() => void autosave.flush()}>
      {SOAP_FIELDS.map((f) => (
        <label key={f.key} style={labelStyle}>
          {f.label}
          <textarea value={draft.soap[f.key]} rows={3} disabled={locked || sealing} style={inputStyle}
            onChange={(e) => { const v = e.target.value; setDraft((d) => ({ ...d, soap: { ...d.soap, [f.key]: v } })); }} />
          {check.tooLong.includes(f.key) && (
            <small style={alert}>{`${f.label} passa de ${TEXT_MAX_LABEL} caracteres`}</small>
          )}
        </label>
      ))}

      <VitalSignsFields form={draft.vitals} problems={check.vitalsProblems} alerts={[]}
        bmi={bmiOf(check.input.vitals.weight_kg, check.input.vitals.height_cm)} onChange={(vitals) => set({ vitals })} />

      {!dental && !urgency && (
        <label style={{ ...labelStyle, maxWidth: 320 }}>
          Tipo de atendimento
          <select value={draft.careType} style={inputStyle} onChange={(e) => set({ careType: e.target.value })}>
            <option value="">—</option>
            {options.care_types.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
          </select>
        </label>
      )}

      {mode !== "baseline" && (
        <ProblemsEditor patientProblems={record.problems} items={draft.problems} onChange={(problems) => set({ problems })}
          cid10Allowed={options.cid10_allowed_for_cbo} today={today} searchDelayMs={props.searchDelayMs} />
      )}
      {dental && draft.dental && (
        <DentalEditor consultation={consultation} record={record} unit={unit} options={options} value={draft.dental}
          role={dental.role} baseline={dental.baseline} planRefreshKey={planRefreshKey} onPlanRead={setDentalPlan} searchDelayMs={props.searchDelayMs}
          onChange={(f) => set({ dental: f })} />
      )}
      {!dental && <ConductsField options={options.conducts} value={draft.conducts} onChange={(conducts) => set({ conducts })} />}
      {mode !== "baseline" && (
        <ExamRequestsField value={draft.exams} onChange={(exams) => set({ exams })} cid10Allowed={options.cid10_allowed_for_cbo}
          searchDelayMs={props.searchDelayMs} priorityOn={props.examPriority} defaultPriority={urgency ? "urgent" : "routine"} />
      )}
      {props.supplyPrograms && draft.supplyPrograms && (
        <SupplyProgramsField patientId={props.supplyPrograms.patientId} value={draft.supplyPrograms} units={units} today={today}
          quotasFromApi={supplyQuotas} issue={supplyIssue} onChange={(supplyPrograms) => set({ supplyPrograms })}
          onRemoveBlock={() => set({ supplyPrograms: [] })} />
      )}
      {/* B2: sem a seção (interruptor desligado ou sem permissão), o bloco gravado ainda pode travar o rascunho: a remoção fica à mão
          de saída, sem esperar o 403; as linhas ocultas não entram no "o que falta" (quem decide é o api). */}
      {supplyKey && !props.supplyPrograms && ((draft.supplyPrograms ?? []).length > 0 || supplyIssue?.off) && (
        <section aria-label="Programas de insumos" style={box}>
          <SupplyProgramsOffNotice onRemove={() => set({ supplyPrograms: [] })} />
          {supplyIssue && !supplyIssue.off && <SupplyIssueText issue={supplyIssue} />}
        </section>
      )}
      {/* Módulo 25 (ADR 0043): a notificação nunca bloqueia a finalização — fora de `missing`, de
          `finalizeProblems` e de `blockedFinal`; a falha dela só aparece nela. */}
      {props.notifications && (
        <NotificationSuggestions consultationId={consultation.id} problemsKey={problemsKey} today={today} finalizing={finalizing}
          noteTarget={noteHost} />
      )}

      {/* Módulo 26a: o pedido de regulação nunca bloqueia a finalização — fora de `missing`, de `finalizeProblems`
          e de `blockedFinal`; rascunho que deixou de valer volta em `regulation_not_sent` e a consulta finaliza. */}
      {props.regulation && (
        <RegulationRequestsField consultationId={consultation.id} cbo={consultation.cbo_code} cid10Allowed={options.cid10_allowed_for_cbo}
          mode="draft" finalizing={finalizing} noteTarget={noteHost} searchDelayMs={props.searchDelayMs} refreshKey={regulationKey} onCountChange={setRegulationCount}
          apac={props.regulationApac} />
      )}

      {!finalizing ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
          <button type="button" disabled={locked} style={locked ? disabledButtonStyle : buttonStyle} onClick={() => { setRefusals([]); setFinalizing(true); }}>
            Finalizar consulta
          </button>
          {urgency && <p style={muted}>{URGENCY_OUTCOME_LATER}</p>}
        </div>
      ) : (
        <section aria-label="Finalizar consulta" style={box}>
          <strong>Finalizar consulta</strong>
          {urgency ? (
            <>
              <p style={muted}>Finalizar não encerra o atendimento na UPA.</p>
              <p style={muted}>{URGENCY_OUTCOME_LATER}</p>
            </>
          ) : (
            <>
              <p style={muted}>
                Finalizar encerra o atendimento com o desfecho abaixo{mode !== "baseline" && " e gera a ficha do e-SUS"}. Encaminhamento e retorno geram o pedido de agendamento.
              </p>
              <OutcomeFields idPrefix="consultation-" value={outcome} onChange={setOutcome}
                referenceIds={props.referenceUnitIds} unit={unit} units={units} regulationHint={props.regulation} />
            </>
          )}
          {missing.length > 0 && (
            <ul aria-label="o que falta para finalizar" style={{ margin: 0, paddingLeft: 18 }}>
              {missing.map((m) => <li key={m} style={alert}>{m}</li>)}
            </ul>
          )}
          {error && <p role="alert" style={alert}>{error}</p>}
          {refusals.length > 0 && (
            <ul aria-label="recusas do api" style={{ margin: 0, paddingLeft: 18 }}>
              {refusals.map((r, i) => <li key={`${r.code}-${r.path ?? ""}-${i}`} style={alert}>{r.text}</li>)}
            </ul>
          )}
          {/* Destino dos avisos de finalização das peças (portal): notificação pendente e pedidos de regulação. */}
          {(props.notifications || props.regulation) && <div ref={setNoteHost} style={{ display: "contents" }} />}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" disabled={blockedFinal} style={blockedFinal ? disabledButtonStyle : buttonStyle}
              onClick={() => void confirm()}>
              Confirmar finalização
            </button>
            <button type="button" disabled={busy} style={secondaryButtonStyle} onClick={() => { setRefusals([]); setFinalizing(false); }}>
              Voltar ao rascunho
            </button>
          </div>
        </section>
      )}
      </fieldset>
    </section>
  );
}

const panel: CSSProperties = { display: "flex", flexDirection: "column", gap: 12, padding: 16, border: "1px solid var(--rule)", borderRadius: 8 };
const fieldset: CSSProperties = { display: "flex", flexDirection: "column", gap: 12, border: 0, padding: 0, margin: 0, minWidth: 0 };
const box: CSSProperties = { display: "flex", flexDirection: "column", gap: 10, padding: 12, border: "1px solid var(--rule2)", borderRadius: 8 };
const labelStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink2)" };
const muted: CSSProperties = { margin: 0, fontSize: 12, color: "var(--ink3)" };
const alert: CSSProperties = { margin: 0, fontSize: 12.5, color: "var(--down)" };
