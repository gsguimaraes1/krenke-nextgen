import { getStoredUTMs } from './utm-tracker';

// Envio público (navegador) de lead para o Krenke App, para páginas sem Turnstile (/lp e /lp-animada).
// Autentica pelo token da fonte (Pipeline → Formulários no App), que pode ficar no HTML; o App limita por IP e
// por fonte e só aceita os domínios cadastrados na fonte (incluir site.krenke.com.br e krenke.com.br).
// Vercel env: VITE_KRENKE_APP_FONTE_LP. Sem ela, não envia (as páginas seguem mandando ao n8n).
// API: docs/api/README.md do KrenkeCRM.
const KRENKE_APP_LEADS_URL = 'https://ezcdgxyxdieyidtoihdz.supabase.co/functions/v1/leads';
const inicio = Date.now();

export async function enviarLeadAoKrenkeApp(dados: Record<string, unknown>): Promise<void> {
  const fonte = import.meta.env.VITE_KRENKE_APP_FONTE_LP;
  if (!fonte) return;
  const corpo: Record<string, unknown> = {
    fonte,
    pagina: window.location.href.slice(0, 500),
    _ms: Date.now() - inicio,
    origem: 'Site',
    ...getStoredUTMs(),
    ...dados,
  };
  for (const k of Object.keys(corpo)) {
    if (corpo[k] == null || corpo[k] === '') delete corpo[k];
  }
  const resp = await fetch(KRENKE_APP_LEADS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    keepalive: true,
  });
  if (!resp.ok) throw new Error(`Krenke App: ${resp.status}`);
}
