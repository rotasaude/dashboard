// DeviceLoans — aparelhos em comodato (módulo 27 insumos, Task 10; contrato §5; api Pharmacy::DeviceLoansController). A farmácia empresta
// glicosímetro e leitor POR UNIDADE: toda escrita é de quem dispensa num local `unit` (o central e os outros tipos não aparecem; o api recusa
// de novo) e leva o `location_id` do local escolhido (B3). A lista da unidade não traz o nome do paciente nem o boletim. As escritas são
// chamadas diretas, sem useMutation: série, paciente e boletim nunca ficam no cache de mutações, na URL, no storage nem no log. Depois de
// cada ato a lista é relida; `409 device_loan_changed` (o empréstimo já foi encerrado) relê uma vez, sem reenviar.
import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { listDeviceLoans, reportDeviceLoanLost, returnDeviceLoan, type DeviceLoan, type DeviceLoanStatus, type PharmacyLocation } from "../lib/api";
import { todayInCity } from "../lib/campaigns";
import { fmtDateTime } from "../lib/format";
import { DEVICE_LOANS_KEY, NOMINAL_QUERY, loanStatusLabel, loanStatusTone, policeReportProblem } from "../lib/supplies";
import { SUPPLIES_ERRORS, suppliesError, suppliesRefusals } from "../lib/suppliesErrors";
import { NO_NAME } from "../lib/territoryRegistry";
import { ConfirmButton } from "../components/ConfirmButton";
import { DataTable } from "../components/DataTable";
import { Tag } from "../components/Tag";
import { SegmentedControl } from "../shell/SegmentedControl";
import { buttonStyle, disabledButtonStyle, inputStyle, secondaryButtonStyle } from "../components/formStyles";
import { alert, fieldLabel, muted, okText, panel, row, stack, title } from "./exams/styles";
import { LocationPick } from "./pharmacy/LocationPick";
import { PHARMACY_PERSON_SOURCE } from "./pharmacy/PrescriptionLookup";
import { DeviceLoanForm } from "./supplies/DeviceLoanForm";
import { SuppliesGate } from "./supplies/SuppliesGate";
import { PersonStart, type PersonChoice } from "./territory/PersonStart";

export const CENTRAL_NO_LOAN = "o comodato é registrado na farmácia da unidade";
type Filter = "active" | "all";
type Notice = { text: string; tone: "ok" | "alert" };
type Acting = { id: string; kind: "replace" | "loss" } | null;
const FILTERS: { key: Filter; label: string }[] = [ { key: "active", label: "emprestados" }, { key: "all", label: "todos" } ];

export function DeviceLoans({ today = todayInCity() }: { today?: string } = {}) {
  return (
    <SuppliesGate title="Aparelhos em comodato" sub="glicosímetro e leitor emprestados, por unidade" allow={(r) => r.pharmacist || r.assistant}>
      {() => (
        <LocationPick allow={(r) => r.pharmacist || r.assistant} where={(l) => l.kind === "unit" && l.health_unit !== null} empty={CENTRAL_NO_LOAN}>
          {(loc) => <Body location={loc} today={today} />}
        </LocationPick>
      )}
    </SuppliesGate>
  );
}

