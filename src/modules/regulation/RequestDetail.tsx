// src/modules/regulation/RequestDetail.tsx
// Detalhe do pedido e decisões do regulador (módulo 26a; F-26.3): autorizar (oferta com saldo), devolver, negar e
// cancelar, pelas ações da situação (`actionsFor`). A leitura é nominal e grava trilha: nunca relê sozinha (NOMINAL_QUERY),
// só no "Recarregar". O detalhe nunca mostra posição na fila. `stale_version` e `invalid_transition` deixam o formulário
// aberto e oferecem "Recarregar". Depois de uma decisão, `onChanged(frase)` devolve à fila (que relê); "Voltar à fila"
// avisa por `onBack(changed)` se houve decisão, para a fila reler só quando precisa. O agendamento externo e o desfecho (`ScheduleOutcome`, F-26.5) deixam o detalhe aberto: gravam o pedido
// devolvido por `applied` e mostram a frase aqui. `extra` recebe o contexto (`DetailContext`); o número externo (`ExternalNumberForm`, F-26.6) entra por ele.
// Módulo 26b: o laudo (só quando o api o manda, Q13) depois da justificativa, com "Laudo em PDF" ao lado da guia; a autorização com
// número, etapa, validade, financiamento, linha da FPO, reserva e as marcas; o andamento conhece as etapas do 26b (A17). A
// autorização recebe `apac` (o interruptor, A6) da sessão. Código novo do api aparece cru.
import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelRegulationRequest, denyRegulationRequest, errorCode, getApacOptions, getRegulationRequest, returnRegulationRequest,
  type RegulationRequest
} from "../../lib/api";
import {
  NOMINAL_QUERY, REG_DETAIL_KEY, actionsFor, colorLabel, colorTone, dueText, monthLabel, providerKindLabel, regulationError, statusLabel,
  statusTone, systemLabel, typeLabel, waitDays, waitText
} from "../../lib/regulation";
import {
  APAC_OPTIONS_KEY, STATIC_QUERY, canUseRegulationApac, competenceLabel, financingLabel, fmtNumber13, fmtSigtap, kindOf, levelLabel, namedCode,
  stageLabel, stageTone
} from "../../lib/regulationApac";
import { fmtCents } from "../../lib/transport";
import { useAuth } from "../../lib/auth";
import { cityIsoDate, fmtDateTime } from "../../lib/format";
import { patientDocument } from "../../lib/patientDocument";
import { KeyValue } from "../../components/KeyValue";
import { Tag } from "../../components/Tag";
import { buttonStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, grid, list, muted, okText, row, stack, title } from "../exams/styles";
import { AuthorizeForm } from "./AuthorizeForm";
import { ReasonAction } from "./ReasonAction";
import { ScheduleOutcome } from "./ScheduleOutcome";
import { openGuide, openLaudo } from "./openGuide";
import { LaudoView } from "./apac/LaudoView";

type Mode = "authorize" | "return" | "deny" | "cancel" | null;

const NO_NAME = "pessoa sem nome no cadastro";
const dash = (v: string | null | undefined) => (v && v.trim() !== "" ? v : "—");
const NUMBER_AFTER_REVIEW = "o número sai na revisão, depois do atendimento comprovado";
// A17: o andamento mostra as etapas do 26b (`review_denied`) quando o 26a não conhece o código.
const eventLabel = (code: string): string => { const s = statusLabel(code); return s === code ? stageLabel(code) : s; };

// Contexto do `extra` (Tasks 12 e 13): o pedido lido e `applied`, que grava no cache o pedido devolvido por uma ação
// que deixa o detalhe aberto (agendar, desfecho, número externo) e marca que a fila mudou, sem leitura nominal a mais.
// `notify` mostra a frase de sucesso; `stale` mostra a recusa de versão com o "Recarregar"; `begin` avisa que uma nova ação
// começou (a frase de sucesso anterior sai, para não ficar contradita na tela).
export interface DetailContext {
  request: RegulationRequest; applied(updated: RegulationRequest): void; notify(text: string): void; stale(text: string): void; begin(): void;
}

