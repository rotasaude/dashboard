// RegulationRnds — envio da regulação à RNDS (módulo 26c; contrato §3–§6, Q10, Q11, Q13, Q25, Q29): pedidos aceitos, parados e
// recusados, com o motivo, os atalhos de quem corrige e o "Reenviar" do admin. Sem `rnds_regulation` não há leitura: só a frase de
// desligado. Com a credencial recusada (Q10) a tela abre e a faixa diz o que falta. A lista nunca mostra paciente: só o `request_ref` e os
// códigos, como o api manda. Tudo sem pessoa: leitura ao abrir, depois do reenvio e no "Atualizar"; nenhum polling.
// D11: o filtro `status=queued` do api não traz o `sending`, mas o total "Na fila" traz; a tela não tenta igualar os dois.
import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, errorCode, getRegulationRndsStatus, listRegulationRndsSyncs, retryRegulationRndsSync, type RegulationRndsSync } from "../lib/api";
import { useAuth } from "../lib/auth";
import { featureDisabledKey } from "../lib/features";
import { fmtDateTime } from "../lib/format";
import {
  RNDS_SETTINGS_KEY, RNDS_STATUS_KEY, RNDS_SYNCS_KEY, REASON_FILTERS, SKELETON_FILTER, SKELETON_FILTER_LABEL, STATIC_QUERY,
  canUseRegulationRnds, isStale, miraStatusLabel, regulationRndsError, requestLink, rndsRoles, syncStatusLabel, syncStatusTone, totals,
  type FixTarget, type RndsRoles
} from "../lib/regulationRnds";
import {
  REGULATION_RNDS_DISABLED, REJECTED_WITHOUT_CODE, blockReasonText, lastRefusalText, regulationRndsErrorText
} from "../lib/regulationRndsErrors";
import { DataTable, type Column } from "../components/DataTable";
import { EmptyState } from "../components/EmptyState";
import { KeyValue } from "../components/KeyValue";
import { SensitiveAction } from "../components/SensitiveAction";
import { Tag } from "../components/Tag";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../components/formStyles";
import { SegmentedControl } from "../shell/SegmentedControl";
import { alert, fieldLabel, grid, muted, okText, row, stack } from "./exams/styles";
import { RegulationGate } from "./regulation/RegulationGate";
import { RndsAlertBand } from "./regulation/RndsAlertBand";
import { RndsFixCell } from "./regulation/RndsFixCell";
import { RndsSettingsSummary } from "./regulation/RndsSettingsSummary";

// Frases (proposta; os rótulos do Envio são da Q32; a nota da lista, do coordenador em 2026-11-28, docs 0233d2f).
const LIST_NOTE =
  "A lista não mostra o paciente. " +
  "O pedido parado volta à fila sozinho, na verificação de hora em hora, depois que o dado é corrigido. " +
  "A falta antiga, registrada sem o horário e o prestador, fica parada. " +
  "O recusado volta quando o dado muda.";
const DESIRED_LABEL = "situação a enviar: ";
const SENT_LABEL = "última situação aceita pela RNDS: ";
const RETRY_DESCRIPTION =
  "Reenvia o mesmo documento, sem mudar o conteúdo. Use quando a recusa foi passageira. Se o dado estava errado, corrija a origem: o pedido volta sozinho.";
const PAUSED_NOTE = "o envio está parado — resolva o que falta na faixa acima";
const retriedText = (ref: string) => `Pedido ${ref} de volta à fila de envio.`;
const attemptsText = (n: number) => `${n} ${n === 1 ? "tentativa" : "tentativas"}`;

type Situation = "" | "blocked" | "rejected" | "failed" | "queued";
const SITUATIONS: { key: Situation; label: string }[] = [
  { key: "", label: "Todos" }, { key: "blocked", label: "Parados" }, { key: "rejected", label: "Recusados" },
  { key: "failed", label: "Com falha" }, { key: "queued", label: "Na fila" }
];
// Reabrir a tela relê: o cache de 30 s do app mostraria a lista antiga.
const FRESH = { ...STATIC_QUERY, staleTime: 0, refetchOnMount: "always" } as const;

const canRetry = (i: RegulationRndsSync) => i.status === "rejected" || i.status === "failed";
const reasonFilterLabel = (code: string) => (code === SKELETON_FILTER ? SKELETON_FILTER_LABEL : regulationRndsErrorText(code));

