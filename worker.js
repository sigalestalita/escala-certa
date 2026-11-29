// Escala Certa · Worker do Cloudflare
// Serve a landing (/), o painel (/app), a página pessoal do funcionário (/e/<token>) e a API (/api/*).
//
// Segredos (Cloudflare → Settings → Variables and Secrets, tipo Secret):
//   SUPABASE_URL           https://atzwinvlemkyttkrdumn.supabase.co
//   SUPABASE_SERVICE_KEY   chave secreta do Supabase (sb_secret_... ou service_role)
//   ADMIN_TOKEN            senha longa da área de administração da NEXA (/app/admin.html)
// Opcionais, para o WhatsApp oficial (Meta Cloud API):
//   WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET
//   WHATSAPP_TEMPLATE (padrão: escala_pronta), WHATSAPP_IDIOMA (padrão: pt_BR)

const PERFIS = new Set(['empresa', 'rh', 'contador']);

// ---------- utilidades ----------
function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}
const texto = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const digitos = (v) => String(v || '').replace(/\D/g, '');
const isoValida = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
function hojeBrasil() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}
function somaDias(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function segunda(iso) {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return somaDias(iso, d === 0 ? -6 : 1 - d);
}
function iguais(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  if (x.length !== y.length) return false;
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}
async function hashIp(ip) {
  if (!ip) return null;
  const dados = new TextEncoder().encode(`${ip}|${hojeBrasil()}|escala-certa`);
  const buf = await crypto.subtle.digest('SHA-256', dados);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
function senhaAleatoria(n = 12) {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const v = crypto.getRandomValues(new Uint8Array(n));
  return [...v].map((x) => abc[x % abc.length]).join('');
}

// ---------- Supabase (chave secreta, só no servidor) ----------
function base(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) throw new Erro(503, 'O servidor ainda não está configurado.');
  return env.SUPABASE_URL.trim().replace(/\/+$/, '');
}
function cabecalhos(env, extra = {}) {
  const chave = env.SUPABASE_SERVICE_KEY.trim();
  const h = { apikey: chave, 'content-type': 'application/json', ...extra };
  if (!chave.startsWith('sb_')) h.authorization = `Bearer ${chave}`;
  return h;
}
class Erro extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
async function rest(env, caminho, { method = 'GET', body, prefer } = {}) {
  const resp = await fetch(`${base(env)}/rest/v1/${caminho}`, {
    method,
    headers: cabecalhos(env, prefer ? { prefer } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const txt = await resp.text();
  if (!resp.ok) {
    console.error('supabase', method, caminho, resp.status, txt);
    throw new Erro(502, 'Falha ao falar com o banco de dados.');
  }
  return txt ? JSON.parse(txt) : null;
}
async function authAdmin(env, caminho, { method = 'GET', body } = {}) {
  const resp = await fetch(`${base(env)}/auth/v1/admin/${caminho}`, {
    method,
    headers: { ...cabecalhos(env), authorization: `Bearer ${env.SUPABASE_SERVICE_KEY.trim()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const txt = await resp.text();
  const dados = txt ? JSON.parse(txt) : null;
  if (!resp.ok) {
    console.error('auth admin', method, caminho, resp.status, txt);
    throw new Erro(resp.status === 422 ? 409 : 502, dados?.msg || dados?.message || 'Falha no cadastro de acesso.');
  }
  return dados;
}
async function usuarioDoToken(env, request) {
  const jwt = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) throw new Erro(401, 'Entre no painel de novo.');
  const resp = await fetch(`${base(env)}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_KEY.trim(), authorization: `Bearer ${jwt}` } });
  if (!resp.ok) throw new Erro(401, 'Sua sessão expirou. Entre no painel de novo.');
  return resp.json();
}
async function listarUsuarios(env) {
  const todos = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const r = await authAdmin(env, `users?page=${pagina}&per_page=200`);
    const lote = r?.users || [];
    todos.push(...lote);
    if (lote.length < 200) break;
  }
  return todos;
}

// ---------- landing: lista de lançamento ----------
async function receberLead(request, env) {
  let corpo;
  try { corpo = await request.json(); } catch { return json({ erro: 'Não deu para ler o formulário. Tente de novo.' }, 400); }
  if (texto(corpo.site)) return json({ ok: true });
  const nome = texto(corpo.nome, 120);
  const email = texto(corpo.email, 160).toLowerCase();
  const whatsapp = texto(corpo.whatsapp, 30).replace(/[^\d+]/g, '');
  const perfil = PERFIS.has(corpo.perfil) ? corpo.perfil : 'empresa';
  if (!nome) return json({ erro: 'Preencha seu nome.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ erro: 'Confira o e-mail.' }, 400);
  if (whatsapp.replace(/\D/g, '').length < 10) return json({ erro: 'Confira o WhatsApp com DDD.' }, 400);
  if (corpo.consentimento !== true) return json({ erro: 'Marque a autorização de contato para continuar.' }, 400);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ erro: 'O cadastro está fora do ar agora. Tente de novo mais tarde.' }, 503);
  const utm = typeof corpo.utm === 'object' && corpo.utm ? corpo.utm : {};
  const simulacao = typeof corpo.simulacao === 'object' && corpo.simulacao ? corpo.simulacao : {};
  try {
    await rest(env, 'leads_inbound', {
      method: 'POST', prefer: 'return=minimal',
      body: {
        material: 'simulador-6x1', produto: 'Escala Certa', nome, email, whatsapp,
        empresa: texto(corpo.empresa, 160) || null,
        cargo: perfil === 'contador' ? 'Contador / escritório contábil' : perfil === 'rh' ? 'RH ou DP' : 'Dono ou gestor',
        funcionarios: texto(String(corpo.funcionarios ?? ''), 20) || null,
        interesse: perfil === 'contador' ? 'oferecer aos clientes' : 'escala 5x2 pronta',
        origem: 'site', canal: texto(utm.utm_source, 60) || 'direto', pagina: texto(corpo.pagina, 300) || null,
        utm, rastreio: { perfil, simulacao, referrer: texto(corpo.referrer, 300) },
        ip_hash: await hashIp(request.headers.get('cf-connecting-ip')),
      },
    });
  } catch {
    return json({ erro: 'Não conseguimos salvar agora. Tente de novo em alguns minutos.' }, 502);
  }
  return json({ ok: true });
}

// ---------- página do funcionário ----------
async function carregarPessoa(env, token) {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Erro(404, 'Link inválido.');
  const [f] = await rest(env, `ec_funcionarios?token=eq.${token}&ativo=is.true&select=id,nome,empresa_id`);
  if (!f) throw new Erro(404, 'Este link não vale mais. Peça um novo ao seu gestor.');
  const [empresa] = await rest(env, `ec_empresas?id=eq.${f.empresa_id}&select=id,nome,org_id,config`);
  const [org] = await rest(env, `ec_orgs?id=eq.${empresa.org_id}&select=nome,tipo,marca`);
  return { f, empresa, org };
}
async function escalasDaPessoa(env, f) {
  const corte = somaDias(hojeBrasil(), -7);
  const escalas = await rest(env, `ec_escalas?empresa_id=eq.${f.empresa_id}&status=eq.publicada&select=id,inicio,semanas,alocacoes,publicada_em&order=inicio.desc&limit=4`);
  return escalas
    .map((s) => ({ ...s, fim: somaDias(s.inicio, s.semanas * 7 - 1) }))
    .filter((s) => s.fim >= corte)
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}
async function apiFuncionario(request, env, token, acao) {
  const { f, empresa, org } = await carregarPessoa(env, token);
  const escalas = await escalasDaPessoa(env, f);

  if (request.method === 'GET' && !acao) {
    const ids = escalas.map((s) => s.id);
    const [turnos, confirmacoes, trocas] = await Promise.all([
      rest(env, `ec_turnos?empresa_id=eq.${empresa.id}&select=id,nome,inicio,fim,intervalo_min&order=ordem`),
      ids.length ? rest(env, `ec_confirmacoes?funcionario_id=eq.${f.id}&escala_id=in.(${ids.join(',')})&select=escala_id,confirmado_em`) : [],
      ids.length ? rest(env, `ec_trocas?funcionario_id=eq.${f.id}&escala_id=in.(${ids.join(',')})&select=id,escala_id,dia_vira_folga,dia_vira_trabalho,motivo,status,resposta,criado_em&order=criado_em.desc&limit=20`) : [],
    ]);
    const conf = new Set(confirmacoes.map((c) => c.escala_id));
    return json({
      pessoa: { nome: f.nome },
      empresa: { nome: empresa.nome, diasAbertos: empresa.config?.diasAbertos || [1, 2, 3, 4, 5, 6] },
      marca: { nome: org.marca?.nome || null, cor: org.marca?.cor || null, escritorio: org.tipo === 'escritorio' ? org.nome : null },
      hoje: hojeBrasil(),
      turnos,
      escalas: escalas.map((s) => ({ id: s.id, inicio: s.inicio, fim: s.fim, dias: s.alocacoes?.[f.id] || {}, confirmada: conf.has(s.id) })),
      trocas,
    });
  }

  if (request.method !== 'POST') return json({ erro: 'Método não aceito.' }, 405);
  let corpo;
  try { corpo = await request.json(); } catch { return json({ erro: 'Pedido inválido.' }, 400); }
  const escala = escalas.find((s) => s.id === corpo.escalaId);
  if (!escala) return json({ erro: 'Esta escala não está mais publicada.' }, 404);

  if (acao === 'confirmar') {
    await rest(env, 'ec_confirmacoes?on_conflict=escala_id,funcionario_id', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
      body: { escala_id: escala.id, funcionario_id: f.id, canal: 'link' },
    });
    return json({ ok: true });
  }

  if (acao === 'troca') {
    const folga = corpo.diaViraFolga, trabalho = corpo.diaViraTrabalho;
    if (!isoValida(folga) || !isoValida(trabalho)) return json({ erro: 'Escolha os dois dias.' }, 400);
    const dias = escala.alocacoes?.[f.id] || {};
    const hoje = hojeBrasil();
    if (folga <= hoje || trabalho <= hoje) return json({ erro: 'Só dá para trocar dias a partir de amanhã.' }, 400);
    if (!dias[folga]?.turno) return json({ erro: 'O dia que você quer folgar precisa ser um dia de trabalho.' }, 400);
    if (dias[trabalho]?.turno || !dias[trabalho]) return json({ erro: 'O dia em que você vai trabalhar precisa ser uma folga sua.' }, 400);
    if (segunda(folga) !== segunda(trabalho)) return json({ erro: 'Os dois dias precisam estar na mesma semana.' }, 400);
    const abertos = new Set(empresa.config?.diasAbertos || [1, 2, 3, 4, 5, 6]);
    if (!abertos.has(new Date(`${trabalho}T00:00:00Z`).getUTCDay())) return json({ erro: 'A empresa não abre nesse dia.' }, 400);
    const pend = await rest(env, `ec_trocas?funcionario_id=eq.${f.id}&status=eq.pendente&select=id,dia_vira_folga,dia_vira_trabalho`);
    if (pend.length >= 3) return json({ erro: 'Você já tem 3 pedidos esperando resposta.' }, 429);
    if (pend.some((p) => p.dia_vira_folga === folga || p.dia_vira_trabalho === trabalho)) return json({ erro: 'Já existe um pedido para esses dias.' }, 409);
    await rest(env, 'ec_trocas', {
      method: 'POST', prefer: 'return=minimal',
      body: { escala_id: escala.id, funcionario_id: f.id, dia_vira_folga: folga, dia_vira_trabalho: trabalho, motivo: texto(corpo.motivo, 200) || null },
    });
    return json({ ok: true });
  }
  return json({ erro: 'Ação desconhecida.' }, 404);
}

// ---------- WhatsApp (Meta Cloud API) ----------
function whatsappLigado(env) {
  return !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID);
}
function numeroWhats(v) {
  let n = digitos(v);
  if (!n) return null;
  if (!(n.startsWith('55') && n.length >= 12)) n = '55' + n;
  return n;
}
async function enviarWhats(env, para, payload) {
  const resp = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para, ...payload }),
  });
  const r = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(r?.error?.message || `erro ${resp.status}`);
  return r;
}
async function apiEnviarEscala(request, env) {
  const usuario = await usuarioDoToken(env, request);
  let corpo;
  try { corpo = await request.json(); } catch { return json({ erro: 'Pedido inválido.' }, 400); }
  if (!/^[0-9a-f-]{36}$/.test(String(corpo.escalaId))) return json({ erro: 'Escala inválida.' }, 400);
  const [escala] = await rest(env, `ec_escalas?id=eq.${corpo.escalaId}&select=id,empresa_id,status,inicio,semanas`);
  if (!escala) return json({ erro: 'Escala não encontrada.' }, 404);
  const [empresa] = await rest(env, `ec_empresas?id=eq.${escala.empresa_id}&select=id,nome,org_id`);
  const [membro] = await rest(env, `ec_membros?org_id=eq.${empresa.org_id}&user_id=eq.${usuario.id}&select=papel`);
  if (!membro) return json({ erro: 'Você não tem acesso a esta escala.' }, 403);
  if (escala.status !== 'publicada') return json({ erro: 'Publique a escala antes de enviar.' }, 400);
  if (!whatsappLigado(env)) {
    return json({ erro: 'O envio automático ainda não está ligado. Por enquanto, use “Abrir no WhatsApp” em cada pessoa.' }, 501);
  }
  const fim = somaDias(escala.inicio, escala.semanas * 7 - 1);
  const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const pessoas = await rest(env, `ec_funcionarios?empresa_id=eq.${empresa.id}&ativo=is.true&select=id,nome,whatsapp,token`);
  let enviados = 0, falhas = 0, semNumero = 0;
  const logs = [];
  for (const p of pessoas) {
    const para = numeroWhats(p.whatsapp);
    if (!para) { semNumero++; continue; }
    try {
      await enviarWhats(env, para, {
        type: 'template',
        template: {
          name: env.WHATSAPP_TEMPLATE || 'escala_pronta',
          language: { code: env.WHATSAPP_IDIOMA || 'pt_BR' },
          // modelo com dois botões: "Ver minha escala" (link com o token) e "Confirmo que vi" (resposta rápida)
          components: [
            { type: 'body', parameters: [
              { type: 'text', text: String(p.nome).split(' ')[0] },
              { type: 'text', text: empresa.nome },
              { type: 'text', text: `${dm(escala.inicio)} a ${dm(fim)}` },
            ] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: p.token }] },
            { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: 'CONFIRMAR' }] },
          ],
        },
      });
      enviados++;
      logs.push({ escala_id: escala.id, funcionario_id: p.id, canal: 'whatsapp-api', status: 'enviado' });
    } catch (e) {
      falhas++;
      logs.push({ escala_id: escala.id, funcionario_id: p.id, canal: 'whatsapp-api', status: 'falhou', erro: String(e.message).slice(0, 300) });
    }
  }
  if (logs.length) await rest(env, 'ec_envios', { method: 'POST', prefer: 'return=minimal', body: logs });
  return json({ enviados, falhas, semNumero });
}
async function assinaturaValida(env, request, bruto) {
  if (!env.WHATSAPP_APP_SECRET) return true;
  const assinatura = (request.headers.get('x-hub-signature-256') || '').replace(/^sha256=/, '');
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WHATSAPP_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(bruto));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return iguais(hex, assinatura);
}
const CONFIRMA = /^(ok|okay|confirmo|confirmo que vi|confirmado|confirmada|sim|1|👍|✅|ciente|beleza|blz)[.! ]*$/i;
async function webhookWhats(request, env) {
  const url = new URL(request.url);
  if (request.method === 'GET') {
    if (url.searchParams.get('hub.mode') === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN && iguais(url.searchParams.get('hub.verify_token') || '', env.WHATSAPP_VERIFY_TOKEN)) {
      return new Response(url.searchParams.get('hub.challenge') || '', { status: 200 });
    }
    return new Response('proibido', { status: 403 });
  }
  const bruto = await request.text();
  if (!(await assinaturaValida(env, request, bruto))) return new Response('assinatura', { status: 401 });
  let corpo;
  try { corpo = JSON.parse(bruto); } catch { return new Response('ok'); }
  const msgs = [];
  for (const e of corpo.entry || []) for (const c of e.changes || []) for (const m of c.value?.messages || []) msgs.push(m);
  for (const m of msgs) {
    const txt = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || '';
    const payload = m.button?.payload || m.interactive?.button_reply?.id || '';
    if (!CONFIRMA.test(txt.trim()) && payload !== 'CONFIRMAR') continue;
    const de = digitos(m.from);
    const fim8 = de.slice(-8);
    if (fim8.length < 8) continue;
    const candidatos = await rest(env, `ec_funcionarios?whatsapp=ilike.*${fim8.slice(0, 4)}*${fim8.slice(4)}*&ativo=is.true&select=id,nome,empresa_id,whatsapp`);
    const pessoas = candidatos.filter((p) => numeroWhats(p.whatsapp)?.endsWith(de.slice(-10)) || numeroWhats(p.whatsapp) === de);
    for (const p of pessoas) {
      const escalas = await escalasDaPessoa(env, p);
      const atual = escalas[escalas.length - 1];
      if (!atual) continue;
      await rest(env, 'ec_confirmacoes?on_conflict=escala_id,funcionario_id', {
        method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
        body: { escala_id: atual.id, funcionario_id: p.id, canal: 'whatsapp' },
      });
      if (whatsappLigado(env)) {
        try { await enviarWhats(env, de, { type: 'text', text: { body: `Obrigado, ${String(p.nome).split(' ')[0]}! Sua escala está confirmada.` } }); } catch (e) { console.error('resposta whats', e.message); }
      }
    }
  }
  return new Response('ok');
}

