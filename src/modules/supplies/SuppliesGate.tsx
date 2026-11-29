// Portão das telas de insumos do módulo 27 (retirada, inscrição com laudo, comodato e importação). Cópia do molde do PharmacyGate com
// os interruptores novos, na ordem do A19: sem `pharmacy` → PHARMACY_DISABLED; sem `pharmacy_supplies` → SUPPLIES_DISABLED; sem
// `supply_programs` → SUPPLY_PROGRAMS_DISABLED; sem papel → PHARMACY_NO_ROLE. O papel POR LOCAL é do LocationPick e do api.
import type { ReactNode } from "react";
import { useAuth } from "../../lib/auth";
import { PHARMACY_DISABLED, PHARMACY_NO_ROLE, canUsePharmacy, pharmacyRoles } from "../../lib/pharmacy";
import { canUseSupplies, canUseSupplyPrograms } from "../../lib/supplies";
import { SUPPLIES_DISABLED, SUPPLY_PROGRAMS_DISABLED } from "../../lib/suppliesErrors";
import { PageHeader } from "../../components/PageHeader";
import { EmptyState } from "../../components/EmptyState";
import { stack } from "../exams/styles";
import type { PharmacyRoles } from "../pharmacy/PharmacyGate";

export function SuppliesGate({ title, sub, allow, children }: {
  title: string; sub: string; allow(roles: PharmacyRoles): boolean; children(roles: PharmacyRoles): ReactNode;
}) {
  const { user } = useAuth();
  if (!user) return null;
  const roles = pharmacyRoles(user);
  let body: ReactNode;
  if (!canUsePharmacy(user)) body = <EmptyState title={PHARMACY_DISABLED} />;
  else if (!canUseSupplies(user)) body = <EmptyState title={SUPPLIES_DISABLED} />;
  else if (!canUseSupplyPrograms(user)) body = <EmptyState title={SUPPLY_PROGRAMS_DISABLED} />;
  else if (!allow(roles)) body = <EmptyState title={PHARMACY_NO_ROLE} />;
  else body = children(roles);
  return (
    <div style={stack}>
      <PageHeader title={title} sub={sub} />
      {body}
    </div>
  );
}
