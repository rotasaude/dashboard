// Faixa do envio da regulação à RNDS (módulo 26c; Q13, Q10, Q26, Q29): envio parado, prazo vencido e fila em lote. É a única faixa do 26c
// no dashboard: nem a fila nem o menu ganham faixa ou contagem. As contagens são do api; a frase é de `alertLines`. Sem alerta, nada aparece.
import type { RegulationRndsStatus } from "../../lib/api";
import { alertLines } from "../../lib/regulationRnds";

export function RndsAlertBand({ status }: { status: RegulationRndsStatus }) {
  const lines = alertLines(status);
  if (lines.length === 0) return null;
  return (
    <div role="alert" style={band}>
      {lines.map((line) => <p key={line} style={{ margin: 0 }}>{line}</p>)}
    </div>
  );
}

const band = {
  display: "flex", flexDirection: "column" as const, gap: 4, padding: "10px 14px", borderRadius: 8, fontSize: 12.5,
  color: "var(--down)", border: "1px solid color-mix(in oklch, var(--down), transparent 72%)", background: "var(--down-bg)"
};
