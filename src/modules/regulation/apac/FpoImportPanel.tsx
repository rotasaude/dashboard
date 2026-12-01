// Importação conferida da FPO (módulo 26b, Task 7), no molde do "Saldo inicial" do 27b: a planilha é conferida no navegador
// (extensão, 5 MB antes de ler, cabeçalho de 9 colunas), vai como `{ file_base64 }` sem o nome e sai do estado depois do envio. O relatório
// vem do api; aplicar (step-up) e descartar mandam a `version` lida. `409 fpo_import_changed`: a frase e uma releitura. Sem lista de
// importações no api: a tela mostra só a que acabou de enviar. Onda final do api: a importação vem sem as linhas, que vêm paginadas
// (`listFpoImportRows`, "Carregar mais"); o relatório do aplicar diz as linhas recusadas na aplicação (o prestador deixou de valer
// para o teto), que a listagem relida mostra com `provider_not_found`. O api não guarda o arquivo: o descartar não promete apagá-lo.
import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError, applyFpoImport, discardFpoImport, fetchFpoImportTemplate, getFpoImport, listFpoImportRows, uploadFpoImport
} from "../../../lib/api";
import type { CareProvider, FpoImportDetail, FpoImportRow } from "../../../lib/api";
import { describeActionError } from "../../../lib/actionErrors";
import {
  FPO_IMPORT_ERRORS, FPO_IMPORT_KEY, FPO_LINES_KEY, STATIC_QUERY, discardedText, financingLabel, fpoFileProblem, fpoHeaderProblem, fpoRowErrorText,
  fpoStatusLabel, isStale, levelLabel, readFirstLine, regulationApacError
} from "../../../lib/regulationApac";
import { importStatusView } from "../../../lib/csvImport";
import { fmtCents } from "../../../lib/transport";
import { ActionButton } from "../../../components/ActionButton";
import { ConfirmButton } from "../../../components/ConfirmButton";
import { DataTable } from "../../../components/DataTable";
import { KeyValue } from "../../../components/KeyValue";
import { Panel } from "../../../components/Panel";
import { SensitiveAction } from "../../../components/SensitiveAction";
import { Tag } from "../../../components/Tag";
import { buttonStyle } from "../../../components/formStyles";
import { saveFile } from "../../lab/saveFile";
import { alert, box, checkLabel, fieldLabel, grid, list, muted, okText, row, stack, title } from "../../exams/styles";

const NOTE = "A planilha cria as linhas novas e atualiza a quantidade e o valor das que já existem (mesma competência, prestador, nível, código e financiamento). A competência de cada linha vem na planilha.";
const TEMPLATE_NAME = "modelo-fpo.csv";
const lines = (n: number) => `${n} ${n === 1 ? "linha" : "linhas"}`;
// Debaixo da chave do relatório: invalidar/reler o relatório relê as linhas junto.
const reportKey = (id: string) => [ FPO_IMPORT_KEY, id ] as const;
const rowsKey = (id: string) => [ FPO_IMPORT_KEY, id, "rows" ] as const;
export const READ_ONLY_TEXT = "só leitura: esta importação já foi aplicada ou descartada";
// Q73 (d): as linhas recusadas no aplicar (report.refused_lines), com plural de verdade.
export function refusedText(refused: number[]): string {
  const why = "de fora da aplicação porque o prestador deixou de valer para o teto";
  return refused.length === 1
    ? `1 linha ficou ${why}: linha ${refused[0]}`
    : `${refused.length} linhas ficaram ${why}: linhas ${refused.join(", ")}`;
}

export function FpoImportPanel({ providers, onGoToSecurity }: { providers: CareProvider[]; onGoToSecurity?(): void }) {
  const [ importId, setImportId ] = useState<string | null>(null);
  return (
    <Panel title="Importar a programação">
      <div style={stack}>
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink2)" }}>{NOTE}</p>
        <TemplateButton />
        <UploadForm onUploaded={setImportId} />
        {importId && <Report key={importId} importId={importId} providers={providers} onGoToSecurity={onGoToSecurity} />}
      </div>
    </Panel>
  );
}

function TemplateButton() {
  const [ error, setError ] = useState<string | null>(null);
  async function download() {
    setError(null);
    try {
      const file = await fetchFpoImportTemplate();
      saveFile(file, file.filename ?? TEMPLATE_NAME);
    } catch (err) {
      setError(regulationApacError(err));
    }
  }
  return (
    <div style={row}>
      <ActionButton variant="secondary" onClick={download}>Baixar o modelo</ActionButton>
      {error && <p role="alert" style={alert}>{error}</p>}
    </div>
  );
}

