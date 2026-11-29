// Relatório de uma importação dos pacientes dos programas (módulo 27, Task 12; contrato §3; Q12, Q29–Q32; pré-voo B4, A7, A8). Lê
// `getSupplyEnrollmentImport` com as linhas em páginas de 100 pelo cursor opaco `before` (repassado como veio) e o filtro "só com erro" do
// api. Só o número da linha, a situação e os códigos, cada um com a coluna da planilha (Q30): nunca CPF, CNS, CID ou perfil.
// Os atos seguem a situação: conferida → "Aplicar" (step-up) ou "Descartar"; conferida com linha aplicada (Q31/Q32: a aplicação parou no
// meio, `rows_applied > 0`) → a frase e os mesmos dois atos; aplicada e descartada → só leitura. Sem desfazer (Q12). Todo ato manda a
// `version` lida e chama o api direto (nada no cache de mutações); uma chamada por vez. O 409 `supply_enrollment_import_changed` (versão
// velha, outra aplicação em curso ou a importação expirada em 7 dias) mostra a frase e relê uma vez, sem reenviar. Sem polling.
import { useRef, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError, applySupplyEnrollmentImport, discardSupplyEnrollmentImport, errorCode, getSupplyEnrollmentImport, type SupplyEnrollmentImportDetail,
  type SupplyImportRow
} from "../../lib/api";
import { describeActionError } from "../../lib/actionErrors";
import { useAuth } from "../../lib/auth";
import { fmtDateTime } from "../../lib/format";
import { STATIC_QUERY, SUPPLY_IMPORT_KEY } from "../../lib/supplies";
import { suppliesError } from "../../lib/suppliesErrors";
import {
  ROWS_PAGE, appliedText, discardedText, importStatusView, interruptedText, isInterrupted, rowErrorWithColumn
} from "../../lib/supplyImport";
import { ConfirmButton } from "../../components/ConfirmButton";
import { DataTable } from "../../components/DataTable";
import { KeyValue } from "../../components/KeyValue";
import { SensitiveAction } from "../../components/SensitiveAction";
import { Tag } from "../../components/Tag";
import { buttonStyle } from "../../components/formStyles";
import { alert, checkLabel, grid, list, muted, okText, panel, row, title } from "../exams/styles";

export const supplyImportKey = (id: string) => [ SUPPLY_IMPORT_KEY, id ] as const;

const lines = (n: number) => `${n} ${n === 1 ? "linha" : "linhas"}`;
// Na interrompida, o relatório é o retrato da conferência e só `rows_applied` é vivo (Q32): o que falta não tem número, e "Aplicar" fica
// sempre (A8; com tudo aplicado e sem o `finish`, só ele leva a importação a `applied`).
const INTERRUPTED_APPLY = "As linhas válidas que faltam viram inscrições ativas, com a cota das regras da cidade. As linhas com erro ficam de fora.";
const applyDescription = (h: SupplyEnrollmentImportDetail): string => {
  if (isInterrupted(h)) return INTERRUPTED_APPLY;
  const n = h.report.rows_valid;
  return `${n === 1 ? "1 linha vira inscrição ativa" : `${n} linhas viram inscrições ativas`}, com a cota das regras da cidade. As linhas com erro ficam de fora.`;
};
const ROW_STATUS: Record<string, { label: string; tone: string }> = {
  valid: { label: "válida", tone: "ok" }, error: { label: "com erro", tone: "down" }, applied: { label: "aplicada", tone: "info" }
};
const rowStatus = (s: string) => (Object.prototype.hasOwnProperty.call(ROW_STATUS, s) ? ROW_STATUS[s] : { label: s, tone: "neutral" });

