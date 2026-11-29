// src/modules/pharmacy/DeviceModelsPanel.tsx
// "Modelos de aparelho" (módulo 27 insumos, Task 11; contrato §5; Q12): os modelos de glicosímetro e leitor do comodato, ativos e inativos.
// Nome 3–120, tipo, fornecedor até 120 e a tira compatível, que o api exige do grupo `glucose_strip` (DeviceModels::Save#strip?): a busca do
// `ItemSearch kind="supply"` não filtra por grupo, então a tela só aceita na escolha o que é tira (A17). Criar e editar passam pelo step-up;
// a edição manda o `expected_version` e só as chaves que mudaram (o api só muda as enviadas). 409 `device_model_changed`: a frase, UMA releitura;
// o formulário é ressemeado com o relido (as edições caem) e a frase fica até a próxima edição; o PATCH leva sempre a versão da semeadura. A escrita chama o api direto (sem `useMutation`).
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createDeviceModel, errorCode, listAdminDeviceModels, updateDeviceModel } from "../../lib/api";
import type { DeviceKind, DeviceModel, DeviceModelInput } from "../../lib/api";
import { errorPath } from "../../lib/pharmacy";
import { DEVICE_MODELS_KEY, STATIC_QUERY, deviceKindLabel } from "../../lib/supplies";
import { suppliesError } from "../../lib/suppliesErrors";
import { Panel } from "../../components/Panel";
import { DataTable } from "../../components/DataTable";
import { Tag } from "../../components/Tag";
import { SensitiveAction } from "../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";
import { alert, box, checkLabel, fieldLabel, form, muted, row, stack } from "../exams/styles";
import { fieldBox, fieldsetStyle, hintStyle, statusStyle } from "../regulation/styles";
import { ItemSearch } from "./ItemSearch";

const KINDS: DeviceKind[] = [ "glucometer", "cgm_reader" ];
const STRIP_GROUP = "glucose_strip";
export const PICK_STRIP = "escolha uma tira de glicemia";
const NAME_TEXT = "o nome do modelo tem de 3 a 120 caracteres";
const SUPPLIER_TEXT = "o fornecedor tem até 120 caracteres";
const NOTHING_CHANGED = "nenhuma alteração para salvar";
const NAME_TAKEN = "já existe um modelo com este nome";

type Editor = DeviceModel | "new" | null;
type Strip = { id: string; name: string };

