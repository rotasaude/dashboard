// src/modules/consultation/SupplyEnrollmentsCard.tsx
// "Programas de insumos" no Resumo do painel do paciente (módulo 27, Task 6; Q7). Leitura nominal pelo prontuário (/attendance, com
// trilha): o programa e a situação, "válida até" e a unidade preferida, a cota. Nunca CID nem perfil (a lista do api não os traz).
// Mostra as inscrições `active` e `inactive` (N2); sem nenhuma, ou com 403 (sem acesso ao prontuário ou interruptor desligado), o
// cartão não aparece e o resto do painel segue. Só o 429 diz uma frase (`suppliesError` com `read`).
import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { ApiError, listPatientSupplyEnrollments } from "../../lib/api";
import { fmtDay } from "../../lib/careLines";
import {
  NOMINAL_QUERY, PATIENT_SUPPLY_ENROLLMENTS_KEY, enrollmentStatusLabel, enrollmentStatusTone, programLabel, quotaLine
} from "../../lib/supplies";
import { suppliesError } from "../../lib/suppliesErrors";
import { Tag } from "../../components/Tag";
import { alert, list, muted } from "../exams/styles";

export const SUPPLY_CARD_TITLE = "Programas de insumos";

export function SupplyEnrollmentsCard({ patientId }: { patientId: string }) {
  const enrollments = useQuery({
    queryKey: [ PATIENT_SUPPLY_ENROLLMENTS_KEY, patientId ], queryFn: () => listPatientSupplyEnrollments(patientId), ...NOMINAL_QUERY
  });

  if (enrollments.isError) {
    if (enrollments.error instanceof ApiError && enrollments.error.status === 403) return null;
    return (
      <div style={block}>
        <strong style={sub}>{SUPPLY_CARD_TITLE}</strong>
        <p role="alert" style={alert}>{suppliesError(enrollments.error, { read: true })}</p>
      </div>
    );
  }
  const shown = (enrollments.data ?? []).filter((e) => e.status !== "closed");
  if (shown.length === 0) return null;

  return (
    <section aria-label={SUPPLY_CARD_TITLE} style={block}>
      <strong style={sub}>{SUPPLY_CARD_TITLE}</strong>
      {shown.map((e) => (
        <div key={e.id} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5 }}>
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <strong>{programLabel(e.program)}</strong>
            <Tag tone={enrollmentStatusTone(e.status)}>{enrollmentStatusLabel(e.status)}</Tag>
          </span>
          <span style={muted}>{[ `válida até ${fmtDay(e.valid_until)}`, e.preferred_unit?.name ].filter(Boolean).join(" · ")}</span>
          {e.quotas.length > 0 && (
            <ul aria-label={`cota de ${programLabel(e.program)}`} style={list}>
              {e.quotas.map((q) => <li key={q.rule_id}>{quotaLine(q)}</li>)}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}

const block: CSSProperties = { display: "flex", flexDirection: "column", gap: 6 };
const sub: CSSProperties = { fontSize: 12.5 };