// A planilha só vive aqui: conferida antes (recusada, nada sai), enviada no "enviar e conferir" e solta depois do envio.
function UploadForm({ onUploaded }: { onUploaded(id: string): void }) {
  const [ file, setFile ] = useState<File | null>(null);
  const [ problem, setProblem ] = useState<string | null>(null);
  const [ error, setError ] = useState<string | null>(null);
  const [ inputKey, setInputKey ] = useState(0);
  const checking = useRef(0);

  async function choose(chosen: File | null) {
    const seq = ++checking.current;
    setFile(null); setError(null);
    // O tamanho antes de ler: acima do teto nada é lido.
    let found = fpoFileProblem(chosen);
    if (!found && chosen) {
      try { found = fpoHeaderProblem(await readFirstLine(chosen)); } catch { found = FPO_IMPORT_ERRORS.invalid_file; }
    }
    if (seq !== checking.current) return;
    setProblem(found);
    if (!found) setFile(chosen);
  }

  async function send() {
    if (!file) return;
    setError(null);
    try {
      const sent = await uploadFpoImport(file);
      setFile(null); setProblem(null); setInputKey((k) => k + 1);
      onUploaded(sent.id);
    } catch (err) {
      setError(regulationApacError(err));
    }
  }

  return (
    <section aria-label="Enviar a planilha" style={box}>
      <label style={fieldLabel}>
        Planilha (.csv separado por ponto e vírgula, até 5 MB)
        <input key={inputKey} type="file" accept=".csv,text/csv" aria-label="Planilha da programação (FPO)" onChange={(e) => void choose(e.target.files?.[0] ?? null)} />
      </label>
      {problem && <p role="alert" style={alert}>{problem}</p>}
      {error && <p role="alert" style={alert}>{error}</p>}
      {file && (
        <div style={row}>
          <ConfirmButton label="enviar e conferir" variant="primary" question="Enviar a planilha para a conferência? Nenhuma linha muda antes de aplicar." onConfirm={send} />
        </div>
      )}
    </section>
  );
}

