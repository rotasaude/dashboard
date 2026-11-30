// RegulationApacReview (módulo 26b): casca com o portão e o título; o corpo vem numa task seguinte.
import { ApacGate } from "./regulation/apac/ApacGate";

export function RegulationApacReview({ onGoToSecurity }: { onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="Revisão de APAC" sub="autorizar a APAC depois do atendimento comprovado" allow={(r) => r.regulator}>
      {() => null}
    </ApacGate>
  );
}
