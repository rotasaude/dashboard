// Entrega de insumos pela inscrição (módulo 27, Task 7; contrato §4, D10, Q10, Q24). Até 20 linhas: o material (ItemSearch de insumo), o
// lote dele neste local (o que vence primeiro vem sugerido e nunca troca a escolha da pessoa) e a quantidade inteira, na unidade de
// fornecimento. Passou do saldo do ciclo em algum grupo → "Acima da cota": a justificativa sempre; o auxiliar também escolhe o farmacêutico
// do local que libera e digita o código do autenticador dele (limpo no envio, nunca em cache, URL, log ou storage). "Retirada por outra
// pessoa": nome e documento, os dois ou nenhum.
// Antes de enviar, `withdrawalProblems` (lista `role="alert"`, nada sai). As recusas do api casam pelo `error`, nunca pelo status (B5):
// cada uma no campo do `path` (`items[i]` é o índice no CORPO ENVIADO), o resto na lista; `quota_exceeded` relê as inscrições (o saldo novo
// abre a exceção), `insufficient_balance`/`lot_expired` releem os lotes, inscrição inativa ou vencida fecha o formulário (`onStale`). O 429
// do código é a frase do teto no campo do código (Q24/Q36). Nenhum reenvio sozinho. O envio não passa pelo useMutation: o corpo não fica no
// cache de mutações (fix round 1).
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listLocationPharmacists, listPositions, recordSupplyDispensation, type Dispensation, type PharmacyLocation, type PharmacySupplyEnrollment,
  type StockItem, type SupplyDispensationInput
} from "../../lib/api";
import { PH_POSITIONS_KEY, availableLots, itemKey, locationRoles, lotOptionLabel, pharmacyError, problemItemIndex, suggestedLotId } from "../../lib/pharmacy";
import {
  LOCATION_PHARMACISTS_KEY, MAX_WITHDRAWAL_ITEMS, STATIC_QUERY, SUPPLY_ENROLLMENTS_KEY, overQuotaGroups, withdrawalBody, withdrawalProblems,
  type Collector, type WithdrawalDraft, type WithdrawalLine
} from "../../lib/supplies";
import { suppliesRefusals } from "../../lib/suppliesErrors";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, box, checkLabel, fieldLabel, fieldset, legend, muted, row, title } from "../exams/styles";
import { ItemSearch } from "../pharmacy/ItemSearch";

// A inscrição mudou por baixo da tela: o formulário fecha e a lista é relida.
const STALE_CODES = new Set([ "enrollment_not_active", "enrollment_expired", "not_found" ]);
// O saldo ou a validade do lote mudou: os lotes são relidos e o digitado fica.
const LOT_REREAD_CODES = new Set([ "insufficient_balance", "lot_expired" ]);

type Msg = { key: string; text: string };
// As recusas do api: por campo (`code`, `pharmacist`, `reason`, `collector.name`, `collector.document`, `<linha>:quantity|lot|item`) e o resto.
interface Refused { fields: Record<string, string[]>; general: Msg[] }
const NONE: Refused = { fields: {}, general: [] };

let lineSeq = 0;
const newLine = (): WithdrawalLine => ({ key: `l${++lineSeq}`, item: null, lotId: "", quantity: "" });
const NO_COLLECTOR: Collector = { on: false, name: "", document: "" };

