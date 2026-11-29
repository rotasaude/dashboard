// src/modules/pharmacy/QuotaRulesPanel.tsx
// "Regras de cota" (módulo 27 insumos, Task 11; contrato §4; Q8): o conjunto de regras de cota de um programa. Não há padrão nacional: a cidade
// preenche. A ordem é a prioridade (a primeira que casa com o perfil vale), então a tela tem "subir" e "descer". O conjunto grava junto, com
// o `expected_version` da leitura e o step-up. O api é a fonte: tudo é conferido aqui antes (recusar, nunca cortar) e de novo lá, e a recusa
// `rules[i].campo` volta para a linha i.
// 409 `supply_quota_rules_changed`: a frase, UMA releitura; o rascunho é ressemeado com o relido (as edições caem) e a frase fica até a próxima
// edição; o PUT leva sempre a versão da semeadura. O código do step-up só vive no SensitiveAction (estado local, limpo antes da chamada): a escrita chama o api direto, sem
// `useMutation`, então nada disso entra no cache de mutações.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { errorCode, getSupplyQuotaRules, putSupplyQuotaRules } from "../../lib/api";
import type { SupplyGroup, SupplyProgram, SupplyQuotaRuleSet } from "../../lib/api";
import { QUOTA_RULES_KEY, STATIC_QUERY, groupLabel, insulinLabel, programLabel, stomaLabel } from "../../lib/supplies";
import { suppliesError, suppliesRefusals } from "../../lib/suppliesErrors";
import {
  EMPTY_RULE, INSULIN_TYPES, MAX_RULES, PROFILE_MATCH_TEXT, PROGRAM_GROUPS, RULES_MAX_TEXT, RULE_CAP_TEXT, RULE_FACTOR_TEXT, RULE_GROUP_TEXT, RULE_PERIOD_TEXT,
  RULE_QUANTITY_TEXT, STOMA_TYPES, ruleProblems, ruleSetProblem, rulesBody, type RuleDraft
} from "../../lib/supplyPrograms";
import { Panel } from "../../components/Panel";
import { SensitiveAction } from "../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { SegmentedControl } from "../../shell/SegmentedControl";
import { alert, box, checkLabel, fieldLabel, fieldset, legend, muted, row, stack } from "../exams/styles";
import { fieldsetStyle, statusStyle } from "../regulation/styles";

const NOTE = "Não há padrão nacional: a cidade preenche pelo protocolo dela. A primeira regra que casa com o perfil vale. A cota fica gravada na inscrição e só muda na renovação.";
const EMPTY = "nenhuma regra: sem regra, a inscrição nasce sem cota e a entrega fica bloqueada";
const WHO_HINT = "nenhum marcado: vale para todos";
const PROGRAMS: SupplyProgram[] = [ "diabetes", "ostomy" ];
const FACTORS: { value: "measurements_per_day" | "applications_per_day"; label: string }[] = [
  { value: "measurements_per_day", label: "medições por dia" }, { value: "applications_per_day", label: "aplicações por dia" }
];

// A recusa do api por código, quando a tela a deixa passar (corrida com outra sessão): a mesma frase da conferência local.
const RULE_CODE_TEXT: Record<string, string> = {
  invalid_group: RULE_GROUP_TEXT, invalid_period: RULE_PERIOD_TEXT, invalid_quantity: RULE_QUANTITY_TEXT,
  invalid_factor_field: RULE_FACTOR_TEXT, invalid_profile_match: PROFILE_MATCH_TEXT, invalid_kind: "escolha o tipo de cota"
};
// `invalid_quantity` também recusa o teto (path `.cap`): a frase segue o campo.
const ruleRefusalText = (code: string, path: string, fallback: string): string => (code === "invalid_quantity" && path.endsWith(".cap") ? RULE_CAP_TEXT : RULE_CODE_TEXT[code] ?? fallback);
const ROW_PATH = /^rules\[(\d+)\](?:\.|$)/;

