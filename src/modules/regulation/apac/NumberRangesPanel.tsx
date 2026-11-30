// Faixas de numeração da SES (módulo 26b, Task 6): a lista com o número inteiro (13 dígitos) e o que resta, e o cadastro por
// sequencial (7 dígitos). O 5º dígito de cada autorização é o sistema que escolhe; aqui só se diz de que faixa ele sai.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createNumberRange, listNumberRanges, setNumberRangeActive } from "../../../lib/api";
import type { NumberRange } from "../../../lib/api";
import { regulationError } from "../../../lib/regulation";
import {
  FIFTH_DIGITS, NUMBER_RANGES_KEY, STATIC_QUERY, fifthDigitLabel, kindLabel, rangeBody, rangeFieldOf, rangeProblems, regulationApacError,
  type RangeDraft, type RangeField
} from "../../../lib/regulationApac";
import { Panel } from "../../../components/Panel";
import { DataTable } from "../../../components/DataTable";
import { Tag } from "../../../components/Tag";
import { SensitiveAction } from "../../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../../components/formStyles";
import { alert, fieldLabel, muted, row, stack } from "../../exams/styles";
import { fieldBox, fieldsetStyle, statusStyle } from "../styles";

const HELP = "O ofício da SES traz o número inteiro (13 dígitos). Digite só o sequencial: os 7 dígitos depois do 5º dígito, sem o dígito verificador. O 5º dígito de cada autorização é o sistema que escolhe.";
const LOW = 100;
// Esgotada (sem próximo) ou cidade sem código IBGE (sem número inteiro): o api manda null.
const whole = (n: string | null): string => n ?? "—";

export function NumberRangesPanel({ today, onGoToSecurity }: { today: string; onGoToSecurity?(): void }) {
  const queryClient = useQueryClient();
  const ranges = useQuery({ queryKey: [ NUMBER_RANGES_KEY ], queryFn: listNumberRanges, ...STATIC_QUERY });
  const [ toggling, setToggling ] = useState<NumberRange | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const reload = () => { void queryClient.invalidateQueries({ queryKey: [ NUMBER_RANGES_KEY ] }); };

  return (
    <Panel title="Faixas de numeração">
      <div style={stack}>
        {notice && <p role="status" style={statusStyle}>{notice}</p>}
        {ranges.isPending && <p className="mono" style={muted}>carregando…</p>}
        {ranges.isError && <p role="alert" style={alert}>{regulationError(ranges.error)}</p>}
        {ranges.data && (
          <DataTable<NumberRange>
            cols={[
              { label: "Tipo", w: "1.4fr", card: "title", render: (r) => `${kindLabel(r.kind)} ${fifthDigitLabel(r.fifth_digit)}` },
              { label: "Ano", w: "70px", render: (r) => r.year },
              { label: "Do número", w: "1.4fr", render: (r) => <span className="mono">{whole(r.first_authorization_number)}</span> },
              { label: "Ao número", w: "1.4fr", render: (r) => <span className="mono">{whole(r.last_authorization_number)}</span> },
              { label: "Próximo", w: "1.4fr", render: (r) => <span className="mono">{whole(r.next_authorization_number)}</span> },
              { label: "Restam", w: "90px", render: (r) => (r.remaining < LOW ? <Tag tone="warn">{String(r.remaining)}</Tag> : String(r.remaining)) },
              { label: "Situação", w: "90px", render: (r) => (r.active ? "ativa" : "inativa") },
              {
                label: "Ação", w: "100px", card: "actions",
                render: (r) => <button type="button" style={secondaryButtonStyle} onClick={() => { setNotice(null); setToggling(r); }}>{r.active ? "Desativar" : "Ativar"}</button>
              }
            ]}
            rows={ranges.data} rowKey={(r) => r.id} empty="nenhuma faixa cadastrada"
          />
        )}
        {toggling && (
          <SensitiveAction
            title={toggling.active ? "Desativar a faixa" : "Ativar a faixa"}
            description={`Faixa ${kindLabel(toggling.kind)} ${fifthDigitLabel(toggling.fifth_digit)}/${toggling.year}, do ${whole(toggling.first_authorization_number)} ao ${whole(toggling.last_authorization_number)}.`}
            requiresStepUp
            run={() => setNumberRangeActive(toggling.id, !toggling.active).then(() => undefined)}
            onDone={() => { setToggling(null); reload(); }}
            onCancel={() => setToggling(null)}
            onGoToSecurity={onGoToSecurity}
            translateError={regulationApacError}
          />
        )}
        <RangeForm today={today} onSaved={() => { setNotice("Faixa cadastrada."); reload(); }} onGoToSecurity={onGoToSecurity} />
      </div>
    </Panel>
  );
}

