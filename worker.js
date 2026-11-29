// Escala Certa: serve a página de public/ e recebe os contatos do simulador.
// Os contatos vão para a tabela leads_inbound do Supabase nexa-comercial.
// Segredos do Worker (Cloudflare → Settings → Variables and Secrets):
//   SUPABASE_URL          ex.: https://atzwinvlemkyttkrdumn.supabase.co
//   SUPABASE_SERVICE_KEY  chave service_role (só no Worker, nunca na página)

const PERFIS = new Set(['empresa', 'rh', 'contador']);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function texto(v, max = 200) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

async function hashIp(ip) {
  if (!ip) return null;
  const dia = new Date().toISOString().slice(0, 10);
  const dados = new TextEncoder().encode(`${ip}|${dia}|escala-certa`);
  const buf = await crypto.subtle.digest('SHA-256', dados);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

async function receberLead(request, env) {
  let corpo;
  try {
    corpo = await request.json();
  } catch {
    return json({ erro: 'Não deu para ler o formulário. Tente de novo.' }, 400);
  }

  // campo escondido: robôs preenchem, pessoas não
  if (texto(corpo.site)) return json({ ok: true });

  const nome = texto(corpo.nome, 120);
  const email = texto(corpo.email, 160).toLowerCase();
  const whatsapp = texto(corpo.whatsapp, 30).replace(/[^\d+]/g, '');
  const perfil = PERFIS.has(corpo.perfil) ? corpo.perfil : 'empresa';

  if (!nome) return json({ erro: 'Preencha seu nome.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ erro: 'Confira o e-mail.' }, 400);
  if (whatsapp.replace(/\D/g, '').length < 10) return json({ erro: 'Confira o WhatsApp com DDD.' }, 400);
  if (corpo.consentimento !== true) return json({ erro: 'Marque a autorização de contato para continuar.' }, 400);

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    return json({ erro: 'O cadastro está fora do ar agora. Tente de novo mais tarde.' }, 503);
  }

  const utm = typeof corpo.utm === 'object' && corpo.utm ? corpo.utm : {};
  const simulacao = typeof corpo.simulacao === 'object' && corpo.simulacao ? corpo.simulacao : {};

  const linha = {
    material: 'simulador-6x1',
    produto: 'Escala Certa',
    nome,
    email,
    whatsapp,
    empresa: texto(corpo.empresa, 160) || null,
    cargo: perfil === 'contador' ? 'Contador / escritório contábil' : perfil === 'rh' ? 'RH ou DP' : 'Dono ou gestor',
    funcionarios: texto(String(corpo.funcionarios ?? ''), 20) || null,
    interesse: perfil === 'contador' ? 'oferecer aos clientes' : 'escala 5x2 pronta',
    origem: 'site',
    canal: texto(utm.utm_source, 60) || 'direto',
    pagina: texto(corpo.pagina, 300) || null,
    utm,
    rastreio: { perfil, simulacao, referrer: texto(corpo.referrer, 300) },
    ip_hash: await hashIp(request.headers.get('cf-connecting-ip')),
  };

  const chave = env.SUPABASE_SERVICE_KEY.trim();
  const headers = { apikey: chave, 'content-type': 'application/json', prefer: 'return=minimal' };
  // chave antiga (service_role, um JWT) vai também no Authorization; a nova (sb_secret_...) só no apikey
  if (!chave.startsWith('sb_')) headers.authorization = `Bearer ${chave}`;

  const resp = await fetch(`${env.SUPABASE_URL.trim().replace(/\/+$/, '')}/rest/v1/leads_inbound`, {
    method: 'POST',
    headers,
    body: JSON.stringify(linha),
  });

  if (!resp.ok) {
    console.error('supabase', resp.status, await resp.text());
    return json({ erro: 'Não conseguimos salvar agora. Tente de novo em alguns minutos.' }, 502);
  }
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/lead') {
      if (request.method !== 'POST') return json({ erro: 'Use POST.' }, 405);
      return receberLead(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
