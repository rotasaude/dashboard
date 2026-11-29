import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createUnit, errorCode, listAllUnits, listNeighborhoods, listProfessionals, setUnitActive, updateUnit, type HealthUnitRow, type ScreeningScope, type UnitCapsInput
} from "../../lib/api";
import {
  CAPS_UNIT_KIND, CEO_UNIT_KIND, ENVIRONMENTAL_SURVEILLANCE_UNIT_KIND, HEALTH_MANAGEMENT_UNIT_KIND, UNIT_KINDS, attendanceError
} from "../../lib/attendance";
import { modalityLabel, psyError } from "../../lib/psychosocial";
import { urgencyError } from "../../lib/urgency";
import { suppliesError } from "../../lib/suppliesErrors";
import { NEIGHBORHOODS_KEY } from "../../lib/territory";
import { EMPTY_ADDRESS_FIELDS, addressFieldsFrom, addressPayload, formatAddress } from "../../lib/unitAddress";
import { Panel } from "../../components/Panel";
import { DataTable } from "../../components/DataTable";
import { Tag } from "../../components/Tag";
import { buttonStyle, secondaryButtonStyle } from "../../components/formStyles";
import { UnitForm, type OstomyOption, type UnitFormValue } from "./UnitForm";
import { DrainUnitPanel } from "./DrainUnitPanel";

// Units (Task 6) — cadastro de unidades de saúde, só para municipal_admin.
// Lista + criar/editar (UnitForm, com/sem id) + desativar/reativar. Desde o
// módulo 11 a unidade tem endereço (CEP pelo ViaCEP) e o bairro onde fica.
// Criar ou reativar muda quem entra em "unidades ativas" (UnitPicker,
// destino de encaminhamento em UnitQueue): invalida a query `activeUnits`
// para essas telas recarregarem (card dashboard#4, item 1 — Task 7).
const KIND_LABEL: Record<string, string> = Object.fromEntries([ ...UNIT_KINDS, CEO_UNIT_KIND, HEALTH_MANAGEMENT_UNIT_KIND, CAPS_UNIT_KIND, ENVIRONMENTAL_SURVEILLANCE_UNIT_KIND ].map((k) => [ k.value, k.label ]));
// Módulo 31 (P34, P53): recusas do cadastro que são do CAPS ou do telefone; a frase vem da lib do módulo (genérica, sem nome de CAPS).
const CAPS_UNIT_ERRORS = [ "unit_has_caps_records", "caps_has_beds", "unit_has_attendances", "invalid_phone", "caps_modality_mismatch", "invalid_service_classification" ];
// Módulo 32b: desativar a UPA, ou trocar o tipo dela, com leito de observação ativo (409 upa_has_beds).
const URGENCY_UNIT_ERRORS = [ "upa_has_beds" ];
// Módulo 27 insumos (Task 13): recusas do ponto de estomia; `invalid_ostomy_service` fica na frase genérica (a tela manda sempre um booleano).
const OSTOMY_UNIT_ERRORS = [ "ostomy_service_not_allowed_in_ubs", "ostomy_service_requires_cnes", "ostomy_responsible_not_linked" ];
const unitError = (err: unknown): string => {
  const code = errorCode(err) ?? "";
  if (OSTOMY_UNIT_ERRORS.includes(code)) return suppliesError(err);
  if (URGENCY_UNIT_ERRORS.includes(code)) return urgencyError(err);
  return CAPS_UNIT_ERRORS.includes(code) ? psyError(err) : attendanceError(err);
};

