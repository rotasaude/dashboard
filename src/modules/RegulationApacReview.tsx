// RegulationApacReview (módulo 26b, Task 9): APAC em `awaiting_review` quando a cidade autoriza DEPOIS do atendimento comprovado.
// Q75: a lista é lida em qualquer momento (uma autorização que ficou à espera antes de a cidade voltar a "antes" tem caminho); vazia no
// modo "antes", a frase do modo. A referência abre o detalhe na "Fila regulada" (o atalho do envio à RNDS), sem o nome na linha.
// A lista não traz laudo nem CID; "Abrir" lê o pedido (leitura nominal, com trilha) para autorizar (emite o número) ou negar. A revisão
// vai com a versão do pedido lido e o id da autorização da lista. Motivo da negativa só na ação; nunca em URL, log ou chave de consulta.
import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getApacSettings, getRegulationRequest, listAwaitingReview, reviewAuthorization } from "../lib/api";
import type { AuthorizationReview, ReviewItem } from "../lib/api";
import type { FixTarget } from "../lib/regulationRnds";
import { errorCode } from "../lib/api";
import { cityIsoDate } from "../lib/format";
import {
  APAC_SETTINGS_KEY, NOMINAL_QUERY, REVIEW_LIST_KEY, STATIC_QUERY, isStale, kindLabel, regulationApacError
} from "../lib/regulationApac";
import { Panel } from "../components/Panel";
import { DataTable } from "../components/DataTable";
import { ConfirmButton } from "../components/ConfirmButton";
import { buttonStyle, secondaryButtonStyle } from "../components/formStyles";
import { alert, muted, okText, row, stack } from "./exams/styles";
import { ApacGate } from "./regulation/apac/ApacGate";
import { OciProcedures } from "./regulation/apac/OciProcedures";
import { ReasonAction } from "./regulation/ReasonAction";

const REQUEST_KEY = "regulationReviewRequest";
const BEFORE_TEXT = "a cidade autoriza antes do atendimento: não há revisão";
const DENIED_TEXT = "APAC negada: a reserva voltou ao teto, e o que foi feito vai para o BPA-I.";
const noop = () => undefined;

export function RegulationApacReview({ today, onGoTo, onGoToSecurity }: {
  today?: string; onGoTo?(t: FixTarget): void; onGoToSecurity?: () => void;
} = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="Revisão de APAC" sub="autorizar a APAC depois do atendimento comprovado" allow={(r) => r.regulator}>
      {() => <Review today={today ?? cityIsoDate()} onGoTo={onGoTo} />}
    </ApacGate>
  );
}

