// src/modules/regulation/AuthorizeForm.tsx
// Autorizar um pedido numa oferta com saldo (módulo 26a; F-26.3). Só as ofertas do mês corrente da cidade e do alvo do
// pedido (G1); a esgotada aparece desabilitada. Mudar a cor pede motivo (10–500); o motivo de autorizar fora da ordem só
// aparece depois do 422 `skip_reason_required`, que não traz dado de outros pedidos (G5). A recusa do api fica no
// formulário, com o que foi digitado; `stale_version` e `invalid_transition` sobem para quem tem o "Recarregar".
//
// Módulo 26b (só com `apac`, o interruptor `care_regulation_apac`; A6): escolhida a oferta, a prévia do api (B1) dá a linha da
// FPO, o saldo, a reserva e o número da faixa; a tela não calcula o teto. Os campos do 26b (financiamento, programa FAEC, fonte
// orçamentária) só aparecem fora do BPA ou quando a prévia diz que o teto vale (Q5). Nos pedidos por laudo, o mês previsto do
// atendimento escolhe as ofertas (Q13). Teto esgotado: "Confirmar autorização" desabilitado e "Autorizar acima do teto" (step-up,
// motivo 10–500). Sem `apac`, o formulário é o do 26a.
// Prévia recusada: 422 com path `faec_program`/`financing` (FAEC sem programa num procedimento sem rubrica) mantém os campos pelo estado
// do formulário, com a frase abaixo do campo; escolhido o programa, a prévia relê. Pedido por laudo: a prévia é obrigatória (erro =
// alerta, "Reler a prévia" e "Confirmar" bloqueado). Pedido do 26a (BPA, especialidade): 403 `feature_disabled` = sem teto (nenhum
// alerta, corpo do 26a); outro erro mostra o alerta e "Reler a prévia", sem bloquear o envio do corpo do 26a.
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, errorCode, getApacOptions, getAuthorizationPreview, listCareOffers, authorizeRegulationRequest } from "../../lib/api";
import type { AuthorizeInput, CareOffer, Financing, RegulationRequest, RiskColor } from "../../lib/api";
import {
  COLORS, COLOR_REASON_TEXT, NOMINAL_QUERY, REG_OFFERS_KEY, SKIP_REASON_TEXT, currentMonth, effectiveColor, monthLabel, providerKindLabel,
  reasonProblem, regulationError
} from "../../lib/regulation";
import {
  APAC_OPTIONS_KEY, FINANCINGS, STATIC_QUERY, apacFieldText, apacPreviewKey, financingLabel, fmtNumber13, isLaudoKind, kindOf, regulationApacError
} from "../../lib/regulationApac";
import { featureDisabledKey } from "../../lib/features";
import { REGULATION_APAC_ERRORS } from "../../lib/regulationApacErrors";
import { Tag } from "../../components/Tag";
import { SensitiveAction } from "../../components/SensitiveAction";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, checkLabel, fieldLabel, fieldset, form, legend, muted, row } from "../exams/styles";
import { AuthorizationPreview } from "./apac/AuthorizationPreview";

export const NO_OFFER_TEXT = "nenhuma oferta com saldo para este alvo neste mês — cadastre em Prestadores e cotas";
const CHOOSE_OFFER_TEXT = "escolha a oferta com saldo";
const OVERRIDE_TITLE = "Autorizar acima do teto";
const PREVIEW_RETRY = "Reler a prévia";
const OVERRIDE_DESCRIPTION =
  "A autorização passa do teto programado do prestador e fica marcada. Use só quando o caso não pode esperar a próxima competência.";

export function successText(o: CareOffer): string {
  return o.provider.kind === "own"
    ? `Autorizado em ${o.provider.name}. A unidade vai marcar o horário pelo pedido de agendamento.`
    : `Autorizado em ${o.provider.name}. Registre a data e o local quando o prestador marcar.`;
}

// 26b: com número, o que o prestador precisa para faturar; no modo "depois", o número sai na revisão.
function apacSuccessText(o: CareOffer, res: RegulationRequest | undefined): string {
  const auth = res?.authorization;
  if (auth?.number) return `Autorizado em ${o.provider.name}. Número ${fmtNumber13(auth.number)}: informe ao prestador para faturar.`;
  if (auth?.stage === "awaiting_review") {
    return `Acesso liberado em ${o.provider.name}, com o valor reservado. O número sai na Revisão de APAC, depois do atendimento.`;
  }
  return successText(o);
}