// O que o módulo 31 acrescenta ao corpo da unidade: telefone só quando mudou (vazio apaga: null); no CAPS, modalidade e classificação
// (vazia = null) vão sempre; a unidade que deixou de ser CAPS apaga as duas. Sem nada a mandar, o corpo é o de sempre.
function capsPayload(value: UnitFormValue, initial: UnitFormValue, isNew: boolean): UnitCapsInput | undefined {
  const out: UnitCapsInput = {};
  // Módulo 27 insumos: só com `ostomyOn` (o valor existe). UBS nunca é ponto de estomia: trocar para UBS manda false (o api limpa o
  // responsável). O responsável só na edição e só quando muda (A18); desligada a marca, o api o limpa sozinho.
  if (value.ostomyService !== undefined) {
    const on = value.kind !== "ubs" && value.ostomyService;
    if (on !== (initial.ostomyService ?? false)) out.ostomy_service = on;
    const responsible = value.ostomyResponsibleId ?? "";
    if (on && !isNew && responsible !== (initial.ostomyResponsibleId ?? "")) out.ostomy_responsible_professional_id = responsible === "" ? null : responsible;
  }
  const phone = value.phone ?? "";
  if (phone !== (initial.phone ?? "")) out.phone = phone === "" ? null : phone;
  if (value.kind === "caps") {
    out.caps_modality = value.capsModality ?? null;
    out.service_classification = (value.serviceClassification ?? "") === "" ? null : (value.serviceClassification as string);
  } else if (initial.kind === "caps") {
    out.caps_modality = null;
    out.service_classification = null;
  }
  // Módulo 32a: prefixo e tempos na TV só quando mudaram (o UnitForm já os tirou sem o interruptor, no CAPS e, os tempos, fora da UPA).
  // Prefixo vazio na unidade nova = o padrão do api; nunca `null` (invalid_ticket_prefix).
  const prefix = value.ticketPrefix ?? "";
  if (value.ticketPrefix !== undefined && prefix !== "" && prefix !== (initial.ticketPrefix ?? "")) out.ticket_prefix = prefix;
  if (value.showWaitTimes !== undefined && value.showWaitTimes !== (initial.showWaitTimes ?? true)) out.show_wait_times = value.showWaitTimes;
  return Object.keys(out).length > 0 ? out : undefined;
}
// Módulo 18 (contratos §5): quem passa pela escuta inicial nesta unidade.
const SCOPE_SHORT: Record<ScreeningScope, string> = { walk_in: "sem horário", all: "todos" };

interface Editing { id: string | null; initial: UnitFormValue }

