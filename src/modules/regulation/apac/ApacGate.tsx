// Portão das telas da regulação por laudo (módulo 26b): interruptor e papel antes de qualquer leitura (o api recusaria de novo;
// aqui só não se oferece a porta). Molde do RegulationGate, com o interruptor `care_regulation_apac` e o papel do faturista.
import type { ReactNode } from "react";
import { useAuth } from "../../../lib/auth";
import { REGULATION_DISABLED, REGULATION_NO_ROLE, canUseRegulation } from "../../../lib/regulation";
import { apacRoles, canUseRegulationApac } from "../../../lib/regulationApac";
import { REGULATION_APAC_DISABLED } from "../../../lib/regulationApacErrors";
import { PageHeader } from "../../../components/PageHeader";
import { EmptyState } from "../../../components/EmptyState";
import { stack } from "../../exams/styles";

type ApacRoles = ReturnType<typeof apacRoles>;

export function ApacGate({ title, sub, allow, children }: {
  title: string; sub: string; allow(roles: ApacRoles): boolean; children(roles: ApacRoles): ReactNode;
}) {
  const { user } = useAuth();
  if (!user) return null;
  const roles = apacRoles(user);
  let body: ReactNode;
  if (!canUseRegulation(user)) body = <EmptyState title={REGULATION_DISABLED} />;
  else if (!canUseRegulationApac(user)) body = <EmptyState title={REGULATION_APAC_DISABLED} />;
  else if (!allow(roles)) body = <EmptyState title={REGULATION_NO_ROLE} />;
  else body = children(roles);
  return (
    <div style={stack}>
      <PageHeader title={title} sub={sub} />
      {body}
    </div>
  );
}
