// J9 — nome de job nas telas de Filas e Saúde: "código · nome" em destaque e
// o nome técnico (chave da tarefa ou classe) em letra menor, para quem depura.
// Sem código (api antiga ou job fora do catálogo), só o nome técnico.
export function JobName({ code, label, tech }: { code?: string | null; label?: string; tech: string }) {
  if (!code) return <span className="mono">{label || tech}</span>;

  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
      <span style={{ overflowWrap: "anywhere" }}>
        <span className="mono" style={{ fontWeight: 600 }}>{code}</span>
        <span aria-hidden="true" style={{ color: "var(--ink3)" }}> · </span>
        <span>{label || tech}</span>
      </span>
      <span className="mono" style={{ fontSize: 10.5, color: "var(--ink3)", overflowWrap: "anywhere" }}>{tech}</span>
    </span>
  );
}

// Agenda em português, com a agenda crua do Solid Queue no title.
export function JobSchedule({ schedule, scheduleLabel }: { schedule: string; scheduleLabel?: string }) {
  return <span className="mono" title={schedule}>{scheduleLabel || schedule}</span>;
}
