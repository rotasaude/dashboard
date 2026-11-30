// src/modules/billing/ProcedureTable.apac.test.tsx
// MOCK (api Task 10): Billing::Json.procedure ainda não manda authorization_number.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ProcedureTable } from "./ProcedureTable";
import { procedure } from "../../test/billingFixtures";

afterEach(cleanup);
const noop = () => undefined;

describe("ProcedureTable com autorização (26b)", () => {
  it("mostra 'autorização <número>' quando o procedimento a tem", () => {
    render(<ProcedureTable rows={[ procedure({ authorization_number: "4126200000015" }) ]} canCancel={() => false} onChanged={noop} />);
    expect(screen.getAllByText("autorização 4126200000015").length).toBeGreaterThan(0);
  });

  it("sem número (null ou ausente) não mostra nada", () => {
    render(<ProcedureTable rows={[ procedure({ authorization_number: null }), procedure({ id: "pp2" }) ]} canCancel={() => false} onChanged={vi.fn()} />);
    expect(screen.queryByText(/autorização/)).toBeNull();
  });
});