// Os tipos do perfil que a regra pode marcar: a chave do `profile_match` e as opções do programa.
const matchSpec = (program: SupplyProgram): { key: string; values: string[]; label: (v: string) => string } =>
  program === "diabetes" ? { key: "insulin_type", values: INSULIN_TYPES, label: insulinLabel } : { key: "stoma_type", values: STOMA_TYPES, label: stomaLabel };

function draftsOf(set: SupplyQuotaRuleSet): RuleDraft[] {
  return set.rules.map((r) => ({
    ...EMPTY_RULE(set.program), group: r.group, kind: r.kind, quantity: r.quantity === null ? "" : String(r.quantity), factorField: r.factor_field ?? "",
    periodDays: String(r.period_days), cap: r.cap === null ? "" : String(r.cap), profileMatch: r.profile_match ?? {}
  }));
}

export function QuotaRulesPanel({ onGoToSecurity }: { onGoToSecurity?(): void }) {
  const [ program, setProgram ] = useState<SupplyProgram>("diabetes");
  const rules = useQuery({ queryKey: [ QUOTA_RULES_KEY, program ], queryFn: () => getSupplyQuotaRules(program), ...STATIC_QUERY });
  // Com o rascunho editado, a troca de programa fica parada (nada se perde sem querer).
  const [ dirty, setDirty ] = useState(false);
  return (
    <Panel title="Regras de cota">
      <div style={stack}>
        <SegmentedControl options={PROGRAMS.map((p) => ({ key: p, label: programLabel(p) }))} value={program} onChange={setProgram} disabled={dirty} />
        <p style={muted}>{NOTE}</p>
        {rules.isPending && <p className="mono" style={muted}>carregando…</p>}
        {rules.isError && !rules.data && <p role="alert" style={alert}>{suppliesError(rules.error)}</p>}
        {rules.data && <RulesEditor key={program} program={program} current={rules.data} onDirty={setDirty} onGoToSecurity={onGoToSecurity} />}
      </div>
    </Panel>
  );
}

const signature = (list: RuleDraft[]): string => JSON.stringify(list.map(({ key: _key, ...rest }) => rest));

