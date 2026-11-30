// src/modules/regulation/OfferForm.tsx
// Nova oferta ou mudança de quantidade (módulo 26a; F-26.4; contrato §6, G1, G5). A oferta é do prestador (ativo), de um alvo
// (busca pelo nome, sem filtro de enfermeiro) e de um mês: cadastra-se o corrente ou um futuro, nunca um passado (conferido
// aqui com o dia da cidade e de novo no api, `invalid_month`). Só o mês corrente é autorizável. Em edição só muda a quantidade;
// abaixo do já autorizado o api recusa (`quantity_below_used`) e a frase fica no formulário, com o que foi digitado.
import { useRef, useState } from "react";
import { createCareOffer, updateCareOffer } from "../../lib/api";
import type { AuthorizationKind, CareOffer, CareProvider, RegulationTarget, RegulationType } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import {
  currentMonth, monthLabel, monthProblem, parseQuantity, providerKindLabel, quantityProblem, regulationError, typeLabel
} from "../../lib/regulation";
import { INSTRUMENTS, canUseRegulationApac } from "../../lib/regulationApac";
import { cboOf } from "../../lib/regulationRnds";
import { REGULATION_RNDS_ERRORS } from "../../lib/regulationRndsErrors";
import { SensitiveAction } from "../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, box, fieldLabel, form, muted, row } from "../exams/styles";
import { TargetSearch } from "./TargetSearch";
import { fieldBox, fieldsetStyle, hintStyle, statusStyle } from "./styles";

const TYPES: RegulationType[] = [ "specialty", "procedure" ];
const CBO_HINT = "6 dígitos. Exigido no envio à RNDS para procedimento dos grupos 03 e 04. Em branco numa oferta nova, vale o CBO da oferta do mês anterior do mesmo prestador e alvo; sem nenhum, o CBO padrão do prestador.";
const AUTHORIZABLE_NOTE = "Só a oferta do mês corrente pode receber autorizações; as dos meses seguintes ficam preparadas.";