export function ImportReport({ importId, onGoToSecurity, onChanged }: { importId: string; onGoToSecurity?(): void; onChanged?(): void }) {
  const client = useQueryClient();
  const auth = useAuth();
  const [ errorsOnly, setErrorsOnly ] = useState(false);
  const [ confirming, setConfirming ] = useState(false);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ actError, setActError ] = useState<string | null>(null);
  // A aplicação em curso: um segundo envio (o duplo clique antes de a tela desabilitar o botão) espera a mesma chamada.
  const applying = useRef<Promise<void> | null>(null);
  const result = useRef<SupplyEnrollmentImportDetail | null>(null);

  const q = useInfiniteQuery({
    queryKey: [ ...supplyImportKey(importId), errorsOnly ? "error" : "all" ],
    queryFn: ({ pageParam }) => getSupplyEnrollmentImport(importId, {
      ...(pageParam ? { before: pageParam } : {}), ...(errorsOnly ? { status: "error" as const } : {}), limit: ROWS_PAGE
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    placeholderData: keepPreviousData,
    ...STATIC_QUERY
  });
  const head = q.data?.pages[0];
  const rows = (q.data?.pages ?? []).flatMap((p) => p.rows);

  function afterAct() {
    void client.invalidateQueries({ queryKey: supplyImportKey(importId) });
    onChanged?.();
  }
  function start() { setNotice(null); setActError(null); }

  // 401 (step-up ou sessão) é do SensitiveAction na aplicação; no descarte a tela diz a frase. O resto fecha a confirmação.
  function refused(err: unknown, sensitive: boolean) {
    if (err instanceof ApiError && err.status === 401) {
      if (sensitive) return;
      const d = describeActionError(err);
      setActError(d.kind === "mfa_required" ? suppliesError(err) : d.message);
      if (d.kind === "session_expired") void auth.reload();
      return;
    }
    setConfirming(false);
    setActError(suppliesError(err));
    // Relê a importação em todos os filtros (o outro guardaria a versão velha); rede ou 5xx: o ato pode ter entrado. Nunca reenvia.
    const reread = () => void client.invalidateQueries({ queryKey: supplyImportKey(importId) });
    if (errorCode(err) === "supply_enrollment_import_changed") { reread(); return; }
    if (!(err instanceof ApiError) || err.status >= 500) reread();
  }

  function apply(h: SupplyEnrollmentImportDetail): Promise<void> {
    if (applying.current) return applying.current;
    let call: Promise<SupplyEnrollmentImportDetail>;
    try { call = applySupplyEnrollmentImport(h.id, h.version); } catch (err) { call = Promise.reject(err); }
    const running: Promise<void> = call
      .then((d) => { result.current = d; }, (err: unknown) => { refused(err, true); throw err; })
      .finally(() => { if (applying.current === running) applying.current = null; });
    applying.current = running;
    return running;
  }

  function applied() {
    const done = result.current;
    result.current = null;
    setConfirming(false);
    if (!done) return;
    setNotice(appliedText(done));
    afterAct();
  }

  async function discard(h: SupplyEnrollmentImportDetail) {
    start();
    try {
      const d = await discardSupplyEnrollmentImport(h.id, h.version);
      setNotice(discardedText(d));
      afterAct();
    } catch (err) {
      refused(err, false);
    }
  }

  const status = head ? importStatusView(head.status) : null;
  return (
    <section aria-label="Importação" style={panel}>
      <h3 style={title}>{head ? `Importação enviada em ${fmtDateTime(head.created_at)}` : "Importação"}</h3>
      {q.isPending && <p className="mono" style={muted}>carregando…</p>}
      {q.isError && !q.data && <p role="alert" style={alert}>{suppliesError(q.error)}</p>}
      {notice && <p role="status" style={okText}>{notice}</p>}
      {actError && <p role="alert" style={alert}>{actError}</p>}
      {head && status && (
        <>
          <div style={grid}>
            <KeyValue k="Situação" v={<Tag tone={status.tone}>{status.label}</Tag>} />
            {/* `rows_valid` do resumo: as válidas da conferência e, depois da aplicação, as aplicadas (o relatório refeito teria 0). */}
            <KeyValue k="Linhas válidas" v={`${head.rows_valid} de ${head.rows_total}`} />
            <KeyValue k="Linhas com erro" v={head.report.rows_error} />
            {(head.report.rows_applied > 0 || head.status === "applied") && <KeyValue k="Linhas aplicadas" v={head.report.rows_applied} />}
            <KeyValue k="Enviada por" v={head.uploaded_by?.name || "—"} mono={false} />
            {head.applied_at && <KeyValue k="Aplicada em" v={fmtDateTime(head.applied_at)} />}
          </div>

          {isInterrupted(head) && <p style={{ margin: 0, fontSize: 12.5, color: "var(--warn)" }}>{interruptedText}</p>}
          {!confirming && <Actions head={head} onApply={() => { start(); setConfirming(true); }} onDiscard={() => discard(head)} />}
          {confirming && (
            <SensitiveAction
              title="Aplicar a importação"
              description={applyDescription(head)}
              requiresStepUp
              confirmLabel="Confirmar aplicação"
              run={() => apply(head)}
              onDone={applied}
              onCancel={() => setConfirming(false)}
              onGoToSecurity={onGoToSecurity}
              translateError={(err) => suppliesError(err)}
            />
          )}

          <ErrorsByCode codes={head.report.errors_by_code} />

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ ...row, justifyContent: "space-between" }}>
              <h4 style={title}>Linhas da planilha</h4>
              <label style={checkLabel}>
                <input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} />
                só com erro
              </label>
            </div>
            {q.isPlaceholderData && <p className="mono" style={muted}>carregando…</p>}
            <DataTable<SupplyImportRow>
              label="Linhas da planilha"
              cols={[
                { label: "Linha", w: "0.5fr", card: "title", render: (r) => <span className="mono">{`linha ${r.line}`}</span> },
                { label: "Situação", w: "0.6fr", render: (r) => { const s = rowStatus(r.status); return <Tag tone={s.tone}>{s.label}</Tag>; } },
                { label: "Erros", w: "2.4fr", render: (r) => r.error_codes.length === 0 ? <span>—</span> : (
                  <span>{r.error_codes.map((code, i) => <span key={`${code}-${i}`} style={{ display: "block" }}>{rowErrorWithColumn(code)}</span>)}</span>
                ) }
              ]}
              rows={rows} rowKey={(r) => `${r.line}`} empty={errorsOnly ? "nenhuma linha com erro" : "nenhuma linha"}
            />
            {q.hasNextPage && (
              <div style={row}>
                <button type="button" style={buttonStyle} disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                  {q.isFetchingNextPage ? "carregando…" : "carregar mais"}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Actions({ head, onApply, onDiscard }: { head: SupplyEnrollmentImportDetail; onApply(): void; onDiscard(): Promise<void> }) {
  if (head.status !== "validated") return <p style={muted}>só leitura: esta importação não tem mais atos</p>;
  const interrupted = isInterrupted(head);
  const n = head.report.rows_valid;
  const question = interrupted
    ? "Descartar esta importação? As inscrições já aplicadas ficam, as linhas que faltam não entram e o arquivo é apagado."
    : "Descartar esta importação? O arquivo é apagado e nenhuma inscrição é criada.";
  return (
    <div style={row}>
      {interrupted
        ? <button type="button" style={buttonStyle} onClick={onApply}>Aplicar</button>
        : n > 0
        ? <button type="button" style={buttonStyle} onClick={onApply}>{`Aplicar ${lines(n)}`}</button>
        : <p style={muted}>nenhuma linha válida para aplicar: corrija a planilha e envie de novo</p>}
      <ConfirmButton label="Descartar" variant="danger" question={question} onConfirm={onDiscard} />
    </div>
  );
}

// B4: `errors_by_code` é um objeto; a lista sai de `Object.entries`, a maior contagem primeiro, com a coluna ao lado da frase (A7).
function ErrorsByCode({ codes }: { codes: Record<string, number> }) {
  const errors = Object.entries(codes).sort((a, b) => b[1] - a[1]);
  if (errors.length === 0) return null;
  return (
    <div>
      <h4 style={title}>Erros por código</h4>
      <ul style={list}>
        {errors.map(([ code, n ]) => <li key={code}>{`${rowErrorWithColumn(code)}: ${n}`}</li>)}
      </ul>
    </div>
  );
}
