// DeviceLoans — aparelhos em comodato (módulo 27). Casca da Task 3: portão e título; o corpo vem na Task 10.
import { SuppliesGate } from "./supplies/SuppliesGate";

export function DeviceLoans() {
  return (
    <SuppliesGate title="Aparelhos em comodato" sub="glicosímetros emprestados, devolução, troca e perda" allow={(r) => r.pharmacist || r.assistant}>
      {() => null}
    </SuppliesGate>
  );
}
