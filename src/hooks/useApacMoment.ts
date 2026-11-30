// Momento da autorização da APAC (módulo 26b, A8): só para o regulador com o interruptor, para o menu decidir se mostra a
// "Revisão de APAC". Tri-estado: "loading" enquanto a leitura pende (o item e a rota sobrevivem a um recarregamento direto),
// o momento lido, ou null se a leitura foi recusada ou não existe (o item fica escondido).
import { useQuery } from "@tanstack/react-query";
import { getApacSettings } from "../lib/api";
import { APAC_SETTINGS_KEY, STATIC_QUERY } from "../lib/regulationApac";

export type ApacMoment = "before" | "after" | "loading" | (string & {}) | null;

export function useApacMoment(enabled: boolean, userId: string | null): ApacMoment {
  const q = useQuery({
    queryKey: [ APAC_SETTINGS_KEY, "moment", userId ],
    queryFn: getApacSettings,
    enabled,
    ...STATIC_QUERY,
    retry: false
  });
  if (!enabled) return null;
  if (q.isPending) return "loading";
  return q.data ? q.data.authorization_moment : null;
}
