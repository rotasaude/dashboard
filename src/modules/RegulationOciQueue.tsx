// RegulationOciQueue (módulo 26b): casca com o portão e o título; o corpo vem numa task seguinte.
import { ApacGate } from "./regulation/apac/ApacGate";

export function RegulationOciQueue({ onGoToSecurity }: { onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="Fila nominal da OCI" sub="lista mensal da OCI para o Ministério" allow={(r) => r.admin}>
      {() => null}
    </ApacGate>
  );
}
