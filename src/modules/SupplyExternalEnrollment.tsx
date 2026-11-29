// SupplyExternalEnrollment — inscrição com laudo externo (módulo 27). Casca da Task 3: portão e título; o corpo vem na Task 9.
import { todayInCity } from "../lib/campaigns";
import { SuppliesGate } from "./supplies/SuppliesGate";

export function SupplyExternalEnrollment({ today = todayInCity() }: { today?: string } = {}) {
  void today;
  return (
    <SuppliesGate title="Inscrição com laudo externo" sub="inscrição no programa a partir de laudo de fora, por até 3 meses" allow={(r) => r.pharmacist}>
      {() => null}
    </SuppliesGate>
  );
}