export function SupplyDispenseForm({ location, enrollment, today, delayMs, onDone, onStale, onCancel, onPending }: {
  location: PharmacyLocation; enrollment: PharmacySupplyEnrollment; today: string; delayMs?: number;
  onDone(d: Dispensation): void; onStale(text: string): void; onCancel(): void;
  // A entrega em voo (a tela trava a troca de paciente até a resposta).
  onPending?(pending: boolean): void;
}) {
  const queryClient = useQueryClient();
  const ids = useId();
  const asAssistant = !locationRoles(location).pharmacist;
  const [ lines, setLines ] = useState<WithdrawalLine[]>(() => [ newLine() ]);
  const [ reason, setReason ] = useState("");
  const [ pharmacistId, setPharmacistId ] = useState("");
  const [ code, setCode ] = useState("");
  const [ collector, setCollector ] = useState<Collector>(NO_COLLECTOR);
  const [ problems, setProblems ] = useState<Msg[]>([]);
  const [ refused, setRefused ] = useState<Refused>(NONE);
  // As linhas do corpo enviado, na ordem: `items[i]` do api volta para a linha da tela por este índice.
  const sent = useRef<string[]>([]);
  // Duplo clique: um pedido só, mesmo antes de o `isPending` chegar à tela.
  const inFlight = useRef(false);

  // Uma leitura de posição por linha com material, filtrada pelo material: os lotes dele neste local.
  const reads = useQueries({
    queries: lines.map((l) => {
      const supplyId = l.item?.supply_catalog_item_id ?? null;
      return {
        queryKey: [ PH_POSITIONS_KEY, location.id, l.item ? itemKey(l.item) : null ],
        queryFn: () => listPositions({ locationId: location.id, supplyCatalogItemId: supplyId as string }),
        enabled: supplyId !== null,
        ...STATIC_QUERY
      };
    })
  });
  const positionOf = (index: number) => {
    const wanted = lines[index].item?.supply_catalog_item_id;
    return wanted ? reads[index].data?.positions.find((p) => p.item.supply_catalog_item_id === wanted) : undefined;
  };
  // O lote da linha: a escolha da pessoa (se ainda vale) ou o sugerido.
  const lotOf = (index: number): string => {
    const position = positionOf(index);
    const chosen = lines[index].lotId;
    if (!position) return chosen;
    if (chosen === "") return suggestedLotId(position, today);
    return availableLots(position, today).some((b) => b.lot.id === chosen) ? chosen : "";
  };
  const effectiveLines = lines.map((l, index) => ({ ...l, lotId: lotOf(index) }));
  const balances: Record<string, string> = {};
  lines.forEach((_, index) => { for (const b of positionOf(index)?.lots ?? []) balances[b.lot.id] = b.balance; });

  const over = overQuotaGroups(enrollment, effectiveLines.filter((l) => l.quantity.trim() !== ""));
  const askPharmacist = over.length > 0 && asAssistant;
  const pharmacists = useQuery({
    queryKey: [ LOCATION_PHARMACISTS_KEY, location.id ], queryFn: () => listLocationPharmacists(location.id), enabled: askPharmacist, ...STATIC_QUERY
  });

  const draft: WithdrawalDraft = {
    lines: effectiveLines, balances, enrollment, locationId: location.id, overReason: reason, asAssistant, pharmacistId, code, collector
  };

  // Chamada direta, sem useMutation (molde do SensitiveAction): o corpo (código do farmacêutico, documento de quem retira, justificativa)
  // não fica no cache de mutações depois da resposta. Só vive na pilha desta chamada.
  const [ pending, setPending ] = useState(false);
  async function send(body: SupplyDispensationInput) {
    inFlight.current = true;
    setPending(true);
    onPending?.(true);
    let saved: Dispensation | null = null;
    let error: unknown = null;
    try { saved = await recordSupplyDispensation(body); } catch (err) { error = err; }
    inFlight.current = false;
    setPending(false);
    onPending?.(false);
    if (saved) {
      void queryClient.invalidateQueries({ queryKey: [ PH_POSITIONS_KEY ] });
      onDone(saved);
    } else fail(error);
  }

  function fail(err: unknown) {
    const found = suppliesRefusals(err, { override: true });
    const stale = found.find((r) => STALE_CODES.has(r.code));
    if (stale) { onStale(stale.text); return; }
    const out: Refused = { fields: {}, general: [] };
    const put = (slot: string, text: string) => { out.fields[slot] = [ ...(out.fields[slot] ?? []), text ]; };
    found.forEach((r, n) => {
      const index = problemItemIndex(r.path);
      const lineKey = index !== null ? sent.current[index] : undefined;
      if (lineKey) {
        const field = r.path.replace(/^items\[\d+\]\.?/, "");
        put(`${lineKey}:${field === "quantity" ? "quantity" : field === "lot_id" ? "lot" : "item"}`, r.text);
      } else if ((r.path === "override.code" || r.code === "too_many_requests") && askPharmacist) put("code", r.text);
      else if (r.path === "override.pharmacist_user_id" && askPharmacist) put("pharmacist", r.text);
      else if (r.path === "override.reason" && over.length > 0) put("reason", r.text);
      else if ((r.path === "collector.name" || r.path === "collector.document") && collector.on) put(r.path, r.text);
      else out.general.push({ key: `${n}-${r.path}-${r.code}`, text: r.text });
    });
    setRefused(out);
    if (found.some((r) => r.code === "quota_exceeded")) void queryClient.invalidateQueries({ queryKey: [ SUPPLY_ENROLLMENTS_KEY ] });
    if (found.some((r) => LOT_REREAD_CODES.has(r.code))) void queryClient.invalidateQueries({ queryKey: [ PH_POSITIONS_KEY, location.id ] });
  }

  const touch = () => { setProblems([]); setRefused(NONE); };
  const patchLine = (key: string, patch: Partial<WithdrawalLine>) => {
    touch();
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };
  const pick = (key: string, item: StockItem) => patchLine(key, { item, lotId: "" });
  const unpick = (key: string) => patchLine(key, { item: null, lotId: "", quantity: "" });
  const removeLine = (key: string) => { touch(); setLines((cur) => cur.filter((l) => l.key !== key)); };
  const addLine = () => { touch(); setLines((cur) => (cur.length >= MAX_WITHDRAWAL_ITEMS ? cur : [ ...cur, newLine() ])); };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const found = withdrawalProblems(draft);
    if (found.length > 0) { setRefused(NONE); setProblems(found.map((f, n) => ({ key: `${n}-${f.path}`, text: f.text }))); return; }
    const body = withdrawalBody(draft);
    sent.current = effectiveLines.filter((l) => l.quantity.trim() !== "" && l.item?.supply_catalog_item_id).map((l) => l.key);
    // Congela o lote enviado (a releitura não troca de lote por baixo da pessoa) e limpa o código: ele vale uma vez.
    setLines(effectiveLines);
    setCode("");
    touch();
    void send(body);
  }

  // A frase presa ao campo: o id vai no `aria-describedby` dele.
  const slotId = (slot: string) => `${ids}-${slot.replace(/[^a-z0-9]/gi, "-")}`;
  const described = (slot: string) => (refused.fields[slot] ? slotId(slot) : undefined);
  const slotText = (slot: string): ReactNode => refused.fields[slot]
    ? <small id={slotId(slot)} role="alert" style={alert}>{refused.fields[slot].join(" ")}</small> : null;

  const busy = pending;
  return (
    <form aria-label="Registrar entrega de insumos" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 720 }} onSubmit={submit} noValidate>
      <h3 style={title}>{`Entregar em ${location.name}`}</h3>
      {lines.map((l, index) => {
        const position = positionOf(index);
        const read = reads[index];
        const lots = availableLots(position, today);
        const suggested = suggestedLotId(position, today);
        const name = l.item?.name ?? "";
        const unit = l.item?.dispensing_unit ?? "";
        return (
          <div key={l.key} role="group" aria-label={`Material ${index + 1}`} style={box}>
            {!l.item ? (
              <ItemSearch label="Buscar material" kind="supply" delayMs={delayMs} disabled={busy} onPick={(item) => pick(l.key, item)} />
            ) : (
              <>
                <div style={row}>
                  <span>{`Material: ${name} · ${unit}`}</span>
                  <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => unpick(l.key)}>Trocar material</button>
                </div>
                {read.isPending && read.fetchStatus !== "idle" && <small className="mono" style={muted}>carregando lotes…</small>}
                {read.isError && <p role="alert" style={alert}>{pharmacyError(read.error)}</p>}
                <div style={row}>
                  <label style={{ ...fieldLabel, flex: "2 1 32ch" }}>
                    {`Lote — ${name}`}
                    <select value={lotOf(index)} style={inputStyle} aria-describedby={described(`${l.key}:lot`)}
                      onChange={(e) => patchLine(l.key, { lotId: e.target.value })}>
                      <option value="">{position && lots.length === 0 ? "nenhum lote com saldo neste local" : "Escolha o lote"}</option>
                      {lots.map((b) => <option key={b.lot.id} value={b.lot.id}>{lotOptionLabel(b, b.lot.id === suggested)}</option>)}
                    </select>
                  </label>
                  <label style={{ ...fieldLabel, flex: "1 1 18ch" }}>
                    {`Quantidade — ${name} (${unit})`}
                    <input value={l.quantity} inputMode="numeric" style={inputStyle} autoComplete="off" aria-describedby={described(`${l.key}:quantity`)}
                      onChange={(e) => patchLine(l.key, { quantity: e.target.value })} />
                  </label>
                </div>
                {slotText(`${l.key}:lot`)}
                {slotText(`${l.key}:quantity`)}
              </>
            )}
            {slotText(`${l.key}:item`)}
            {lines.length > 1 && (
              <div style={row}><button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => removeLine(l.key)}>Remover</button></div>
            )}
          </div>
        );
      })}
      <div style={row}>
        <button type="button" style={secondaryButtonStyle} disabled={busy || lines.length >= MAX_WITHDRAWAL_ITEMS} onClick={addLine}>Acrescentar material</button>
      </div>

      {over.length > 0 && (
        <fieldset style={fieldset}>
          <legend style={legend}>Acima da cota</legend>
          <label style={fieldLabel}>
            Justificativa
            <textarea value={reason} rows={2} style={inputStyle} aria-describedby={described("reason")}
              onChange={(e) => { touch(); setReason(e.target.value); }} />
          </label>
          {slotText("reason")}
          {askPharmacist && (
            <>
              <label style={fieldLabel}>
                Farmacêutico que libera
                <select value={pharmacistId} style={inputStyle} aria-describedby={described("pharmacist")}
                  onChange={(e) => { touch(); setPharmacistId(e.target.value); }}>
                  <option value="">Escolha o farmacêutico</option>
                  {(pharmacists.data ?? []).map((p) => <option key={p.user_id} value={p.user_id}>{p.name ?? "—"}</option>)}
                </select>
              </label>
              {pharmacists.isError && <p role="alert" style={alert}>{pharmacyError(pharmacists.error)}</p>}
              {slotText("pharmacist")}
              <label style={fieldLabel}>
                Código do autenticador do farmacêutico
                <input value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} style={inputStyle} aria-describedby={described("code")}
                  onChange={(e) => { touch(); setCode(e.target.value.replace(/\D/g, "")); }} />
              </label>
              {slotText("code")}
            </>
          )}
        </fieldset>
      )}

      <div style={box}>
        <label style={checkLabel}>
          <input type="checkbox" checked={collector.on} onChange={(e) => { touch(); setCollector((c) => ({ ...c, on: e.target.checked })); }} />
          Retirada por outra pessoa
        </label>
        {collector.on && (
          <div style={row}>
            <label style={{ ...fieldLabel, flex: "2 1 28ch" }}>
              Nome de quem retira
              <input value={collector.name} style={inputStyle} autoComplete="off" aria-describedby={described("collector.name")}
                onChange={(e) => { touch(); setCollector((c) => ({ ...c, name: e.target.value })); }} />
            </label>
            <label style={{ ...fieldLabel, flex: "1 1 18ch" }}>
              Documento de quem retira
              <input value={collector.document} style={inputStyle} autoComplete="off" aria-describedby={described("collector.document")}
                onChange={(e) => { touch(); setCollector((c) => ({ ...c, document: e.target.value })); }} />
            </label>
          </div>
        )}
        {slotText("collector.name")}
        {slotText("collector.document")}
      </div>

      {(problems.length > 0 || refused.general.length > 0) && (
        <div role="alert" style={alert}>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {[ ...problems, ...refused.general ].map((r) => <li key={r.key}>{r.text}</li>)}
          </ul>
        </div>
      )}

      <div style={row}>
        <button type="submit" style={busy ? disabledButtonStyle : buttonStyle} disabled={busy}>Registrar entrega</button>
        <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