function RangeForm({ today, onSaved, onGoToSecurity }: { today: string; onSaved(): void; onGoToSecurity?(): void }) {
  const [ draft, setDraft ] = useState<RangeDraft>({ kind: "apac", fifthDigit: "2", year: today.slice(0, 4), first: "", last: "" });
  const [ errors, setErrors ] = useState<Partial<Record<RangeField, string>>>({});
  const [ confirming, setConfirming ] = useState(false);
  const set = (patch: Partial<RangeDraft>) => { setErrors({}); setDraft({ ...draft, ...patch }); };

  function review() {
    const problems = rangeProblems(draft, today);
    if (problems.length > 0) { setErrors(Object.fromEntries(problems.map((p) => [ p.field, p.text ]))); return; }
    setErrors({});
    setConfirming(true);
  }
  const body = rangeBody(draft);
  const count = body.last_number - body.first_number + 1;

  async function run() {
    try {
      await createNumberRange(body);
    } catch (err) {
      const field = rangeFieldOf(err);
      // 422 com `path`: a frase vai ao campo e a confirmação fecha; o digitado fica.
      if (field) { setErrors({ [field]: regulationApacError(err) }); setConfirming(false); throw new FieldHandled(); }
      throw err;
    }
  }
  const err = (field: RangeField) => errors[field] && <span role="alert" style={alert}>{errors[field]}</span>;

  return (
    <>
      <fieldset disabled={confirming} style={fieldsetStyle}>
        <div style={stack}>
          <strong style={{ fontSize: 13 }}>Cadastrar faixa</strong>
          <div style={{ ...row, alignItems: "flex-start" }}>
            <div style={fieldBox}><label style={fieldLabel}>Tipo
              <select value={draft.kind} style={inputStyle}
                onChange={(e) => { const kind = e.target.value as RangeDraft["kind"]; set({ kind, fifthDigit: FIFTH_DIGITS[kind][0].digit }); }}>
                <option value="apac">APAC</option>
                <option value="aih">AIH</option>
              </select>
            </label>{err("kind")}</div>
            <div style={fieldBox}><label style={fieldLabel}>5º dígito
              <select value={draft.fifthDigit} style={inputStyle} onChange={(e) => set({ fifthDigit: e.target.value })}>
                {FIFTH_DIGITS[draft.kind].map((f) => <option key={f.digit} value={f.digit}>{fifthDigitLabel(f.digit)}</option>)}
              </select>
            </label>{err("fifthDigit")}</div>
            <div style={fieldBox}><label style={fieldLabel}>Ano
              <input value={draft.year} inputMode="numeric" style={{ ...inputStyle, maxWidth: 90 }} onChange={(e) => set({ year: e.target.value })} />
            </label>{err("year")}</div>
            <div style={fieldBox}><label style={fieldLabel}>Primeiro sequencial
              <input value={draft.first} inputMode="numeric" style={inputStyle} onChange={(e) => set({ first: e.target.value })} />
            </label>{err("first")}</div>
            <div style={fieldBox}><label style={fieldLabel}>Último sequencial
              <input value={draft.last} inputMode="numeric" style={inputStyle} onChange={(e) => set({ last: e.target.value })} />
            </label>{err("last")}</div>
          </div>
          <p style={muted}>{HELP}</p>
          {!confirming && <div style={row}><button type="button" style={buttonStyle} onClick={review}>Revisar faixa</button></div>}
        </div>
      </fieldset>
      {confirming && (
        <SensitiveAction
          title="Cadastrar a faixa"
          description={`Faixa ${kindLabel(draft.kind)} ${fifthDigitLabel(draft.fifthDigit)}/${body.year}, do ${body.first_number} ao ${body.last_number}: ${count} números.`}
          requiresStepUp
          run={run}
          onDone={() => { setConfirming(false); setDraft({ ...draft, first: "", last: "" }); onSaved(); }}
          onCancel={() => setConfirming(false)}
          onGoToSecurity={onGoToSecurity}
          translateError={regulationApacError}
        />
      )}
    </>
  );
}

class FieldHandled extends Error {}
