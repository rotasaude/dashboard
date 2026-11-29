// src/modules/supplies/ProfileFields.tsx
// Os campos do perfil de uma inscrição em programa de insumos (módulo 27; contrato §3; Q7): o CID-10 e, no diabetes, o tipo de insulina,
// as aplicações e as medições por dia; na estomia, o tipo de estoma. Usado no rascunho da consulta (Task 5) e no laudo externo (Task 9).
// Só os campos: as regras de formato são de `programDraftProblems` e o api confere de novo.
import type { CSSProperties } from "react";
import type { InsulinType, StomaType, SupplyProgram } from "../../lib/api";
import { insulinLabel, stomaLabel } from "../../lib/supplies";
import { inputStyle } from "../../components/formStyles";

export type ProfileValue = { cid: string; insulin: InsulinType | ""; applications: string; measurements: string; stoma: StomaType | "" };

const INSULINS: InsulinType[] = [ "nph", "regular", "analog", "none" ];
const STOMAS: StomaType[] = [ "colostomy", "ileostomy", "urostomy", "other" ];
export const DIABETES_CID_HINT = "E10 a E14 ou O24";

export function ProfileFields(props: { program: SupplyProgram; value: ProfileValue; onChange(patch: Partial<ProfileValue>): void; idPrefix: string }) {
  const { program, value, onChange, idPrefix } = props;
  const id = (name: string) => `${idPrefix}${name}`;
  return (
    <div style={row}>
      {/* A dica fica fora do <label>: o nome acessível do campo é só "CID-10". */}
      <div style={labelStyle}>
        <label htmlFor={id("cid")}>CID-10</label>
        <input id={id("cid")} value={value.cid} style={inputStyle} autoComplete="off"
          aria-describedby={program === "diabetes" ? id("cid-hint") : undefined} onChange={(e) => onChange({ cid: e.target.value })} />
        {program === "diabetes" && <small id={id("cid-hint")} style={muted}>{DIABETES_CID_HINT}</small>}
      </div>
      {program === "diabetes" ? (
        <>
          <label htmlFor={id("insulin")} style={labelStyle}>
            Tipo de insulina
            <select id={id("insulin")} value={value.insulin} style={inputStyle} onChange={(e) => onChange({ insulin: e.target.value as InsulinType | "" })}>
              <option value="">—</option>
              {INSULINS.map((k) => <option key={k} value={k}>{insulinLabel(k)}</option>)}
            </select>
          </label>
          <label htmlFor={id("applications")} style={labelStyle}>
            Aplicações por dia
            <input id={id("applications")} inputMode="numeric" value={value.applications} style={inputStyle}
              onChange={(e) => onChange({ applications: e.target.value })} />
          </label>
          <label htmlFor={id("measurements")} style={labelStyle}>
            Medições por dia
            <input id={id("measurements")} inputMode="numeric" value={value.measurements} style={inputStyle}
              onChange={(e) => onChange({ measurements: e.target.value })} />
          </label>
        </>
      ) : (
        <label htmlFor={id("stoma")} style={labelStyle}>
          Tipo de estoma
          <select id={id("stoma")} value={value.stoma} style={inputStyle} onChange={(e) => onChange({ stoma: e.target.value as StomaType | "" })}>
            <option value="">—</option>
            {STOMAS.map((k) => <option key={k} value={k}>{stomaLabel(k)}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };
const labelStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink2)", flex: "1 1 140px", minWidth: 0 };
const muted: CSSProperties = { fontSize: 11.5, color: "var(--ink3)" };
