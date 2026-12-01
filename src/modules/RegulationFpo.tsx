// RegulationFpo (módulo 26b, Task 7): programação e teto em dinheiro por prestador e competência. O administrador cria, edita e importa
// (toda escrita com step-up); o regulador só lê. O saldo e o teto são do api.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listCareProviders } from "../lib/api";
import { cityIsoDate } from "../lib/format";
import { REG_PROVIDERS_KEY, regulationError } from "../lib/regulation";
import { STATIC_QUERY, competenceLabel, fpoCompetences } from "../lib/regulationApac";
import { inputStyle } from "../components/formStyles";
import { alert, fieldLabel, row, stack } from "./exams/styles";
import { ApacGate } from "./regulation/apac/ApacGate";
import { FpoImportPanel } from "./regulation/apac/FpoImportPanel";
import { FpoLinesPanel } from "./regulation/apac/FpoLinesPanel";

export function RegulationFpo({ today, onGoToSecurity }: { today?: string; onGoToSecurity?: () => void } = {}) {
  return (
    <ApacGate title="Programação e teto (FPO)" sub="teto em dinheiro por prestador e competência" allow={(r) => r.admin || r.regulator}>
      {(roles) => <Body today={today ?? cityIsoDate()} admin={roles.admin} onGoToSecurity={onGoToSecurity} />}
    </ApacGate>
  );
}

function Body({ today, admin, onGoToSecurity }: { today: string; admin: boolean; onGoToSecurity?: () => void }) {
  const competences = fpoCompetences(today);
  // A competência corrente (depois das 2 seguintes).
  const [ competence, setCompetence ] = useState(competences[2]);
  const [ providerId, setProviderId ] = useState("");
  const providers = useQuery({ queryKey: [ REG_PROVIDERS_KEY ], queryFn: listCareProviders, ...STATIC_QUERY });
  const list = providers.data ?? [];

  return (
    <div style={stack}>
      <div style={row}>
        <label style={fieldLabel}>Competência
          <select value={competence} style={inputStyle} onChange={(e) => setCompetence(e.target.value)}>
            {competences.map((c) => <option key={c} value={c}>{competenceLabel(c)}</option>)}
          </select>
        </label>
        <label style={fieldLabel}>Prestador
          <select value={providerId} style={inputStyle} onChange={(e) => setProviderId(e.target.value)}>
            <option value="">todos</option>
            {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      {providers.isError && <p role="alert" style={alert}>{regulationError(providers.error)}</p>}
      <FpoLinesPanel competence={competence} competences={competences} careProviderId={providerId || null} providers={list} admin={admin} onGoToSecurity={onGoToSecurity} />
      {admin && <FpoImportPanel providers={list} onGoToSecurity={onGoToSecurity} />}
    </div>
  );
}
