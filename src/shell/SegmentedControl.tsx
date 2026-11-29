// SegmentedControl — seletor de período (NAVBAR.md §4.2).

interface Props<T extends string> {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  // Troca parada (ex.: rascunho não salvo na tela).
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({ options, value, onChange, disabled = false }: Props<T>) {
  return (
    <div
      role="tablist"
      style={{
        display: "flex",
        gap: 2,
        padding: 2,
        background: "var(--sunken)",
        border: "1px solid var(--rule)",
        borderRadius: 8
      }}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <button
            key={opt.key}
            type="button"
            role="tab"
            disabled={disabled}
            aria-selected={active}
            onClick={() => onChange(opt.key)}
            className="mono"
            style={{
              padding: "4px 11px",
              border: "none",
              borderRadius: 6,
              cursor: disabled ? "default" : "pointer",
              opacity: disabled && !active ? 0.5 : 1,
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: 0.3,
              // Selecionado em accent/on-accent: distinguível em todo tema.
              color: active ? "var(--on-accent)" : "var(--ink2)",
              background: active ? "var(--accent)" : "transparent"
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
