// Faixa do envio da regulação à RNDS (módulo 26c; Q13, Q10, Q26, Q29): envio parado e prazo vencido no alerta; a fila em lote numa nota
// informativa à parte (m4), porque é o efeito esperado de salvar uma configuração. É a única faixa do 26c no dashboard: nem a fila nem o
// menu ganham faixa ou contagem. As contagens são do api; as frases são de `alertLines` e `pacedLine`. Sem nada, nada aparece.
import type { RegulationRndsStatus } from "../../lib/api";
import { alertLines, pacedLine } from "../../lib/regulationRnds";
import { muted } from "../exams/styles";

export function RndsAlertBand({ status }: { status: RegulationRndsStatus }) {
  const lines = alertLines(status);
  const paced = pacedLine(status);
  if (lines.length === 0 && !paced) return null;
  return (
    <>
      {lines.length > 0 && (
        <div role="alert" style={band}>
          {lines.map((line) => <p key={line} style={{ margin: 0 }}>{line}</p>)}
        </div>
      )}
      {paced && <p role="status" style={muted}>{paced}</p>}
    </>
  );
}

const band = {
  display: "flex", flexDirection: "column" as const, gap: 4, padding: "10px 14px", borderRadius: 8, fontSize: 12.5,
  color: "var(--down)", border: "1px solid color-mix(in oklch, var(--down), transparent 72%)", background: "var(--down-bg)"
};