export function DeviceModelsPanel({ onGoToSecurity }: { onGoToSecurity?(): void }) {
  const queryClient = useQueryClient();
  const models = useQuery({ queryKey: [ DEVICE_MODELS_KEY, "admin" ], queryFn: listAdminDeviceModels, ...STATIC_QUERY });
  const [ editor, setEditor ] = useState<Editor>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  const [ stale, setStale ] = useState<string | null>(null);
  // O formulário aberto com edição trava a abertura de outro (nada se perde sem querer).
  const [ dirty, setDirty ] = useState(false);
  const open = (next: Editor) => { setNotice(null); setStale(null); setEditor(next); };
  const reread = () => { void queryClient.invalidateQueries({ queryKey: [ DEVICE_MODELS_KEY ] }); };
  // A base do formulário é o modelo como foi aberto (e a versão dele vai no PATCH). Base nova com o formulário intocado: ressemeia calado.
  const live = editor && editor !== "new" ? models.data?.find((m) => m.id === editor.id) : undefined;
  useEffect(() => {
    if (editor && editor !== "new" && live && live.version !== editor.version && !dirty) setEditor(live);
  }, [ live, dirty ]);  // eslint-disable-line react-hooks/exhaustive-deps
  // 409: uma releitura da lista; o formulário é refeito do modelo relido e as edições caem.
  async function conflict(id: string, phrase: string) {
    setStale(phrase);
    try {
      const list = await queryClient.fetchQuery({ queryKey: [ DEVICE_MODELS_KEY, "admin" ], queryFn: listAdminDeviceModels, staleTime: 0 });
      setEditor((cur) => (cur && cur !== "new" && cur.id === id ? list.find((m) => m.id === id) ?? null : cur));
    } catch { /* a releitura falhou: a frase fica e o formulário segue */ }
  }

  return (
    <div style={stack}>
      <Panel title="Modelos de aparelho" right={<button type="button" style={secondaryButtonStyle} disabled={dirty} onClick={() => open("new")}>Novo modelo</button>}>
        <div style={stack}>
          {notice && <p role="status" style={statusStyle}>{notice}</p>}
          {stale && <p role="alert" style={alert}>{stale}</p>}
          {models.isPending && <p className="mono" style={muted}>carregando…</p>}
          {models.isError && !models.data && <p role="alert" style={alert}>{suppliesError(models.error)}</p>}
          {models.data && (
            <DataTable<DeviceModel>
              cols={[
                { label: "Modelo", w: "1.6fr", card: "title", render: (m) => m.name },
                { label: "Tipo", w: "1.4fr", render: (m) => deviceKindLabel(m.kind) },
                { label: "Fornecedor", w: "1.2fr", render: (m) => m.supplier ?? "—" },
                { label: "Tira compatível", w: "1.6fr", render: (m) => m.compatible_item?.name ?? "—" },
                { label: "Situação", w: "90px", render: (m) => <Tag tone={m.active ? "ok" : "neutral"}>{m.active ? "ativo" : "inativo"}</Tag> },
                { label: "Ação", w: "90px", card: "actions" as const, render: (m) => <button type="button" style={secondaryButtonStyle} disabled={dirty && editor !== m} onClick={() => open(m)}>Editar</button> }
              ]}
              rows={models.data} rowKey={(m) => m.id} empty="nenhum modelo de aparelho cadastrado"
            />
          )}
        </div>
      </Panel>
      {editor && (
        <ModelForm key={editor === "new" ? "new" : `${editor.id}:${editor.version}`} model={editor === "new" ? null : editor}
          onConflict={(id, phrase) => conflict(id, phrase)} onEdit={() => setStale(null)} onDirty={setDirty}
          onSaved={() => { setEditor(null); setStale(null); setNotice("Modelo salvo."); reread(); }}
          onCancel={() => setEditor(null)} onGoToSecurity={onGoToSecurity} />
      )}
    </div>
  );
}

