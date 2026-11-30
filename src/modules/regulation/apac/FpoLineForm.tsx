// Linha da FPO (módulo 26b, Task 7): criar (todos os campos) ou editar (quantidade, valor e complemento, como o PATCH do api).
// A tela só recusa antes o que o api recusaria de certo (FAEC só por procedimento e com programa); o api confere o resto.
// O step-up e a frase da recusa são do `SensitiveAction`. `409 fpo_line_changed`: uma releitura, o digitado fica e a versão
// seguinte é a da releitura. `invalid_request` com `path`: a frase vai ao campo e a confirmação fecha.
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFpoLine, getApacOptions, updateFpoLine } from "../../../lib/api";
import type { CareProvider, FpoLevel, FpoLine, FpoLineInput } from "../../../lib/api";
import { regulationError } from "../../../lib/regulation";
import {
  APAC_OPTIONS_KEY, FINANCINGS, FPO_LEVELS, FPO_LINES_KEY, STATIC_QUERY, competenceLabel, fpoFieldOf, fpoLineProblems, isStale, levelLabel,
  regulationApacError, type FpoDraft, type FpoField
} from "../../../lib/regulationApac";
import { fmtCents, parseReais } from "../../../lib/transport";
import { SensitiveAction } from "../../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../../components/formStyles";
import { alert, fieldLabel, muted, row, stack } from "../../exams/styles";
import { fieldBox, fieldsetStyle } from "../styles";

const reais = (cents: number): string => (cents / 100).toFixed(2).replace(".", ",");
const EDITABLE: FpoField[] = [ "quantity", "amount", "complement" ];
class FieldHandled extends Error {}

