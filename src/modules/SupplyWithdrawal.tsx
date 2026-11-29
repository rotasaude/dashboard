// SupplyWithdrawal — retirada de insumos pela inscrição (módulo 27, Task 7; contrato §4, D10, Q10, Q23, Q24, Q31, Q34). Por local,
// farmacêutico ou auxiliar: a pessoa (PersonStart com a fonte da farmácia), as inscrições dela com o saldo do período (leitura NOMINAL, com
// trilha: lê ao escolher o paciente e depois de uma ação, nunca sozinha) e, em "Entregar", o SupplyDispenseForm no lugar dos outros
// cartões. A entrega relê as inscrições uma vez e diz "Entrega registrada."; a inscrição que ficou inativa ou venceu enquanto se entregava
// fecha o formulário, relê e deixa a frase. "Histórico de retiradas" abre o PatientHistory. Na URL só o id do paciente; CPF, nome, quem
// retira e o código do farmacêutico nunca em URL, cache de leitura, log ou storage.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listSupplyEnrollments, type PharmacyLocation } from "../lib/api";
import { todayInCity } from "../lib/campaigns";
import { NOMINAL_QUERY, SUPPLY_ENROLLMENTS_KEY } from "../lib/supplies";
import { SUPPLIES_ERRORS, suppliesError } from "../lib/suppliesErrors";
import { NO_NAME } from "../lib/territoryRegistry";
import { disabledButtonStyle, secondaryButtonStyle } from "../components/formStyles";
import { alert, muted, okText, panel, row, stack, title } from "./exams/styles";
import { LocationPick } from "./pharmacy/LocationPick";
import { PatientHistory } from "./pharmacy/PatientHistory";
import { PHARMACY_PERSON_SOURCE } from "./pharmacy/PrescriptionLookup";
import { EnrollmentCard } from "./supplies/EnrollmentCard";
import { SuppliesGate } from "./supplies/SuppliesGate";
import { SupplyDispenseForm } from "./supplies/SupplyDispenseForm";
import { PersonStart, type PersonChoice } from "./territory/PersonStart";

export const NO_SUPPLY_ENROLLMENT = "esta pessoa não tem inscrição em programa de insumos: a inscrição nasce na consulta ou pelo laudo externo";
export const DELIVERED_TEXT = "Entrega registrada.";

export function SupplyWithdrawal({ today = todayInCity(), delayMs }: { today?: string; delayMs?: number } = {}) {
  return (
    <SuppliesGate title="Retirada de insumos" sub="inscrição, saldo do período, lote e retirada" allow={(r) => r.pharmacist || r.assistant}>
      {() => (
        <LocationPick allow={(r) => r.pharmacist || r.assistant}>
          {(loc) => <Body location={loc} today={today} delayMs={delayMs} />}
        </LocationPick>
      )}
    </SuppliesGate>
  );
}

interface Chosen { patientId: string; name: string }
type Notice = { text: string; tone: "ok" | "alert" };

function Body({ location, today, delayMs }: { location: PharmacyLocation; today: string; delayMs?: number }) {
  const [ chosen, setChosen ] = useState<Chosen | null>(null);
  const [ round, setRound ] = useState(0);
  const [ notice, setNotice ] = useState<Notice | null>(null);
  // Uma entrega em voo: trocar de paciente agora desmontaria a tela antes de "Entrega registrada.".
  const [ busy, setBusy ] = useState(false);

  function choose(choice: PersonChoice) {
    // Pessoa nova ou par validado sem paciente: não há inscrição (ela nasce na consulta ou pelo laudo externo).
    if (choice.kind !== "patient") { setNotice({ text: NO_SUPPLY_ENROLLMENT, tone: "alert" }); setRound((r) => r + 1); return; }
    setNotice(null);
    setChosen({ patientId: choice.patientId, name: choice.displayName ?? NO_NAME });
  }
  const restart = () => { setNotice(null); setChosen(null); setRound((r) => r + 1); };

  return (
    <div style={stack}>
      <p className="mono" style={muted}>{`Local: ${location.name}`}</p>
      <section style={panel} aria-label="Retirada de insumos">
        <h3 style={title}>Paciente</h3>
        {chosen ? (
          <div style={row}>
            <span>{`Paciente: ${chosen.name}`}</span>
            <button type="button" style={busy ? disabledButtonStyle : secondaryButtonStyle} disabled={busy} onClick={restart}>Trocar paciente</button>
          </div>
        ) : (
          <PersonStart key={round} today={today} source={PHARMACY_PERSON_SOURCE} onChoose={choose} onCancel={restart} />
        )}
        {!chosen && notice && <p role="alert" style={alert}>{notice.text}</p>}
      </section>
      {chosen && <Enrollments key={chosen.patientId} location={location} patientId={chosen.patientId} today={today} delayMs={delayMs} onPending={setBusy} />}
    </div>
  );
}

function Enrollments({ location, patientId, today, delayMs, onPending }: {
  location: PharmacyLocation; patientId: string; today: string; delayMs?: number; onPending(pending: boolean): void;
}) {
  const queryClient = useQueryClient();
  const queryKey = [ SUPPLY_ENROLLMENTS_KEY, patientId ];
  const enrollments = useQuery({ queryKey, queryFn: () => listSupplyEnrollments(patientId), ...NOMINAL_QUERY });
  const [ delivering, setDelivering ] = useState<string | null>(null);
  const [ notice, setNotice ] = useState<Notice | null>(null);
  // O painel do histórico só nasce no clique (cada abertura é uma leitura nominal com trilha).
  const [ history, setHistory ] = useState(false);

  const reread = () => { void queryClient.invalidateQueries({ queryKey }); };
  const list = enrollments.data ?? [];
  const open = list.find((e) => e.id === delivering) ?? null;
  // A inscrição aberta sumiu numa releitura (foi encerrada; a lista só traz `active` e `inactive`): o formulário sai com a frase.
  const gone = delivering !== null && enrollments.isSuccess && !open;

  return (
    <div style={stack}>
      {notice && <p role={notice.tone === "ok" ? "status" : "alert"} style={notice.tone === "ok" ? okText : alert}>{notice.text}</p>}
      {gone && <p role="alert" style={alert}>{SUPPLIES_ERRORS.enrollment_not_active}</p>}
      {enrollments.isPending && <p className="mono" style={muted}>carregando…</p>}
      {enrollments.isError && <p role="alert" style={alert}>{suppliesError(enrollments.error, { read: true })}</p>}
      {enrollments.isSuccess && list.length === 0 && <p style={muted}>{NO_SUPPLY_ENROLLMENT}</p>}
      {!open && enrollments.isSuccess && (
        <div style={row}>
          <button type="button" style={secondaryButtonStyle} onClick={() => setHistory((h) => !h)}>{history ? "Fechar histórico" : "Histórico de retiradas"}</button>
        </div>
      )}
      {!open && history && <PatientHistory patientId={patientId} />}
      {(open ? [ open ] : list).map((e) => (
        <EnrollmentCard key={e.id} enrollment={e}
          onDeliver={open ? undefined : () => { setNotice(null); setHistory(false); setDelivering(e.id); }} />
      ))}
      {open && (
        <SupplyDispenseForm key={open.id} location={location} enrollment={open} today={today} delayMs={delayMs}
          onDone={() => { setDelivering(null); setNotice({ text: DELIVERED_TEXT, tone: "ok" }); reread(); }}
          onStale={(text) => { setDelivering(null); setNotice({ text, tone: "alert" }); reread(); }}
          onCancel={() => setDelivering(null)} onPending={onPending} />
      )}
    </div>
  );
}
