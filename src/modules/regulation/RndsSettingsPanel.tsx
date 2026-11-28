// RndsSettingsPanel — "Envio à RNDS" em Prazos e lista do enfermeiro (módulo 26c; Q9, Q13, Q26).
// Só o municipal_admin chega aqui (o portão é o da tela). Não depende do interruptor `rnds_regulation`: as leituras e o PUT só pedem
// `care_regulation`. A escrita passa pelo step-up. O api para na PRIMEIRA recusa e devolve o `path`: a frase cai no campo dela, mesmo numa
// linha que o usuário não tocou (a semente de dev tem um CBO com SIGTAP vencido). O `409 rnds_settings_changed` relê uma vez e mantém o
// digitado; a `version` do próximo envio é a da releitura. A `version` enviada é sempre a da base do rascunho (I1): uma releitura de fundo
// não muda a base, então o rascunho velho volta como 409, nunca desfaz em silêncio a mudança de outra pessoa.
import { useRef, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRegulationRndsSettings, updateRegulationRndsSettings } from "../../lib/api";
import type { RegulationRndsSettings, RegulationTarget, RiskColor } from "../../lib/api";
import { COLORS, STATIC_QUERY } from "../../lib/regulation";
import {
  DEFAULT_SIGTAP, DEFAULT_SIGTAP_TEXT, RNDS_SETTINGS_KEY, SEND_EXTERNAL_LABEL, SEND_EXTERNAL_WARNING, cboOf, draftOf, fmtSigtap, isStale,
  priorityLabel, regulationRndsError, settingsBody, settingsFieldOf, settingsProblems
} from "../../lib/regulationRnds";
import type { RndsSettingsDraft } from "../../lib/regulationRnds";
import { Panel } from "../../components/Panel";
import { DataTable } from "../../components/DataTable";
import { SensitiveAction } from "../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, checkLabel, fieldLabel, muted, row, stack } from "../exams/styles";
import { TargetSearch } from "./TargetSearch";
import { fieldBox, fieldsetStyle } from "./styles";

const TOP_NOTE =
  "Estas configurações valem quando o envio da regulação à RNDS estiver ligado. Mudar uma delas reenvia os pedidos já aceitos que ela afeta, " +
  "no ritmo de 60 por minuto; os pedidos encerrados há mais de 30 dias não são reenviados.";
const SAVED = "Configurações do envio à RNDS salvas.";
const ACTION_TITLE = "Mudar o envio à RNDS";
const colorsGrid: CSSProperties = { display: "flex", gap: 16, flexWrap: "wrap" };

type Refusal = { field: string; text: string };
type Reread = Promise<{ data?: RegulationRndsSettings; isSuccess: boolean }>;
// Lido ao abrir (I1): o cache de 30 s do app daria um rascunho velho com a versão nova.
const FRESH = { ...STATIC_QUERY, staleTime: 0, refetchOnMount: "always" } as const;

export function RndsSettingsPanel({ onSaved, onGoToSecurity }: { onSaved(message: string): void; onGoToSecurity?(): void }) {
  const settings = useQuery({ queryKey: [ RNDS_SETTINGS_KEY ], queryFn: getRegulationRndsSettings, ...FRESH });
  // O formulário só monta depois da primeira leitura desta abertura: o rascunho nunca nasce do cache.
  const ready = settings.isFetchedAfterMount ? settings.data : undefined;
  return (
    <Panel title="Envio à RNDS" sub="como os pedidos vão ao padrão do Ministério">
      <div style={stack}>
        {!ready && !settings.isError && <p className="mono" style={muted}>carregando…</p>}
        {settings.isError && <p role="alert" style={alert}>{regulationRndsError(settings.error)}</p>}
        {ready && <SettingsForm saved={ready} reload={() => settings.refetch()} onSaved={onSaved} onGoToSecurity={onGoToSecurity} />}
      </div>
    </Panel>
  );
}

