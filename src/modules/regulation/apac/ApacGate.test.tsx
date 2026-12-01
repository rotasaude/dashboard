import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const auth = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("../../../lib/auth", () => ({ useAuth: () => ({ user: auth.user }) }));
import { ApacGate } from "./ApacGate";
import { REGULATION_DISABLED, REGULATION_NO_ROLE } from "../../../lib/regulation";
import { REGULATION_APAC_DISABLED } from "../../../lib/regulationApacErrors";

afterEach(cleanup);
const setUser = (roles: string[], features: string[]) => { auth.user = { operator: false, memberships: roles.map((role) => ({ role })), features }; };
const gate = () => render(<ApacGate title="T" sub="s" allow={(r) => r.admin}>{() => <p>corpo</p>}</ApacGate>);

describe("ApacGate", () => {
  it("sem o interruptor do 26a, a frase do 26a", () => {
    setUser([ "municipal_admin" ], []); gate();
    expect(screen.getByText(REGULATION_DISABLED)).toBeTruthy();
    expect(screen.queryByText("corpo")).toBeNull();
  });
  it("sem care_regulation_apac, a frase do 26b", () => {
    setUser([ "municipal_admin" ], [ "care_regulation", "clinical_record" ]); gate();
    expect(screen.getByText(REGULATION_APAC_DISABLED)).toBeTruthy();
  });
  it("sem papel, a frase do papel", () => {
    setUser([ "care_regulator" ], [ "care_regulation", "clinical_record", "care_regulation_apac" ]); gate();
    expect(screen.getByText(REGULATION_NO_ROLE)).toBeTruthy();
  });
  it("com tudo, mostra o título e o corpo", () => {
    setUser([ "municipal_admin" ], [ "care_regulation", "clinical_record", "care_regulation_apac" ]); gate();
    expect(screen.getByText("T")).toBeTruthy();
    expect(screen.getByText("corpo")).toBeTruthy();
  });
});