function Report({ importId, providers, onGoToSecurity }: { importId: string; providers: CareProvider[]; onGoToSecurity?(): void }) {
  const client = useQueryClient();
  const key = reportKey(importId);
  const q = useQuery({ queryKey: key, queryFn: () => getFpoImport(importId), ...STATIC_QUERY });
  const [ applying, setApplying ] = useState(false);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ actError, setActError ] = useState<string | null>(null);
  const head = q.data;
  const nameOf = (id: string) => providers.find((p) => p.id === id)?.name ?? "Prestador sem nome";

  // A versão é a do cache NO ENVIO: depois do 409 a releitura já a trocou.
  const versionNow = () => client.getQueryData<FpoImportDetail>(key)?.version;
  async function apply() {
    const version = versionNow();
    if (version === undefined) return;
    try {
      await applyFpoImport(importId, version);
    } catch (err) {
      if (isStale(err)) await client.refetchQueries({ queryKey: key });
      throw err;
    }
  }
  async function discard() {
    const version = versionNow();
    if (version === undefined) return;
    setNotice(null); setActError(null);
    try {
      await discardFpoImport(importId, version);
      setNotice(discardedText);
      void client.invalidateQueries({ queryKey: key });
    } catch (err) {
      const described = err instanceof ApiError && err.status === 401 ? describeActionError(err) : null;
      setActError(described && "message" in described ? described.message : regulationApacError(err));
      if (isStale(err)) void client.refetchQueries({ queryKey: key });
    }
  }

  const status = head ? importStatusView(head.status) : null;
  const refused = head?.report.refused_lines ?? [];
  return (
    <section aria-label="Importação da programação" style={box}>
      {q.isPending && <p className="mono" style={muted}>carregando…</p>}
      {q.isError && !q.data && <p role="alert" style={alert}>{regulationApacError(q.error)}</p>}
      {notice && <p role="status" style={okText}>{notice}</p>}
      {actError && <p role="alert" style={alert}>{actError}</p>}
      {head && status && (
        <>
          <div style={grid}>
            <KeyValue k="Situação" v={<Tag tone={status.tone}>{fpoStatusLabel(head.status)}</Tag>} />
            <KeyValue k="Linhas válidas" v={head.report.rows_valid} />
            <KeyValue k="Linhas com erro" v={head.report.rows_error} />
          </div>
          {head.status === "validated" && !applying && (
            <div style={row}>
              {head.report.rows_valid > 0
                ? <button type="button" style={buttonStyle} onClick={() => { setNotice(null); setActError(null); setApplying(true); }}>{`Aplicar ${lines(head.report.rows_valid)}`}</button>
                : <p style={muted}>nenhuma linha válida para aplicar: corrija a planilha e envie de novo</p>}
              <ConfirmButton label="Descartar" variant="danger" question="Descartar esta importação? Nenhuma linha da programação muda." onConfirm={discard} />
            </div>
          )}
          {head.status === "validated" && applying && (
            <SensitiveAction
              title="Aplicar a programação"
              description={`${lines(head.report.rows_valid)} viram linhas da programação (novas ou atualizadas). As linhas com erro ficam de fora.`}
              requiresStepUp
              run={apply}
              onDone={() => {
                setApplying(false);
                void client.invalidateQueries({ queryKey: key });
                void client.invalidateQueries({ queryKey: [ FPO_LINES_KEY ] });
              }}
              onCancel={() => setApplying(false)}
              onGoToSecurity={onGoToSecurity}
              translateError={regulationApacError}
            />
          )}
          {head.status !== "validated" && <p style={muted}>{READ_ONLY_TEXT}</p>}
          {refused.length > 0 && <p role="status" style={alert}>{refusedText(refused)}</p>}

          {Object.keys(head.report.errors_by_code).length > 0 && (
            <div>
              <h4 style={title}>Erros por código</h4>
              <ul style={list}>
                {Object.entries(head.report.errors_by_code).sort((a, b) => b[1] - a[1]).map(([ code, n ]) => <li key={code}>{`${fpoRowErrorText(code)}: ${n}`}</li>)}
              </ul>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h4 style={title}>Totais por prestador</h4>
            <DataTable
              label="Totais por prestador"
              cols={[
                { label: "Prestador", w: "1.6fr", card: "title", render: (t) => nameOf(t.care_provider_id) },
                { label: "Linhas", w: "0.6fr", align: "right", render: (t) => <span className="mono">{t.lines}</span> },
                { label: "Valor", w: "1fr", align: "right", render: (t) => <span className="mono">{fmtCents(t.amount_cents)}</span> }
              ]}
              rows={head.report.totals_by_provider} rowKey={(t) => t.care_provider_id} empty="nenhuma linha válida"
            />
          </div>
          <ImportRows importId={importId} />
        </>
      )}
    </section>
  );
}

// As linhas conferidas, pela ordem da planilha, uma página de cada vez. "só com erro" filtra as já carregadas.
function ImportRows({ importId }: { importId: string }) {
  const [ errorsOnly, setErrorsOnly ] = useState(false);
  const q = useInfiniteQuery({
    queryKey: rowsKey(importId),
    queryFn: ({ pageParam }) => listFpoImportRows(importId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    ...STATIC_QUERY
  });
  const all = (q.data?.pages ?? []).flatMap((p) => p.rows);
  const shown = all.filter((r) => !errorsOnly || r.status === "error");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ ...row, justifyContent: "space-between" }}>
        <h4 style={title}>Linhas da planilha</h4>
        <label style={checkLabel}>
          <input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} />
          só com erro
        </label>
      </div>
      {q.isPending && <p className="mono" style={muted}>carregando…</p>}
      {q.isError && <p role="alert" style={alert}>{regulationApacError(q.error)}</p>}
      {q.data && (
        <DataTable<FpoImportRow>
          label="Linhas da planilha"
          cols={[
            { label: "Linha", w: "0.5fr", card: "title", render: (r) => <span className="mono">{`linha ${r.line}`}</span> },
            { label: "Situação", w: "0.7fr", render: (r) => (r.status === "valid" ? <Tag tone="ok">válida</Tag> : r.status === "error" ? <Tag tone="down">com erro</Tag> : <Tag>{r.status}</Tag>) },
            { label: "Erros", w: "2fr", render: (r) => <span>{r.error_codes.map(fpoRowErrorText).join("; ") || "—"}</span> },
            { label: "CNES", w: "0.8fr", render: (r) => <span className="mono">{r.cnes ?? "—"}</span> },
            { label: "Nível e código", w: "1.2fr", render: (r) => <span>{r.level ? levelLabel(r.level) : "—"} <span className="mono">{r.code ?? ""}</span></span> },
            { label: "Financiamento", w: "0.8fr", render: (r) => (r.financing ? financingLabel(r.financing) : "—") },
            { label: "Quantidade", w: "0.7fr", align: "right", render: (r) => <span className="mono">{r.quantity ?? "—"}</span> },
            { label: "Valor", w: "0.9fr", align: "right", render: (r) => <span className="mono">{r.amount_cents == null ? "—" : fmtCents(r.amount_cents)}</span> }
          ]}
          rows={shown} rowKey={(r) => String(r.line)} empty={errorsOnly ? "nenhuma linha com erro" : "nenhuma linha"}
        />
      )}
      {q.hasNextPage && (
        <div style={row}>
          <button type="button" style={buttonStyle} disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            {q.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
          </button>
        </div>
      )}
    </div>
  );
}