// ---------- administração da NEXA ----------
function exigirAdmin(request, env) {
  if (!env.ADMIN_TOKEN) throw new Erro(503, 'O Worker não encontrou o segredo ADMIN_TOKEN. Confira o nome e se ele está em Settings → Variables and Secrets (não em Build).');
  if (String(env.ADMIN_TOKEN).length < 16) throw new Erro(503, `O segredo ADMIN_TOKEN tem ${String(env.ADMIN_TOKEN).length} caracteres. Use pelo menos 16.`);
  if (!iguais(request.headers.get('x-admin-token') || '', env.ADMIN_TOKEN)) throw new Erro(401, 'Senha de administração incorreta.');
}
async function apiAdmin(request, env, rota) {
  exigirAdmin(request, env);
  if (rota === 'resumo' && request.method === 'GET') {
    const [orgs, usuarios, leads] = await Promise.all([
      rest(env, 'ec_orgs?select=id,nome,tipo,plano,marca,criado_em,ec_empresas(id,nome),ec_membros(user_id,papel,nome)&order=criado_em.desc'),
      listarUsuarios(env),
      rest(env, "leads_inbound?produto=eq.Escala%20Certa&select=id,criado_em,nome,email,whatsapp,empresa,cargo,funcionarios,canal,rastreio&order=criado_em.desc&limit=200"),
    ]);
    const email = Object.fromEntries(usuarios.map((u) => [u.id, u.email]));
    for (const o of orgs) for (const m of o.ec_membros) m.email = email[m.user_id] || '?';
    return json({ orgs, leads, whatsapp: whatsappLigado(env) });
  }
  let corpo = {};
  if (request.method === 'POST') { try { corpo = await request.json(); } catch { return json({ erro: 'Pedido inválido.' }, 400); } }
  if (rota === 'orgs' && request.method === 'POST') {
    const nome = texto(corpo.nome, 120);
    if (!nome) return json({ erro: 'Informe o nome.' }, 400);
    const tipo = corpo.tipo === 'escritorio' ? 'escritorio' : 'empresa';
    const [org] = await rest(env, 'ec_orgs', { method: 'POST', prefer: 'return=representation', body: { nome, tipo, plano: texto(corpo.plano, 40) || 'piloto', marca: tipo === 'escritorio' ? { nome } : {} } });
    return json({ org });
  }
  if (rota === 'acessos' && request.method === 'POST') {
    const email = texto(corpo.email, 160).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ erro: 'E-mail inválido.' }, 400);
    if (!/^[0-9a-f-]{36}$/.test(String(corpo.orgId))) return json({ erro: 'Escolha a organização.' }, 400);
    const usuarios = await listarUsuarios(env);
    let u = usuarios.find((x) => (x.email || '').toLowerCase() === email);
    let senha = null;
    if (!u) {
      senha = senhaAleatoria();
      u = await authAdmin(env, 'users', { method: 'POST', body: { email, password: senha, email_confirm: true, user_metadata: { nome: texto(corpo.nome, 120), produto: 'escala-certa' } } });
    }
    await rest(env, 'ec_membros?on_conflict=org_id,user_id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { org_id: corpo.orgId, user_id: u.id, papel: corpo.papel === 'gestor' ? 'gestor' : 'admin', nome: texto(corpo.nome, 120) || null },
    });
    return json({ email, senha, jaExistia: !senha });
  }
  if (rota === 'senha' && request.method === 'POST') {
    const email = texto(corpo.email, 160).toLowerCase();
    const u = (await listarUsuarios(env)).find((x) => (x.email || '').toLowerCase() === email);
    if (!u) return json({ erro: 'Não existe acesso com esse e-mail.' }, 404);
    const membro = await rest(env, `ec_membros?user_id=eq.${u.id}&select=org_id&limit=1`);
    if (!membro.length) return json({ erro: 'Esse e-mail não é de um cliente da Escala Certa.' }, 403);
    const senha = senhaAleatoria();
    await authAdmin(env, `users/${u.id}`, { method: 'PUT', body: { password: senha } });
    return json({ email, senha });
  }
  return json({ erro: 'Rota desconhecida.' }, 404);
}

