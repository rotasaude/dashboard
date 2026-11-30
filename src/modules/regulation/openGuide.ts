// src/modules/regulation/openGuide.ts
// Guia de encaminhamento (módulo 26a; contrato §13 G8) numa janela nova por um endereço `blob:`: nada do conteúdo
// passa pela URL da aplicação, e a janela abre em branco (sem id nem dado pessoal na URL). Aberta no clique: depois
// de um await o navegador a trataria como pop-up. Sem cache: o blob é revogado em 60 s. 404 → "guia não encontrada";
// outras falhas → a frase de `regulationError`, que nunca repete o corpo do api.
// Módulo 26b: o laudo em PDF (`openLaudo`) do mesmo jeito; 404 → "laudo não encontrado", o resto pela `regulationApacError`.
import { ApiError, fetchRegulationGuide, fetchRegulationLaudoPdf, type SignatureFile } from "../../lib/api";
import { regulationError } from "../../lib/regulation";
import { regulationApacError } from "../../lib/regulationApac";

export const POPUP_BLOCKED = "o navegador bloqueou a janela nova — permita janelas deste site para ver a guia";
export const GUIDE_NOT_FOUND = "guia não encontrada";
export const LAUDO_NOT_FOUND = "laudo não encontrado";
// Sem variante aprovada "…para ver o laudo": fica a frase da guia até o coordenador aprovar
// "o navegador bloqueou a janela nova: permita janelas deste site para ver o laudo".
export const LAUDO_POPUP_BLOCKED = POPUP_BLOCKED;
const BLOB_TTL_MS = 60_000;

export type GuideOutcome = { ok: true } | { ok: false; text: string };

interface PdfTexts { popupBlocked: string; notFound: string; error(err: unknown): string }

async function openPdf(fetchFile: () => Promise<SignatureFile>, texts: PdfTexts): Promise<GuideOutcome> {
  const win = window.open("", "_blank");
  if (!win) return { ok: false, text: texts.popupBlocked };
  try { win.opener = null; } catch { /* algumas janelas não deixam */ }
  try {
    const file = await fetchFile();
    const url = URL.createObjectURL(file.blob);
    win.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), BLOB_TTL_MS);
    return { ok: true };
  } catch (err) {
    win.close();
    return { ok: false, text: err instanceof ApiError && err.status === 404 ? texts.notFound : texts.error(err) };
  }
}

export function openGuide(id: string): Promise<GuideOutcome> {
  return openPdf(() => fetchRegulationGuide(id), { popupBlocked: POPUP_BLOCKED, notFound: GUIDE_NOT_FOUND, error: regulationError });
}

export function openLaudo(id: string): Promise<GuideOutcome> {
  return openPdf(() => fetchRegulationLaudoPdf(id), { popupBlocked: LAUDO_POPUP_BLOCKED, notFound: LAUDO_NOT_FOUND, error: regulationApacError });
}