// Módulo 21b: `labOn` = `municipal_lab` ligado (vem do Atendimento, que já lê a sessão).
// Módulo 25: `surveillanceOn` = `surveillance` ligado; só então a unidade mostra e edita a marca notificadora.
// Módulo 30: `tfdOn` = canUseTransport; só então o cadastro oferece a unidade de gestão.
// Módulo 28: `dentalOn` = canUseDental; só então o cadastro oferece a unidade CEO.
// Módulo 31: `capsOn` = canUsePsychosocial; só então o cadastro oferece o tipo CAPS (sem step-up novo, P26).
// Módulo 32a: `waitingRoomOn` = canUseWaitingRoom; só então o cadastro mostra o prefixo da senha e, na UPA, os tempos na TV.
// Módulo 35a: `vectorOn` = canUseVectorControl; só então o cadastro oferece a unidade de vigilância ambiental. Trocar o tipo dela com local
// vector_control ativo → 409 unit_has_vector_control_location (a frase do attendanceError), sem reenvio.
// Módulo 27 insumos: `ostomyOn` = canMarkOstomyService; só então a unidade (fora da UBS, com CNES) mostra a marca do ponto de estomia e o responsável.
export function Units({ labOn = false, surveillanceOn = false, dentalOn = false, tfdOn = false, capsOn = false, waitingRoomOn = false, vectorOn = false, ostomyOn = false }: {
  labOn?: boolean; surveillanceOn?: boolean; dentalOn?: boolean; tfdOn?: boolean; capsOn?: boolean; waitingRoomOn?: boolean; vectorOn?: boolean; ostomyOn?: boolean;
} = {}) {
  const queryClient = useQueryClient();
  const neighborhoods = useQuery({ queryKey: NEIGHBORHOODS_KEY, queryFn: listNeighborhoods });
  const [ rows, setRows ] = useState<HealthUnitRow[] | null>(null);
  const [ busy, setBusy ] = useState(false);
  const [ error, setError ] = useState<string | null>(null);
  const [ editing, setEditing ] = useState<Editing | null>(null);
  const [ draining, setDraining ] = useState<HealthUnitRow | null>(null);
  const [ notice, setNotice ] = useState<string | null>(null);
  // Os profissionais só são lidos na edição de uma unidade, com a marca disponível.
  const professionals = useQuery({ queryKey: [ "unitProfessionals" ], queryFn: listProfessionals, enabled: ostomyOn && editing !== null && editing.id !== null });

  async function load() {
    try {
      setRows(await listAllUnits());
    } catch (err) {
      setError(unitError(err));
    }
  }

  useEffect(() => { void load(); }, []);

  async function toggleActive(row: HealthUnitRow) {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await setUnitActive(row.id, !row.active);
      if (!row.active) void queryClient.invalidateQueries({ queryKey: [ "activeUnits" ] });
      await load();
    } catch (err) {
      setError(unitError(err));
    } finally {
      setBusy(false);
    }
  }

  async function save(value: UnitFormValue) {
    if (busy || !editing) return;
    setBusy(true); setError(null);
    try {
      const address = addressPayload(value);
      // T47: o CNES só segue quando mudou (vazio apaga: null) — o api só mexe nele quando a chave vem.
      const cnes = (value.cnes ?? "") === "" ? null : (value.cnes as string);
      const cnesChanged = cnes !== ((editing.initial.cnes ?? "") === "" ? null : editing.initial.cnes);
      const caps = capsPayload(value, editing.initial, editing.id === null);
      if (editing.id) {
        // O 7º argumento só segue quando a marca existe (interruptor ligado): desligado, o corpo é o de sempre.
        if (caps) {
          await updateUnit(editing.id, value.name, value.kind, address, value.screeningScope, value.collectsSamples, value.notifying, cnesChanged ? cnes : undefined, caps);
        } else if (cnesChanged) {
          await updateUnit(editing.id, value.name, value.kind, address, value.screeningScope, value.collectsSamples, value.notifying, cnes);
        } else if (value.notifying !== undefined) {
          await updateUnit(editing.id, value.name, value.kind, address, value.screeningScope, value.collectsSamples, value.notifying);
        } else {
          await updateUnit(editing.id, value.name, value.kind, address, value.screeningScope, value.collectsSamples);
        }
      } else if (caps) {
        await createUnit(value.name, value.kind, address, cnesChanged ? cnes : undefined, caps);
        void queryClient.invalidateQueries({ queryKey: [ "activeUnits" ] });
      } else if (cnesChanged) {
        await createUnit(value.name, value.kind, address, cnes);
        void queryClient.invalidateQueries({ queryKey: [ "activeUnits" ] });
      } else {
        await createUnit(value.name, value.kind, address);
        void queryClient.invalidateQueries({ queryKey: [ "activeUnits" ] });
      }
      setEditing(null);
      await load();
    } catch (err) {
      setError(unitError(err));
    } finally {
      setBusy(false);
    }
  }

  // "<nome> · CBO <cbo_code>" de quem tem vínculo ativo nesta unidade; o responsável atual aparece mesmo sem vínculo (só o nome), para a edição não o apagar.
  const ostomyOptions: OstomyOption[] = (() => {
    if (!ostomyOn || !editing?.id) return [];
    const list = (professionals.data ?? []).flatMap((p) => {
      const l = p.links.find((x) => x.health_unit_id === editing.id && x.ended_at === null);
      return l ? [ { id: p.id, label: `${p.professional_name} · CBO ${l.cbo_code}` } ] : [];
    });
    const current = rows?.find((r) => r.id === editing.id)?.ostomy_responsible;
    return current && !list.some((o) => o.id === current.id) ? [ ...list, { id: current.id, label: current.name } ] : list;
  })();

  const nameOf = new Map((neighborhoods.data ?? []).map((n) => [ n.id, n.name ]));

  return (
    <Panel
      title="Unidades"
      right={!editing && (
        <button type="button" style={buttonStyle}
          onClick={() => setEditing({ id: null, initial: { name: "", kind: "ubs", ...EMPTY_ADDRESS_FIELDS, ...(waitingRoomOn ? { ticketPrefix: "", showWaitTimes: true } : {}), ...(ostomyOn ? { ostomyService: false, ostomyResponsibleId: "" } : {}) } })}>
          Nova unidade
        </button>
      )}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <p role="alert" style={{ margin: 0, fontSize: 12.5, color: "var(--down)" }}>{error}</p>}
        {notice && <p role="status" style={{ margin: 0, fontSize: 12.5, fontWeight: 600 }}>{notice}</p>}

        {draining && rows && (
          <DrainUnitPanel
            key={draining.id}
            unit={draining}
            units={rows}
            onCancel={() => setDraining(null)}
            onDone={(result, target) => {
              setDraining(null);
              setNotice(`${draining.name} esvaziada: ${result.requests_count} ${result.requests_count === 1 ? "pedido" : "pedidos"} e ` +
                `${result.appointments_count} ${result.appointments_count === 1 ? "horário foi" : "horários foram"} para ${target.name}. ` +
                "Se nada novo chegar a ela, já pode ser desativada.");
              void queryClient.invalidateQueries({ queryKey: [ "unitRequests" ] });
              void queryClient.invalidateQueries({ queryKey: [ "unitAgenda" ] });
              void load();
            }}
          />
        )}

        {editing && (
          <UnitForm
            key={editing.id ?? "new"}
            initial={editing.initial}
            neighborhoods={neighborhoods.data ?? []}
            busy={busy}
            dentalOn={dentalOn}
            tfdOn={tfdOn}
            capsOn={capsOn}
            waitingRoomOn={waitingRoomOn}
            vectorOn={vectorOn}
            ostomyOn={ostomyOn}
            ostomyOptions={ostomyOptions}
            newUnit={editing.id === null}
            onSave={(value) => void save(value)}
            onCancel={() => setEditing(null)}
          />
        )}

        {rows && (
          <DataTable<HealthUnitRow>
            cols={[
              { label: "Nome", w: "2fr", render: (r) => r.name },
              { label: "Tipo", w: "1fr", render: (r) =>
                (r.kind === "caps" && r.caps_modality ? modalityLabel(r.caps_modality) : KIND_LABEL[r.kind] ?? r.kind) },
              { label: "CNES", w: "0.9fr", render: (r) => r.cnes ?? "—" },
              { label: "Endereço", w: "3fr", render: (r) =>
                formatAddress(r, r.neighborhood_id ? nameOf.get(r.neighborhood_id) : null) },
              { label: "Acolhimento", w: "1.2fr", render: (r) => SCOPE_SHORT[r.screening_scope ?? "walk_in"] },
              ...(labOn ? [ { label: "Coleta", w: "0.8fr", render: (r: HealthUnitRow) => (r.collects_samples ? "coleta" : "—") } ] : []),
              ...(surveillanceOn ? [ { label: "Notificadora", w: "0.9fr", render: (r: HealthUnitRow) => (r.notifying === true ? "notificadora" : "—") } ] : []),
              { label: "Situação", w: "1fr", render: (r) => <Tag tone={r.active ? "ok" : undefined}>{r.active ? "ativa" : "inativa"}</Tag> },
              {
                label: "", w: "auto", align: "right", render: (r) => (
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button type="button" style={secondaryButtonStyle}
                      onClick={() => setEditing({ id: r.id, initial: {
                        name: r.name, kind: r.kind, cnes: r.cnes ?? "", ...addressFieldsFrom(r), screeningScope: r.screening_scope ?? "walk_in",
                        phone: r.phone ?? "", ...(r.kind === "caps" ? { capsModality: r.caps_modality ?? "", serviceClassification: r.service_classification ?? "" } : {}),
                        ...(labOn ? { collectsSamples: r.collects_samples === true } : {}),
                        ...(surveillanceOn ? { notifying: r.notifying === true } : {}),
                        ...(waitingRoomOn ? { ticketPrefix: r.ticket_prefix ?? "", showWaitTimes: r.show_wait_times !== false } : {}),
                        ...(ostomyOn ? { ostomyService: r.ostomy_service === true, ostomyResponsibleId: r.ostomy_responsible?.id ?? "" } : {})
                      } })}>
                      Editar
                    </button>
                    {r.active && ((r.live_requests_count ?? 0) + (r.live_appointments_count ?? 0)) > 0 && (
                      <button type="button" style={secondaryButtonStyle} disabled={busy}
                        onClick={() => { setNotice(null); setDraining(r); }}>
                        Esvaziar
                      </button>
                    )}
                    <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => void toggleActive(r)}>
                      {r.active ? "Desativar" : "Reativar"}
                    </button>
                  </div>
                )
              }
            ]}
            rows={rows}
            rowKey={(r) => r.id}
            empty="nenhuma unidade cadastrada"
          />
        )}
      </div>
    </Panel>
  );
}
