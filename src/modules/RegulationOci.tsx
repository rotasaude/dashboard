// RegulationOci (módulo 26b, Task 8): OCI em andamento. A lista não traz laudo nem CID; "Abrir" lê o pedido (leitura nominal, com trilha)
// para marcar os secundários e encerrar. O prazo da oncologia e a validade são do api; a tela mostra o que ele manda.
import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApacOptions, getRegulationRequest, listOci } from "../lib/api";
import type { OciItem, RegulationRequest } from "../lib/api";
import { cityIsoDate } from "../lib/format";
import {
  APAC_OPTIONS_KEY, NOMINAL_QUERY, OCI_LIST_KEY, STATIC_QUERY, competenceLabel, ociAlarms, ociProgress, regulationApacError
} from "../lib/regulationApac";
import { Panel } from "../components/Panel";
import { DataTable } from "../components/DataTable";
import { Tag } from "../components/Tag";
import { buttonStyle, secondaryButtonStyle } from "../components/formStyles";
import { alert, muted, row, stack } from "./exams/styles";
import { ApacGate } from "./regulation/apac/ApacGate";
import { OciProcedures } from "./regulation/apac/OciProcedures";

const REQUEST_KEY = "regulationOciRequest";

export function RegulationOci({ today, onGoToSecurity }: { today?: string; onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="OCI em andamento" sub="secundários, encerramento e prazo da oncologia" allow={(r) => r.regulator}>
      {() => <Body today={today ?? cityIsoDate()} />}
    </ApacGate>
  );
}

function Body({ today }: { today: string }) {
  const queryClient = useQueryClient();
  const [ openId, setOpenId ] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: [ OCI_LIST_KEY ],
    queryFn: ({ pageParam }) => listOci(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    ...NOMINAL_QUERY
  });
  const request = useQuery({ queryKey: [ REQUEST_KEY, openId ], queryFn: () => getRegulationRequest(openId as string), enabled: openId !== null, ...NOMINAL_QUERY });
  const options = useQuery({ queryKey: [ APAC_OPTIONS_KEY ], queryFn: getApacOptions, enabled: openId !== null, ...STATIC_QUERY });
  const items = (list.data?.pages ?? []).flatMap((p) => p.items);
  const openItem = items.find((i) => i.id === openId);
  const alarmed = items.filter((i) => ociAlarms(i).length > 0).length;

  return (
    <div style={stack}>
      {alarmed > 0 && <p role="alert" style={alert}>{alarmed} OCI com alarme: oncologia perto dos 30 dias ou validade vencida.</p>}
      <Panel title="OCI em andamento">
        <div style={stack}>
          {list.isPending && <p className="mono" style={muted}>carregando…</p>}
          {list.isError && !list.data && <p role="alert" style={alert}>{regulationApacError(list.error)}</p>}
          {list.data && (
            <DataTable<OciItem>
              label="OCI em andamento"
              cols={[
                { label: "Pedido", w: "1fr", card: "title", render: (i) => <span className="mono">{i.request_ref}</span> },
                { label: "OCI", w: "2fr", render: (i) => i.target_name },
                { label: "Prestador", w: "1.4fr", render: (i) => i.care_provider?.name ?? "—" },
                { label: "Número", w: "1.2fr", render: (i) => <span className="mono">{i.authorization_number ?? "—"}</span> },
                { label: "Validade até", w: "1fr", render: (i) => (i.valid_until_competence ? competenceLabel(i.valid_until_competence) : "—") },
                { label: "Andamento", w: "1.2fr", render: (i) => (
                  <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span>{ociProgress(i)}</span>
                    {i.oncology_alert && <Tag tone="down">{i.days_open !== null ? `oncologia: ${i.days_open} dias` : "oncologia"}</Tag>}
                    {i.expired && <Tag tone="down">vencida</Tag>}
                  </span>
                ) },
                { label: "Ação", w: "90px", card: "actions", render: (i) => (
                  <button type="button" style={secondaryButtonStyle} onClick={() => setOpenId(i.id)}>Abrir</button>
                ) }
              ]}
              rows={items} rowKey={(i) => i.id} empty="nenhuma OCI em andamento"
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
      {openId !== null && (
        <Panel title="Procedimentos da OCI">
          <div style={stack}>
            {openItem && ociAlarms(openItem).map((text) => <p key={text} role="alert" style={alert}>{text}</p>)}
            {request.isPending && <p className="mono" style={muted}>carregando…</p>}
            {request.isError && !request.data && <p role="alert" style={alert}>{regulationApacError(request.error)}</p>}
            {request.data && (
              <OciProcedures key={openId} request={request.data} options={options.data} today={today}
                onChanged={(next: RegulationRequest) => { queryClient.setQueryData([ REQUEST_KEY, openId ], next); void list.refetch(); }}
                onStale={() => { void request.refetch(); void list.refetch(); }} />
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
