// O período selecionado precisa se distinguir dos outros em todo tema
// (no alto contraste, --panel e --sunken são ambos pretos).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SegmentedControl } from "./SegmentedControl";

afterEach(cleanup);

describe("SegmentedControl", () => {
  it("o selecionado usa o par accent/on-accent", () => {
    render(<SegmentedControl options={[ { key: "a", label: "Hoje" }, { key: "b", label: "7 dias" } ]} value="b" onChange={vi.fn()} />);
    const on = screen.getByRole("tab", { name: "7 dias" });
    const off = screen.getByRole("tab", { name: "Hoje" });
    expect(on.style.background).toBe("var(--accent)");
    expect(on.style.color).toBe("var(--on-accent)");
    expect(off.style.background).toBe("transparent");
  });

  it("dentro de um formulário, clicar numa aba troca e não envia o formulário", () => {
    const onChange = vi.fn(); const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(<form onSubmit={onSubmit}><SegmentedControl options={[ { key: "a", label: "Hoje" }, { key: "b", label: "7 dias" } ]} value="a" onChange={onChange} /></form>);
    fireEvent.click(screen.getByRole("tab", { name: "7 dias" }));
    expect(onChange).toHaveBeenCalledWith("b");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("desabilitado, clicar não troca", () => {
    const onChange = vi.fn();
    render(<SegmentedControl options={[ { key: "a", label: "Hoje" }, { key: "b", label: "7 dias" } ]} value="a" onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole("tab", { name: "7 dias" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
