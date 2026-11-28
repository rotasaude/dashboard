// Atalho da tela de envio à RNDS até a tela que corrige o problema (módulo 26c). Sem rota com id: o alvo fica no estado do shell,
// só com ids e o mês (nenhum dado de paciente), só em memória, e vale para aquela ida — quando a tela ativa deixa de ser a do
// alvo, apaga (voltar pelo menu nunca reabre o pedido sem clique).
import { useEffect, useMemo, useState } from "react";
import type { ModuleId } from "../../shell/modules";
import type { FixTarget } from "../../lib/regulationRnds";

export type RegulationHandoff = { target: FixTarget | null; open(t: FixTarget): void };
export const NO_REG_HANDOFF: RegulationHandoff = { target: null, open: () => {} };

export function useRegulationHandoff(active: ModuleId): RegulationHandoff {
  const [ target, setTarget ] = useState<FixTarget | null>(null);
  useEffect(() => { setTarget((t) => (t && t.screen !== active ? null : t)); }, [ active ]);
  return useMemo(() => ({ target, open: setTarget }), [ target ]);
}
