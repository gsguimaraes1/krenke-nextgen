import { setCors, supabaseAdmin, verifyTurnstile, callerIp } from './_utils.js';

// Public lead submission (quote form, catalog gate, WhatsApp widget and LP 2027).
// Verifies Turnstile, inserts into `leads` with the service role and sends the
// lead to the Krenke App (CRM) server-side, so the API key never reaches the browser.

const FORM_TYPES = {
  orcamento: { source: 'Site Krenke - Orçamento', requireProducts: true, label: 'Site - Orçamento' },
  catalogo: { source: 'Acesso Catálogo 2026', requireProducts: false, label: 'Site - Catálogo' },
  whatsapp: { source: 'WhatsApp Widget', requireProducts: false, label: 'Site - WhatsApp Widget' },
  lp2027: { source: 'LP 2027', requireProducts: false, label: 'Site - LP 2027' },
};

// Krenke App (substituiu a Goalfy em 13/11/2026). API de leads: docs/api/README.md do KrenkeCRM.
// Vercel env: KRENKE_APP_API_KEY (chave "kk_..." de Configurações → Empresa → API, obrigatória) e
// KRENKE_APP_FONTE (opcional: token/id da fonte que define etapa, etiquetas e título do card).
const KRENKE_APP_LEADS_URL = 'https://ezcdgxyxdieyidtoihdz.supabase.co/functions/v1/leads';
// Cliques de anúncio que o navegador repassa (lib/utm-tracker.ts). Não vão para a tabela `leads` do site.
const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid'];

async function sendToKrenkeApp(data, formType, extra) {
  const key = process.env.KRENKE_APP_API_KEY;
  if (!key) {
    console.warn('KRENKE_APP_API_KEY not set — skipping Krenke App dispatch');
    return;
  }
  const body = {
    nome: data.name,
    telefone: data.phone,
    email: data.email,
    perfil: data.client_type,
    segmento: data.segment,
    mensagem: data.message,
    cidade: data.city,
    uf: data.state,
    produtos: data.products,
    pagina: extra.pageUrl,
    referrer: extra.referrer,
    utm_source: data.utm_source,
    utm_medium: data.utm_medium,
    utm_campaign: data.utm_campaign,
    utm_term: data.utm_term,
    utm_content: data.utm_content,
    utm_id: data.utm_id,
    ...extra.clicks,
    origem: 'Site',
    formulario: FORM_TYPES[formType].label,
    // Reenvio com o mesmo id não duplica no App.
    id_externo: extra.leadId ? `site-krenke:${extra.leadId}` : null,
    fonte: process.env.KRENKE_APP_FONTE || null,
  };
  for (const k of Object.keys(body)) {
    const v = body[k];
    if (v == null || v === '' || (Array.isArray(v) && v.length === 0)) delete body[k];
  }
  const resp = await fetch(KRENKE_APP_LEADS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Krenke App lead failed: ${resp.status} ${text.slice(0, 500)}`);
  }
}

export default async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { captchaToken, lead, form_type: formTypeRaw } = req.body || {};
    const formType = FORM_TYPES[formTypeRaw] ? formTypeRaw : 'orcamento';
    const { source, requireProducts } = FORM_TYPES[formType];

    if (!lead || typeof lead !== 'object') {
      return res.status(400).json({ error: 'Dados inválidos.' });
    }

    if (!(await verifyTurnstile(captchaToken, callerIp(req)))) {
      return res.status(403).json({ error: 'Falha na verificação anti-bot. Recarregue a página e tente novamente.' });
    }

    const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const opt = (v, max) => str(v, max) || null;
    const data = {
      name: str(lead.name, 200),
      phone: str(lead.phone, 30),
      email: str(lead.email, 200).toLowerCase(),
      client_type: opt(lead.client_type, 50),
      segment: opt(lead.segment, 100),
      message: opt(lead.message, 5000),
      city: opt(lead.city, 120),
      state: opt(lead.state, 2),
      products: Array.isArray(lead.products) ? lead.products.slice(0, 100).map((p) => str(p, 200)) : null,
      source,
      submitted_at: new Date().toISOString(),
      utm_source: opt(lead.utm_source, 200),
      utm_medium: opt(lead.utm_medium, 200),
      utm_campaign: opt(lead.utm_campaign, 200),
      utm_term: opt(lead.utm_term, 200),
      utm_content: opt(lead.utm_content, 200),
      utm_id: opt(lead.utm_id, 200),
    };

    if (data.name.length < 3) return res.status(400).json({ error: 'Nome inválido.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return res.status(400).json({ error: 'E-mail inválido.' });
    if (!data.phone) return res.status(400).json({ error: 'Telefone inválido.' });
    if (requireProducts && (!data.products || data.products.length === 0)) {
      return res.status(400).json({ error: 'Selecione ao menos um produto.' });
    }

    const admin = supabaseAdmin();
    const { data: saved, error } = await admin.from('leads').insert([data]).select('id').single();
    if (error) {
      console.error('Lead insert error:', error);
      return res.status(500).json({ error: 'Erro ao salvar. Tente novamente.' });
    }

    // CRM (Krenke App), server-side. Falha aqui não pode falhar o envio — o lead já está salvo no banco.
    const clicks = {};
    for (const k of CLICK_IDS) {
      const v = opt(lead[k], 300);
      if (v) clicks[k] = v;
    }
    try {
      await sendToKrenkeApp(data, formType, {
        leadId: saved?.id,
        pageUrl: opt(lead.page_url, 1000),
        referrer: opt(lead.referrer, 500),
        clicks,
      });
    } catch (err) {
      console.error('Krenke App dispatch error:', err);
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('submit-lead error:', err);
    return res.status(500).json({ error: 'Erro interno. Tente novamente.' });
  }
}