function Body({ location, today }: { location: PharmacyLocation; today: string }) {
  const queryClient = useQueryClient();
  const unitId = location.health_unit?.id ?? "";
  const [ filter, setFilter ] = useState<Filter>("active");
  const [ lending, setLending ] = useState(false);
  const [ acting, setActing ] = useState<Acting>(null);
  const [ notice, setNotice ] = useState<Notice | null>(null);
  const status: DeviceLoanStatus | null = filter === "active" ? "active" : null;

  const loans = useInfiniteQuery({
    queryKey: [ DEVICE_LOANS_KEY, unitId, filter ],
    queryFn: ({ pageParam }) => listDeviceLoans({ healthUnitId: unitId, status, before: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    ...NOMINAL_QUERY
  });
  const rows = (loans.data?.pages ?? []).flatMap((p) => p.items);
  const reread = () => { void queryClient.invalidateQueries({ queryKey: [ DEVICE_LOANS_KEY ] }); };
  // O formulário aberto sobre um empréstimo que já não está ativo não vale mais.
  const target = acting ? rows.find((l) => l.id === acting.id && l.status === "active") ?? null : null;

  const done = (text: string) => { setNotice({ text, tone: "ok" }); setLending(false); setActing(null); reread(); };
  const stale = () => { setNotice({ text: SUPPLIES_ERRORS.device_loan_changed, tone: "alert" }); setLending(false); setActing(null); reread(); };
  const start = () => { setNotice(null); };

  async function giveBack(loan: DeviceLoan) {
    start();
    try { await returnDeviceLoan(loan.id, { location_id: location.id, expected_version: loan.version }); done("Aparelho devolvido."); }
    catch (err) {
      if (suppliesRefusals(err).some((r) => r.code === "device_loan_changed")) stale();
      else setNotice({ text: suppliesError(err), tone: "alert" });
    }
  }

  return (
    <div style={stack}>
      <p className="mono" style={muted}>{`Local: ${location.name}`}</p>
      {notice && <p role={notice.tone === "ok" ? "status" : "alert"} style={notice.tone === "ok" ? okText : alert}>{notice.text}</p>}
      <div style={row}>
        <SegmentedControl<Filter> options={FILTERS} value={filter} onChange={setFilter} />
        {!lending && <button type="button" style={buttonStyle} onClick={() => { start(); setActing(null); setLending(true); }}>Emprestar aparelho</button>}
      </div>

      {lending && <LendPanel location={location} today={today} onDone={() => done("Aparelho emprestado.")} onStale={stale} onCancel={() => setLending(false)} />}
      {target && acting?.kind === "replace" && (
        <section style={panel} aria-label="Trocar aparelho">
          <h3 style={title}>{`Trocar: ${target.model.name} · nº ${target.serial_number}`}</h3>
          <DeviceLoanForm key={target.id} target={{ kind: "replace", loan: target }} location={location} onDone={() => done("Aparelho trocado.")} onStale={stale}
            onCancel={() => setActing(null)} />
        </section>
      )}
      {target && acting?.kind === "loss" && (
        <section style={panel} aria-label="Registrar perda">
          <h3 style={title}>{`Registrar perda: ${target.model.name} · nº ${target.serial_number}`}</h3>
          <LossForm key={target.id} loan={target} location={location} onDone={() => done("Perda registrada.")} onStale={stale} onCancel={() => setActing(null)} />
        </section>
      )}

      {loans.isPending && <p className="mono" style={muted}>carregando…</p>}
      {loans.isError && !loans.data && <p role="alert" style={alert}>{suppliesError(loans.error)}</p>}
      {loans.data && (
        <DataTable<DeviceLoan>
          label="Aparelhos em comodato"
          cols={[
            { label: "modelo", w: "2fr", card: "title", render: (l) => l.model.name },
            { label: "nº de série", w: "1fr", render: (l) => <span className="mono">{l.serial_number}</span> },
            { label: "desde", w: "1fr", render: (l) => <span className="mono">{fmtDateTime(l.loaned_at)}</span> },
            { label: "situação", w: "1fr", card: "pair", render: (l) => <Tag tone={loanStatusTone(l.status)}>{loanStatusLabel(l.status)}</Tag> },
            { label: "", w: "auto", card: "actions", render: (l) => (l.status === "active" ? (
              <span style={row}>
                <ConfirmButton label="Devolver" question="Devolver este aparelho?" onConfirm={() => giveBack(l)} />
                <button type="button" style={secondaryButtonStyle} onClick={() => { start(); setLending(false); setActing({ id: l.id, kind: "replace" }); }}>Trocar</button>
                <button type="button" style={secondaryButtonStyle} onClick={() => { start(); setLending(false); setActing({ id: l.id, kind: "loss" }); }}>Registrar perda</button>
              </span>
            ) : null) }
          ]}
          rows={rows} rowKey={(l) => l.id} empty="nenhum aparelho emprestado nesta unidade"
        />
      )}
      {loans.data && loans.hasNextPage && (
        <div style={row}>
          <button type="button" style={loans.isFetchingNextPage ? disabledButtonStyle : buttonStyle} disabled={loans.isFetchingNextPage} onClick={() => void loans.fetchNextPage()}>
            {loans.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
          </button>
        </div>
      )}
    </div>
  );
}

// A pessoa (só o paciente que já existe) e, depois, o formulário do empréstimo.
function LendPanel({ location, today, onDone, onStale, onCancel }: {
  location: PharmacyLocation; today: string; onDone(): void; onStale(): void; onCancel(): void;
}) {
  const [ chosen, setChosen ] = useState<{ patientId: string; name: string } | null>(null);
  const [ round, setRound ] = useState(0);
  const [ problem, setProblem ] = useState<string | null>(null);

  function choose(choice: PersonChoice) {
    if (choice.kind !== "patient") { setProblem(NEW_PATIENT_FIRST); setRound((r) => r + 1); return; }
    setProblem(null);
    setChosen({ patientId: choice.patientId, name: choice.displayName ?? NO_NAME });
  }
  const restart = () => { setProblem(null); setChosen(null); setRound((r) => r + 1); };

  return (
    <section style={panel} aria-label="Emprestar aparelho">
      <h3 style={title}>Paciente</h3>
      {chosen ? (
        <>
          <div style={row}>
            <span>{`Paciente: ${chosen.name}`}</span>
            <button type="button" style={secondaryButtonStyle} onClick={restart}>Trocar paciente</button>
          </div>
          <DeviceLoanForm key={chosen.patientId} target={{ kind: "lend", patientId: chosen.patientId }} location={location} onDone={onDone} onStale={onStale} onCancel={onCancel} />
        </>
      ) : (
        <>
          <PersonStart key={round} today={today} source={PHARMACY_PERSON_SOURCE} onChoose={choose} onCancel={onCancel} />
          {problem && <p role="alert" style={alert}>{problem}</p>}
        </>
      )}
    </section>
  );
}

export const NEW_PATIENT_FIRST = "cadastre o paciente pela busca de CPF antes de emprestar";

function LossForm({ loan, location, onDone, onStale, onCancel }: {
  loan: DeviceLoan; location: PharmacyLocation; onDone(): void; onStale(): void; onCancel(): void;
}) {
  const [ number, setNumber ] = useState("");
  const [ problem, setProblem ] = useState<string | null>(null);
  const [ pending, setPending ] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const local = policeReportProblem(number);
    if (local) { setProblem(local); return; }
    setProblem(null);
    setPending(true);
    try {
      await reportDeviceLoanLost(loan.id, { location_id: location.id, expected_version: loan.version, police_report_number: number.trim() });
      onDone();
    } catch (err) {
      setPending(false);
      const refusals = suppliesRefusals(err);
      if (refusals.some((r) => r.code === "device_loan_changed")) { onStale(); return; }
      setProblem(refusals.find((r) => r.path === "police_report_number")?.text ?? suppliesError(err));
    }
  }

  return (
    <form aria-label="Perda do aparelho" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 560 }} onSubmit={(e) => void submit(e)} noValidate>
      <div style={fieldLabel}>
        <label htmlFor={`loss-${loan.id}`}>Número do boletim de ocorrência</label>
        <input id={`loss-${loan.id}`} value={number} style={inputStyle} autoComplete="off" onChange={(e) => { setProblem(null); setNumber(e.target.value); }} />
        {problem && <small role="alert" style={alert}>{problem}</small>}
      </div>
      <div style={row}>
        <button type="submit" style={pending ? disabledButtonStyle : buttonStyle} disabled={pending}>Confirmar perda</button>
        <button type="button" style={pending ? disabledButtonStyle : secondaryButtonStyle} disabled={pending} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
