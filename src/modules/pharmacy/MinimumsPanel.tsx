// Estoque mínimo do local (módulo 27a; F-27.7; contrato §6): só o `stock_keeper` DO LOCAL (quem chama decide pelo `locationRoles`;
// o api recusa de novo). A lista é inteira: o PUT substitui o que há. Mínimo na unidade de dispensação ("Mínimo (cápsula)"); zero vale.
// Linha com problema não deixa salvar e a frase diz o item. Sem trilha, sem polling, sem storage.
// Módulo 27 insumos (B6, Q19): a linha é identificada por `itemKey` (o material leva `sup:`). Com `canUseSupplies` o PUT manda a lista inteira,
// de medicamento e de insumo; sem o interruptor as linhas de insumo do GET aparecem só para leitura e ficam fora do PUT (o api as preserva).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getMinimums, putMinimums, type MinimumInput, type PharmacyLocation, type StockItem, type StockMinimum } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { canUseSupplies } from "../../lib/supplies";
import { PH_MINIMUMS_KEY, PH_POSITIONS_KEY, STATIC_QUERY, errorPath, itemKey, fmtQuantity, pharmacyError, quantityProblem, toApiQuantity } from "../../lib/pharmacy";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, box, fieldLabel, list, muted, okText, row, title } from "../exams/styles";
import { ItemSearch } from "./ItemSearch";

interface MinRow { item: StockItem; value: string }

// `item` é obrigatório no api: a linha nunca é descartada em silêncio (o PUT substitui a lista inteira).
const toRows = (list: StockMinimum[]): MinRow[] => list.map((m) => ({ item: m.item, value: fmtQuantity(m.minimum) }));

export function MinimumsPanel({ location }: { location: PharmacyLocation }) {
  const minimums = useQuery({
    queryKey: [ PH_MINIMUMS_KEY, location.id ], queryFn: () => getMinimums(location.id), ...STATIC_QUERY
  });
  return (
    <section aria-label={`Estoque mínimo de ${location.name}`} style={box}>
      <h3 style={title}>{`Estoque mínimo — ${location.name}`}</h3>
      {minimums.isPending && <p className="mono" style={muted}>carregando…</p>}
      {minimums.isError && !minimums.data && <p role="alert" style={alert}>{pharmacyError(minimums.error)}</p>}
      {minimums.data && <MinimumsForm location={location} initial={toRows(minimums.data)} />}
    </section>
  );
}

function MinimumsForm({ location, initial }: { location: PharmacyLocation; initial: MinRow[] }) {
  const queryClient = useQueryClient();
  const [ rows, setRows ] = useState<MinRow[]>(initial);
  const [ problems, setProblems ] = useState<string[]>([]);
  const [ error, setError ] = useState<string | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ hint, setHint ] = useState<string | null>(null);
  const [ saving, setSaving ] = useState(false);

  const { user } = useAuth();
  const supplies = canUseSupplies(user);
  const isSupply = (r: MinRow) => !!r.item.supply_catalog_item_id;
  // Desligado, a linha de insumo é só leitura: fora da edição, da remoção e do PUT.
  const sendable = rows.filter((r) => supplies || !isSupply(r));

  const touch = () => { setNotice(null); setProblems([]); setError(null); };
  const edit = (key: string, value: string) => { touch(); setRows((rs) => rs.map((r) => (itemKey(r.item) === key ? { ...r, value } : r))); };
  const remove = (key: string) => { touch(); setHint(null); setRows((rs) => rs.filter((r) => itemKey(r.item) !== key)); };
  function add(item: StockItem) {
    touch();
    if (rows.some((r) => itemKey(r.item) === itemKey(item))) { setHint(`${item.name} já está na lista`); return; }
    setHint(null);
    setRows((rs) => [ ...rs, { item, value: "" } ]);
  }

  async function save() {
    if (saving) return;
    setNotice(null); setError(null);
    const found = sendable.flatMap((r) => {
      const p = quantityProblem(r.value, "o mínimo", { allowZero: true });
      return p ? [ `${r.item.name}: ${p}` ] : [];
    });
    setProblems(found);
    if (found.length > 0) return;
    // local de vacina nunca chega aqui
    const sent: MinimumInput[] = sendable.map((r) => ({
      ...(r.item.supply_catalog_item_id ? { supply_catalog_item_id: r.item.supply_catalog_item_id } : { catalog_item_id: r.item.catalog_item_id ?? "" }),
      minimum: toApiQuantity(r.value)
    }) as MinimumInput);
    setSaving(true);
    try {
      const saved = await putMinimums(location.id, sent);
      queryClient.setQueryData([ PH_MINIMUMS_KEY, location.id ], saved);
      void queryClient.invalidateQueries({ queryKey: [ PH_POSITIONS_KEY ] });
      setRows(toRows(saved));
      setNotice("Mínimos salvos.");
    } catch (err) {
      // `minimums[i]` é o índice do corpo enviado (a ordem da tela).
      const m = /^minimums\[(\d+)\]/.exec(errorPath(err) ?? "");
      const name = m ? sendable[Number(m[1])]?.item.name : undefined;
      setError(name ? `${name}: ${pharmacyError(err)}` : pharmacyError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {rows.length === 0 ? <p style={muted}>nenhum mínimo definido neste local</p> : (
        <ul style={{ ...list, listStyle: "none", paddingLeft: 0, gap: 8 }}>
          {rows.map((r) => (
            // local de vacina nunca chega aqui
            <li key={itemKey(r.item)} style={row}>
              <span style={{ flex: "1 1 14ch" }}>{r.item.name}</span>
              {!supplies && isSupply(r) ? <small className="mono" style={muted}>{`${fmtQuantity(r.value)} ${r.item.dispensing_unit} · só leitura`}</small> : <>
              <label style={{ ...fieldLabel, flex: "0 1 16ch" }}>
                {`Mínimo (${r.item.dispensing_unit})`}
                <input value={r.value} inputMode="decimal" aria-label={`Mínimo de ${r.item.name} (${r.item.dispensing_unit})`} style={inputStyle}
                  onChange={(e) => edit(itemKey(r.item), e.target.value)} />
              </label>
              <button type="button" style={secondaryButtonStyle} aria-label={`Remover ${r.item.name}`} onClick={() => remove(itemKey(r.item))}>Remover</button>
              </>}
            </li>
          ))}
        </ul>
      )}
      <ItemSearch label="Acrescentar medicamento" onPick={add} />
      {supplies && <ItemSearch label="Acrescentar material" kind="supply" onPick={add} />}
      {hint && <small style={muted}>{hint}</small>}
      {problems.length > 0 && (
        <div role="alert" style={alert}>
          {problems.length === 1 ? problems[0] : <ul style={list}>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
      {error && <p role="alert" style={alert}>{error}</p>}
      {notice && <p role="status" style={okText}>{notice}</p>}
      <div style={row}>
        <button type="button" style={buttonStyle} disabled={saving} onClick={() => void save()}>Salvar mínimos</button>
      </div>
    </div>
  );
}
