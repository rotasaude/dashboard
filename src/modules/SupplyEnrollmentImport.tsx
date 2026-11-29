// SupplyEnrollmentImport — importação dos pacientes dos programas (módulo 27). Casca da Task 3: portão e título; o corpo vem na Task 12.
import { SuppliesGate } from "./supplies/SuppliesGate";

export function SupplyEnrollmentImport({ onGoToSecurity }: { onGoToSecurity?(): void } = {}) {
  void onGoToSecurity;
  return (
    <SuppliesGate title="Importar pacientes dos programas" sub="planilha dos pacientes atuais, conferência e aplicação" allow={(r) => r.admin}>
      {() => null}
    </SuppliesGate>
  );
}
