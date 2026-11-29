// Cartão de uma inscrição na "Retirada de insumos" (módulo 27, Task 7; contrato §4, Q23, Q34). O programa, a situação, a validade e a
// unidade preferida; por grupo, o saldo do ciclo (`available` de `quantity`) e o fim do período, ou "sem retirada no período" quando o
// ciclo ainda não abriu (A9); os aparelhos em comodato com a tira compatível. Só a inscrição `active` e não vencida ganha "Entregar":
// a inativa e a vencida mostram a frase da recusa que o api daria. Nunca CID, perfil nem laudo (a lista da farmácia não os traz).
import type { CSSProperties } from "react";
import type { EnrollmentDevice, PharmacySupplyEnrollment, SupplyQuotaBalance } from "../../lib/api";
import { fmtDay } from "../../lib/exams";
import { enrollmentStatusLabel, enrollmentStatusTone, groupLabel, programLabel } from "../../lib/supplies";
import { SUPPLIES_ERRORS } from "../../lib/suppliesErrors";
import { Tag } from "../../components/Tag";
import { buttonStyle } from "../../components/formStyles";
import { alert, box, list, muted, row } from "../exams/styles";

export const ANY_UNIT_NOTE = "o paciente retira em qualquer unidade; a cota é somada entre elas";
export const NO_CYCLE_TEXT = "sem retirada no período";

// A frase que impede a entrega (a mesma da recusa do api), ou null quando a inscrição entrega.
export function enrollmentBlock(e: Pick<PharmacySupplyEnrollment, "status" | "expired">): string | null {
  if (e.status !== "active") return SUPPLIES_ERRORS.enrollment_not_active;
  return e.expired ? SUPPLIES_ERRORS.enrollment_expired : null;
}

export const quotaBalanceLine = (q: SupplyQuotaBalance): string =>
  `restam ${q.available} de ${q.quantity} · ${q.period_end ? `período até ${fmtDay(q.period_end)}` : NO_CYCLE_TEXT}`;

// Q34: "Aparelho em comodato: <modelo> · nº <série> · tira compatível: <nome>"; sem tira compatível, sem a última parte.
export const deviceLine = (d: EnrollmentDevice): string =>
  `Aparelho em comodato: ${d.model.name} · nº ${d.serial_number}${d.compatible_item ? ` · tira compatível: ${d.compatible_item.name}` : ""}`;

export function EnrollmentCard({ enrollment: e, onDeliver }: { enrollment: PharmacySupplyEnrollment; onDeliver?(): void }) {
  const block = enrollmentBlock(e);
  return (
    <article aria-label={`Inscrição em ${programLabel(e.program)}`} style={box}>
      <div style={row}>
        <strong>{programLabel(e.program)}</strong>
        <Tag tone={enrollmentStatusTone(e.status)}>{enrollmentStatusLabel(e.status)}</Tag>
      </div>
      <span style={muted}>{[ `válida até ${fmtDay(e.valid_until)}`, e.preferred_unit?.name ].filter(Boolean).join(" · ")}</span>
      <span style={muted}>{ANY_UNIT_NOTE}</span>
      {e.quotas.length > 0 && (
        <ul aria-label={`saldo de ${programLabel(e.program)}`} style={list}>
          {e.quotas.map((q) => <li key={q.group}><span style={groupName}>{`${groupLabel(q.group)}: `}</span>{quotaBalanceLine(q)}</li>)}
        </ul>
      )}
      {e.devices.map((d) => <span key={d.loan_id} style={{ fontSize: 12.5 }}>{deviceLine(d)}</span>)}
      {block ? <p style={alert}>{block}</p> : onDeliver && (
        <div style={row}><button type="button" style={buttonStyle} onClick={onDeliver}>Entregar</button></div>
      )}
    </article>
  );
}

const groupName: CSSProperties = { fontWeight: 600 };
