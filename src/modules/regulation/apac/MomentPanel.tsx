// Momento da autorização (módulo 26b, Task 6): antes (o número sai na liberação) ou depois (sai na Revisão de APAC).
// A versão lida segue no pedido; o `409 apac_settings_changed` relê UMA vez e mantém a escolha para o próximo envio. Salvo: "Momento salvo.",
// que sai na próxima escolha.
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getApacSettings, updateApacSettings } from "../../../lib/api";
import type { ApacSettings, AuthorizationMoment } from "../../../lib/api";
import { regulationError } from "../../../lib/regulation";
import { APAC_SETTINGS_KEY, STATIC_QUERY, isStale, momentLabel, regulationApacError } from "../../../lib/regulationApac";
import { Panel } from "../../../components/Panel";
import { SensitiveAction } from "../../../components/SensitiveAction";
import { buttonStyle } from "../../../components/formStyles";
import { alert, checkLabel, muted, okText, row, stack } from "../../exams/styles";

export const MOMENT_SAVED_TEXT = "Momento salvo.";

const MOMENTS: { code: AuthorizationMoment; note: string }[] = [
  { code: "before", note: "Antes: o número sai quando o regulador libera o acesso (modelo nacional)." },
  { code: "after", note: "Depois: o valor é reservado na liberação, e o número sai na Revisão de APAC, com o atendimento comprovado." }
];

export function MomentPanel({ onGoToSecurity }: { onGoToSecurity?(): void }) {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: [ APAC_SETTINGS_KEY ], queryFn: getApacSettings, ...STATIC_QUERY });
  const [ choice, setChoice ] = useState<AuthorizationMoment | null>(null);
  const [ confirming, setConfirming ] = useState(false);
  const [ notice, setNotice ] = useState<string | null>(null);
  const ids = useId();
  const saved = settings.data?.authorization_moment;
  const current = choice ?? saved;

  async function run() {
    // A versão é a do cache NO ENVIO: depois do 409 a releitura já a trocou.
    const version = queryClient.getQueryData<ApacSettings>([ APAC_SETTINGS_KEY ])?.version;
    if (!choice || version === undefined) return;
    try {
      await updateApacSettings({ authorization_moment: choice, expected_version: version });
    } catch (err) {
      if (isStale(err)) await queryClient.refetchQueries({ queryKey: [ APAC_SETTINGS_KEY ] });
      throw err;
    }
  }

  return (
    <Panel title="Momento da autorização">
      <div style={stack}>
        {settings.isPending && <p className="mono" style={muted}>carregando…</p>}
        {settings.isError && <p role="alert" style={alert}>{regulationError(settings.error)}</p>}
        {notice && <p role="status" style={okText}>{notice}</p>}
        {settings.data && (
          <fieldset disabled={confirming} style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            {MOMENTS.map((m) => (
              <div key={m.code} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={checkLabel}>
                  <input id={`${ids}-${m.code}`} type="radio" name="authorization_moment" checked={current === m.code}
                    onChange={() => { setNotice(null); setChoice(m.code); }} />
                  <label htmlFor={`${ids}-${m.code}`}>{momentLabel(m.code)}</label>
                </span>
                <span style={muted}>{m.note}</span>
              </div>
            ))}
            {!confirming && (
              <div style={row}>
                <button type="button" style={buttonStyle} disabled={!choice || choice === saved} onClick={() => { setNotice(null); setConfirming(true); }}>Salvar momento</button>
              </div>
            )}
          </fieldset>
        )}
        {confirming && choice && (
          <SensitiveAction
            title="Mudar o momento da autorização"
            description={`A autorização passa a sair ${momentLabel(choice)}.`}
            requiresStepUp
            run={run}
            onDone={() => {
              setConfirming(false); setChoice(null); setNotice(MOMENT_SAVED_TEXT);
              void queryClient.invalidateQueries({ queryKey: [ APAC_SETTINGS_KEY ] });
            }}
            onCancel={() => setConfirming(false)}
            onGoToSecurity={onGoToSecurity}
            translateError={regulationApacError}
          />
        )}
      </div>
    </Panel>
  );
}
