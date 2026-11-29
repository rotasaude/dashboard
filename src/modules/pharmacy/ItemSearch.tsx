// Busca de medicamento no catálogo da farmácia (módulo 27a; molde do MedicationSearch do 19c, pelo api da farmácia, D3).
// O termo vai no corpo de um POST, de 3 a 60 caracteres, e o cache sai da memória quando a tela fecha (gcTime: 0).
// Cada resultado é um botão "<nome> · <unidade de dispensação>" (nunca a concentração `unit`); controlado leva a marca ao lado.
// Escolher entrega o item a quem chama e limpa o campo.
// Módulo 35a (D-8; items_controller.rb): com `domain: "vector_control"` (entrada num local vector_control) a busca vai com o domínio e traz os
// produtos ATIVOS de campo (sem CATMAT, com `vector_product_id`), com o interruptor `vector_control` no lugar do `pharmacy`. Sem `kind`, como antes.
// Módulo 27 insumos (Q9): com `kind: "supply"` a busca é a dos materiais do catálogo de insumos; o botão é "<nome> · <unidade de fornecimento>" e o
// grupo do material vem ao lado.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { searchPharmacyItems, type StockItem } from "../../lib/api";
import { PH_ITEMS_KEY, itemKey, pharmacyError } from "../../lib/pharmacy";
import { groupLabel } from "../../lib/supplies";
import { useDebouncedValue } from "../../lib/useDebouncedValue";
import { Tag } from "../../components/Tag";
import { inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, fieldLabel, muted, row } from "../exams/styles";

export const ITEM_SEARCH_MIN = 3;
export const ITEM_SEARCH_MAX = 60;
const EMPTY = { medication: "nenhum medicamento encontrado", vector_control: "nenhum produto de campo ativo encontrado", supply: "nenhum material encontrado" };

export function ItemSearch({ label, onPick, delayMs = 300, disabled = false, kind }: {
  label: string; onPick(item: StockItem): void; delayMs?: number; disabled?: boolean; kind?: "vector_control" | "supply";
}) {
  const [ text, setText ] = useState("");
  const typed = text.trim();
  const term = useDebouncedValue(typed, delayMs);
  const valid = (t: string) => t.length >= ITEM_SEARCH_MIN && t.length <= ITEM_SEARCH_MAX;
  const query = useQuery({
    queryKey: kind ? [ PH_ITEMS_KEY, kind, term ] : [ PH_ITEMS_KEY, term ],
    queryFn: () => (kind ? searchPharmacyItems(term, kind) : searchPharmacyItems(term)), enabled: valid(term), gcTime: 0
  });
  // Depois de escolher o campo limpa na hora; o termo atrasado não mantém a lista velha na tela.
  const show = valid(term) && valid(typed);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label style={fieldLabel}>
        {label}
        <input value={text} disabled={disabled} style={inputStyle} onChange={(e) => setText(e.target.value)} />
      </label>
      {typed.length > 0 && typed.length < ITEM_SEARCH_MIN && <small style={muted}>digite pelo menos {ITEM_SEARCH_MIN} caracteres</small>}
      {typed.length > ITEM_SEARCH_MAX && <small style={muted}>a busca tem no máximo {ITEM_SEARCH_MAX} caracteres</small>}
      {show && query.isPending && <small className="mono" style={muted}>buscando…</small>}
      {show && query.isError && <p role="alert" style={alert}>{pharmacyError(query.error)}</p>}
      {show && query.isSuccess && query.data.length === 0 && <small style={muted}>{EMPTY[kind ?? "medication"]}</small>}
      {show && query.isSuccess && query.data.length > 0 && (
        <div role="group" aria-label={`resultados: ${label}`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {query.data.map((item) => (
            <div key={itemKey(item)} style={row}>
              <button type="button" disabled={disabled} style={{ ...secondaryButtonStyle, flex: 1, textAlign: "left" }}
                onClick={() => { onPick(item); setText(""); }}>
                {`${item.name} · ${item.dispensing_unit}`}
              </button>
              {kind === "supply" && item.group && <Tag tone="info">{groupLabel(item.group)}</Tag>}
              {item.controlled && <Tag tone="warn">{`controlado · lista ${item.controlled_list ?? "—"}`}</Tag>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