export function RequestDetail({ id, today, onBack, onChanged, extra }: {
  id: string; today?: string; onBack(changed: boolean): void; onChanged(text: string): void; extra?: (ctx: DetailContext) => ReactNode;
}) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const day = today ?? cityIsoDate();
  const detail = useQuery({ queryKey: [ REG_DETAIL_KEY, id ], queryFn: () => getRegulationRequest(id), ...NOMINAL_QUERY });
  const [ mode, setMode ] = useState<Mode>(null);
  const [ stale, setStale ] = useState<string | null>(null);
  const [ guideError, setGuideError ] = useState<string | null>(null);
  const [ note, setNote ] = useState<string | null>(null);
  const changed = useRef(false);
  const request = detail.data;
  // Nome da fonte orçamentária e da clínica da AIH: lidos só quando o pedido tem um dos dois; sem a lista, só o código.
  const needsOptions = !!request && (!!request.authorization?.budget_source || (kindOf(request) === "aih" && !!request.laudo?.clinic));
  const options = useQuery({ queryKey: [ APAC_OPTIONS_KEY ], queryFn: getApacOptions, enabled: needsOptions, ...STATIC_QUERY });

  // A frase de sucesso (`note`) vale até a próxima ação ou o "Recarregar": nunca fica ao lado de uma recusa mais nova.
  const begin = () => setNote(null);
  const done = (text: string) => { changed.current = true; onChanged(text); };
  const applied = (updated: RegulationRequest) => { changed.current = true; setStale(null); queryClient.setQueryData([ REG_DETAIL_KEY, id ], updated); };
  const reload = () => { setNote(null); void detail.refetch().then((r) => { if (!r.isError) setStale(null); }); };
  const startMode = (next: Exclude<Mode, null>) => { begin(); setMode(next); };
  const guide = async () => {
    setGuideError(null);
    const out = await openGuide(id);
    if (!out.ok) setGuideError(out.text);
  };
  const laudoPdf = async () => {
    setGuideError(null);
    const out = await openLaudo(id);
    if (!out.ok) setGuideError(out.text);
  };

  // Recusa de versão ou de situação: a tela fica como está, com a frase e o "Recarregar".
  const reasonAction = (r: RegulationRequest, run: (reason: string, version: number) => Promise<unknown>, text: string) => async (reason: string) => {
    try {
      await run(reason, r.version);
    } catch (err) {
      const code = errorCode(err);
      if (code === "stale_version" || code === "invalid_transition") { setStale(regulationError(err)); return; }
      throw err;
    }
    done(text);
  };

  if (!request) {
    return (
      <div style={stack}>
        <div style={row}><button type="button" style={secondaryButtonStyle} onClick={() => onBack(changed.current)}>Voltar à fila</button></div>
        {detail.isPending && <p style={muted}>carregando…</p>}
        {detail.isError && (
          <div style={row}>
            <p role="alert" style={alert}>{regulationError(detail.error)}</p>
            <button type="button" style={secondaryButtonStyle} onClick={reload}>Recarregar</button>
          </div>
        )}
      </div>
    );
  }

  const actions = actionsFor(request);
  const doc = patientDocument(request.patient);
  const auth = request.authorization;
  const cancelText = !auth || request.outcome !== null ? "Pedido cancelado."
    : (auth.reserved_cents ?? 0) > 0 ? "Pedido cancelado; a vaga volta para a cota do mês e a reserva volta ao teto do prestador."
      : "Pedido cancelado; a vaga volta para a cota do mês.";
  const close = () => setMode(null);
  // O formulário aberto só vale enquanto a situação lida ainda permite a ação (um "Recarregar" pode ter mudado isso).
  const allowed: Record<Exclude<Mode, null>, boolean> = {
    authorize: actions.authorize, return: actions.returnBack, deny: actions.deny, cancel: actions.cancel
  };
  const active: Mode = mode && allowed[mode] ? mode : null;

  return (
    <section aria-label={request.target.name} style={stack}>
      <div style={row}>
        <button type="button" style={secondaryButtonStyle} onClick={() => onBack(changed.current)}>Voltar à fila</button>
        <button type="button" style={secondaryButtonStyle} onClick={() => void guide()}>Guia em PDF</button>
        {request.laudo && <button type="button" style={secondaryButtonStyle} onClick={() => void laudoPdf()}>Laudo em PDF</button>}
      </div>
      <h3 style={title}>{request.target.name}</h3>
      <div style={grid}>
        <KeyValue k="Paciente" v={request.patient.display_name || NO_NAME} mono={false} />
        <KeyValue k={doc.k} v={doc.v} />
        <KeyValue k="Tipo" v={typeLabel(request.type)} mono={false} />
        <KeyValue k="Alvo" v={`${request.target.code} — ${request.target.name}`} />
        <KeyValue k="CID-10" v={dash(request.cid10)} />
        <KeyValue k="CIAP-2" v={dash(request.ciap2)} />
        <KeyValue k="Situação" v={<Tag tone={statusTone(request.status)}>{statusLabel(request.status)}</Tag>} />
        <KeyValue k="Cor sugerida" v={<Tag tone={colorTone(request.suggested_color)}>{colorLabel(request.suggested_color)}</Tag>} />
        <KeyValue k="Cor confirmada" v={request.color
          ? <Tag tone={colorTone(request.color)}>{colorLabel(request.color)}</Tag>
          : "ainda não confirmada"} />
        {request.color_reason && <KeyValue k="Motivo da mudança de cor" v={request.color_reason} mono={false} />}
        <KeyValue k="Solicitante" v={request.requester.name} mono={false} />
        <KeyValue k="Unidade" v={dash(request.requester.unit?.name)} mono={false} />
        <KeyValue k="Pedido em" v={fmtDateTime(request.requested_at)} />
        <KeyValue k="Espera" v={request.requested_at ? waitText(waitDays(request.requested_at, day)) : "—"} />
        <KeyValue k="Prazo" v={request.overdue ? <Tag tone="down">{dueText(request.due_on, true, day)}</Tag> : dueText(request.due_on, false, day)} />
        <KeyValue k="Faltas" v={String(request.misses)} />
        <KeyValue k="Número externo" v={request.external ? `${systemLabel(request.external.system)} ${request.external.number}` : "—"} />
      </div>
      <div>
        <p className="mono" style={muted}>Justificativa</p>
        <p style={{ margin: 0, fontSize: 13, whiteSpace: "pre-wrap" }}>{request.justification}</p>
      </div>
      {request.laudo && <LaudoView laudo={request.laudo} cid10={request.cid10} kind={kindOf(request)} procedures={request.procedures ?? []}
        clinics={options.data?.aih_clinics} />}
      {auth && (
        <div style={grid}>
          <KeyValue k="Autorizado em" v={auth.provider.name} mono={false} />
          <KeyValue k="Tipo do prestador" v={providerKindLabel(auth.provider.kind)} mono={false} />
          <KeyValue k="Mês da cota" v={monthLabel(auth.month)} mono={false} />
          <KeyValue k="Autorizado por" v={`${auth.by.name} · ${fmtDateTime(auth.at)}`} mono={false} />
          {auth.skip_reason && <KeyValue k="Motivo da autorização fora da ordem" v={auth.skip_reason} mono={false} />}
          {auth.number
            ? <KeyValue k="Número" v={fmtNumber13(auth.number)} />
            : auth.stage === "awaiting_review" && <KeyValue k="Número" v={NUMBER_AFTER_REVIEW} mono={false} />}
          {auth.stage && <KeyValue k="Etapa" v={<Tag tone={stageTone(auth.stage)}>{stageLabel(auth.stage)}</Tag>} />}
          {auth.valid_from_competence && auth.valid_until_competence && (
            <KeyValue k="Validade" v={`${competenceLabel(auth.valid_from_competence)} a ${competenceLabel(auth.valid_until_competence)}`} />
          )}
          {auth.financing && <KeyValue k="Financiamento" v={financingLabel(auth.financing)} mono={false} />}
          {auth.budget_source && <KeyValue k="Fonte orçamentária" v={namedCode(auth.budget_source, options.data?.budget_sources)} mono={false} />}
          {auth.fpo_line && <KeyValue k="Linha da FPO" v={`${levelLabel(auth.fpo_line.level)} ${fmtSigtap(auth.fpo_line.code)}`} />}
          {auth.reserved_cents != null && <KeyValue k="Reservado" v={fmtCents(auth.reserved_cents)} />}
          {(auth.ceiling_overridden || auth.reservation_mismatch) && (
            <div style={row}>
              {auth.ceiling_overridden && <Tag tone="warn">acima do teto</Tag>}
              {auth.reservation_mismatch && <Tag tone="warn">reserva na competência antiga</Tag>}
            </div>
          )}
        </div>
      )}
      {request.schedule && (
        <div style={grid}>
          <KeyValue k="Agendamento" v={fmtDateTime(request.schedule.at)} />
          <KeyValue k="Local" v={request.schedule.place} mono={false} />
          {request.schedule.notes && <KeyValue k="Observação" v={request.schedule.notes} mono={false} />}
        </div>
      )}
      <div>
        <h4 style={title}>Andamento</h4>
        <ol aria-label="Andamento" style={list}>
          {(request.events ?? []).map((ev, i) => (
            <li key={`${ev.status}-${ev.at}-${i}`}>
              <span>{eventLabel(ev.status)}</span>
              <span className="mono" style={muted}>{` · ${fmtDateTime(ev.at)}${ev.by ? ` · ${ev.by.name}` : ""}`}</span>
              {ev.reason && <span style={muted}>{` — ${ev.reason}`}</span>}
            </li>
          ))}
        </ol>
      </div>
      {guideError && <p role="alert" style={alert}>{guideError}</p>}
      {detail.isError && <p role="alert" style={alert}>{regulationError(detail.error)}</p>}
      {stale && (
        <div style={row}>
          <p role="alert" style={alert}>{stale}</p>
          <button type="button" style={buttonStyle} onClick={reload}>Recarregar</button>
        </div>
      )}
      {active === null && (
        <div style={row}>
          {actions.authorize && <button type="button" style={buttonStyle} onClick={() => startMode("authorize")}>Autorizar</button>}
          {actions.returnBack && <button type="button" style={secondaryButtonStyle} onClick={() => startMode("return")}>Devolver para complementar</button>}
          {actions.deny && <button type="button" style={secondaryButtonStyle} onClick={() => startMode("deny")}>Negar</button>}
          {actions.cancel && <button type="button" style={secondaryButtonStyle} onClick={() => startMode("cancel")}>Cancelar o pedido</button>}
        </div>
      )}
      {active === "authorize" && (
        <AuthorizeForm request={request} today={day} apac={canUseRegulationApac(user)} onDone={done} onStale={setStale} onCancel={close} />
      )}
      {active === "return" && (
        <ReasonAction label="Motivo da devolução" submitLabel="Devolver" onCancel={close}
          onSubmit={reasonAction(request, (reason, v) => returnRegulationRequest(id, reason, v), "Pedido devolvido à unidade solicitante para complementar.")} />
      )}
      {active === "deny" && (
        <ReasonAction label="Motivo da negativa" submitLabel="Negar pedido" onCancel={close}
          onSubmit={reasonAction(request, (reason, v) => denyRegulationRequest(id, reason, v), "Pedido negado.")} />
      )}
      {active === "cancel" && (
        <ReasonAction label="Motivo do cancelamento" submitLabel="Cancelar pedido" onCancel={close}
          onSubmit={reasonAction(request, (reason, v) => cancelRegulationRequest(id, reason, v), cancelText)} />
      )}
      {note && <p role="status" style={okText}>{note}</p>}
      <ScheduleOutcome request={request} onApplied={applied} onChanged={setNote} onStale={setStale} onStart={begin} />
      {extra?.({ request, applied, notify: setNote, stale: setStale, begin })}
    </section>
  );
}