// Motivos e recusas, um por linha. O recusado sem código ganha frase própria (D7); códigos numa linha que não está recusada são da
// última recusa (D8: reenvio ou recusa de DELETE na reconciliação; frase da Q32).
function reasonLines(i: RegulationRndsSync): string[] {
  const lines = i.blocked_reasons.map(blockReasonText);
  if (i.status === "rejected" && i.last_error_codes.length === 0) lines.push(REJECTED_WITHOUT_CODE);
  const refusal = i.status === "rejected" ? regulationRndsErrorText : lastRefusalText;
  for (const code of i.last_error_codes) lines.push(refusal(code));
  if (i.status === "failed") lines.push(attemptsText(i.attempts));
  return lines;
}

export function RegulationRnds({ onGoTo, onGoToSecurity }: { onGoTo?(t: FixTarget): void; onGoToSecurity?(): void } = {}) {
  return (
    <RegulationGate title="Envio à RNDS" sub="pedidos aceitos, parados e recusados pela RNDS" allow={(r) => r.admin || r.regulator}>
      {() => <Body onGoTo={onGoTo} onGoToSecurity={onGoToSecurity} />}
    </RegulationGate>
  );
}

function Body(props: { onGoTo?(t: FixTarget): void; onGoToSecurity?(): void }) {
  const { user } = useAuth();
  if (!canUseRegulationRnds(user)) return <EmptyState title={REGULATION_RNDS_DISABLED} />;
  return <RndsBody roles={rndsRoles(user)} {...props} />;
}

