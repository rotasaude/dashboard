// src/modules/pharmacy/QuotaRulesPanel.tsx
// "Regras de cota" (módulo 27 insumos, Task 11; contrato §4; Q8): o conjunto de regras de cota de um programa. Não há padrão nacional: a cidade
// preenche. A ordem é a prioridade (a primeira que casa com o perfil vale), então a tela tem "subir" e "descer". O conjunto grava junto, com
// o `expected_version` da leitura e o step-up. O api é a fonte: tudo é conferido aqui antes (recusar, nunca cortar) e de novo lá, e a recusa
// `rules[i].campo` volta para a linha i.
// 409 `supply_quota_rules_changed`: a frase, UMA releitura (a versão e as regras do api), e o que foi digitado fica; quem salva de novo manda
// a versão relida. O código do step-up só vive no SensitiveAction (estado local, limpo antes da chamada): a escrita chama o api direto, sem
// `useMutation`, então nada disso entra no cache de mutações.
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { errorCode, getSupplyQuotaRules, putSupplyQuotaRules } from "../../lib/api";
import type { SupplyGroup, SupplyProgram, SupplyQuotaRuleSet } from "../../lib/api";
import { QUOTA_RULES_KEY, STATIC_QUERY, groupLabel, insulinLabel, programLabel, stomaLabel } from "../../lib/supplies";
import { suppliesError, suppliesRefusals } from "../../lib/suppliesErrors";
import {
  EMPTY_RULE, INSULIN_TYPES, MAX_RULES, PROFILE_MATCH_TEXT, PROGRAM_GROUPS, RULES_MAX_TEXT, STOMA_TYPES, ruleProblems, ruleSetProblem, rulesBody, type RuleDraft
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
  invalid_group: "escolha um grupo do programa", invalid_period: "o período é de 1 a 365 dias", invalid_quantity: "a quantidade é um número inteiro de 1 a 9999",
  invalid_factor_field: "escolha o fator da prescrição", invalid_profile_match: PROFILE_MATCH_TEXT, invalid_kind: "escolha o tipo de cota"
};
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
  return (
    <Panel title="Regras de cota">
      <div style={stack}>
        <SegmentedControl options={PROGRAMS.map((p) => ({ key: p, label: programLabel(p) }))} value={program} onChange={setProgram} />
        <p style={muted}>{NOTE}</p>
        {rules.isPending && <p className="mono" style={muted}>carregando…</p>}
        {rules.isError && !rules.data && <p role="alert" style={alert}>{suppliesError(rules.error)}</p>}
        {rules.data && <RulesEditor key={program} program={program} current={rules.data} onGoToSecurity={onGoToSecurity} />}
      </div>
    </Panel>
  );
}

function RulesEditor({ program, current, onGoToSecurity }: { program: SupplyProgram; current: SupplyQuotaRuleSet; onGoToSecurity?(): void }) {
  const queryClient = useQueryClient();
  const [ list, setList ] = useState<RuleDraft[]>(() => draftsOf(current));
  const [ rowErrors, setRowErrors ] = useState<Record<string, string[]>>({});
  const [ error, setError ] = useState<string | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ confirming, setConfirming ] = useState(false);
  // Uma escrita por vez: o duplo clique (e o reenvio durante a chamada) não manda um segundo pedido.
  const inFlight = useRef(false);
  const saved = useRef<SupplyQuotaRuleSet | null>(null);
  const spec = matchSpec(program);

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
    const chosen = r.profileMatch[spec.key] ?? [];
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
    try {
      saved.current = await putSupplyQuotaRules(program, rulesBody(sent), current.version);
    } catch (err) {
      if (errorCode(err) === "supply_quota_rules_changed") {
        setConfirming(false); setError(suppliesError(err));
        void queryClient.invalidateQueries({ queryKey: [ QUOTA_RULES_KEY, program ] });
      } else {
        const found: Record<string, string[]> = {};
        for (const refusal of suppliesRefusals(err)) {
          const at = ROW_PATH.exec(refusal.path);
          const target = at ? sent[Number(at[1])] : undefined;
          if (target) found[target.key] = [ ...(found[target.key] ?? []), RULE_CODE_TEXT[refusal.code] ?? refusal.text ];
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
    if (set) { queryClient.setQueryData([ QUOTA_RULES_KEY, program ], set); setList(draftsOf(set)); }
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
            const options = [ ...spec.values, ...(r.profileMatch[spec.key] ?? []).filter((v) => !spec.values.includes(v)) ];
            const problems = rowErrors[r.key];
            return (
              <section key={r.key} aria-label={`Regra ${i + 1}`} style={box}>
                <strong style={{ fontSize: 12.5 }}>{`Regra ${i + 1}`}</strong>
                <fieldset style={fieldset}>
                  <legend style={legend}>vale para</legend>
                  <div style={row}>
                    {options.map((v) => (
                      <label key={v} style={checkLabel}>
                        <input type="checkbox" checked={(r.profileMatch[spec.key] ?? []).includes(v)} onChange={() => toggle(r, v)} />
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
                onClick={() => { touch(); setRowErrors({}); setList(draftsOf(current)); }}>Desfazer</button>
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
