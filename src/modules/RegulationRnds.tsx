// RegulationRnds — envio da regulação à RNDS (módulo 26c): pedidos aceitos, parados e recusados, com o motivo. Casca: o portão e
// o título; o corpo entra na Task 7. Sem `rnds_regulation` não há leitura: só a frase de desligado.
import { useAuth } from "../lib/auth";
import { canUseRegulationRnds, type FixTarget } from "../lib/regulationRnds";
import { REGULATION_RNDS_DISABLED } from "../lib/regulationRndsErrors";
import { EmptyState } from "../components/EmptyState";
import { RegulationGate } from "./regulation/RegulationGate";

export function RegulationRnds({ onGoTo: _onGoTo, onGoToSecurity: _onGoToSecurity }: { now?: Date; onGoTo?(t: FixTarget): void; onGoToSecurity?(): void } = {}) {
  return (
    <RegulationGate title="Envio à RNDS" sub="pedidos aceitos, parados e recusados pela RNDS" allow={(r) => r.admin || r.regulator}>
      {() => <Body />}
    </RegulationGate>
  );
}

function Body() {
  const { user } = useAuth();
  if (!canUseRegulationRnds(user)) return <EmptyState title={REGULATION_RNDS_DISABLED} />;
  return null;
}
