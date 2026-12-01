// RegulationApacSettings (módulo 26b, Task 6): momento da autorização e faixas de numeração da SES. Só o municipal_admin chega aqui;
// toda escrita passa pelo step-up.
import { stack } from "./exams/styles";
import { cityIsoDate } from "../lib/format";
import { ApacGate } from "./regulation/apac/ApacGate";
import { MomentPanel } from "./regulation/apac/MomentPanel";
import { NumberRangesPanel } from "./regulation/apac/NumberRangesPanel";

export function RegulationApacSettings({ today, onGoToSecurity }: { today?: string; onGoToSecurity?: () => void } = {}) {
  return (
    <ApacGate title="Numeração e momento da autorização" sub="faixas recebidas da SES e quando o número sai" allow={(r) => r.admin}>
      {() => (
        <div style={stack}>
          <MomentPanel onGoToSecurity={onGoToSecurity} />
          <NumberRangesPanel today={today ?? cityIsoDate()} onGoToSecurity={onGoToSecurity} />
        </div>
      )}
    </ApacGate>
  );
}
