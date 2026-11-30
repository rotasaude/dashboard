// src/modules/regulation/apac/AuthorizationPreview.tsx
// Módulo 26b (B1): a prévia da autorização como o api a calcula (linha da FPO, saldo, reserva e número da faixa). A tela não
// recalcula o teto: "Confirmar autorização" fica desabilitado por `ceiling_applies && !ceiling_ok` (quem decide é o `AuthorizeForm`).
// A competência é o mês da oferta escolhida. Sem teto (prestador `ppi`, pedido do estado ou outro financiamento), só a nota.
import type { AuthorizationPreview as Preview } from "../../../lib/api";
import { FIFTH_DIGITS, competenceLabel, fmtSigtap, levelLabel } from "../../../lib/regulationApac";
import { fmtCents } from "../../../lib/transport";
import { KeyValue } from "../../../components/KeyValue";
import { grid, muted, stack } from "../../exams/styles";

export const OUTSIDE_CEILING_TEXT = "fora do teto: sem reserva nesta autorização";
export const NO_FPO_LINE_TEXT = "sem programação para este prestador: fora do teto";

// Mês da oferta (AAAA-MM) → competência (AAAAMM).
const competenceOfMonth = (month: string): string => month.replace("-", "");
const money = (cents: number | null): string => (cents == null ? "—" : fmtCents(cents));
// O 5º dígito pelo nome aprovado ("geral", "OCI", "eletiva", "créditos"): os dígitos da APAC e da AIH não se repetem.
const FIFTH = [ ...FIFTH_DIGITS.apac, ...FIFTH_DIGITS.aih ];
export function rangeText(digit: string): string {
  const label = FIFTH.find((f) => f.digit === digit)?.label;
  return label ? `Número da faixa: ${label} (${digit})` : `Número da faixa: ${digit}`;
}

export function AuthorizationPreview({ preview, month }: { preview: Preview; month: string }) {
  if (!preview.ceiling_applies) return <p style={muted}>{OUTSIDE_CEILING_TEXT}</p>;
  const line = preview.fpo_line;
  return (
    <div style={stack}>
      <div style={grid}>
        <KeyValue k="Competência" v={competenceLabel(competenceOfMonth(month))} />
        <KeyValue k="Linha da FPO" v={line ? `${levelLabel(line.level)} ${fmtSigtap(line.code)}` : NO_FPO_LINE_TEXT} mono={line !== null} />
        <KeyValue k="Saldo" v={money(preview.balance_cents)} />
        <KeyValue k="Reserva desta autorização" v={money(preview.reserved_cents)} />
      </div>
      {preview.numbered && preview.fifth_digit && <p className="mono" style={muted}>{rangeText(preview.fifth_digit)}</p>}
    </div>
  );
}
