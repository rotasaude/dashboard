// PharmacyAdmin — locais de estoque, equipe por local e configurações da cidade (módulo 27a; F-27.1; contrato §3).
// Só o municipal_admin (o portão); toda escrita passa pelo step-up, nas peças. As leituras são estáticas (STATIC_QUERY): depois
// de cada escrita a chave certa é relida (PH_ADMIN_KEY / PH_SETTINGS_KEY). A equipe é do local escolhido na tabela.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listAdminLocations, listAllUnits, listMemberships } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { PharmacyRole } from "../lib/api";
import { PH_ADMIN_KEY, STATIC_QUERY, canUsePharmacy, isVectorLocation, pharmacyError } from "../lib/pharmacy";
import { alert, muted, stack } from "./exams/styles";
import { PharmacyGate } from "./pharmacy/PharmacyGate";
import { LocationsPanel } from "./pharmacy/LocationsPanel";
import { StaffPanel } from "./pharmacy/StaffPanel";
import { SettingsPanel } from "./pharmacy/SettingsPanel";
import { QuotaRulesPanel } from "./pharmacy/QuotaRulesPanel";
import { DeviceModelsPanel } from "./pharmacy/DeviceModelsPanel";
import { canUseSupplyPrograms } from "../lib/supplies";

const UNITS_KEY = "pharmacyUnits";
const MEMBERSHIPS_KEY = "pharmacyMemberships";
const VECTOR_STAFF_ROLES: PharmacyRole[] = [ "stock_keeper" ];

export function PharmacyAdmin({ onGoToSecurity }: { onGoToSecurity?(): void } = {}) {
  return (
    <PharmacyGate stock title="Locais e configurações" sub="locais de estoque, equipe por local e prazos" allow={(r) => r.admin}>
      {() => <Body onGoToSecurity={onGoToSecurity} />}
    </PharmacyGate>
  );
}

function Body({ onGoToSecurity }: { onGoToSecurity?(): void }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const locations = useQuery({ queryKey: [ PH_ADMIN_KEY ], queryFn: listAdminLocations, ...STATIC_QUERY });
  const units = useQuery({ queryKey: [ UNITS_KEY ], queryFn: listAllUnits, ...STATIC_QUERY });
  const memberships = useQuery({ queryKey: [ MEMBERSHIPS_KEY ], queryFn: listMemberships, ...STATIC_QUERY });
  const [ selectedId, setSelectedId ] = useState<string | null>(null);

  const reload = () => { void queryClient.invalidateQueries({ queryKey: [ PH_ADMIN_KEY ] }); };
  const selected = locations.data?.find((l) => l.id === selectedId) ?? null;

  return (
    <div style={stack}>
      {locations.isPending && <p className="mono" style={muted}>carregando…</p>}
      {locations.isError && <p role="alert" style={alert}>{pharmacyError(locations.error)}</p>}
      {locations.data && (
        <LocationsPanel locations={locations.data} units={units.data ?? []} selectedId={selectedId}
          onSelectStaff={setSelectedId} onSaved={reload} onGoToSecurity={onGoToSecurity} />
      )}
      {selected && (
        // Q21 (LinkStaff): o local vector_control só aceita o almoxarife (farmacêutico e auxiliar → 422 path role); a tela nem oferece.
        <StaffPanel key={selected.id} location={selected} memberships={memberships.data ?? []} onChanged={reload} onGoToSecurity={onGoToSecurity}
          roles={isVectorLocation(selected) ? VECTOR_STAFF_ROLES : undefined} />
      )}
      {/* Os prazos são da farmácia: admin/settings exige `pharmacy` (sem o skip do StockGate). Com só vector_control, ficam fora. */}
      {canUsePharmacy(user) && <SettingsPanel onGoToSecurity={onGoToSecurity} />}
      {/* Módulo 27 insumos (Task 11): regras de cota e modelos de aparelho; o api exige o `pharmacy_supplies`, a tela põe tudo atrás do `supply_programs` (N8). */}
      {canUseSupplyPrograms(user) && <QuotaRulesPanel onGoToSecurity={onGoToSecurity} />}
      {canUseSupplyPrograms(user) && <DeviceModelsPanel onGoToSecurity={onGoToSecurity} />}
    </div>
  );
}
