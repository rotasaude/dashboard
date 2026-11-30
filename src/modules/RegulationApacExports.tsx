// RegulationApacExports (módulo 26b): casca com o portão e o título; o corpo vem numa task seguinte.
import { ApacGate } from "./regulation/apac/ApacGate";

export function RegulationApacExports({ onGoToSecurity }: { onGoToSecurity?: () => void } = {}) {
  void onGoToSecurity;
  return (
    <ApacGate title="Remessa APAC" sub="arquivo da APAC da rede própria por competência" allow={(r) => r.admin || r.clerk}>
      {() => null}
    </ApacGate>
  );
}