// O mês corrente e os seguintes (AAAA-MM), para o mês previsto do atendimento nos pedidos por laudo (Q13).
function monthsFrom(today: string, count: number): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return Array.from({ length: count }, (_, k) => {
    const t = y * 12 + (m - 1) + k;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
  });
}

// A frase do campo é a mesma da recusa do api com esse `path` (uma fonte só: `apacFieldText`).
type ApacField = "faec_program" | "budget_source";
const fieldText = (path: ApacField): string => apacFieldText(path) ?? path;
const fieldOf = (err: unknown): ApacField | null => {
  if (!(err instanceof ApiError) || errorCode(err) !== "invalid_request") return null;
  const path = (err.body as { path?: unknown } | null)?.path;
  return path === "faec_program" || path === "budget_source" ? path : null;
};
// A recusa da prévia que aponta um campo do financiamento (Regulation::AuthorizationTerms).
const previewFieldOf = (err: unknown): "faec_program" | "financing" | null => {
  if (!(err instanceof ApiError) || errorCode(err) !== "invalid_request") return null;
  const path = (err.body as { path?: unknown } | null)?.path;
  return path === "faec_program" || path === "financing" ? path : null;
};
// Recusa da tela no painel do "acima do teto" (motivo, campos): a frase vai direto, sem passar pelo mapeador do api.
class FormProblem extends Error {}

const fieldProblem = { ...alert, fontSize: 12 };

