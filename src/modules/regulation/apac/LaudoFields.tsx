// src/modules/regulation/apac/LaudoFields.tsx
// Módulo 26b: os campos do laudo no pedido por laudo (APAC, OCI e AIH). O CID principal não está aqui: é o `cid10` do pedido (Q6).
// Na AIH, o caráter e a clínica (lista do `tb_tipo_leito`, Q26, de `apac_options.aih_clinics`). Cada recusa fica abaixo do seu campo.
// Nada do que se digita aqui vai a URL, chave de cache ou log.
import type { CSSProperties } from "react";
import type { ApacOptions, AuthorizationKind } from "../../../lib/api";
import { LAUDO_FINDINGS_MAX, LAUDO_SUMMARY_MAX, type LaudoDraft, type LaudoField } from "../../../lib/regulationApac";
import { inputStyle } from "../../../components/formStyles";
import { alert, fieldLabel, muted } from "../../exams/styles";

export const fieldProblem: CSSProperties = { ...alert, fontSize: 12 };

export function LaudoFields({ kind, draft, options, optionsError, problems = {}, onChange, fieldRef }: {
  kind: AuthorizationKind; draft: LaudoDraft; options?: ApacOptions; optionsError?: string | null;
  problems?: Partial<Record<LaudoField, string>>;
  onChange(next: LaudoDraft): void; fieldRef(field: LaudoField): (el: HTMLElement | null) => void;
}) {
  const set = <K extends keyof LaudoDraft>(key: K, value: LaudoDraft[K]) => onChange({ ...draft, [key]: value });
  const problem = (f: LaudoField) => (problems[f] ? <p style={fieldProblem}>{problems[f]}</p> : null);

  return (
    <>
      <label style={fieldLabel}>
        Resumo clínico (laudo)
        <textarea ref={fieldRef("summary")} value={draft.summary} rows={5} style={inputStyle} onChange={(e) => set("summary", e.target.value)} />
      </label>
      <p className="mono" style={muted}>{`${draft.summary.length} de ${LAUDO_SUMMARY_MAX}`}</p>
      {problem("summary")}
      <label style={fieldLabel}>
        CID-10 secundário (opcional)
        <input ref={fieldRef("cidSecondary")} value={draft.cidSecondary} style={inputStyle} autoComplete="off"
          onChange={(e) => set("cidSecondary", e.target.value)} />
      </label>
      {problem("cidSecondary")}
      <label style={fieldLabel}>
        Achados e exames (opcional)
        <textarea ref={fieldRef("findings")} value={draft.findings} rows={3} style={inputStyle} onChange={(e) => set("findings", e.target.value)} />
      </label>
      {draft.findings.length > 0 && <p className="mono" style={muted}>{`${draft.findings.length} de ${LAUDO_FINDINGS_MAX}`}</p>}
      {problem("findings")}
      {kind === "aih" && (
        <>
          <label style={fieldLabel}>
            Caráter da internação
            <select ref={fieldRef("character")} value={draft.character} style={inputStyle}
              onChange={(e) => set("character", e.target.value as LaudoDraft["character"])}>
              <option value="">escolha…</option>
              <option value="elective">eletivo</option>
              <option value="urgent">urgência</option>
            </select>
          </label>
          {problem("character")}
          <label style={fieldLabel}>
            Clínica
            <select ref={fieldRef("clinic")} value={draft.clinic} style={inputStyle} onChange={(e) => set("clinic", e.target.value)}>
              <option value="">escolha…</option>
              {(options?.aih_clinics ?? []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          {optionsError && <p role="alert" style={alert}>{optionsError}</p>}
          {problem("clinic")}
        </>
      )}
    </>
  );
}
