// SupplyWithdrawal — retirada de insumos (módulo 27). Casca da Task 3: portão e título; o corpo vem na Task 7.
import { todayInCity } from "../lib/campaigns";
import { SuppliesGate } from "./supplies/SuppliesGate";

export function SupplyWithdrawal({ today = todayInCity() }: { today?: string } = {}) {
  void today;
  return (
    <SuppliesGate title="Retirada de insumos" sub="inscrições, saldo do período, entrega por lote e exceção" allow={(r) => r.pharmacist || r.assistant}>
      {() => null}
    </SuppliesGate>
  );
}
