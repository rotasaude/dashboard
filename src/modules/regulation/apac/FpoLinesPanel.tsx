// Linhas da FPO (módulo 26b, Task 7): teto em dinheiro por prestador e competência, em páginas (cursor `next_before`). O saldo é o do
// api; a tela não o recalcula. O administrador cria e edita; o regulador só lê.
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { listFpoLines } from "../../../lib/api";
import type { CareProvider, FpoLine } from "../../../lib/api";
import { FPO_LINES_KEY, STATIC_QUERY, financingLabel, levelLabel, regulationApacError } from "../../../lib/regulationApac";
import { fmtCents } from "../../../lib/transport";
import { Panel } from "../../../components/Panel";
import { DataTable } from "../../../components/DataTable";
import { Tag } from "../../../components/Tag";
import { buttonStyle, secondaryButtonStyle } from "../../../components/formStyles";
import { alert, muted, row, stack } from "../../exams/styles";
import { FpoLineForm } from "./FpoLineForm";

export function FpoLinesPanel({ competence, competences, careProviderId, providers, admin, onGoToSecurity }: {
  competence: string; competences: string[]; careProviderId: string | null; providers: CareProvider[]; admin: boolean; onGoToSecurity?(): void;
}) {
  const q = useInfiniteQuery({
    queryKey: [ FPO_LINES_KEY, competence, careProviderId ],
    queryFn: ({ pageParam }) => listFpoLines({ competence, careProviderId, before: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    ...STATIC_QUERY
  });
  // `false`: fechado; `null`: linha nova; id: editando (a linha vem da leitura mais nova, com a versão dela).
  const [ editing, setEditing ] = useState<string | null | false>(false);
  const items = (q.data?.pages ?? []).flatMap((p) => p.items);
  const [ snapshot, setSnapshot ] = useState<FpoLine | null>(null);
  const editLine = typeof editing === "string" ? items.find((l) => l.id === editing) ?? snapshot : null;

  return (
    <Panel title="Linhas da programação">
      <div style={stack}>
        {admin && editing === false && <div style={row}><button type="button" style={buttonStyle} onClick={() => { setSnapshot(null); setEditing(null); }}>Nova linha</button></div>}
        {admin && editing !== false && (
          <FpoLineForm key={editing ?? "new"} line={editLine} providers={providers} competences={competences} competence={competence} careProviderId={careProviderId}
            onGoToSecurity={onGoToSecurity} onCancel={() => setEditing(false)}
            onDone={() => { setEditing(false); void q.refetch(); }} />
        )}
        {q.isPending && <p className="mono" style={muted}>carregando…</p>}
        {q.isError && !q.data && <p role="alert" style={alert}>{regulationApacError(q.error)}</p>}
        {q.data && (
          <DataTable<FpoLine>
            label="Linhas da programação"
            cols={[
              { label: "Prestador", w: "1.4fr", card: "title", render: (l) => l.care_provider.name },
              { label: "Nível e código", w: "1.8fr", render: (l) => (
                <span>{levelLabel(l.level)} <span className="mono">{l.code}</span>{l.name ? ` ${l.name}` : ""}</span>
              ) },
              { label: "Financiamento", w: "1fr", render: (l) => (l.faec_program ? `${financingLabel(l.financing)} (${l.faec_program})` : financingLabel(l.financing)) },
              { label: "Programado", w: "1fr", align: "right", render: (l) => (
                <span style={{ display: "flex", flexDirection: "column" }}><span className="mono">{l.quantity}</span><span className="mono">{fmtCents(l.amount_cents)}</span></span>
              ) },
              { label: "Complemento por unidade", w: "1fr", align: "right", render: (l) => <span className="mono">{fmtCents(l.complement_cents_per_unit)}</span> },
              { label: "Reservado", w: "1fr", align: "right", render: (l) => <span className="mono">{fmtCents(l.reserved_cents)}</span> },
              { label: "Saldo", w: "1fr", align: "right", render: (l) => (l.balance_cents <= 0 ? <Tag tone="down">{fmtCents(l.balance_cents)}</Tag> : <span className="mono">{fmtCents(l.balance_cents)}</span>) },
              ...(admin ? [ {
                label: "Ação", w: "90px", card: "actions" as const,
                render: (l: FpoLine) => <button type="button" style={secondaryButtonStyle} onClick={() => { setSnapshot(l); setEditing(l.id); }}>Editar</button>
              } ] : [])
            ]}
            rows={items} rowKey={(l) => l.id} empty="nenhuma linha da programação nesta competência"
          />
        )}
        {q.data && q.hasNextPage && (
          <div style={row}>
            <button type="button" style={buttonStyle} disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              {q.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
            </button>
          </div>
        )}
      </div>
    </Panel>
  );
}