function ModelForm({ model, onConflict, onEdit, onDirty, onSaved, onCancel, onGoToSecurity }: {
  model: DeviceModel | null; onConflict(id: string, phrase: string): Promise<void>; onEdit(): void; onDirty(dirty: boolean): void; onSaved(): void; onCancel(): void;
  onGoToSecurity?(): void;
}) {
  const [ name, setName ] = useState(model?.name ?? "");
  const [ kind, setKind ] = useState<string>(model?.kind ?? "glucometer");
  const [ supplier, setSupplier ] = useState(model?.supplier ?? "");
  const [ strip, setStrip ] = useState<Strip | null>(
    model?.compatible_supply_catalog_item_id ? { id: model.compatible_supply_catalog_item_id, name: model.compatible_item?.name ?? model.compatible_supply_catalog_item_id } : null
  );
  const [ active, setActive ] = useState(model?.active ?? true);
  const [ error, setError ] = useState<string | null>(null);
  const [ stripError, setStripError ] = useState<string | null>(null);
  const [ confirming, setConfirming ] = useState(false);
  // Uma escrita por vez (duplo clique não manda um segundo pedido).
  const inFlight = useRef(false);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { setError(null); onEdit(); set(v); };

  const supplierValue = supplier.trim() === "" ? null : supplier.trim();
  const stripId = strip?.id ?? null;
  // A criação leva tudo; a edição, só o que mudou em relação ao modelo aberto.
  const created = (): DeviceModelInput => ({ name: name.trim(), kind: kind as DeviceKind, supplier: supplierValue, compatible_supply_catalog_item_id: stripId, active });
  function changes(current: DeviceModel): Partial<DeviceModelInput> {
    const out: Partial<DeviceModelInput> = {};
    if (name.trim() !== current.name) out.name = name.trim();
    if (kind !== current.kind) out.kind = kind as DeviceKind;
    if (supplierValue !== (current.supplier ?? null)) out.supplier = supplierValue;
    if (stripId !== (current.compatible_supply_catalog_item_id ?? null)) out.compatible_supply_catalog_item_id = stripId;
    if (active !== current.active) out.active = active;
    return out;
  }

  const dirty = model
    ? Object.keys(changes(model)).length > 0
    : name.trim() !== "" || supplierValue !== null || stripId !== null || kind !== "glucometer" || !active;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [ dirty ]);  // eslint-disable-line react-hooks/exhaustive-deps

  function pickStrip(item: { group?: string | null; supply_catalog_item_id?: string | null; name: string }) {
    if (item.group !== STRIP_GROUP || !item.supply_catalog_item_id) { setStripError(PICK_STRIP); return; }
    onEdit(); setStripError(null); setError(null); setStrip({ id: item.supply_catalog_item_id, name: item.name });
  }

  function review() {
    if (stripError) return;
    const length = name.trim().length;
    const problem = (length < 3 || length > 120 ? NAME_TEXT : null)
      ?? (supplier.trim().length > 120 ? SUPPLIER_TEXT : null)
      ?? (model && Object.keys(changes(model)).length === 0 ? NOTHING_CHANGED : null);
    if (problem) { setError(problem); return; }
    setConfirming(true);
  }

  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      if (model) await updateDeviceModel(model.id, changes(model), model.version);
      else await createDeviceModel(created());
    } catch (err) {
      if (errorCode(err) === "device_model_changed") { setConfirming(false); void onConflict(model?.id ?? "", suppliesError(err)); }
      throw err;
    } finally {
      inFlight.current = false;
    }
  }

  const label = name.trim();
  return (
    <section aria-label={model ? "Editar modelo" : "Novo modelo"} style={box}>
      <fieldset disabled={confirming} style={fieldsetStyle}>
        <div style={form}>
          <div style={fieldBox}>
            <label style={fieldLabel}>
              Nome
              <input value={name} style={inputStyle} onChange={(e) => touch(setName)(e.target.value)} />
            </label>
            <span style={hintStyle}>de 3 a 120 caracteres</span>
          </div>
          <label style={fieldLabel}>
            Tipo
            <select value={kind} style={inputStyle} onChange={(e) => touch(setKind)(e.target.value)}>
              {!KINDS.includes(kind as DeviceKind) && <option value={kind}>{deviceKindLabel(kind)}</option>}
              {KINDS.map((k) => <option key={k} value={k}>{deviceKindLabel(k)}</option>)}
            </select>
          </label>
          <div style={fieldBox}>
            <label style={fieldLabel}>
              Fornecedor
              <input value={supplier} style={inputStyle} onChange={(e) => touch(setSupplier)(e.target.value)} />
            </label>
            <span style={hintStyle}>até 120 caracteres</span>
          </div>
          <ItemSearch label="Tira compatível" kind="supply" disabled={confirming} onPick={pickStrip} />
          {stripError && <p role="alert" style={alert}>{stripError}</p>}
          {strip && (
            <div style={row}>
              <span style={hintStyle}>{`tira compatível: ${strip.name}`}</span>
              <button type="button" style={secondaryButtonStyle} onClick={() => { onEdit(); setStripError(null); setError(null); setStrip(null); }}>Limpar tira</button>
            </div>
          )}
          <label style={checkLabel}>
            <input type="checkbox" checked={active} onChange={(e) => touch(setActive)(e.target.checked)} />
            Ativo
          </label>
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
          title={model ? `Salvar o modelo ${label}` : `Criar o modelo ${label}`}
          description="O modelo de aparelho vale para os próximos empréstimos da cidade."
          requiresStepUp
          confirmLabel="Salvar modelo"
          run={save}
          onDone={onSaved}
          onCancel={() => setConfirming(false)}
          onGoToSecurity={onGoToSecurity}
          translateError={(err) => (errorCode(err) === "device_model_name_taken" && errorPath(err) === "name" ? NAME_TAKEN : suppliesError(err))}
        />
      )}
    </section>
  );
}