export function AuthorizeForm({ request, today, apac = false, onDone, onStale, onCancel }: {
  request: RegulationRequest; today: string; apac?: boolean; onDone(text: string): void; onStale(text: string): void; onCancel(): void;
}) {
  const kind = kindOf(request);
  const laudoKind = apac && isLaudoKind(kind);
  const [ month, setMonth ] = useState(() => currentMonth(today));
  const [ monthTouched, setMonthTouched ] = useState(false);
  const offers = useQuery({
    queryKey: [ REG_OFFERS_KEY, month, request.target.code ],
    queryFn: () => listCareOffers({ month, targetCode: request.target.code }),
    ...NOMINAL_QUERY
  });
  const [ offerId, setOfferId ] = useState<string | null>(null);
  // A cor escolhida vale só para a versão do pedido em que foi escolhida: um "Recarregar" com outra cor confirmada
  // volta a seguir o pedido, sem acender o motivo sem o usuário mexer. O ponto de partida é a cor efetiva (confirmada, ou a
  // sugerida enquanto não houve confirmação): é com ela que se compara, e o api só pede motivo para o que difere dela.
  const effective = effectiveColor(request);
  const [ pick, setPick ] = useState<{ version: number; color: string } | null>(null);
  const color = pick && pick.version === request.version ? pick.color : effective;
  const [ colorReason, setColorReason ] = useState("");
  const [ skipAsked, setSkipAsked ] = useState(false);
  const [ skipReason, setSkipReason ] = useState("");
  const [ message, setMessage ] = useState<string | null>(null);
  const [ busy, setBusy ] = useState(false);
  // 26b: nulo = o padrão da prévia (`financing_default`, `faec_program`), que o api devolve.
  const [ financing, setFinancing ] = useState<string | null>(null);
  const [ faecProgram, setFaecProgram ] = useState<string | null>(null);
  const [ budgetSource, setBudgetSource ] = useState("");
  const [ fieldErr, setFieldErr ] = useState<Partial<Record<ApacField, string>>>({});
  const [ ceilingHit, setCeilingHit ] = useState(false);
  const [ overriding, setOverriding ] = useState(false);
  const overrideDone = useRef<string | null>(null);

  const list = offers.data ?? [];
  const anyAvailable = list.some((o) => o.available > 0);
  const chosen = list.find((o) => o.id === offerId && o.available > 0) ?? null;
  const colorChanged = color !== effective;

  // A prévia é nominal (lê o pedido): relida a cada troca de oferta, de financiamento ou de programa FAEC, nunca sozinha.
  const preview = useQuery({
    queryKey: chosen ? apacPreviewKey(request.id, chosen.id, financing, faecProgram) : apacPreviewKey(request.id, "", null, null),
    queryFn: () => getAuthorizationPreview(request.id, { offerId: chosen?.id ?? "", financing: financing as Financing | null, faecProgram }),
    enabled: apac && chosen !== null,
    placeholderData: (prev) => prev,
    ...NOMINAL_QUERY
  });
  const previewError = apac && chosen !== null && preview.isError;
  const pv = apac && chosen && !previewError ? preview.data ?? null : null;
  const previewWaiting = apac && chosen !== null && (preview.isPending || preview.isPlaceholderData);
  const previewField = previewError ? previewFieldOf(preview.error) : null;
  // Pedido do 26a com o 26b sem a SIGTAP de financiamento: sem teto, como sem o interruptor.
  const noCeiling = previewError && !isLaudoKind(kind) && featureDisabledKey(preview.error) !== null;
  // Com a prévia recusada, os campos do financiamento ficam pelo estado do formulário (o que a pessoa escolheu ou o campo recusado).
  const keepFields = previewError && (previewField !== null || financing !== null);
  const show26b = (pv !== null && (kind !== "bpa" || pv.ceiling_applies)) || keepFields;
  const effFinancing = financing ?? pv?.financing ?? pv?.financing_default ?? (previewField === "faec_program" ? "faec" : null);
  const effFaec = faecProgram ?? pv?.faec_program ?? null;
  const needsOptions = show26b && (effFinancing === "faec" || effFinancing === "credits");
  const options = useQuery({ queryKey: [ APAC_OPTIONS_KEY ], queryFn: getApacOptions, enabled: needsOptions, ...STATIC_QUERY });
  const blocked = pv !== null && !preview.isPlaceholderData && pv.ceiling_applies && !pv.ceiling_ok;
  const showOverride = show26b && (blocked || ceilingHit);

  const resetCeiling = () => { setCeilingHit(false); setOverriding(false); };
  const chooseOffer = (id: string) => { setOfferId(id); resetCeiling(); };
  const chooseMonth = (next: string) => { setMonth(next); setMonthTouched(true); setOfferId(null); resetCeiling(); };
  const chooseFinancing = (next: string) => { setFinancing(next); setFaecProgram(null); setFieldErr({}); resetCeiling(); };

  // O corpo da autorização, ou a frase do que falta (no formulário). Vale para o "Confirmar" e para o "acima do teto".
  function prepare(): { body: AuthorizeInput } | { problem: string; field?: boolean } {
    if (!chosen) return { problem: CHOOSE_OFFER_TEXT };
    if (colorChanged) {
      const reason = colorReason.trim() === "" ? COLOR_REASON_TEXT : reasonProblem(colorReason);
      if (reason) return { problem: reason };
    }
    if (skipAsked) {
      const problem = reasonProblem(skipReason);
      if (problem) return { problem };
    }
    const body: AuthorizeInput = { offer_id: chosen.id, version: request.version };
    if (colorChanged) { body.color = color as RiskColor; body.color_reason = colorReason.trim(); }
    if (skipAsked) body.skip_reason = skipReason.trim();
    if (show26b) {
      const missing: Partial<Record<ApacField, string>> = {};
      if (effFinancing === "faec" && !effFaec) missing.faec_program = fieldText("faec_program");
      if (effFinancing === "credits" && !budgetSource) missing.budget_source = fieldText("budget_source");
      const first = missing.faec_program ?? missing.budget_source;
      if (first) { setFieldErr(missing); return { problem: first, field: true }; }
      if (effFinancing) body.financing = effFinancing as Financing;
      if (effFinancing === "faec" && effFaec) body.faec_program = effFaec;
      if (effFinancing === "credits") body.budget_source = budgetSource;
    }
    return { body };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFieldErr({});
    const out = prepare();
    if ("problem" in out) {
      // A frase de um campo do 26b fica só abaixo dele.
      setMessage(out.field ? null : out.problem);
      return;
    }
    setMessage(null);
    setBusy(true);
    try {
      const res = await authorizeRegulationRequest(request.id, out.body);
      onDone(apac && chosen ? apacSuccessText(chosen, res) : successText(chosen as CareOffer));
    } catch (err) {
      const code = errorCode(err);
      const field = apac ? fieldOf(err) : null;
      if (code === "stale_version" || code === "invalid_transition") onStale(regulationError(err));
      else if (code === "skip_reason_required") { setSkipAsked(true); setMessage(SKIP_REASON_TEXT); }
      else if (code === "quota_exhausted") { setOfferId(null); setMessage(regulationError(err)); void offers.refetch(); }
      // Corrida do teto: a frase, UMA releitura da prévia e o "Autorizar acima do teto".
      // Sem a prévia do teto à vista (ex.: BPA que ganhou FPO), a frase vai na mensagem.
      else if (apac && code === "ceiling_exhausted") {
        setCeilingHit(true); setMessage(show26b ? null : regulationApacError(err)); void preview.refetch();
      }
      // A frase do campo vai abaixo dele quando ele está à vista; sem ele (corpo do 26a), na mensagem.
      else if (field && show26b) setFieldErr({ [field]: regulationApacError(err) });
      else setMessage(apac ? regulationApacError(err) : regulationError(err));
    } finally {
      setBusy(false);
    }
  }

  // O "acima do teto" (step-up): o motivo e os campos conferidos aqui; a recusa do api pela frase do 26b (A7).
  async function runOverride(values: Record<string, string>) {
    overrideDone.current = null;
    const reason = values.reason ?? "";
    const problem = reasonProblem(reason);
    if (problem) throw new FormProblem(problem);
    const out = prepare();
    if ("problem" in out) throw new FormProblem(out.problem);
    try {
      const res = await authorizeRegulationRequest(request.id, { ...out.body, ceiling_override_reason: reason.trim() });
      overrideDone.current = apacSuccessText(chosen as CareOffer, res);
    } catch (err) {
      const code = errorCode(err);
      if (code === "stale_version" || code === "invalid_transition") { onStale(regulationError(err)); return; }
      if (code === "skip_reason_required") { setSkipAsked(true); setMessage(SKIP_REASON_TEXT); return; }
      // Como no "Confirmar": a oferta sai e as ofertas são relidas; o painel fecha.
      if (code === "quota_exhausted") { setOfferId(null); resetCeiling(); setMessage(regulationError(err)); void offers.refetch(); return; }
      throw err;
    }
  }

  // O formulário só nasce com as ofertas lidas (ou com a recusa da leitura): antes disso não há o que escolher.
  if (offers.isPending && !monthTouched) return <p style={muted}>carregando ofertas…</p>;

  // Prévia com erro: o pedido por laudo espera a prévia; o do 26a só espera quando há financiamento escolhido ou recusado.
  const previewFailed = previewError && (isLaudoKind(kind) || keepFields);
  const previewAlert = previewError && previewField === null && !noCeiling;
  const programProblem = fieldErr.faec_program ?? (previewField === "faec_program" ? fieldText("faec_program") : undefined);
  const financingProblem = previewField === "financing" ? regulationApacError(preview.error) : null;
  const confirmDisabled = busy || !anyAvailable || blocked || previewWaiting || previewFailed;
  const faecPrograms = options.data?.faec_programs ?? [];
  const budgetSources = options.data?.budget_sources ?? [];

  return (
    <>
      <form aria-label="Autorizar o pedido" onSubmit={submit} noValidate style={form}>
        {laudoKind && (
          <label style={fieldLabel}>
            Mês previsto do atendimento
            <select value={month} style={inputStyle} onChange={(e) => chooseMonth(e.target.value)}>
              {monthsFrom(today, 3).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </label>
        )}
        <fieldset style={fieldset}>
          <legend style={legend}>Oferta</legend>
          {offers.isError && <p role="alert" style={alert}>{regulationError(offers.error)}</p>}
          {offers.isPending && <p style={muted}>carregando ofertas…</p>}
          {list.map((o) => {
            const out = o.available <= 0;
            return (
              <div key={o.id} style={row}>
                <label style={checkLabel}>
                  <input type="radio" name="care-offer" value={o.id} checked={chosen?.id === o.id} disabled={out}
                    onChange={() => chooseOffer(o.id)} />
                  {`${o.provider.name} · ${providerKindLabel(o.provider.kind)} · saldo ${o.available} de ${o.quantity}`}
                </label>
                {out && <Tag tone="down">esgotada</Tag>}
              </div>
            );
          })}
          {offers.data && !anyAvailable && <p style={muted}>{NO_OFFER_TEXT}</p>}
        </fieldset>
        {previewAlert && (
          <div style={row}>
            <p role="alert" style={alert}>{regulationApacError(preview.error)}</p>
            <button type="button" style={secondaryButtonStyle} onClick={() => void preview.refetch()}>{PREVIEW_RETRY}</button>
          </div>
        )}
        {show26b && chosen && (
          <>
            {pv && <AuthorizationPreview preview={pv} month={chosen.month} />}
            <label style={fieldLabel}>
              Financiamento
              <select value={effFinancing ?? ""} style={inputStyle} onChange={(e) => chooseFinancing(e.target.value)}>
                {FINANCINGS.map((f) => <option key={f.financing} value={f.financing}>{f.label}</option>)}
                {effFinancing && !FINANCINGS.some((f) => f.financing === effFinancing) && (
                  <option value={effFinancing}>{financingLabel(effFinancing)}</option>
                )}
              </select>
            </label>
            {financingProblem && <p role="alert" style={fieldProblem}>{financingProblem}</p>}
            {effFinancing === "faec" && (
              <>
                <label style={fieldLabel}>
                  Programa FAEC
                  <select value={effFaec ?? ""} style={inputStyle}
                    onChange={(e) => { setFaecProgram(e.target.value || null); setFieldErr({}); resetCeiling(); }}>
                    <option value="">escolha…</option>
                    {faecPrograms.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                    {effFaec && !faecPrograms.some((p) => p.code === effFaec) && <option value={effFaec}>{effFaec}</option>}
                  </select>
                </label>
                {programProblem && <p role="alert" style={fieldProblem}>{programProblem}</p>}
              </>
            )}
            {effFinancing === "credits" && (
              <>
                <label style={fieldLabel}>
                  Fonte orçamentária
                  <select value={budgetSource} style={inputStyle} onChange={(e) => { setBudgetSource(e.target.value); setFieldErr({}); }}>
                    <option value="">escolha…</option>
                    {budgetSources.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                    {budgetSource && !budgetSources.some((s) => s.code === budgetSource) && <option value={budgetSource}>{budgetSource}</option>}
                  </select>
                </label>
                {fieldErr.budget_source && <p role="alert" style={fieldProblem}>{fieldErr.budget_source}</p>}
              </>
            )}
            {needsOptions && options.isError && <p role="alert" style={alert}>{regulationApacError(options.error)}</p>}
          </>
        )}
        <label style={fieldLabel}>
          Cor confirmada
          <select value={color} style={inputStyle} onChange={(e) => setPick({ version: request.version, color: e.target.value })}>
            {COLORS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            {!COLORS.some((c) => c.key === effective) && <option value={effective}>{effective}</option>}
          </select>
        </label>
        {colorChanged && (
          <label style={fieldLabel}>
            Motivo da mudança de cor
            <textarea value={colorReason} rows={3} style={inputStyle} onChange={(e) => setColorReason(e.target.value)} />
          </label>
        )}
        {skipAsked && (
          <label style={fieldLabel}>
            Motivo para autorizar fora da ordem
            <textarea value={skipReason} rows={3} style={inputStyle} onChange={(e) => setSkipReason(e.target.value)} />
          </label>
        )}
        {showOverride && <p role="alert" style={alert}>{REGULATION_APAC_ERRORS.ceiling_exhausted}</p>}
        {message && !(showOverride && message === REGULATION_APAC_ERRORS.ceiling_exhausted) && <p role="alert" style={alert}>{message}</p>}
        <div style={row}>
          <button type="submit" style={confirmDisabled ? disabledButtonStyle : buttonStyle} disabled={confirmDisabled}>
            Confirmar autorização
          </button>
          {showOverride && !overriding && (
            <button type="button" style={secondaryButtonStyle} onClick={() => setOverriding(true)}>{OVERRIDE_TITLE}</button>
          )}
          <button type="button" style={secondaryButtonStyle} onClick={onCancel}>Cancelar</button>
        </div>
      </form>
      {showOverride && overriding && (
        <SensitiveAction title={OVERRIDE_TITLE} description={OVERRIDE_DESCRIPTION} requiresStepUp
          fields={[ { name: "reason", label: "Motivo para passar do teto", required: true, multiline: true } ]}
          run={runOverride}
          translateError={(err) => (err instanceof FormProblem ? err.message : regulationApacError(err))}
          onDone={() => { const text = overrideDone.current; if (text) onDone(text); else setOverriding(false); }}
          onCancel={() => setOverriding(false)} />
      )}
    </>
  );
}
