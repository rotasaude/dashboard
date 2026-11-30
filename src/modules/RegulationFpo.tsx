// RegulationFpo (módulo 26b): casca com o portão e o título; o corpo vem numa task seguinte.
import { ApacGate } from "./regulation/apac/ApacGate";

export function RegulationFpo({ onGoToSecurity }: { onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="Programação e teto (FPO)" sub="teto em dinheiro por prestador e competência" allow={(r) => r.admin || r.regulator}>
      {() => null}
    </ApacGate>
  );
}
