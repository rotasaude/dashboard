// SupplyExternalEnrollment — inscrição com laudo externo (módulo 27, Task 9; contrato §3). Só o farmacêutico, num local `unit` (o api recusa
// outro com 403 missing_role). A pessoa pelo PersonStart da farmácia; só o paciente que já existe segue (o corpo do api leva `patient_id`).
// Criada a inscrição (ou reativada a inativa do programa: a frase é a mesma), a tela volta à busca com "Inscrição registrada…". Na URL nada;
// CPF, nome e laudo nunca em URL, cache de leitura, log ou storage.
import { useState } from "react";
import type { PharmacyLocation, SupplyEnrollmentSummary } from "../lib/api";
import { fmtDay } from "../lib/audiencePhrase";
import { todayInCity } from "../lib/campaigns";
import { NO_NAME } from "../lib/territoryRegistry";
import { alert, muted, okText, panel, stack, title } from "./exams/styles";
import { LocationPick } from "./pharmacy/LocationPick";
import { PHARMACY_PERSON_SOURCE } from "./pharmacy/PrescriptionLookup";
import { ExternalEnrollmentForm } from "./supplies/ExternalEnrollmentForm";
import { SuppliesGate } from "./supplies/SuppliesGate";
import { PersonStart, type PersonChoice } from "./territory/PersonStart";

export const NEW_PATIENT_FIRST = "cadastre o paciente pela busca de CPF antes de inscrever";
export const enrolledText = (validUntil: string): string => `Inscrição registrada. A cota vale até ${fmtDay(validUntil)}; a renovação é na consulta.`;

export function SupplyExternalEnrollment({ today = todayInCity() }: { today?: string } = {}) {
  return (
    <SuppliesGate title="Inscrição com laudo externo" sub="laudo de fora da rede, válido por até 3 meses" allow={(r) => r.pharmacist}>
      {() => (
        <LocationPick allow={(r) => r.pharmacist} where={(l) => l.kind === "unit"}>
          {(loc) => <Body location={loc} today={today} />}
        </LocationPick>
      )}
    </SuppliesGate>
  );
}

interface Chosen { patientId: string; name: string }
type Notice = { text: string; tone: "ok" | "alert" };

function Body({ location, today }: { location: PharmacyLocation; today: string }) {
  const [ chosen, setChosen ] = useState<Chosen | null>(null);
  const [ round, setRound ] = useState(0);
  const [ notice, setNotice ] = useState<Notice | null>(null);

  function choose(choice: PersonChoice) {
    // Pessoa nova ou par validado sem paciente: a inscrição pede o paciente já cadastrado.
    if (choice.kind !== "patient") { setNotice({ text: NEW_PATIENT_FIRST, tone: "alert" }); setRound((r) => r + 1); return; }
    setNotice(null);
    setChosen({ patientId: choice.patientId, name: choice.displayName ?? NO_NAME });
  }
  const restart = () => { setNotice(null); setChosen(null); setRound((r) => r + 1); };
  const created = (summary: SupplyEnrollmentSummary) => { setNotice({ text: enrolledText(summary.valid_until), tone: "ok" }); setChosen(null); setRound((r) => r + 1); };

  return (
    <div style={stack}>
      <p className="mono" style={muted}>{`Local: ${location.name}`}</p>
      {notice && <p role={notice.tone === "ok" ? "status" : "alert"} style={notice.tone === "ok" ? okText : alert}>{notice.text}</p>}
      <section style={panel} aria-label="Inscrição com laudo externo: paciente">
        <h3 style={title}>Paciente</h3>
        {chosen
          ? <ExternalEnrollmentForm key={chosen.patientId} patientId={chosen.patientId} patientName={chosen.name} location={location} today={today}
              onCreated={created} onChangePerson={restart} />
          : <PersonStart key={round} today={today} source={PHARMACY_PERSON_SOURCE} onChoose={choose} onCancel={restart} />}
      </section>
    </div>
  );
}