// ---------- roteamento ----------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      if (p === '/api/lead') {
        if (request.method !== 'POST') return json({ erro: 'Use POST.' }, 405);
        return await receberLead(request, env);
      }
      let m = p.match(/^\/api\/funcionario\/([a-f0-9]{32})(?:\/(confirmar|troca))?$/);
      if (m) return await apiFuncionario(request, env, m[1], m[2]);
      if (p === '/api/whatsapp/enviar' && request.method === 'POST') return await apiEnviarEscala(request, env);
      if (p === '/api/whatsapp/webhook') return await webhookWhats(request, env);
      m = p.match(/^\/api\/admin\/(resumo|orgs|acessos|senha)$/);
      if (m) return await apiAdmin(request, env, m[1]);
      if (p.startsWith('/api/')) return json({ erro: 'Rota desconhecida.' }, 404);
      if (/^\/e\/[a-f0-9]{32}\/?$/.test(p)) {
        const r = await env.ASSETS.fetch(new Request(new URL('/funcionario/', url), request));
        return new Response(r.body, { status: r.status, headers: { ...Object.fromEntries(r.headers), 'x-robots-tag': 'noindex', 'cache-control': 'no-store' } });
      }
      return env.ASSETS.fetch(request);
    } catch (e) {
      if (e instanceof Erro) return json({ erro: e.message }, e.status);
      console.error(e);
      return json({ erro: 'Erro inesperado. Tente de novo.' }, 500);
    }
  },
};
