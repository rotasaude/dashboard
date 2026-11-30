// RegulationOci (módulo 26b): casca com o portão e o título; o corpo vem numa task seguinte.
import { ApacGate } from "./regulation/apac/ApacGate";

export function RegulationOci({ onGoToSecurity }: { onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="OCI em andamento" sub="secundários, encerramento e prazo da oncologia" allow={(r) => r.regulator}>
      {() => null}
    </ApacGate>
  );
}