function SettingsForm({ saved, reload, onSaved, onGoToSecurity }: {
  saved: RegulationRndsSettings; reload(): Reread; onSaved(message: string): void; onGoToSecurity?(): void;
}) {
  // A base é a leitura de que o rascunho saiu: só muda no salvar que deu certo e na releitura do 409.
  const [ base, setBase ] = useState<RegulationRndsSettings>(saved);
  const [ draft, setDraft ] = useState<RndsSettingsDraft>(() => draftOf(saved));
  const [ problems, setProblems ] = useState<Refusal[]>([]);
  const [ adding, setAdding ] = useState(false);
  const [ confirming, setConfirming ] = useState(false);
  // A releitura do 409 pode não ter terminado quando o usuário confirma de novo: o `run` espera por ela para mandar a versão nova.
  const fresh = useRef<Reread | null>(null);
  const stored = useRef<RegulationRndsSettings | null>(null);
  const added = useRef(0);

  // Mexer em qualquer campo fecha a confirmação aberta: o que se confirma é sempre o que está na tela.
  function change(next: RndsSettingsDraft, clear?: (field: string) => boolean) {
    setDraft(next);
    setConfirming(false);
    setProblems((list) => (clear ? list.filter((p) => !clear(p.field)) : list));
  }
  const refusalsOf = (...fields: string[]) => problems.filter((p) => fields.includes(p.field));
  const sigtapFields = (r: RndsSettingsDraft["rows"][number]) => [ `specialty_sigtap.${r.key}.sigtap`, `specialty_sigtap.${r.key}`, `specialty_sigtap.${cboOf(r.cbo) ?? r.key}` ];
  const cboFields = (r: RndsSettingsDraft["rows"][number]) => [ `specialty_sigtap.${r.key}.cbo` ];

  function setRow(key: string, sigtap: string) {
    const target = draft.rows.find((r) => r.key === key);
    change({ ...draft, rows: draft.rows.map((r) => (r.key === key ? { ...r, sigtap } : r)) },
      (field) => (target ? sigtapFields(target).includes(field) : false));
  }
  function removeRow(key: string) {
    const target = draft.rows.find((r) => r.key === key);
    change({ ...draft, rows: draft.rows.filter((r) => r.key !== key) },
      (field) => (target ? [ ...sigtapFields(target), ...cboFields(target) ].includes(field) : false));
  }
  function addRow(t: RegulationTarget) {
    added.current += 1;
    const taken = draft.rows.some((r) => r.key === t.code);
    const key = taken ? `${t.code}#${added.current}` : t.code;
    change({ ...draft, rows: [ ...draft.rows, { key, cbo: t.code, name: t.name, sigtap: DEFAULT_SIGTAP } ] });
    setAdding(false);
  }

  function review() {
    const found = settingsProblems(draft);
    setProblems(found);
    setConfirming(found.length === 0);
  }

  async function run() {
    const reread = fresh.current ? await fresh.current : null;
    const version = (reread?.isSuccess && reread.data ? reread.data : base).version;
    stored.current = await updateRegulationRndsSettings(settingsBody(draft, version));
  }
  // Salvou: o rascunho e a base saem da releitura. Se ela falhar (T5-M2), saem da resposta do PUT, que é o que ficou salvo; o painel
  // mostra a falha da releitura.
  async function done() {
    setConfirming(false);
    setProblems([]);
    const r = await reload();
    const now = r.isSuccess && r.data ? r.data : stored.current;
    if (now) { setBase(now); setDraft(draftOf(now)); }
    fresh.current = null;
    stored.current = null;
    onSaved(SAVED);
  }
  function translate(err: unknown): string {
    const text = regulationRndsError(err);
    if (isStale(err, "rnds_settings_changed")) {
      fresh.current = reload().then((r) => { if (r.isSuccess && r.data) setBase(r.data); return r; });
      return text;
    }
    const field = settingsFieldOf(err);
    if (field) setProblems([ { field, text } ]);
    return text;
  }

  const rowProblems = (fields: string[]) => refusalsOf(...fields).map((p) => p.text);
  const showTexts = (texts: string[], id: string) => (texts.length > 0 ? <span id={id} style={alert}>{[ ...new Set(texts) ].join("; ")}</span> : null);
  const turnedOn = draft.sendExternal && !base.send_external;

  return (
    <>
      <fieldset style={fieldsetStyle}>
        <div style={stack}>
          <p style={muted}>{TOP_NOTE}</p>
          <div style={colorsGrid}>
            {COLORS.map((c) => {
              const texts = rowProblems([ `priority_by_color.${c.key}` ]);
              const id = `rnds-prio-${c.key}`;
              return (
                <div key={c.key} style={fieldBox}>
                  <label htmlFor={`rnds-sel-${c.key}`} style={fieldLabel}>{`${c.label.charAt(0).toUpperCase()}${c.label.slice(1)}`}</label>
                  <select id={`rnds-sel-${c.key}`} value={draft.priority[c.key]} style={{ ...inputStyle, marginTop: 0, maxWidth: 160 }}
                    {...(texts.length > 0 ? { "aria-invalid": true as const, "aria-describedby": id } : {})}
                    onChange={(e) => change({ ...draft, priority: { ...draft.priority, [c.key]: e.target.value as "urgent" | "routine" } },
                      (f) => f === `priority_by_color.${c.key}`)}>
                    {(["urgent", "routine"] as const).map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
                  </select>
                  {showTexts(texts, id)}
                </div>
              );
            })}
          </div>

          <DataTable<RndsSettingsDraft["rows"][number]>
            label="SIGTAP por especialidade"
            cols={[
              {
                label: "Especialidade", w: "2fr", card: "title",
                render: (r) => (
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {r.name && <span>{r.name}</span>}
                    <span className="mono">{r.cbo}</span>
                    {showTexts(rowProblems(cboFields(r)), `rnds-cbo-${r.key}`)}
                  </div>
                )
              },
              {
                label: "Código SIGTAP", w: "2fr", card: "pair",
                render: (r) => {
                  const texts = rowProblems(sigtapFields(r));
                  const id = `rnds-sigtap-${r.key}`;
                  return (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <input aria-label={`Código SIGTAP da especialidade ${r.cbo}`} className="mono" value={fmtSigtap(r.sigtap)} inputMode="numeric"
                        style={{ ...inputStyle, marginTop: 0, maxWidth: 180 }} onChange={(e) => setRow(r.key, e.target.value)}
                        {...(texts.length > 0 ? { "aria-invalid": true as const, "aria-describedby": id } : {})} />
                      {showTexts(texts, id)}
                    </div>
                  );
                }
              },
              {
                label: "Ação", w: "100px", card: "actions",
                render: (r) => <button type="button" style={secondaryButtonStyle} onClick={() => removeRow(r.key)}>Retirar</button>
              }
            ]}
            rows={draft.rows} rowKey={(r) => r.key} empty="nenhuma especialidade com SIGTAP próprio"
          />
          <p style={muted}>{DEFAULT_SIGTAP_TEXT}</p>
          {adding ? (
            <div style={stack}>
              <TargetSearch type="specialty" label="Buscar especialidade" onPick={addRow} />
              <div style={row}><button type="button" style={secondaryButtonStyle} onClick={() => setAdding(false)}>Cancelar</button></div>
            </div>
          ) : (
            <div style={row}>
              <button type="button" style={secondaryButtonStyle} onClick={() => setAdding(true)}>Acrescentar especialidade</button>
            </div>
          )}

          <div style={stack}>
            <label style={checkLabel}>
              <input type="checkbox" checked={draft.sendExternal} onChange={(e) => change({ ...draft, sendExternal: e.target.checked })} />
              {SEND_EXTERNAL_LABEL}
            </label>
            <p role="note" style={muted}>{SEND_EXTERNAL_WARNING}</p>
          </div>

          {!confirming && (
            <div style={row}>
              <button type="button" style={buttonStyle} onClick={review}>Salvar envio à RNDS</button>
            </div>
          )}
        </div>
      </fieldset>
      {confirming && (
        <SensitiveAction
          title={ACTION_TITLE}
          description={conversions(draft, turnedOn)}
          requiresStepUp
          confirmLabel="Confirmar"
          run={run}
          onDone={() => { void done(); }}
          onCancel={() => setConfirming(false)}
          onGoToSecurity={onGoToSecurity}
          translateError={translate}
        />
      )}
    </>
  );
}

// O que a confirmação repete: as conversões como ficarão e, se os externos passam a ligado, o aviso.
function conversions(d: RndsSettingsDraft, turnedOn: boolean): string {
  const colors = COLORS.map((c) => `${c.label}: ${priorityLabel(d.priority[c.key as RiskColor])}`).join("; ");
  const n = d.rows.length;
  const rows = n === 0 ? "nenhuma especialidade com SIGTAP próprio" : `${n} ${n === 1 ? "especialidade com SIGTAP próprio" : "especialidades com SIGTAP próprio"}`;
  const external = `pedidos regulados pelo estado: ${d.sendExternal ? "enviados" : "não enviados"}`;
  const reach = "Os pedidos já aceitos que isto afeta são reenviados, 60 por minuto; os encerrados há mais de 30 dias não.";
  return `${colors}. ${rows}; ${external}. ${reach}${turnedOn ? ` ${SEND_EXTERNAL_WARNING}` : ""}`;
}
