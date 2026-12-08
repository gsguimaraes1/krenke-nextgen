// Atribuição do anúncio: UTMs + id de clique (Google gclid/gbraid/wbraid, Meta fbclid), guardados na sessão e
// repassados pelos formulários a /api/submit-lead, que manda tudo ao Krenke App. utm_id = id da campanha
// (o Meta acrescenta sozinho; no Google vem do sufixo do URL final da conta).
const PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'gclid', 'gbraid', 'wbraid', 'fbclid',
] as const;

export const captureUTMs = () => {
  if (typeof window === 'undefined') return;

  const urlParams = new URLSearchParams(window.location.search);
  const utms: Record<string, string | null> = {};
  for (const k of PARAMS) utms[k] = urlParams.get(k);

  // Only store if at least one parameter is present
  if (Object.values(utms).some(val => val !== null)) {
    sessionStorage.setItem('krenke_utms', JSON.stringify(utms));
  }

  // Site externo de onde a pessoa veio (uma vez por sessão).
  const ref = document.referrer;
  if (ref && !sessionStorage.getItem('krenke_referrer')) {
    try {
      if (new URL(ref).hostname !== window.location.hostname) sessionStorage.setItem('krenke_referrer', ref.slice(0, 500));
    } catch { /* referrer inválido */ }
  }
};

export const getStoredUTMs = () => {
  if (typeof window === 'undefined') return {};
  const stored = sessionStorage.getItem('krenke_utms');
  const utms = stored ? JSON.parse(stored) : {};
  const referrer = sessionStorage.getItem('krenke_referrer');
  return referrer ? { ...utms, referrer } : utms;
};
