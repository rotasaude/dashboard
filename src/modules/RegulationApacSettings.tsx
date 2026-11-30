// RegulationApacSettings (módulo 26b): casca com o portão e o título; o corpo vem numa task seguinte.
import { ApacGate } from "./regulation/apac/ApacGate";

export function RegulationApacSettings({ onGoToSecurity }: { onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="Numeração e momento da autorização" sub="faixas recebidas da SES e quando o número sai" allow={(r) => r.admin}>
      {() => null}
    </ApacGate>
  );
}