function RulesEditor({ program, current, onDirty, onGoToSecurity }: {
  program: SupplyProgram; current: SupplyQuotaRuleSet; onDirty(dirty: boolean): void; onGoToSecurity?(): void;
}) {
  const queryClient = useQueryClient();
  // C1: a base (as regras e a versão) é congelada quando o rascunho é semeado, e é a versão DELA que vai no PUT, nunca a da leitura viva.
  const [ base, setBase ] = useState<SupplyQuotaRuleSet>(current);
  const [ list, setList ] = useState<RuleDraft[]>(() => draftsOf(current));
  const [ conflict, setConflict ] = useState(false);
  const baseVersion = useRef(base.version); baseVersion.current = base.version;  // a versão da base vigente, para o 409 tardio não marcar conflito numa base já ressemeada
  const dirty = signature(list) !== signature(draftsOf(base));
  const [ rowErrors, setRowErrors ] = useState<Record<string, string[]>>({});
  const [ error, setError ] = useState<string | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ confirming, setConfirming ] = useState(false);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [ dirty ]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Base nova (outra sessão salvou) com o rascunho intocado: ressemeia calado. Depois de um 409: ressemeia sempre e as edições locais caem.
  useEffect(() => {
    if (current.version === base.version || (dirty && !conflict)) return;
    setBase(current); setList(draftsOf(current)); setRowErrors({}); setConflict(false);
  }, [ current, conflict, dirty ]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Uma escrita por vez: o duplo clique (e o reenvio durante a chamada) não manda um segundo pedido.
  const inFlight = useRef(false);
  const saved = useRef<SupplyQuotaRuleSet | null>(null);
  const spec = matchSpec(program);
  // Só `insulin_type` e `stoma_type` são editados aqui, e são texto (as chaves por dia, inteiros, ficam como vieram).
  const chosenOf = (r: RuleDraft): string[] => (r.profileMatch[spec.key] ?? []).map(String);

  const touch = () => { setNotice(null); setError(null); };
  const edit = (key: string, patch: Partial<RuleDraft>) => {
    touch(); setRowErrors(({ [key]: _gone, ...rest }) => rest);
    setList((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const move = (index: number, by: -1 | 1) => {
    touch();
    setList((l) => { const next = [ ...l ]; [ next[index], next[index + by] ] = [ next[index + by], next[index] ]; return next; });
  };
  const toggle = (r: RuleDraft, value: string) => {
    const chosen = chosenOf(r);
    const next = chosen.includes(value) ? chosen.filter((v) => v !== value) : [ ...chosen, value ];
    const at = (v: string) => (spec.values.includes(v) ? spec.values.indexOf(v) : spec.values.length);
    edit(r.key, { profileMatch: { ...r.profileMatch, [spec.key]: next.sort((a, b) => at(a) - at(b)) } });
  };
  const changeKind = (r: RuleDraft, kind: RuleDraft["kind"]) =>
    edit(r.key, kind === "fixed" ? { kind, factorField: "", cap: "" } : { kind, quantity: "" });

  function review() {
    touch();
    const found: Record<string, string[]> = {};
    for (const r of list) { const problems = ruleProblems(r, program); if (problems.length > 0) found[r.key] = problems; }
    setRowErrors(found);
    const setProblem = ruleSetProblem(list.length);
    if (setProblem) { setError(setProblem); return; }
    if (Object.keys(found).length > 0) return;
    setConfirming(true);
  }

  // O erro volta ao SensitiveAction (a frase dele), exceto o que a tela resolve sozinha: a linha, ou o 409 com a releitura.
  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    const sent = list;
    const sentVersion = base.version;
    try {
      saved.current = await putSupplyQuotaRules(program, rulesBody(sent), base.version);
    } catch (err) {
      if (errorCode(err) === "supply_quota_rules_changed") {
        setConfirming(false); setError(suppliesError(err)); setConflict(baseVersion.current === sentVersion);
        void queryClient.invalidateQueries({ queryKey: [ QUOTA_RULES_KEY, program ] });
      } else {
        const found: Record<string, string[]> = {};
        for (const refusal of suppliesRefusals(err)) {
          const at = ROW_PATH.exec(refusal.path);
          const target = at ? sent[Number(at[1])] : undefined;
          if (target) found[target.key] = [ ...(found[target.key] ?? []), ruleRefusalText(refusal.code, refusal.path, refusal.text) ];
        }
        if (Object.keys(found).length > 0) { setConfirming(false); setRowErrors(found); }
      }
      throw err;
    } finally {
      inFlight.current = false;
    }
  }

  function done() {
    const set = saved.current;
    saved.current = null;
    setConfirming(false);
    if (set) { queryClient.setQueryData([ QUOTA_RULES_KEY, program ], set); setBase(set); setList(draftsOf(set)); }
    setRowErrors({}); setError(null); setNotice("Regras salvas.");
  }

  return (
    <div style={stack}>
      {notice && <p role="status" style={statusStyle}>{notice}</p>}
      {error && <p role="alert" style={alert}>{error}</p>}
      <fieldset disabled={confirming} style={fieldsetStyle}>
        <div style={stack}>
          {list.length === 0 && <p style={muted}>{EMPTY}</p>}
          {list.map((r, i) => {
            const groups = r.group !== "" && !PROGRAM_GROUPS[program].includes(r.group) ? [ ...PROGRAM_GROUPS[program], r.group ] : PROGRAM_GROUPS[program];
            const options = [ ...spec.values, ...chosenOf(r).filter((v) => !spec.values.includes(v)) ];
            const problems = rowErrors[r.key];
            return (
              <section key={r.key} aria-label={`Regra ${i + 1}`} style={box}>
                <strong style={{ fontSize: 12.5 }}>{`Regra ${i + 1}`}</strong>
                <fieldset style={fieldset}>
                  <legend style={legend}>vale para</legend>
                  <div style={row}>
                    {options.map((v) => (
                      <label key={v} style={checkLabel}>
                        <input type="checkbox" checked={chosenOf(r).includes(v)} onChange={() => toggle(r, v)} />
                        {spec.label(v)}
                      </label>
                    ))}
                  </div>
                  <span style={muted}>{WHO_HINT}</span>
                </fieldset>
                <div style={row}>
                  <label style={fieldLabel}>
                    Material
                    <select value={r.group} style={inputStyle} onChange={(e) => edit(r.key, { group: e.target.value as SupplyGroup })}>
                      {r.group === "" && <option value="">escolha</option>}
                      {groups.map((g) => <option key={g} value={g}>{groupLabel(g)}</option>)}
                    </select>
                  </label>
                  <label style={fieldLabel}>
                    Tipo de cota
                    <select value={r.kind} style={inputStyle} onChange={(e) => changeKind(r, e.target.value as RuleDraft["kind"])}>
                      <option value="fixed">quantidade fixa</option>
                      {(program === "diabetes" || r.kind === "per_prescription") && <option value="per_prescription">pela prescrição</option>}
                    </select>
                  </label>
                  {r.kind === "fixed" ? (
                    <label style={fieldLabel}>
                      Quantidade
                      <input value={r.quantity} inputMode="numeric" style={inputStyle} onChange={(e) => edit(r.key, { quantity: e.target.value })} />
                    </label>
                  ) : (
                    <>
                      <label style={fieldLabel}>
                        Fator
                        <select value={r.factorField} style={inputStyle} onChange={(e) => edit(r.key, { factorField: e.target.value as RuleDraft["factorField"] })}>
                          <option value="">escolha</option>
                          {FACTORS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                        </select>
                      </label>
                      <label style={fieldLabel}>
                        Teto (opcional)
                        <input value={r.cap} inputMode="numeric" style={inputStyle} onChange={(e) => edit(r.key, { cap: e.target.value })} />
                      </label>
                    </>
                  )}
                  <label style={fieldLabel}>
                    Período (dias)
                    <input value={r.periodDays} inputMode="numeric" style={inputStyle} onChange={(e) => edit(r.key, { periodDays: e.target.value })} />
                  </label>
                </div>
                {problems && <p role="alert" style={alert}>{problems.join("; ")}</p>}
                <div style={row}>
                  <button type="button" style={secondaryButtonStyle} disabled={i === 0} onClick={() => move(i, -1)}>subir</button>
                  <button type="button" style={secondaryButtonStyle} disabled={i === list.length - 1} onClick={() => move(i, 1)}>descer</button>
                  <button type="button" style={secondaryButtonStyle} onClick={() => { touch(); setList((l) => l.filter((x) => x.key !== r.key)); }}>Remover</button>
                </div>
              </section>
            );
          })}
          {!confirming && (
            <div style={row}>
              <button type="button" style={secondaryButtonStyle} disabled={list.length >= MAX_RULES}
                onClick={() => { touch(); setList((l) => [ ...l, EMPTY_RULE(program) ]); }}>Adicionar regra</button>
              {list.length >= MAX_RULES && <span style={muted}>{RULES_MAX_TEXT}</span>}
              <button type="button" style={buttonStyle} onClick={review}>Salvar regras</button>
              <button type="button" style={secondaryButtonStyle}
                onClick={() => { touch(); setRowErrors({}); setBase(current); setList(draftsOf(current)); }}>Desfazer</button>
            </div>
          )}
        </div>
      </fieldset>
      {confirming && (
        <SensitiveAction
          title={`Salvar as regras de cota: ${programLabel(program)}`}
          description="A nova ordem e os novos números valem para as próximas inscrições e renovações; a cota de quem já está inscrito não muda até a renovação."
          requiresStepUp
          run={save}
          onDone={done}
          onCancel={() => setConfirming(false)}
          onGoToSecurity={onGoToSecurity}
          translateError={(err) => suppliesError(err)}
        />
      )}
    </div>
  );
}
