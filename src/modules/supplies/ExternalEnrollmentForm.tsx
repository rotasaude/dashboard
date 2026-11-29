// Inscrição com laudo externo (módulo 27, Task 9; contrato §3; api SupplyPrograms::RecordExternal, POST /pharmacy/supply_enrollments).
// O programa, o perfil (ProfileFields), a unidade de retirada preferida, a validade de 1 a 3 meses (o api recusa depois de hoje + 3 meses) e
// o laudo (profissional, CRM ou COREN, UF, número e data não futura). O corpo leva `cid10`, `preferred_unit_id` e `valid_until` além do laudo
// (o api os exige). O envio não passa pelo useMutation: o laudo e o CID (dado clínico) não ficam no cache de mutações. As recusas do api
// casam pelo `path`, nunca pelo status; o valor nunca vai a URL, storage nem log. Nenhum reenvio sozinho.
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  createExternalSupplyEnrollment, listActiveUnits, type ExternalEnrollmentInput, type ExternalReportInput, type InsulinType, type PharmacyLocation,
  type StomaType, type SupplyEnrollmentSummary, type SupplyProfile, type SupplyProgram
} from "../../lib/api";
import { UFS } from "../../lib/pharmacy";
import { STATIC_QUERY, programLabel } from "../../lib/supplies";
import { suppliesRefusals } from "../../lib/suppliesErrors";
import { addMonths, normalizeCid, programDraftProblems, type SupplyProgramDraft } from "../../lib/supplyPrograms";
import { SegmentedControl } from "../../shell/SegmentedControl";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, fieldLabel, fieldset, legend, row, title } from "../exams/styles";
import { ProfileFields, type ProfileValue } from "./ProfileFields";

export const REPORT_COUNCILS = [ "CRM", "COREN" ] as const;
export const EXTERNAL_MONTHS = [ 1, 2, 3 ] as const;
const DEFAULT_MONTHS = "3";
const EMPTY_PROFILE: ProfileValue = { cid: "", insulin: "", applications: "", measurements: "", stoma: "" };

// As frases do laudo, por campo (o api só diz `invalid_request` com o path `external_report.<campo>`).
export const REPORT_PHRASES: Record<keyof ExternalReportInput, string> = {
  professional_name: "o nome do profissional tem de 3 a 120 caracteres",
  council: "escolha o conselho (CRM ou COREN)",
  council_state: "escolha a UF do conselho",
  council_number: "o número no conselho tem só dígitos (até 10)",
  issued_on: "informe a data do laudo, até hoje"
};
export const REPORT_DATE_MISSING = "informe a data do laudo";
export const REPORT_DATE_INVALID = "data do laudo inválida";
export const REPORT_DATE_FUTURE = "a data do laudo não pode ser depois de hoje";
export const UNIT_PHRASE = "escolha a unidade de retirada preferida";

const squish = (v: string): string => v.trim().replace(/\s+/g, " ");

function reportDateProblem(date: string, today: string): string | null {
  if (date === "") return REPORT_DATE_MISSING;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return REPORT_DATE_INVALID;
  return date > today ? REPORT_DATE_FUTURE : null;
}

function profileOf(program: SupplyProgram, p: ProfileValue): SupplyProfile {
  return program === "diabetes"
    ? { insulin_type: p.insulin as InsulinType, applications_per_day: Number(p.applications.trim()), measurements_per_day: Number(p.measurements.trim()) }
    : { stoma_type: p.stoma as StomaType };
}

type Msg = { key: string; text: string };
interface Refused { fields: Record<string, string>; general: Msg[] }
const NONE: Refused = { fields: {}, general: [] };