function Review({ today, onGoTo }: { today: string; onGoTo?(t: FixTarget): void }) {
  const settings = useQuery({ queryKey: [ APAC_SETTINGS_KEY ], queryFn: getApacSettings, ...STATIC_QUERY });
  const before = settings.data?.authorization_moment === "before";
  const [ open, setOpen ] = useState<ReviewItem | null>(null);
  const [ denying, setDenying ] = useState(false);
  const [ note, setNote ] = useState<string | null>(null);
  const [ failure, setFailure ] = useState<string | null>(null);
  const [ stale, setStale ] = useState(false);
  const busy = useRef(false);
  const list = useInfiniteQuery({
    queryKey: [ REVIEW_LIST_KEY ],
    queryFn: ({ pageParam }) => listAwaitingReview(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    // Q39: a lista não tem dado de paciente (id, referência, alvo e contagem) e o api não grava trilha: leitura sem pessoa.
    ...STATIC_QUERY
  });
  const requestId = open?.regulation_request_id ?? null;
  const request = useQuery({ queryKey: [ REQUEST_KEY, requestId ], queryFn: () => getRegulationRequest(requestId as string), enabled: requestId !== null, ...NOMINAL_QUERY });
  const items = (list.data?.pages ?? []).flatMap((p) => p.items);

  function close() { setOpen(null); setDenying(false); setStale(false); }

  function begin(item: ReviewItem) { setNote(null); setFailure(null); setStale(false); setDenying(false); setOpen(item); }

  // Devolve true quando a revisão passou. A versão é a do pedido lido; recusa de versão pede "Recarregar", de situação relê a lista uma vez.
  async function review(body: Omit<AuthorizationReview, "version">, success: (number: string | null) => string): Promise<boolean> {
    if (!open || !request.data || busy.current) return false;
    busy.current = true;
    setNote(null); setFailure(null);
    try {
      const done = await reviewAuthorization(open.id, { ...body, version: request.data.version });
      setNote(success(done.authorization?.number ?? null));
      close();
      void list.refetch();
      return true;
    } catch (err) {
      setFailure(regulationApacError(err));
      if (errorCode(err) === "invalid_transition") { close(); void list.refetch(); }
      else if (isStale(err)) setStale(true);
      return false;
    } finally { busy.current = false; }
  }

  const issue = async () => { await review({ decision: "issue" }, (n) => (n ? `Número ${n} emitido.` : "Número emitido.")); };
  const deny = async (reason: string) => { await review({ decision: "deny", reason }, () => DENIED_TEXT); };
  const reload = () => { setFailure(null); setStale(false); void request.refetch(); void list.refetch(); };

  return (
    <div style={stack}>
      {note && <p role="status" style={okText}>{note}</p>}
      {failure && (
        <div style={row}>
          <p role="alert" style={alert}>{failure}</p>
          {stale && <button type="button" style={buttonStyle} onClick={reload}>Recarregar</button>}
        </div>
      )}
      <Panel title="APAC aguardando a revisão">
        <div style={stack}>
          {list.isPending && <p className="mono" style={muted}>carregando…</p>}
          {list.isError && !list.data && <p role="alert" style={alert}>{regulationApacError(list.error)}</p>}
          {list.data && (
            <DataTable<ReviewItem>
              label="APAC aguardando a revisão"
              cols={[
                { label: "Pedido", w: "1fr", card: "title", render: (i) => (onGoTo
                  ? <button type="button" style={linkStyle} onClick={() => onGoTo({ screen: "regulation-queue", requestId: i.regulation_request_id })}>
                    {`Pedido ${i.request_ref}`}</button>
                  : <span className="mono">{i.request_ref}</span>) },
                { label: "Tipo", w: "1fr", render: (i) => kindLabel(i.authorization_kind) },
                { label: "Procedimento", w: "2fr", render: (i) => i.target_name },
                { label: "Prestador", w: "1.4fr", render: (i) => i.care_provider?.name ?? "—" },
                { label: "Realizados", w: "1fr", render: (i) => `${i.performed.done} de ${i.performed.total}` },
                { label: "Ação", w: "90px", card: "actions", render: (i) => (
                  <button type="button" style={secondaryButtonStyle} onClick={() => begin(i)}>Abrir</button>
                ) }
              ]}
              rows={items} rowKey={(i) => i.id} empty={before ? BEFORE_TEXT : "nenhuma APAC aguardando a revisão"}
            />
          )}
          {list.data && list.hasNextPage && (
            <div style={row}>
              <button type="button" style={buttonStyle} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {list.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
              </button>
            </div>
          )}
        </div>
      </Panel>
      {open && (
        <Panel title={open.target_name}>
          <div style={stack}>
            {request.isPending && <p className="mono" style={muted}>carregando…</p>}
            {request.isError && !request.data && <p role="alert" style={alert}>{regulationApacError(request.error)}</p>}
            {request.data && (
              <>
                {(request.data.procedures ?? []).length > 0 && (
                  <OciProcedures key={open.id} request={request.data} options={undefined} today={today} readOnly onChanged={noop} onStale={noop} />
                )}
                {!denying && (
                  <div style={row}>
                    <ConfirmButton label="Autorizar a APAC" question="Emitir o número da APAC agora?" variant="primary" onConfirm={issue} />
                    <button type="button" style={secondaryButtonStyle} onClick={() => { setNote(null); setDenying(true); }}>Negar a APAC</button>
                    <button type="button" style={secondaryButtonStyle} onClick={close}>Fechar</button>
                  </div>
                )}
                {denying && <ReasonAction label="Motivo da negativa" submitLabel="Negar" onCancel={() => setDenying(false)} onSubmit={deny} />}
              </>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}

// O mesmo link do "Pedido <ref>" do envio à RNDS.
const linkStyle = {
  border: "none", background: "transparent", padding: 0, cursor: "pointer", fontSize: 12, color: "var(--accent)", textDecoration: "underline"
};
