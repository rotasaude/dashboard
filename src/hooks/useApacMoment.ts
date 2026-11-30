// Momento da autorização da APAC (módulo 26b, A8): só para o regulador com o interruptor, para o menu decidir se mostra a
// "Revisão de APAC". Leitura recusada ou ausente = sem momento (o item fica escondido). Nada fica no cache sem observador.
import { useQuery } from "@tanstack/react-query";
import { getApacSettings } from "../lib/api";
import { APAC_SETTINGS_KEY, STATIC_QUERY } from "../lib/regulationApac";

export function useApacMoment(enabled: boolean, userId: string | null): string | null {
  const q = useQuery({
    queryKey: [ APAC_SETTINGS_KEY, "moment", userId ],
    queryFn: getApacSettings,
    enabled,
    ...STATIC_QUERY,
    retry: false
  });
  return enabled && q.data ? q.data.authorization_moment : null;
}
