// Certificado A1 da RNDS para a regulação (módulo 26c, MIRA). Passo 1 confere o arquivo,
// o CNES, o identificador do solicitante e o CNS do responsável; passo 2 pede a senha no
// step-up. Arquivo, senha, identificador e CNS vivem só neste componente: fechar descarta
// tudo, e nada disso vai a URL, console ou storage.
import { useState, type FormEvent } from "react";
import { setRndsRegulationCredential, type IntegrationCredential } from "../../lib/api";
import { RNDS_INVALID_CREDENTIAL, cnesProblem, credentialLabel, integrationsError, pfxProblem, rndsPasswordProblem } from "../../lib/integrations";
import { digitsOf, requesterIdProblem, responsibleCnsProblem } from "../../lib/regulationRnds";
import { SensitiveAction } from "../../components/SensitiveAction";
import { buttonStyle, inputStyle, secondaryButtonStyle } from "../../components/formStyles";

const SCREEN_ERRORS = [ "invalid_credential", "invalid_certificate", "certificate_expired", "invalid_requester_cnes", "invalid_requester_id", "invalid_responsible_cns" ];
class PasswordProblem extends Error {}
const SAVED = "Certificado da regulação salvo. Teste a conexão para conferir a troca de token.";
type Problems = { file: string | null; cnes: string | null; requesterId: string | null; cns: string | null };
const NONE: Problems = { file: null, cnes: null, requesterId: null, cns: null };

export function RndsRegulationCredentialForm({ credential, onDone, onCancel, onGoToSecurity }: {
  credential: IntegrationCredential;
  onDone(message: string): void;
  onCancel(): void;
  onGoToSecurity?(): void;
}) {
  const [ file, setFile ] = useState<File | null>(null);
  const [ cnes, setCnes ] = useState("");
  const [ requesterId, setRequesterId ] = useState("");
  const [ cns, setCns ] = useState("");
  const [ problems, setProblems ] = useState<Problems>(NONE);
  const [ confirmed, setConfirmed ] = useState(false);
  const title = `${credential.set ? "Trocar" : "Cadastrar"} credencial — ${credentialLabel("rnds_regulation")}`;

  if (confirmed && file) {
    return (
      <SensitiveAction
        title={title}
        description={`Certificado escolhido: ${file.name}. A senha e o certificado são gravados cifrados e não aparecem de novo, nem para você.`}
        requiresStepUp
        fields={[ { name: "password", label: "Senha do certificado", type: "password", required: true } ]}
        confirmLabel="Salvar certificado"
        run={async (values) => {
          const bad = rndsPasswordProblem(values.password);
          if (bad) throw new PasswordProblem(bad);
          // O api valida a string crua: CNES, identificador e CNS vão só com dígitos.
          await setRndsRegulationCredential(file, values.password, digitsOf(cnes), digitsOf(requesterId), digitsOf(cns)); }}
        onDone={() => { setFile(null); onDone(SAVED); }}
        onCancel={() => { setFile(null); onCancel(); }}
        onGoToSecurity={onGoToSecurity}
        translateError={(err) => {
          if (err instanceof PasswordProblem) return err.message;
          const code = (err as { body?: { error?: string } })?.body?.error;
          if (code === "invalid_credential") return RNDS_INVALID_CREDENTIAL;
          return code && SCREEN_ERRORS.includes(code) ? integrationsError(err) : null;
        }}
      />
    );
  }

  function next(event: FormEvent) {
    event.preventDefault();
    const found = { file: pfxProblem(file), cnes: cnesProblem(cnes), requesterId: requesterIdProblem(requesterId), cns: responsibleCnsProblem(cns) };
    setProblems(found);
    if (!found.file && !found.cnes && !found.requesterId && !found.cns) setConfirmed(true);
  }

  return (
    <section aria-label={title} style={panel}>
      <strong>{title}</strong>
      <p style={text}>Use o certificado A1 da secretaria (arquivo .pfx ou .p12). Ele só é enviado ao salvar e não aparece de novo.</p>
      <p style={text}>Pode ser o mesmo certificado da vacina. O identificador e o CNS vêm do credenciamento da regulação no Portal de Serviços do DATASUS.</p>
      <form onSubmit={next} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label style={label}>
          Certificado A1
          <input type="file" accept=".pfx,.p12,application/x-pkcs12" style={inputStyle}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {file && <p style={text}>escolhido: {file.name}</p>}
        {problems.file && <p role="alert" style={alert}>{problems.file}</p>}
        <label style={label}>
          CNES solicitante
          <input value={cnes} inputMode="numeric" autoComplete="off" onChange={(e) => setCnes(e.target.value)} style={inputStyle} />
        </label>
        {problems.cnes && <p role="alert" style={alert}>{problems.cnes}</p>}
        <label style={label}>
          Identificador do solicitante (DATASUS)
          <input value={requesterId} inputMode="numeric" autoComplete="off" onChange={(e) => setRequesterId(e.target.value)} style={inputStyle} />
        </label>
        {problems.requesterId && <p role="alert" style={alert}>{problems.requesterId}</p>}
        <label style={label}>
          CNS do responsável pelo envio
          <input value={cns} inputMode="numeric" autoComplete="off" onChange={(e) => setCns(e.target.value)} style={inputStyle} />
        </label>
        {problems.cns && <p role="alert" style={alert}>{problems.cns}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" style={buttonStyle}>Continuar</button>
          <button type="button" onClick={() => { setFile(null); onCancel(); }} style={secondaryButtonStyle}>Cancelar</button>
        </div>
      </form>
    </section>
  );
}

const panel = { display: "flex", flexDirection: "column" as const, gap: 10, padding: 16,
  border: "1px solid var(--rule)", borderRadius: 8, background: "var(--panel)" };
const text = { margin: 0, fontSize: 12.5, color: "var(--ink2)" };
const label = { display: "flex", flexDirection: "column" as const, gap: 4, fontSize: 12, color: "var(--ink2)" };
const alert = { margin: 0, fontSize: 12, color: "var(--down)" };