export function FpoLineForm({ line, providers, competences, competence, careProviderId, onDone, onCancel, onGoToSecurity }: {
  line: FpoLine | null; providers: CareProvider[]; competences: string[]; competence: string; careProviderId: string | null;
  onDone(): void; onCancel(): void; onGoToSecurity?(): void;
}) {
  const queryClient = useQueryClient();
  const latest = useRef(line);
  latest.current = line;
  const [ draft, setDraft ] = useState<FpoDraft>(() => line
    ? {
      competence: line.competence, level: line.level as FpoLevel, code: line.code, financing: line.financing as FpoDraft["financing"], faecProgram: line.faec_program ?? "",
      quantity: String(line.quantity), amount: reais(line.amount_cents), complement: reais(line.complement_cents_per_unit)
    }
    : { competence, level: "procedure", code: "", financing: "mac", faecProgram: "", quantity: "", amount: "", complement: "" });
  const [ providerId, setProviderId ] = useState(careProviderId ?? "");
  const [ errors, setErrors ] = useState<Partial<Record<FpoField, string>>>({});
  const [ confirming, setConfirming ] = useState(false);
  const set = (patch: Partial<FpoDraft>) => { setErrors({}); setDraft({ ...draft, ...patch }); };
  const creating = line === null;
  const options = useQuery({ queryKey: [ APAC_OPTIONS_KEY ], queryFn: getApacOptions, enabled: creating && draft.financing === "faec", ...STATIC_QUERY });
  const providerName = (id: string) => providers.find((p) => p.id === id)?.name ?? line?.care_provider.name ?? "";

  function review() {
    const problems = fpoLineProblems(draft).filter((p) => creating || EDITABLE.includes(p.field));
    if (creating && !providerId) problems.unshift({ field: "provider", text: "escolha o prestador" });
    if (problems.length > 0) { setErrors(Object.fromEntries(problems.map((p) => [ p.field, p.text ]))); return; }
    setErrors({});
    setConfirming(true);
  }

  const cents = parseReais(draft.amount) ?? 0;
  const complement = parseReais(draft.complement ?? "") ?? 0;
  const quantity = Number(draft.quantity);

  async function run() {
    try {
      if (creating) {
        const body: FpoLineInput = {
          competence: draft.competence, care_provider_id: providerId, level: draft.level, code: draft.code.replace(/[.\-/\s]/g, ""), financing: draft.financing,
          quantity, amount_cents: cents, complement_cents_per_unit: complement
        };
        if (draft.financing === "faec") body.faec_program = draft.faecProgram;
        await createFpoLine(body);
      } else {
        // A versão é a da última leitura: depois do 409 a releitura já a trocou.
        const current = latest.current ?? line;
        await updateFpoLine(current.id, { quantity, amount_cents: cents, complement_cents_per_unit: complement, expected_version: current.version });
      }
    } catch (err) {
      const field = fpoFieldOf(err);
      if (field && (creating || EDITABLE.includes(field))) { setErrors({ [field]: regulationApacError(err) }); setConfirming(false); throw new FieldHandled(); }
      if (isStale(err)) await queryClient.refetchQueries({ queryKey: [ FPO_LINES_KEY ] });
      throw err;
    }
  }
  const err = (field: FpoField) => errors[field] && <span role="alert" style={alert}>{errors[field]}</span>;

  return (
    <>
      <fieldset aria-label="Linha da programação" disabled={confirming} style={fieldsetStyle}>
        <div style={stack}>
          <strong style={{ fontSize: 13 }}>{creating ? "Nova linha" : "Editar a linha"}</strong>
          {creating ? (
            <div style={{ ...row, alignItems: "flex-start" }}>
              <div style={fieldBox}><label style={fieldLabel}>Competência
                <select value={draft.competence} style={inputStyle} onChange={(e) => set({ competence: e.target.value })}>
                  {competences.map((c) => <option key={c} value={c}>{competenceLabel(c)}</option>)}
                </select>
              </label>{err("competence")}</div>
              <div style={fieldBox}><label style={fieldLabel}>Prestador
                <select value={providerId} style={inputStyle} onChange={(e) => { setErrors({}); setProviderId(e.target.value); }}>
                  <option value="">escolha</option>
                  {providers.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>{err("provider")}</div>
              <div style={fieldBox}><label style={fieldLabel}>Nível
                <select value={draft.level} style={inputStyle} onChange={(e) => set({ level: e.target.value as FpoLevel })}>
                  {FPO_LEVELS.map((l) => <option key={l.level} value={l.level}>{l.label}</option>)}
                </select>
              </label>{err("level")}</div>
              <div style={fieldBox}><label style={fieldLabel}>Código
                <input value={draft.code} inputMode="numeric" style={inputStyle} onChange={(e) => set({ code: e.target.value })} />
              </label>{err("code")}</div>
              <div style={fieldBox}><label style={fieldLabel}>Financiamento
                <select value={draft.financing} style={inputStyle} onChange={(e) => set({ financing: e.target.value as FpoDraft["financing"], faecProgram: "" })}>
                  {FINANCINGS.map((f) => <option key={f.financing} value={f.financing}>{f.label}</option>)}
                </select>
              </label>{err("financing")}</div>
              {draft.financing === "faec" && (
                <div style={fieldBox}><label style={fieldLabel}>Programa FAEC
                  <select value={draft.faecProgram} style={inputStyle} onChange={(e) => set({ faecProgram: e.target.value })}>
                    <option value="">escolha</option>
                    {(options.data?.faec_programs ?? []).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                  </select>
                </label>{err("faecProgram")}{options.isError && <span role="alert" style={alert}>{regulationError(options.error)}</span>}</div>
              )}
            </div>
          ) : (
            <p style={muted}>{`${line.care_provider.name}: ${levelLabel(line.level)} ${line.code}, ${competenceLabel(line.competence)}`}</p>
          )}
          <div style={{ ...row, alignItems: "flex-start" }}>
            <div style={fieldBox}><label style={fieldLabel}>Quantidade
              <input value={draft.quantity} inputMode="numeric" style={inputStyle} onChange={(e) => set({ quantity: e.target.value })} />
            </label>{err("quantity")}</div>
            <div style={fieldBox}><label style={fieldLabel}>Valor
              <input value={draft.amount} inputMode="decimal" style={inputStyle} onChange={(e) => set({ amount: e.target.value })} />
            </label>{err("amount")}</div>
            <div style={fieldBox}><label style={fieldLabel}>Complemento por unidade
              <input value={draft.complement ?? ""} inputMode="decimal" style={inputStyle} onChange={(e) => set({ complement: e.target.value })} />
            </label>{err("complement")}</div>
          </div>
          {!confirming && (
            <div style={row}>
              <button type="button" style={buttonStyle} onClick={review}>Revisar linha</button>
              <button type="button" style={secondaryButtonStyle} onClick={onCancel}>Cancelar</button>
            </div>
          )}
        </div>
      </fieldset>
      {confirming && (
        <SensitiveAction
          title={creating ? "Cadastrar a linha da programação" : "Alterar a linha da programação"}
          description={`${providerName(creating ? providerId : line.care_provider.id)}: ${levelLabel(draft.level)} ${draft.code}, ${competenceLabel(draft.competence)}. ${quantity} programados, ${fmtCents(cents)} e ${fmtCents(complement)} de complemento por unidade.`}
          requiresStepUp
          run={run}
          onDone={() => { setConfirming(false); onDone(); }}
          onCancel={() => setConfirming(false)}
          onGoToSecurity={onGoToSecurity}
          translateError={regulationApacError}
        />
      )}
    </>
  );
}