function RndsBody({ roles, onGoTo, onGoToSecurity }: { roles: RndsRoles; onGoTo?(t: FixTarget): void; onGoToSecurity?(): void }) {
  const client = useQueryClient();
  const [ situation, setSituation ] = useState<Situation>("");
  const [ reason, setReason ] = useState("");
  const [ retrying, setRetrying ] = useState<RegulationRndsSync | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ problem, setProblem ] = useState<string | null>(null);

  const status = useQuery({ queryKey: [ RNDS_STATUS_KEY ], queryFn: getRegulationRndsStatus, ...FRESH });
  const list = useInfiniteQuery({
    queryKey: [ RNDS_SYNCS_KEY, situation, reason ],
    queryFn: ({ pageParam }) => listRegulationRndsSyncs({ status: situation || null, reason: reason || null, before: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    ...FRESH
  });

  const clear = () => { setNotice(null); setProblem(null); };
  const reread = () => {
    void client.invalidateQueries({ queryKey: [ RNDS_STATUS_KEY ] });
    void client.invalidateQueries({ queryKey: [ RNDS_SYNCS_KEY ] });
  };
  const refresh = () => {
    clear();
    reread();
    if (!roles.admin) void client.invalidateQueries({ queryKey: [ RNDS_SETTINGS_KEY ] });
  };

  // Interruptor desligado ou papel recusado pelo api: a frase no lugar da tela.
  const refused = [ status.error, list.error ].find((e) => featureDisabledKey(e) !== null || errorCode(e) === "missing_role");
  if (refused) return <EmptyState title={regulationRndsError(refused)} />;

  // 409 (não está mais recusado nem com falha), 404 (D12) e 403 (o envio parou entre a leitura e o clique, Q10): o estado mudou.
  // Fecha a confirmação, diz a frase e relê uma vez. O `mfa_required` e o resto ficam com o SensitiveAction.
  async function retry(item: RegulationRndsSync) {
    try {
      await retryRegulationRndsSync(item.id);
    } catch (err) {
      const changed = isStale(err, "not_retryable") || (err instanceof ApiError && err.status === 404) || featureDisabledKey(err) !== null;
      if (changed) { setRetrying(null); setProblem(regulationRndsError(err)); reread(); }
      throw err;
    }
  }

  const paused = status.data?.usable === false;
  const items = (list.data?.pages ?? []).flatMap((p) => p.items);

  const cols: Column<RegulationRndsSync>[] = [
    { label: "Pedido", w: "1fr", card: "title", render: (i) => {
      const target = requestLink(i, roles);
      return target
        ? <button type="button" style={linkStyle} onClick={() => onGoTo?.(target)}>{`Pedido ${i.request_ref}`}</button>
        : <span className="mono">{i.request_ref}</span>;
    } },
    { label: "Envio", w: "1.4fr", render: (i) => (
      <div style={cell}>
        <div style={row}>
          <Tag tone={syncStatusTone(i.status)}>{syncStatusLabel(i.status)}</Tag>
          {i.late && <Tag tone="down">atrasado</Tag>}
        </div>
        <span style={muted}>{`${DESIRED_LABEL}${miraStatusLabel(i.desired_status)}`}</span>
        <span style={muted}>{`${SENT_LABEL}${miraStatusLabel(i.sent_status)}`}</span>
      </div>
    ) },
    { label: "Motivo", w: "2.2fr", render: (i) => {
      const lines = reasonLines(i);
      return lines.length === 0 ? "—" : <div style={cell}>{lines.map((l, idx) => <span key={`${idx}:${l}`}>{l}</span>)}</div>;
    } },
    { label: "Datas", w: "1.2fr", render: (i) => (
      <div style={cell}>
        <span>{`mudou em ${fmtDateTime(i.enqueued_at)}`}</span>
        <span>{i.last_accepted_at ? `último aceite: ${fmtDateTime(i.last_accepted_at)}` : "nunca aceito"}</span>
      </div>
    ) },
    { label: "Ação", w: "1.6fr", card: "actions", render: (i) => (
      <div style={cell}>
        <RndsFixCell item={i} roles={roles} onGoTo={onGoTo} />
        {roles.admin && canRetry(i) && (
          <button type="button" style={secondaryButtonStyle} disabled={paused}
            onClick={() => { clear(); setRetrying(i); }}>
            {`Reenviar — ${i.request_ref}`}
          </button>
        )}
      </div>
    ) }
  ];

  return (
    <div style={stack}>
      {status.data && <RndsAlertBand status={status.data} />}
      {status.isError && <p role="alert" style={alert}>{regulationRndsError(status.error)}</p>}
      <div style={{ ...row, justifyContent: "space-between", alignItems: "flex-end" }}>
        {status.data ? (
          <div role="group" aria-label="Totais" style={grid}>
            {totals(status.data).map((t) => <KeyValue key={t.label} k={t.label} v={String(t.value)} />)}
          </div>
        ) : status.isPending ? <p className="mono" style={muted}>carregando…</p> : <span />}
        <div style={row}>
          {roles.admin && (
            <button type="button" style={secondaryButtonStyle} onClick={() => onGoTo?.({ screen: "regulation-settings" })}>
              Abrir Prazos e lista do enfermeiro
            </button>
          )}
          <button type="button" style={secondaryButtonStyle} onClick={refresh}>Atualizar</button>
        </div>
      </div>

      <p role="note" style={{ margin: 0, fontSize: 12.5 }}>{LIST_NOTE}</p>
      <div style={{ ...row, alignItems: "flex-end" }}>
        <div role="group" aria-label="Situação" style={fieldLabel}>
          <span>Situação</span>
          <SegmentedControl options={SITUATIONS} value={situation}
            onChange={(s) => { setSituation(s); setReason(""); setRetrying(null); clear(); }} />
        </div>
        {situation === "blocked" && (
          <label style={fieldLabel}>
            Motivo
            <select aria-label="Motivo" value={reason} style={inputStyle} onChange={(e) => { setReason(e.target.value); setRetrying(null); clear(); }}>
              <option value="">todos</option>
              {REASON_FILTERS.map((c) => <option key={c} value={c}>{reasonFilterLabel(c)}</option>)}
            </select>
          </label>
        )}
      </div>

      {roles.admin && paused && <p style={muted}>{PAUSED_NOTE}</p>}
      {notice && <p role="status" style={okText}>{notice}</p>}
      {problem && <p role="alert" style={alert}>{problem}</p>}
      {retrying && (
        <SensitiveAction key={retrying.id}
          title={`Reenviar o pedido ${retrying.request_ref}`}
          description={RETRY_DESCRIPTION}
          requiresStepUp
          confirmLabel="Reenviar"
          run={() => retry(retrying)}
          onDone={() => { setRetrying(null); setNotice(retriedText(retrying.request_ref)); reread(); }}
          onCancel={() => setRetrying(null)}
          onGoToSecurity={onGoToSecurity}
          translateError={regulationRndsError}
        />
      )}

      {list.isPending && <p className="mono" style={muted}>carregando…</p>}
      {list.isError && <p role="alert" style={alert}>{regulationRndsError(list.error)}</p>}
      {list.data && <DataTable cols={cols} rows={items} rowKey={(i) => i.id} empty="nenhum pedido" />}
      {list.data && list.hasNextPage && (
        <div style={row}>
          <button type="button" style={buttonStyle} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
          </button>
        </div>
      )}

      {!roles.admin && roles.regulator && <RndsSettingsSummary />}
    </div>
  );
}

const cell = { display: "flex", flexDirection: "column" as const, gap: 4, alignItems: "flex-start" };
const linkStyle = {
  border: "none", background: "transparent", padding: 0, cursor: "pointer", fontSize: 12, color: "var(--accent)", textDecoration: "underline"
};