export function ExternalEnrollmentForm({ patientId, patientName, location, today, onCreated, onChangePerson }: {
  patientId: string; patientName: string; location: PharmacyLocation; today: string;
  onCreated(summary: SupplyEnrollmentSummary): void; onChangePerson(): void;
}) {
  const ids = useId();
  const [ program, setProgram ] = useState<SupplyProgram>("diabetes");
  const [ profile, setProfile ] = useState<ProfileValue>(EMPTY_PROFILE);
  const [ unitId, setUnitId ] = useState("");
  const [ months, setMonths ] = useState(DEFAULT_MONTHS);
  const [ name, setName ] = useState("");
  const [ council, setCouncil ] = useState("");
  const [ councilState, setCouncilState ] = useState("");
  const [ councilNumber, setCouncilNumber ] = useState("");
  const [ issuedOn, setIssuedOn ] = useState("");
  const [ refused, setRefused ] = useState<Refused>(NONE);
  const [ pending, setPending ] = useState(false);
  // Duplo clique: um pedido só, mesmo antes de o `pending` chegar à tela.
  const inFlight = useRef(false);
  const units = useQuery({ queryKey: [ "activeUnits" ], queryFn: listActiveUnits, ...STATIC_QUERY });

  const touch = () => setRefused(NONE);
  const edited = <V,>(set: (v: V) => void) => (v: V) => { touch(); set(v); };

  function body(): ExternalEnrollmentInput {
    const report: ExternalReportInput = {
      professional_name: squish(name), council: council as ExternalReportInput["council"], council_state: councilState,
      council_number: councilNumber.trim(), issued_on: issuedOn
    };
    return {
      location_id: location.id, patient_id: patientId, program, cid10: normalizeCid(profile.cid), profile: profileOf(program, profile),
      preferred_unit_id: unitId, valid_until: addMonths(today, Number(months)), external_report: report
    };
  }

  // Antes de enviar: o que o api recusaria. O CID, o perfil e a unidade pelas regras do rascunho da consulta (a validade do laudo é de 1 a 3
  // meses, então o rascunho confere com 3 só para passar a régua dele); o laudo pelas regras do api (external_report.rb).
  function localProblems(): Refused {
    const out: Refused = { fields: {}, general: [] };
    const draft: SupplyProgramDraft = {
      key: "ext", action: "open", program, enrollmentId: null, cid: profile.cid, insulin: profile.insulin, applications: profile.applications,
      measurements: profile.measurements, stoma: profile.stoma, unitId, months: "3", validUntil: null, override: false, overrideQuotas: {}, overrideReason: ""
    };
    programDraftProblems(draft, today).forEach((text, n) => out.general.push({ key: `p${n}`, text }));
    const n = squish(name).length;
    if (n < 3 || n > 120) out.fields["external_report.professional_name"] = REPORT_PHRASES.professional_name;
    if (!(REPORT_COUNCILS as readonly string[]).includes(council)) out.fields["external_report.council"] = REPORT_PHRASES.council;
    if (!UFS.includes(councilState)) out.fields["external_report.council_state"] = REPORT_PHRASES.council_state;
    if (!/^\d{1,10}$/.test(councilNumber.trim())) out.fields["external_report.council_number"] = REPORT_PHRASES.council_number;
    const date = reportDateProblem(issuedOn, today);
    if (date) out.fields["external_report.issued_on"] = date;
    return out;
  }

  function fail(err: unknown) {
    const out: Refused = { fields: {}, general: [] };
    suppliesRefusals(err).forEach((r, n) => {
      const reportField = /^external_report\.(\w+)$/.exec(r.path)?.[1] as keyof ExternalReportInput | undefined;
      if (reportField && reportField in REPORT_PHRASES) out.fields[r.path] = REPORT_PHRASES[reportField];
      else if (r.path === "cid10" || r.path === "valid_until") out.fields[r.path] = r.text;
      else if (r.path === "preferred_unit_id") out.fields[r.path] = UNIT_PHRASE;
      else out.general.push({ key: `${n}-${r.path}-${r.code}`, text: r.text });
    });
    setRefused(out);
  }

  // Chamada direta, sem useMutation (molde do SensitiveAction): o corpo só vive na pilha desta chamada.
  async function send(input: ExternalEnrollmentInput) {
    inFlight.current = true;
    setPending(true);
    let saved: SupplyEnrollmentSummary | null = null;
    let error: unknown = null;
    try { saved = await createExternalSupplyEnrollment(input); } catch (err) { error = err; }
    inFlight.current = false;
    setPending(false);
    if (saved) onCreated(saved); else fail(error);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const found = localProblems();
    if (found.general.length > 0 || Object.keys(found.fields).length > 0) { setRefused(found); return; }
    touch();
    void send(body());
  }

  const id = (slot: string) => `${ids}-${slot}`;
  const slot = (path: string) => `${ids}-m-${path.replace(/[^a-z0-9]/gi, "-")}`;
  const describedBy = (path: string) => (refused.fields[path] ? slot(path) : undefined);
  const message = (path: string): ReactNode => refused.fields[path] ? <small id={slot(path)} role="alert" style={alert}>{refused.fields[path]}</small> : null;
  const unitList = units.data ?? [];

  return (
    <form aria-label="Inscrição com laudo externo" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 720 }} onSubmit={submit} noValidate>
      <div style={row}>
        <span>{`Paciente: ${patientName}`}</span>
        <button type="button" style={pending ? disabledButtonStyle : secondaryButtonStyle} disabled={pending} onClick={onChangePerson}>Trocar paciente</button>
      </div>
      <h3 style={title}>Dados da inscrição</h3>
      <SegmentedControl<SupplyProgram> options={[ { key: "diabetes", label: programLabel("diabetes") }, { key: "ostomy", label: programLabel("ostomy") } ]}
        value={program} onChange={(p) => { touch(); setProgram(p); setProfile(EMPTY_PROFILE); }} />
      <ProfileFields program={program} value={profile} idPrefix={id("p-")} onChange={(patch) => { touch(); setProfile((cur) => ({ ...cur, ...patch })); }} />
      {message("cid10")}
      <div style={row}>
        <div style={{ ...fieldLabel, flex: "1 1 220px" }}>
          <label htmlFor={id("unit")}>Unidade de retirada preferida</label>
          <select id={id("unit")} value={unitId} style={inputStyle} aria-describedby={describedBy("preferred_unit_id")} onChange={(e) => edited(setUnitId)(e.target.value)}>
            <option value="">—</option>
            {unitList.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          {message("preferred_unit_id")}
        </div>
        <div style={{ ...fieldLabel, flex: "0 1 160px" }}>
          <label htmlFor={id("months")}>Validade</label>
          <select id={id("months")} value={months} style={inputStyle} aria-describedby={describedBy("valid_until")} onChange={(e) => edited(setMonths)(e.target.value)}>
            {EXTERNAL_MONTHS.map((m) => <option key={m} value={String(m)}>{m === 1 ? "1 mês" : `${m} meses`}</option>)}
          </select>
          {message("valid_until")}
        </div>
      </div>
      <fieldset style={fieldset}>
        <legend style={legend}>Laudo</legend>
        <div style={row}>
          <div style={{ ...fieldLabel, flex: "2 1 240px" }}>
            <label htmlFor={id("name")}>Profissional</label>
            <input id={id("name")} value={name} style={inputStyle} autoComplete="off" aria-describedby={describedBy("external_report.professional_name")}
              onChange={(e) => edited(setName)(e.target.value)} />
            {message("external_report.professional_name")}
          </div>
          <div style={{ ...fieldLabel, flex: "1 1 120px" }}>
            <label htmlFor={id("council")}>Conselho</label>
            <select id={id("council")} value={council} style={inputStyle} aria-describedby={describedBy("external_report.council")}
              onChange={(e) => edited(setCouncil)(e.target.value)}>
              <option value="">—</option>
              {REPORT_COUNCILS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {message("external_report.council")}
          </div>
          <div style={{ ...fieldLabel, flex: "1 1 100px" }}>
            <label htmlFor={id("uf")}>UF do conselho</label>
            <select id={id("uf")} value={councilState} style={inputStyle} aria-describedby={describedBy("external_report.council_state")}
              onChange={(e) => edited(setCouncilState)(e.target.value)}>
              <option value="">—</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            {message("external_report.council_state")}
          </div>
          <div style={{ ...fieldLabel, flex: "1 1 140px" }}>
            <label htmlFor={id("number")}>Número no conselho</label>
            <input id={id("number")} inputMode="numeric" value={councilNumber} style={inputStyle} autoComplete="off"
              aria-describedby={describedBy("external_report.council_number")} onChange={(e) => edited(setCouncilNumber)(e.target.value)} />
            {message("external_report.council_number")}
          </div>
          <div style={{ ...fieldLabel, flex: "1 1 150px" }}>
            <label htmlFor={id("issued")}>Data do laudo</label>
            <input id={id("issued")} type="date" value={issuedOn} max={today} style={inputStyle} aria-describedby={describedBy("external_report.issued_on")}
              onChange={(e) => edited(setIssuedOn)(e.target.value)} />
            {message("external_report.issued_on")}
          </div>
        </div>
      </fieldset>
      {refused.general.length > 0 && (
        <ul role="alert" style={{ ...alert, paddingLeft: 18 }}>
          {refused.general.map((m) => <li key={m.key}>{m.text}</li>)}
        </ul>
      )}
      <div style={row}>
        <button type="submit" style={pending ? disabledButtonStyle : buttonStyle} disabled={pending}>Registrar inscrição</button>
      </div>
    </form>
  );
}