export function OfferForm({ offer, providers, today, onSaved, onCancel, onGoToSecurity }: {
  offer: CareOffer | null; providers: CareProvider[]; today: string; onSaved(message: string): void; onCancel(): void; onGoToSecurity?(): void;
}) {
  const [ providerId, setProviderId ] = useState("");
  const [ type, setType ] = useState<RegulationType>("specialty");
  // 26b: com o interruptor, o procedimento escolhe o instrumento (BPA ou laudo); o alvo é buscado por ele. A oferta não guarda o instrumento.
  const { user } = useAuth();
  const [ kind, setKind ] = useState<AuthorizationKind>("bpa");
  const byInstrument = canUseRegulationApac(user) && type === "procedure";
  const searchKind = byInstrument && kind !== "bpa" ? kind : null;
  const [ target, setTarget ] = useState<RegulationTarget | null>(null);
  const [ month, setMonth ] = useState(currentMonth(today));
  const [ quantity, setQuantity ] = useState(offer ? String(offer.quantity) : "");
  const [ cbo, setCbo ] = useState(offer?.performer_cbo ?? "");
  const [ error, setError ] = useState<string | null>(null);
  const [ confirming, setConfirming ] = useState(false);
  const createdCbo = useRef<string | null>(null);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { setError(null); set(v); };

  const chosen = providers.find((p) => p.id === providerId);
  // Na especialidade, o CBO do próprio alvo conta primeiro (Q12): o campo só existe para procedimento.
  const showCbo = (offer ? offer.target.type : type) === "procedure";
  const cboProblem = showCbo && cbo.trim() !== "" && cboOf(cbo) === null ? REGULATION_RNDS_ERRORS.invalid_cbo : null;
  const cboValue = showCbo && cbo.trim() !== "" ? cboOf(cbo) : null;
  const quantityChanged = offer ? parseQuantity(quantity) !== offer.quantity : true;
  const cboChanged = offer ? showCbo && cboValue !== offer.performer_cbo : cboValue !== null;

  function review() {
    const problem = offer
      ? (quantityProblem(quantity) ?? cboProblem
        ?? (quantityChanged || cboChanged ? null : showCbo ? "nada mudou: a quantidade e o CBO são os mesmos" : "nada mudou: a quantidade é a mesma"))
      : ((chosen ? null : "escolha o prestador")
        ?? (target ? null : "escolha a especialidade ou o procedimento")
        ?? monthProblem(month, today)
        ?? quantityProblem(quantity)
        ?? cboProblem);
    if (problem) { setError(problem); return; }
    setConfirming(true);
  }

  async function save() {
    // Edição: só as chaves que mudaram; o CBO apagado vai `null`.
    if (offer) {
      await updateCareOffer(offer.id, {
        ...(quantityChanged ? { quantity: parseQuantity(quantity) } : {}),
        ...(cboChanged ? { performer_cbo: cboValue } : {})
      });
      return;
    }
    // Criação: CBO em branco = chave ausente, e o api herda o do mês anterior (Q12).
    const created = await createCareOffer({
      provider_id: providerId, target_type: (target as RegulationTarget).type, target_code: (target as RegulationTarget).code,
      month, quantity: parseQuantity(quantity), ...(cboValue ? { performer_cbo: cboValue } : {})
    });
    createdCbo.current = created?.performer_cbo ?? null;
  }

  const subject = offer
    ? `${offer.target.name} · ${offer.provider.name} · ${monthLabel(offer.month)}`
    : `${target?.name ?? ""} · ${chosen?.name ?? ""} · ${monthLabel(month)}`;
  return (
    <section aria-label={offer ? "Editar a oferta" : "Nova oferta"} style={box}>
      <fieldset disabled={confirming} style={fieldsetStyle}>
        <div style={form}>
          {offer ? (
            <p style={muted}>{`${offer.provider.name} · ${providerKindLabel(offer.provider.kind)} · ${offer.target.name} · ${monthLabel(offer.month)} · já autorizadas: ${offer.used}`}</p>
          ) : (
            <>
              <label style={fieldLabel}>
                Prestador
                <select value={providerId} style={inputStyle} onChange={(e) => touch(setProviderId)(e.target.value)}>
                  <option value="">escolha</option>
                  {providers.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{`${p.name} · ${providerKindLabel(p.kind)}`}</option>)}
                </select>
              </label>
              <label style={fieldLabel}>
                Tipo do alvo
                <select value={type} style={inputStyle} onChange={(e) => { setError(null); setType(e.target.value as RegulationType); setKind("bpa"); setTarget(null); }}>
                  {TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
                </select>
              </label>
              {byInstrument && (
                <label style={fieldLabel}>
                  Instrumento
                  <select value={kind} style={inputStyle} onChange={(e) => { setError(null); setKind(e.target.value as AuthorizationKind); setTarget(null); }}>
                    {INSTRUMENTS.map((i) => <option key={i.kind} value={i.kind}>{i.label}</option>)}
                  </select>
                </label>
              )}
              {/* Sem `cbo`: a oferta não é filtrada pela lista do enfermeiro. */}
              <TargetSearch key={`${type}-${searchKind ?? "bpa"}`} type={type} kind={searchKind} onPick={(t) => { setError(null); setTarget(t); }} />
              {target && <p style={statusStyle}>{`Alvo: ${target.code} — ${target.name}`}</p>}
              <div style={fieldBox}>
                <label style={fieldLabel}>
                  Mês
                  <input type="month" value={month} style={inputStyle} onChange={(e) => touch(setMonth)(e.target.value)} />
                </label>
                <span style={hintStyle}>{AUTHORIZABLE_NOTE}</span>
              </div>
            </>
          )}
          <div style={fieldBox}>
            <label style={fieldLabel}>
              Quantidade no mês
              <input value={quantity} inputMode="numeric" style={inputStyle} onChange={(e) => touch(setQuantity)(e.target.value)} />
            </label>
            <span style={hintStyle}>inteiro de 0 a 9999</span>
          </div>
          {showCbo && (
            <div style={fieldBox}>
              <label style={fieldLabel}>
                CBO do executante
                <input value={cbo} inputMode="numeric" style={inputStyle} onChange={(e) => touch(setCbo)(e.target.value)} />
              </label>
              <span style={hintStyle}>{CBO_HINT}</span>
            </div>
          )}
          {error && <p role="alert" style={alert}>{error}</p>}
          {!confirming && (
            <div style={row}>
              <button type="button" style={buttonStyle} onClick={review}>Revisar</button>
              <button type="button" style={secondaryButtonStyle} onClick={onCancel}>Cancelar</button>
            </div>
          )}
        </div>
      </fieldset>
      {confirming && (
        <SensitiveAction
          title={offer ? "Editar a oferta" : "Criar a oferta"}
          description={offer
            ? `${subject}${quantityChanged ? `: de ${offer.quantity} para ${parseQuantity(quantity)}` : ""}${cboChanged ? `${quantityChanged ? "; " : ": "}CBO do executante ${cboValue ?? "apagado"}` : ""}. A quantidade não pode ficar abaixo do que já foi autorizado no mês.`
            : `${subject}: ${parseQuantity(quantity)} no mês${cboValue ? `, CBO do executante ${cboValue}` : ""}. ${AUTHORIZABLE_NOTE}`}
          requiresStepUp
          confirmLabel="Confirmar"
          run={save}
          onDone={() => onSaved(offer ? "Oferta atualizada." : createdCbo.current ? `Oferta criada. CBO do executante: ${createdCbo.current}.` : "Oferta criada.")}
          onCancel={() => setConfirming(false)}
          onGoToSecurity={onGoToSecurity}
          translateError={(err) => regulationError(err)}
        />
      )}
    </section>
  );
}

