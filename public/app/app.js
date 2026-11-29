// Painel da Escala Certa. Sem build: módulos ES servidos direto pelo Worker.
import { SUPABASE_URL, SUPABASE_CHAVE_PUBLICA } from './config.js';
import {
  gerarEscala, avaliarEscala, trocarFolga, melhorTurnoNoDia, regrasPadrao, FASES, DIAS_CURTOS,
  segundaDaSemana, somaDias, diaSemana, formatarDia, formatarHoras, duracaoTurno,
} from '../motor.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICA, {
  auth: { persistSession: true, storageKey: 'ec-auth', autoRefreshToken: true },
});

const raiz = document.getElementById('raiz');
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];
const S = { usuario: null, membros: [], org: null, papel: null, empresas: [], empresa: null, turnos: [], demanda: [], funcionarios: [], feriados: [], trocasPendentes: 0 };

// ---------- utilidades ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;
const dm = (iso) => { const [, m, d] = String(iso).split('-'); return `${d}/${m}`; };
const dma = (iso) => { const [a, m, d] = String(iso).split('-'); return `${d}/${m}/${a}`; };
const hoje = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const digitos = (v) => String(v || '').replace(/\D/g, '');

function toast(msg, erro = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (erro ? ' erro' : '');
  el.textContent = msg;
  document.getElementById('aviso').append(el);
  setTimeout(() => el.remove(), erro ? 6000 : 3500);
}
function falhou(e, contexto) {
  console.error(contexto, e);
  toast(`${contexto}: ${e?.message || e}`, true);
}
async function q(promessa, contexto) {
  const { data, error } = await promessa;
  if (error) throw new Error(`${contexto}: ${error.message}`);
  return data;
}

// diálogo com formulário; resolve com FormData ou null
function dialogo(html, { titulo, confirmar = 'Salvar', perigo = false, aoAbrir } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog" novalidate>
      ${titulo ? `<h2>${esc(titulo)}</h2>` : ''}
      ${html}
      <p class="msg-dlg muted" role="status"></p>
      <div class="acoes" style="justify-content:flex-end">
        <button class="btn sec" value="cancelar" type="button" data-fechar>Cancelar</button>
        <button class="btn${perigo ? ' perigo' : ''}" value="ok" type="submit">${esc(confirmar)}</button>
      </div></form>`;
    document.body.append(d);
    const form = d.querySelector('form');
    d.querySelector('[data-fechar]').onclick = () => { d.close(); };
    d.addEventListener('close', () => { d.remove(); resolve(d.returnValue === 'ok' ? d._dados : null); });
    form.addEventListener('submit', (e) => {
      const obrig = [...form.querySelectorAll('[required]')].find((i) => !String(i.value).trim());
      if (obrig) { e.preventDefault(); d.querySelector('.msg-dlg').textContent = 'Preencha os campos obrigatórios.'; obrig.focus(); return; }
      d._dados = new FormData(form);
      d.returnValue = 'ok';
    });
    if (aoAbrir) aoAbrir(d);
    d.showModal();
  });
}
const confirmar = (texto, botao = 'Confirmar', perigo = false) => dialogo(`<p>${texto}</p>`, { confirmar: botao, perigo }).then((r) => r !== null);

// ---------- dados ----------
function config() {
  return { diasAbertos: [1, 2, 3, 4, 5, 6], fase: 'dez2027', encargos: 0.4, abreFeriados: false, domingoACada: 3, ...(S.empresa?.config || {}) };
}
function montarEntrada(inicio, semanas, fase) {
  const c = config();
  return {
    inicio, semanas,
    diasAbertos: c.diasAbertos,
    encargos: c.encargos,
    regras: { ...regrasPadrao(fase || c.fase), abreFeriados: !!c.abreFeriados, domingoACada: Number(c.domingoACada) || 3 },
    turnos: S.turnos.map((t) => ({ id: t.id, nome: t.nome, inicio: t.inicio, fim: t.fim, intervaloMin: t.intervalo_min })),
    demanda: S.demanda.map((d) => ({ dia: d.dia, turno: d.turno_id, cargo: d.cargo || null, minimo: d.minimo })),
    funcionarios: S.funcionarios.map((f) => ({
      id: f.id, nome: f.nome, cargo: f.cargo || null, salario: f.salario, jornadaSemanal: f.jornada_semanal,
      domingoQuinzenal: f.domingo_quinzenal, indisponivel: f.indisponivel, folgaPreferida: f.folga_preferida,
      turnos: f.turnos, ausencias: f.ausencias,
    })),
    feriados: S.feriados.map((f) => ({ data: f.data, nome: f.nome })),
  };
}
function resumoDe(r) {
  return { erros: r.erros, avisos: r.avisos, buracos: r.buracos.length, horasFaltando: r.custo.horasFaltando, custoHoraExtraMes: Math.round(r.custo.custoHoraExtraMes), aproveitamento: r.custo.aproveitamento };
}

async function carregarConta() {
  const { data: { user } } = await sb.auth.getUser();
  S.usuario = user;
  if (!user) return false;
  S.membros = await q(sb.from('ec_membros').select('org_id, papel, nome, ec_orgs(*)').eq('user_id', user.id), 'Conta');
  if (!S.membros.length) return true;
  let orgId = null;
  try { orgId = localStorage.getItem('ec-org'); } catch {}
  const m = S.membros.find((x) => x.org_id === orgId) || S.membros[0];
  S.org = m.ec_orgs; S.papel = m.papel;
  aplicarMarca();
  await carregarEmpresas();
  return true;
}
async function carregarEmpresas() {
  S.empresas = await q(sb.from('ec_empresas').select('*').eq('org_id', S.org.id).order('nome'), 'Empresas');
  let id = null;
  try { id = localStorage.getItem('ec-empresa'); } catch {}
  S.empresa = S.empresas.find((e) => e.id === id) || S.empresas[0] || null;
  if (S.empresa) await carregarEmpresa();
}
async function carregarEmpresa() {
  const id = S.empresa.id;
  try { localStorage.setItem('ec-empresa', id); } catch {}
  const [turnos, demanda, funcionarios, feriados, trocas] = await Promise.all([
    q(sb.from('ec_turnos').select('*').eq('empresa_id', id).order('ordem').order('inicio'), 'Turnos'),
    q(sb.from('ec_demanda').select('*').eq('empresa_id', id), 'Movimento'),
    q(sb.from('ec_funcionarios').select('*').eq('empresa_id', id).eq('ativo', true).order('nome'), 'Equipe'),
    q(sb.from('ec_feriados').select('*').eq('empresa_id', id).order('data'), 'Feriados'),
    q(sb.from('ec_trocas').select('id, ec_escalas!inner(empresa_id)').eq('ec_escalas.empresa_id', id).eq('status', 'pendente'), 'Trocas'),
  ]);
  Object.assign(S, { turnos, demanda, funcionarios, feriados, trocasPendentes: trocas.length });
}
function aplicarMarca() {
  const cor = S.org?.marca?.cor;
  if (cor && /^#[0-9a-f]{6}$/i.test(cor)) {
    document.documentElement.style.setProperty('--accent', cor);
    document.documentElement.style.setProperty('--accent-soft', cor + '22');
  }
}
const ehEscritorio = () => S.org?.tipo === 'escritorio';

// ---------- casca ----------
function casca(rota, conteudo) {
  const nome = S.org?.marca?.nome || S.org?.nome || 'Escala Certa';
  const itens = [
    ['escalas', '#/escalas', 'Escalas', S.trocasPendentes],
    ['equipe', '#/equipe', 'Equipe'],
    ['turnos', '#/turnos', 'Turnos e movimento'],
    ['config', '#/config', 'Configurações'],
  ];
  if (ehEscritorio()) itens.unshift(['empresas', '#/empresas', 'Empresas clientes']);
  raiz.innerHTML = `<div class="casca">
    <aside class="lateral">
      <div class="logo">${esc(nome)}<small>${S.org?.marca?.nome ? 'com Escala Certa' : 'um produto NEXA'}</small></div>
      ${S.membros.length > 1 ? `<div class="campo"><label for="sel-org">Organização</label><select id="sel-org">${S.membros.map((m) => `<option value="${m.org_id}" ${m.org_id === S.org.id ? 'selected' : ''}>${esc(m.ec_orgs.nome)}</option>`).join('')}</select></div>` : ''}
      ${ehEscritorio() && S.empresas.length ? `<div class="campo"><label for="sel-empresa">Empresa</label><select id="sel-empresa">${S.empresas.map((e) => `<option value="${e.id}" ${e.id === S.empresa?.id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select></div>` : ''}
      <nav class="nav">${itens.map(([k, href, txt, n]) => `<a href="${href}" ${rota === k ? 'aria-current="page"' : ''}><span>${txt}</span>${n ? `<span class="selo-n" title="Trocas de folga esperando você">${n}</span>` : ''}</a>`).join('')}</nav>
      <div class="rodape-lat"><span>${esc(S.usuario?.email)}</span><a href="#/sair">Sair</a></div>
    </aside>
    <main class="principal">${conteudo}</main></div>`;
  const so = document.getElementById('sel-org');
  if (so) so.onchange = async () => { try { localStorage.setItem('ec-org', so.value); localStorage.removeItem('ec-empresa'); } catch {} await iniciar(); };
  const se = document.getElementById('sel-empresa');
  if (se) se.onchange = async () => { S.empresa = S.empresas.find((e) => e.id === se.value); await carregarEmpresa(); rotear(); };
}

// ---------- login ----------
function telaLogin(msg = '') {
  raiz.innerHTML = `<div class="login"><form class="cartao" id="f-login" novalidate>
    <div class="logo" style="font-family:var(--display);font-weight:800;font-size:1.4rem">Escala Certa<small style="display:block;font:500 .8rem var(--body);color:var(--muted)">um produto NEXA</small></div>
    <h1 style="font-size:1.3rem">Entrar no painel</h1>
    <div class="campo"><label for="email">E-mail</label><input id="email" type="email" autocomplete="email" required></div>
    <div class="campo"><label for="senha">Senha</label><input id="senha" type="password" autocomplete="current-password" required></div>
    <button class="btn" type="submit">Entrar</button>
    <p class="muted" id="msg-login" role="status">${esc(msg)}</p>
    <p class="muted" style="font-size:.85rem">Ainda não tem acesso? <a href="/#lista">Entre na lista de lançamento</a>. Esqueceu a senha? Fale com a NEXA pelo WhatsApp de atendimento.</p>
  </form></div>`;
  document.getElementById('f-login').onsubmit = async (e) => {
    e.preventDefault();
    const m = document.getElementById('msg-login');
    m.textContent = 'Entrando…';
    const { error } = await sb.auth.signInWithPassword({ email: document.getElementById('email').value.trim(), password: document.getElementById('senha').value });
    if (error) { m.textContent = 'E-mail ou senha não conferem.'; return; }
    await iniciar();
  };
}

// ---------- empresas ----------
function formEmpresaHtml(e = {}) {
  const c = { diasAbertos: [1, 2, 3, 4, 5, 6], ...(e.config || {}) };
  return `<div class="campo"><label for="e-nome">Nome da empresa</label><input id="e-nome" name="nome" required value="${esc(e.nome)}"></div>
  <div class="grade3"><div class="campo"><label for="e-cidade">Cidade</label><input id="e-cidade" name="cidade" value="${esc(e.cidade)}"></div>
  <div class="campo"><label for="e-uf">UF</label><input id="e-uf" name="uf" maxlength="2" value="${esc(e.uf)}"></div>
  <div class="campo"><label for="e-seg">Segmento</label><input id="e-seg" name="segmento" placeholder="Ex.: supermercado" value="${esc(e.segmento)}"></div></div>
  <div class="campo"><span class="rot">Dias em que abre</span><div class="dias-sel">${ORDEM_DIAS.map((d) => `<label><input type="checkbox" name="dia" value="${d}" ${c.diasAbertos.includes(d) ? 'checked' : ''}>${DIAS_CURTOS[d]}</label>`).join('')}</div></div>`;
}
async function criarEmpresa(fd) {
  const dias = fd.getAll('dia').map(Number);
  const emp = await q(sb.from('ec_empresas').insert({
    org_id: S.org.id, nome: fd.get('nome').trim(), cidade: fd.get('cidade') || null, uf: (fd.get('uf') || '').toUpperCase() || null, segmento: fd.get('segmento') || null,
    config: { diasAbertos: dias, fase: 'dez2027', encargos: 0.4, abreFeriados: false, domingoACada: 3 },
  }).select().single(), 'Criar empresa');
  const turnos = await q(sb.from('ec_turnos').insert([
    { empresa_id: emp.id, nome: 'Manhã', inicio: '08:00', fim: '16:20', intervalo_min: 60, ordem: 1 },
    { empresa_id: emp.id, nome: 'Tarde', inicio: '13:40', fim: '22:00', intervalo_min: 60, ordem: 2 },
  ]).select(), 'Turnos iniciais');
  const dem = [];
  for (const d of dias) for (const t of turnos) dem.push({ empresa_id: emp.id, dia: d, turno_id: t.id, minimo: 2 });
  if (dem.length) await q(sb.from('ec_demanda').insert(dem), 'Movimento inicial');
  try { localStorage.setItem('ec-empresa', emp.id); } catch {}
  return emp;
}
function telaPrimeiraEmpresa() {
  raiz.innerHTML = `<div class="login"><form class="cartao" id="f-emp" novalidate style="max-width:560px">
    <h1 style="font-size:1.3rem">${ehEscritorio() ? 'Cadastre o primeiro cliente' : 'Vamos começar pela sua empresa'}</h1>
    <p class="muted">Depois você ajusta turnos, movimento e equipe. Criamos dois turnos de exemplo para você editar.</p>
    ${formEmpresaHtml()}<button class="btn" type="submit">Continuar</button></form></div>`;
  document.getElementById('f-emp').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (!String(fd.get('nome')).trim()) return toast('Informe o nome da empresa.', true);
    try { await criarEmpresa(fd); await carregarEmpresas(); location.hash = '#/equipe'; rotear(); } catch (err) { falhou(err, 'Não deu para criar a empresa'); }
  };
}
async function viewEmpresas() {
  const contagem = await q(sb.from('ec_funcionarios').select('empresa_id').in('empresa_id', S.empresas.map((e) => e.id)).eq('ativo', true), 'Equipes');
  const n = {};
  for (const f of contagem) n[f.empresa_id] = (n[f.empresa_id] || 0) + 1;
  casca('empresas', `<div class="topo"><div class="t"><h1>Empresas clientes</h1><p class="muted">Cada cliente tem equipe, turnos e escalas próprios.</p></div>
    <div class="acoes"><button class="btn" data-acao="nova-empresa">Adicionar cliente</button></div></div>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Empresa</th><th>Cidade</th><th>Segmento</th><th>Pessoas</th><th></th></tr></thead><tbody>
    ${S.empresas.map((e) => `<tr><td><b>${esc(e.nome)}</b></td><td>${esc([e.cidade, e.uf].filter(Boolean).join('/'))}</td><td>${esc(e.segmento)}</td><td class="tnum">${n[e.id] || 0}</td>
      <td><button class="btn sec peq" data-acao="abrir-empresa" data-id="${e.id}">Abrir</button></td></tr>`).join('')}
    </tbody></table></div>`);
}

// ---------- escalas ----------
async function viewEscalas() {
  const escalas = await q(sb.from('ec_escalas').select('id, inicio, semanas, fase, status, resumo, atualizado_em').eq('empresa_id', S.empresa.id).order('inicio', { ascending: false }).limit(50), 'Escalas');
  const pronto = S.funcionarios.length && S.turnos.length;
  casca('escalas', `<div class="topo"><div class="t"><h1>Escalas</h1><p class="muted">${esc(S.empresa.nome)} · ${S.funcionarios.length} pessoas na equipe</p></div>
    <div class="acoes"><button class="btn" data-acao="nova-escala" ${pronto ? '' : 'disabled'}>Nova escala</button></div></div>
    ${pronto ? '' : `<div class="cartao"><h2>Falta pouco para a primeira escala</h2><p class="muted">Cadastre ${S.funcionarios.length ? '' : 'a <a href="#/equipe">equipe</a>'}${!S.funcionarios.length && !S.turnos.length ? ' e ' : ''}${S.turnos.length ? '' : 'os <a href="#/turnos">turnos</a>'}. Depois é só clicar em Nova escala.</p></div>`}
    ${escalas.length ? `<div class="rolagem"><table class="tabela"><thead><tr><th>Período</th><th>Regra</th><th>Situação</th><th>Problemas de lei</th><th>Buracos</th><th>Hora extra estimada</th><th></th></tr></thead><tbody>
      ${escalas.map((s) => {
        const fim = somaDias(s.inicio, s.semanas * 7 - 1);
        const r = s.resumo || {};
        return `<tr><td><b>${dma(s.inicio)} a ${dma(fim)}</b></td><td>${esc(FASES[s.fase]?.nome || s.fase)}</td>
        <td>${s.status === 'publicada' ? '<span class="pilula ok">publicada</span>' : s.status === 'arquivada' ? '<span class="pilula">arquivada</span>' : '<span class="pilula alerta">rascunho</span>'}</td>
        <td>${r.erros ? `<span class="pilula erro">${r.erros}</span>` : '<span class="pilula ok">nenhum</span>'}</td>
        <td class="tnum">${r.buracos || 0}</td><td class="tnum">${brl(r.custoHoraExtraMes)}/mês</td>
        <td><a class="btn sec peq" href="#/escala/${s.id}">Abrir</a></td></tr>`;
      }).join('')}</tbody></table></div>`
      : pronto ? '<div class="cartao vazio"><p>Nenhuma escala ainda.</p><p>Clique em <b>Nova escala</b>: o sistema monta o mês inteiro dentro da lei em segundos.</p></div>' : ''}`);
}
async function novaEscala() {
  const c = config();
  const proxSeg = segundaDaSemana(somaDias(hoje(), 7));
  const fd = await dialogo(`
    <div class="campo"><label for="n-ini">Começa na semana de</label><input id="n-ini" name="inicio" type="date" required value="${proxSeg}"><span class="ajuda">A escala sempre começa na segunda-feira da semana escolhida.</span></div>
    <div class="grade2"><div class="campo"><label for="n-sem">Semanas</label><select id="n-sem" name="semanas">${[1, 2, 3, 4, 5, 6].map((n) => `<option ${n === 4 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="campo"><label for="n-fase">Regra</label><select id="n-fase" name="fase">${Object.entries(FASES).map(([k, f]) => `<option value="${k}" ${k === c.fase ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select></div></div>`,
  { titulo: 'Nova escala', confirmar: 'Gerar escala' });
  if (!fd) return;
  const inicio = segundaDaSemana(fd.get('inicio'));
  const semanas = Number(fd.get('semanas'));
  const fase = fd.get('fase');
  try {
    const r = gerarEscala(montarEntrada(inicio, semanas, fase));
    const nova = await q(sb.from('ec_escalas').insert({ empresa_id: S.empresa.id, inicio, semanas, fase, alocacoes: r.alocacoes, resumo: resumoDe(r) }).select('id').single(), 'Salvar escala');
    toast(r.erros ? `Escala gerada com ${r.erros} ponto(s) a revisar.` : 'Escala gerada dentro da lei.');
    location.hash = `#/escala/${nova.id}`;
  } catch (e) { falhou(e, 'Não deu para gerar a escala'); }
}

// editor
const ED = { escala: null, alocacoes: null, sujo: false, r: null, entrada: null, confirmacoes: [], trocas: [], envios: [] };

async function viewEscala(id) {
  const escala = await q(sb.from('ec_escalas').select('*').eq('id', id).maybeSingle(), 'Escala');
  if (!escala) { casca('escalas', '<div class="cartao vazio">Escala não encontrada.</div>'); return; }
  if (escala.empresa_id !== S.empresa?.id) {
    const emp = S.empresas.find((e) => e.id === escala.empresa_id);
    if (emp) { S.empresa = emp; await carregarEmpresa(); }
  }
  const [confirmacoes, trocas, envios] = await Promise.all([
    q(sb.from('ec_confirmacoes').select('*').eq('escala_id', id), 'Confirmações'),
    q(sb.from('ec_trocas').select('*').eq('escala_id', id).order('criado_em', { ascending: false }), 'Trocas'),
    q(sb.from('ec_envios').select('*').eq('escala_id', id).order('criado_em', { ascending: false }), 'Envios'),
  ]);
  Object.assign(ED, { escala, alocacoes: JSON.parse(JSON.stringify(escala.alocacoes || {})), sujo: false, confirmacoes, trocas, envios });
  ED.entrada = montarEntrada(escala.inicio, escala.semanas, escala.fase);
  // quem entrou na equipe depois da escala aparece com folga em todos os dias
  for (const f of ED.entrada.funcionarios) if (!ED.alocacoes[f.id]) ED.alocacoes[f.id] = {};
  desenharEscala();
}

function desenharEscala(manterRolagem = false) {
  const rolX = manterRolagem ? document.querySelector('.rolagem.grade-escala')?.scrollLeft : 0;
  const { escala, entrada } = ED;
  const pessoas = entrada.funcionarios;
  for (const f of pessoas) for (const d of somaDiasLista(escala.inicio, escala.semanas * 7)) if (!ED.alocacoes[f.id][d]) ED.alocacoes[f.id][d] = { folga: true, motivo: 'folga' };
  const r = avaliarEscala(entrada, ED.alocacoes);
  ED.r = r;
  const dias = r.periodo.dias;
  const turnoPorId = Object.fromEntries(entrada.turnos.map((t) => [t.id, t]));
  const errosCel = new Set(r.violacoes.filter((v) => v.severidade === 'erro' && v.funcionarioId).map((v) => `${v.funcionarioId}|${v.data}`));
  const aberto = (d) => entrada.diasAbertos.includes(diaSemana(d)) && (entrada.regras.abreFeriados || !r.feriados[d]);
  const conf = new Set(ED.confirmacoes.map((c) => c.funcionario_id));
  const publicada = escala.status === 'publicada';
  const pend = ED.trocas.filter((t) => t.status === 'pendente');
  const nomeF = Object.fromEntries(pessoas.map((f) => [f.id, f.nome]));
  const sigla = (t) => (t.nome || '?').slice(0, 3);

  const cab = `<tr><th class="nome">Pessoa</th>${dias.map((d) => `<th class="${diaSemana(d) === 0 ? 'dom' : ''} ${r.feriados[d] ? 'fer' : ''}" title="${esc(r.feriados[d] || '')}">${DIAS_CURTOS[diaSemana(d)]}<small>${dm(d)}</small></th>`).join('')}<th class="horas">h/sem</th></tr>`;
  const linhas = pessoas.map((f) => {
    const p = r.porPessoa[f.id];
    const maxH = Math.max(...p.horasSemana);
    return `<tr><td class="nome" title="${esc(f.nome)}">${esc(f.nome)}<small>${esc(f.cargo || '')}${conf.has(f.id) ? ' · confirmou' : ''}</small></td>
    ${dias.map((d) => {
      const c = ED.alocacoes[f.id][d] || {};
      const t = c.turno ? turnoPorId[c.turno] : null;
      const cls = t ? 'trab' : aberto(d) ? 'folga' : 'fechado';
      const err = errosCel.has(`${f.id}|${d}`) ? ' err' : '';
      const tip = t ? `${t.nome} ${t.inicio}–${t.fim}` : c.motivo && c.motivo !== 'folga' ? c.motivo : 'folga';
      return `<td><button class="cel ${cls}${err}" data-acao="cel" data-f="${f.id}" data-d="${d}" title="${esc(tip)}" ${escala.status === 'arquivada' ? 'disabled' : ''}>${t ? esc(sigla(t)) : 'F'}</button></td>`;
    }).join('')}
    <td class="horas" title="${p.horasSemana.map((h, i) => `semana ${i + 1}: ${formatarHoras(h)}`).join('\n')}">${formatarHoras(maxH)}</td></tr>`;
  }).join('');
  const cob = entrada.turnos.map((t, i) => `<tr class="${i === 0 ? 'sep' : ''}"><td class="nome"><b>${esc(t.nome)}</b><small>cobertura (tem/mín.)</small></td>${dias.map((d) => {
    const c = r.cobertura[d]?.[t.id] || { tem: 0, minimo: 0 };
    if (!c.minimo && !c.tem) return '<td class="cob muted">·</td>';
    return `<td class="cob ${c.tem < c.minimo ? 'falta' : 'ok'}">${c.tem}/${c.minimo}</td>`;
  }).join('')}<td></td></tr>`).join('');

  const erros = r.violacoes.filter((v) => v.severidade === 'erro');
  const avisos = r.violacoes.filter((v) => v.severidade === 'aviso');
  const fim = r.periodo.fim;

  casca('escalas', `<div class="topo"><div class="t"><a href="#/escalas" class="muted nao-imprimir">← Escalas</a>
      <h1>Escala de ${dm(escala.inicio)} a ${dma(fim)}</h1>
      <p class="muted">${esc(S.empresa.nome)} · ${esc(FASES[escala.fase]?.nome || escala.fase)} · ${publicada ? '<span class="pilula ok">publicada</span>' : escala.status === 'arquivada' ? '<span class="pilula">arquivada</span>' : '<span class="pilula alerta">rascunho</span>'}</p></div>
    <div class="acoes">
      ${ED.sujo ? '<button class="btn" data-acao="salvar">Salvar mudanças</button>' : ''}
      ${escala.status === 'rascunho' ? '<button class="btn sec" data-acao="regerar">Gerar de novo</button><button class="btn" data-acao="publicar">Publicar</button>' : ''}
      ${publicada ? '<button class="btn sec" data-acao="arquivar">Arquivar</button>' : ''}
      <button class="btn sec" data-acao="imprimir">Imprimir</button>
      <button class="btn perigo" data-acao="excluir-escala">Excluir</button>
    </div></div>
    <div class="numeros">
      <div class="numero ${erros.length ? 'erro' : 'ok'}"><span class="k">Problemas de lei</span><span class="v">${erros.length || 'nenhum'}</span></div>
      <div class="numero"><span class="k">Buracos de cobertura</span><span class="v">${r.buracos.length}</span><span class="k">${formatarHoras(r.custo.horasFaltando)} no período</span></div>
      <div class="numero"><span class="k">Hora extra para cobrir</span><span class="v">${brl(r.custo.custoHoraExtraMes)}</span><span class="k">por mês, estimado</span></div>
      <div class="numero"><span class="k">Horas da equipe usadas</span><span class="v">${pct(r.custo.aproveitamento)}</span><span class="k">do contratado</span></div>
    </div>
    ${pend.length ? `<div class="cartao nao-imprimir"><h2>Pedidos de troca de folga</h2>${pend.map((t) => `<div class="acoes" style="justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:10px">
      <span><b>${esc(nomeF[t.funcionario_id] || 'Alguém')}</b> quer folgar em <b>${formatarDia(t.dia_vira_folga)}</b> e trabalhar em <b>${formatarDia(t.dia_vira_trabalho)}</b>${t.motivo ? ` · “${esc(t.motivo)}”` : ''}</span>
      <span class="acoes"><button class="btn peq" data-acao="aprovar-troca" data-id="${t.id}">Aprovar</button><button class="btn sec peq" data-acao="recusar-troca" data-id="${t.id}">Recusar</button></span></div>`).join('')}</div>` : ''}
    <div class="rolagem grade-escala"><table class="escala"><thead>${cab}</thead><tbody>${linhas}${cob}</tbody></table></div>
    <p class="muted nao-imprimir" style="font-size:.85rem">Clique em um dia para trocar o turno ou dar folga. Bordas vermelhas marcam problemas de lei. Os números mudam na hora.</p>
    <div class="grade2 nao-imprimir">
      <div class="cartao"><h2>Problemas de lei ${erros.length ? `<span class="pilula erro">${erros.length}</span>` : '<span class="pilula ok">nenhum</span>'}</h2>
        ${erros.length ? `<ul class="lista-v">${erros.map((v) => `<li class="erro">${esc(v.mensagem)}</li>`).join('')}</ul>` : '<p class="muted">Jornada, folgas, domingos, descanso entre turnos e dias seguidos estão dentro da regra escolhida.</p>'}</div>
      <div class="cartao"><h2>Avisos ${avisos.length ? `<span class="pilula alerta">${avisos.length}</span>` : ''}</h2>
        ${avisos.length ? `<ul class="lista-v">${avisos.map((v) => `<li class="aviso">${esc(v.mensagem)}</li>`).join('')}</ul>` : '<p class="muted">Cobertura completa em todos os turnos.</p>'}</div>
    </div>
    ${publicada ? painelEnvio() : ''}`);
  if (manterRolagem) { const g = document.querySelector('.rolagem.grade-escala'); if (g) g.scrollLeft = rolX; }
}
function somaDiasLista(inicio, n) { return Array.from({ length: n }, (_, i) => somaDias(inicio, i)); }

function linkFuncionario(f) { return `${location.origin}/e/${f.token}`; }
function mensagemWhats(f) {
  const fim = somaDias(ED.escala.inicio, ED.escala.semanas * 7 - 1);
  const primeiro = String(f.nome).split(' ')[0];
  const quem = S.org?.marca?.nome && ehEscritorio() ? S.empresa.nome : S.empresa.nome;
  return `Olá, ${primeiro}! Sua escala na ${quem} de ${dm(ED.escala.inicio)} a ${dm(fim)} está pronta. Veja seus turnos e confirme por aqui: ${linkFuncionario(f)}`;
}
function linkWhats(f) {
  let n = digitos(f.whatsapp);
  if (!n) return null;
  if (!(n.startsWith('55') && n.length >= 12)) n = '55' + n;
  return `https://wa.me/${n}?text=${encodeURIComponent(mensagemWhats(f))}`;
}
function painelEnvio() {
  const conf = Object.fromEntries(ED.confirmacoes.map((c) => [c.funcionario_id, c]));
  const env = {};
  for (const e of ED.envios) if (!env[e.funcionario_id]) env[e.funcionario_id] = e;
  const todos = S.funcionarios;
  const ok = todos.filter((f) => conf[f.id]).length;
  return `<div class="cartao nao-imprimir"><div class="topo"><div class="t"><h2>Enviar para a equipe</h2><p class="muted">${ok} de ${todos.length} confirmaram. Cada pessoa recebe um link só dela, sem precisar instalar nada.</p></div>
    <div class="acoes"><button class="btn" data-acao="enviar-api">Enviar a todos pelo WhatsApp</button></div></div>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Pessoa</th><th>WhatsApp</th><th>Situação</th><th></th></tr></thead><tbody>
    ${todos.map((f) => {
      const w = linkWhats(f);
      const c = conf[f.id];
      const e = env[f.id];
      return `<tr><td><b>${esc(f.nome)}</b></td><td class="tnum">${esc(f.whatsapp || '—')}</td>
      <td>${c ? `<span class="pilula ok">confirmou ${new Date(c.confirmado_em).toLocaleDateString('pt-BR')}</span>` : e ? `<span class="pilula ${e.status === 'enviado' ? 'azul' : 'erro'}" title="${esc(e.erro || '')}">${e.status === 'enviado' ? 'enviado' : 'falhou'}</span>` : '<span class="pilula">não enviado</span>'}</td>
      <td class="acoes">${w ? `<a class="btn sec peq" href="${esc(w)}" target="_blank" rel="noopener" data-acao="registrar-link" data-id="${f.id}">Abrir no WhatsApp</a>` : '<span class="muted">sem WhatsApp</span>'}
      <button class="btn sec peq" data-acao="copiar-link" data-id="${f.id}">Copiar link</button></td></tr>`;
    }).join('')}</tbody></table></div></div>`;
}

function abrirMenuCelula(botao) {
  document.querySelector('.menu-cel')?.remove();
  const fid = botao.dataset.f, d = botao.dataset.d;
  const atual = ED.alocacoes[fid][d] || {};
  const m = document.createElement('div');
  m.className = 'menu-cel';
  m.innerHTML = `${ED.entrada.turnos.map((t) => `<button data-t="${t.id}">${atual.turno === t.id ? '✓ ' : ''}${esc(t.nome)}<small>${t.inicio}–${t.fim} · ${formatarHoras(duracaoTurno(t))}</small></button>`).join('')}
    <button data-t="">${atual.turno ? '' : '✓ '}Folga</button>`;
  document.body.append(m);
  const rc = botao.getBoundingClientRect();
  const alt = m.offsetHeight, larg = m.offsetWidth;
  m.style.left = `${Math.min(window.innerWidth - larg - 8, Math.max(8, rc.left))}px`;
  m.style.top = `${rc.bottom + alt + 8 > window.innerHeight ? Math.max(8, rc.top - alt - 4) : rc.bottom + 4}px`;
  m.querySelector('button').focus();
  m.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    ED.alocacoes[fid][d] = b.dataset.t ? { turno: b.dataset.t } : { folga: true, motivo: 'folga' };
    ED.sujo = true;
    m.remove();
    desenharEscala(true);
  });
  const fechar = (e) => { if (!m.contains(e.target) && e.target !== botao) { m.remove(); document.removeEventListener('mousedown', fechar); } };
  setTimeout(() => document.addEventListener('mousedown', fechar), 0);
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { m.remove(); botao.focus(); } });
}

async function salvarEscala(extra = {}) {
  const r = avaliarEscala(ED.entrada, ED.alocacoes);
  const dados = { alocacoes: ED.alocacoes, resumo: resumoDe(r), atualizado_em: new Date().toISOString(), ...extra };
  const salvo = await q(sb.from('ec_escalas').update(dados).eq('id', ED.escala.id).select().single(), 'Salvar escala');
  ED.escala = salvo; ED.sujo = false;
}

// ---------- equipe ----------
function viewEquipe() {
  const tNome = Object.fromEntries(S.turnos.map((t) => [t.id, t.nome]));
  const resumoRestr = (f) => [
    f.indisponivel?.length ? `não trabalha ${f.indisponivel.map((d) => DIAS_CURTOS[d]).join(', ')}` : '',
    f.turnos?.length ? `só ${f.turnos.map((t) => tNome[t] || '?').join('/')}` : '',
    f.domingo_quinzenal ? 'domingo quinzenal' : '',
    f.ausencias?.length ? `${f.ausencias.length} ausência(s)` : '',
  ].filter(Boolean).join(' · ');
  casca('equipe', `<div class="topo"><div class="t"><h1>Equipe</h1><p class="muted">${esc(S.empresa.nome)} · ${S.funcionarios.length} pessoas</p></div>
    <div class="acoes"><button class="btn sec" data-acao="importar">Importar lista</button><button class="btn" data-acao="nova-pessoa">Adicionar pessoa</button></div></div>
    ${S.funcionarios.length ? `<div class="rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>Cargo</th><th>WhatsApp</th><th>Salário</th><th>Restrições</th><th></th></tr></thead><tbody>
    ${S.funcionarios.map((f) => `<tr><td><b>${esc(f.nome)}</b></td><td>${esc(f.cargo || '')}</td><td class="tnum">${esc(f.whatsapp || '')}</td><td class="tnum">${f.salario ? brl(f.salario) : '—'}</td>
      <td class="muted" style="font-size:.85rem">${esc(resumoRestr(f))}</td>
      <td class="acoes"><button class="btn sec peq" data-acao="editar-pessoa" data-id="${f.id}">Editar</button><button class="btn perigo peq" data-acao="remover-pessoa" data-id="${f.id}">Remover</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="cartao vazio"><p>Ninguém cadastrado ainda.</p><p>Adicione uma pessoa por vez ou cole a lista inteira em <b>Importar lista</b>.</p></div>'}`);
}
async function formPessoa(f = {}) {
  const cargos = [...new Set(S.funcionarios.map((x) => x.cargo).filter(Boolean))];
  const fd = await dialogo(`
    <div class="grade2"><div class="campo"><label for="p-nome">Nome</label><input id="p-nome" name="nome" required value="${esc(f.nome)}"></div>
    <div class="campo"><label for="p-cargo">Cargo</label><input id="p-cargo" name="cargo" list="cargos" value="${esc(f.cargo)}" placeholder="Ex.: caixa"><datalist id="cargos">${cargos.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div></div>
    <div class="grade2"><div class="campo"><label for="p-whats">WhatsApp com DDD</label><input id="p-whats" name="whatsapp" type="tel" value="${esc(f.whatsapp)}"></div>
    <div class="campo"><label for="p-sal">Salário</label><input id="p-sal" name="salario" type="number" step="0.01" min="0" value="${esc(f.salario)}"></div></div>
    <div class="campo"><label for="p-jor">Jornada semanal do contrato (horas)</label><input id="p-jor" name="jornada" type="number" step="0.5" min="1" max="44" value="${esc(f.jornada_semanal)}" placeholder="Em branco: a jornada da regra"><span class="ajuda">Use para meio período. Em branco, vale o limite da regra da escala.</span></div>
    <div class="campo"><span class="rot">Não pode trabalhar</span><div class="dias-sel">${ORDEM_DIAS.map((d) => `<label><input type="checkbox" name="indisp" value="${d}" ${f.indisponivel?.includes(d) ? 'checked' : ''}>${DIAS_CURTOS[d]}</label>`).join('')}</div></div>
    <div class="campo"><span class="rot">Prefere folgar</span><div class="dias-sel">${ORDEM_DIAS.map((d) => `<label><input type="checkbox" name="pref" value="${d}" ${f.folga_preferida?.includes(d) ? 'checked' : ''}>${DIAS_CURTOS[d]}</label>`).join('')}</div></div>
    ${S.turnos.length > 1 ? `<div class="campo"><span class="rot">Só faz estes turnos</span><div class="dias-sel">${S.turnos.map((t) => `<label><input type="checkbox" name="turno" value="${t.id}" ${f.turnos?.includes(t.id) ? 'checked' : ''}>${esc(t.nome)}</label>`).join('')}</div><span class="ajuda">Nenhum marcado: faz qualquer turno.</span></div>` : ''}
    <label class="dias-sel" style="gap:8px"><input type="checkbox" name="quinzenal" ${f.domingo_quinzenal ? 'checked' : ''}> Folga de domingo a cada duas semanas (CLT, art. 386)</label>
    <div class="campo"><label for="p-aus">Férias e ausências</label><input id="p-aus" name="ausencias" value="${esc((f.ausencias || []).map(dma).join(', '))}" placeholder="dd/mm/aaaa a dd/mm/aaaa, dd/mm/aaaa"><span class="ajuda">Datas separadas por vírgula. Para um período, use “a”.</span></div>`,
  { titulo: f.id ? 'Editar pessoa' : 'Adicionar pessoa' });
  if (!fd) return;
  let ausencias;
  try { ausencias = lerDatas(fd.get('ausencias')); } catch (e) { return toast(e.message, true); }
  const dados = {
    nome: fd.get('nome').trim(), cargo: fd.get('cargo').trim() || null, whatsapp: fd.get('whatsapp').trim() || null,
    salario: fd.get('salario') ? Number(fd.get('salario')) : null, jornada_semanal: fd.get('jornada') ? Number(fd.get('jornada')) : null,
    indisponivel: fd.getAll('indisp').map(Number), folga_preferida: fd.getAll('pref').map(Number), turnos: fd.getAll('turno'),
    domingo_quinzenal: fd.get('quinzenal') === 'on', ausencias,
  };
  try {
    if (f.id) await q(sb.from('ec_funcionarios').update(dados).eq('id', f.id), 'Salvar pessoa');
    else await q(sb.from('ec_funcionarios').insert({ ...dados, empresa_id: S.empresa.id }), 'Adicionar pessoa');
    await carregarEmpresa(); viewEquipe(); toast('Salvo.');
  } catch (e) { falhou(e, 'Não deu para salvar'); }
}
function lerDatas(texto) {
  const out = new Set();
  const parse = (s) => {
    const m = String(s).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) throw new Error(`Data inválida: “${String(s).trim()}”. Use dd/mm/aaaa.`);
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  };
  for (const parte of String(texto || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [a, b] = parte.split(/\s+a\s+/i);
    if (b) {
      let d = parse(a); const fim = parse(b);
      if (fim < d) throw new Error(`Período ao contrário: ${parte}`);
      let n = 0;
      while (d <= fim && n++ < 400) { out.add(d); d = somaDias(d, 1); }
    } else out.add(parse(a));
  }
  return [...out].sort();
}
async function importar() {
  const fd = await dialogo(`<p class="muted">Uma pessoa por linha: <b>Nome; Cargo; WhatsApp; Salário</b>. Só o nome é obrigatório. Dá para colar direto de uma planilha.</p>
    <textarea name="lista" rows="10" required placeholder="Ana Souza; caixa; 51999990000; 2100&#10;Bruno Lima; vendedor; 51988887777; 2300"></textarea>`, { titulo: 'Importar lista', confirmar: 'Importar' });
  if (!fd) return;
  const linhas = String(fd.get('lista')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const reg = linhas.map((l) => {
    const p = l.split(/[;\t]/).map((s) => s.trim());
    const sal = p[3] ? Number(p[3].replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) : null;
    return { empresa_id: S.empresa.id, nome: p[0], cargo: p[1] || null, whatsapp: p[2] || null, salario: Number.isFinite(sal) && sal > 0 ? sal : null };
  }).filter((x) => x.nome);
  if (!reg.length) return toast('Nenhuma linha com nome.', true);
  try { await q(sb.from('ec_funcionarios').insert(reg), 'Importar'); await carregarEmpresa(); viewEquipe(); toast(`${reg.length} pessoas importadas.`); }
  catch (e) { falhou(e, 'Não deu para importar'); }
}

// ---------- turnos e movimento ----------
function viewTurnos() {
  const c = config();
  const linhasDem = [];
  for (const t of S.turnos) {
    linhasDem.push({ turno: t, cargo: null });
    const cargosT = [...new Set(S.demanda.filter((d) => d.turno_id === t.id && d.cargo).map((d) => d.cargo))];
    for (const cg of cargosT) linhasDem.push({ turno: t, cargo: cg });
  }
  const valor = (t, cargo, dia) => S.demanda.find((d) => d.turno_id === t.id && (d.cargo || null) === cargo && d.dia === dia)?.minimo ?? 0;
  casca('turnos', `<div class="topo"><div class="t"><h1>Turnos e movimento</h1><p class="muted">Os turnos que existem e quantas pessoas cada um precisa em cada dia.</p></div>
    <div class="acoes"><button class="btn" data-acao="novo-turno">Adicionar turno</button></div></div>
    <div class="cartao"><h2>Turnos</h2>
    ${S.turnos.length ? `<div class="rolagem"><table class="tabela"><thead><tr><th>Turno</th><th>Entrada</th><th>Saída</th><th>Intervalo</th><th>Horas</th><th></th></tr></thead><tbody>
      ${S.turnos.map((t) => `<tr><td><b>${esc(t.nome)}</b></td><td class="tnum">${t.inicio}</td><td class="tnum">${t.fim}</td><td class="tnum">${t.intervalo_min} min</td><td class="tnum">${formatarHoras(duracaoTurno({ inicio: t.inicio, fim: t.fim, intervaloMin: t.intervalo_min }))}</td>
      <td class="acoes"><button class="btn sec peq" data-acao="editar-turno" data-id="${t.id}">Editar</button><button class="btn perigo peq" data-acao="remover-turno" data-id="${t.id}">Remover</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Nenhum turno. Adicione pelo menos um.</p>'}
    <p class="muted" style="font-size:.85rem">Com a regra de 40 horas, cada dia pode ter até 8 horas de trabalho, fora o intervalo.</p></div>
    ${S.turnos.length ? `<form class="cartao" id="f-dem"><div class="topo"><div class="t"><h2>Movimento: mínimo de pessoas</h2><p class="muted">O sistema garante esse mínimo e distribui quem sobrar nos turnos de mais movimento.</p></div>
      <div class="acoes"><button class="btn sec" type="button" data-acao="dem-cargo">Exigir cargo em um turno</button><button class="btn" type="submit">Salvar movimento</button></div></div>
      <div class="rolagem"><table class="tabela demanda"><thead><tr><th>Turno</th>${ORDEM_DIAS.map((d) => `<th style="text-align:center">${DIAS_CURTOS[d]}${c.diasAbertos.includes(d) ? '' : '<br><small class="muted">fechado</small>'}</th>`).join('')}</tr></thead><tbody>
      ${linhasDem.map(({ turno, cargo }) => `<tr><td><b>${esc(turno.nome)}</b>${cargo ? `<br><small class="muted">só ${esc(cargo)}</small>` : ''}</td>
        ${ORDEM_DIAS.map((d) => `<td style="text-align:center"><input type="number" min="0" max="500" inputmode="numeric" aria-label="${esc(turno.nome)} ${cargo ? esc(cargo) : ''} ${DIAS_CURTOS[d]}" data-t="${turno.id}" data-c="${esc(cargo || '')}" data-d="${d}" value="${valor(turno, cargo, d)}" ${c.diasAbertos.includes(d) ? '' : 'disabled'}></td>`).join('')}</tr>`).join('')}
      </tbody></table></div><p class="muted" style="font-size:.85rem">As linhas “só cargo” exigem aquela função dentro do mínimo do turno. Ex.: manhã com 4 pessoas, sendo pelo menos 1 caixa.</p></form>` : ''}`);
  const f = document.getElementById('f-dem');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const reg = [...f.querySelectorAll('input[data-t]')].filter((i) => !i.disabled && Number(i.value) > 0)
      .map((i) => ({ empresa_id: S.empresa.id, turno_id: i.dataset.t, cargo: i.dataset.c || null, dia: Number(i.dataset.d), minimo: Math.round(Number(i.value)) }));
    try {
      await q(sb.from('ec_demanda').delete().eq('empresa_id', S.empresa.id), 'Limpar movimento');
      if (reg.length) await q(sb.from('ec_demanda').insert(reg), 'Salvar movimento');
      await carregarEmpresa(); viewTurnos(); toast('Movimento salvo.');
    } catch (err) { falhou(err, 'Não deu para salvar o movimento'); }
  };
}
async function formTurno(t = {}) {
  const fd = await dialogo(`<div class="campo"><label for="t-nome">Nome do turno</label><input id="t-nome" name="nome" required value="${esc(t.nome)}" placeholder="Ex.: Manhã"></div>
    <div class="grade3"><div class="campo"><label for="t-ini">Entrada</label><input id="t-ini" name="inicio" type="time" required value="${esc(t.inicio || '08:00')}"></div>
    <div class="campo"><label for="t-fim">Saída</label><input id="t-fim" name="fim" type="time" required value="${esc(t.fim || '16:20')}"></div>
    <div class="campo"><label for="t-int">Intervalo (min)</label><input id="t-int" name="intervalo" type="number" min="0" max="240" value="${esc(t.intervalo_min ?? 60)}"></div></div>
    <p class="muted" id="t-horas"></p>`, {
    titulo: t.id ? 'Editar turno' : 'Novo turno',
    aoAbrir: (d) => {
      const atualiza = () => {
        const h = duracaoTurno({ inicio: d.querySelector('#t-ini').value, fim: d.querySelector('#t-fim').value, intervaloMin: Number(d.querySelector('#t-int').value) });
        d.querySelector('#t-horas').textContent = `${formatarHoras(h)} de trabalho por dia${h > 8 ? ' · passa de 8 h, o limite diário' : ''}.`;
      };
      d.querySelectorAll('input').forEach((i) => i.addEventListener('input', atualiza));
      atualiza();
    },
  });
  if (!fd) return;
  const dados = { nome: fd.get('nome').trim(), inicio: fd.get('inicio').slice(0, 5), fim: fd.get('fim').slice(0, 5), intervalo_min: Math.round(Number(fd.get('intervalo')) || 0) };
  try {
    if (t.id) await q(sb.from('ec_turnos').update(dados).eq('id', t.id), 'Salvar turno');
    else await q(sb.from('ec_turnos').insert({ ...dados, empresa_id: S.empresa.id, ordem: S.turnos.length + 1 }), 'Criar turno');
    await carregarEmpresa(); viewTurnos(); toast('Turno salvo.');
  } catch (e) { falhou(e, 'Não deu para salvar o turno'); }
}

// ---------- configurações ----------
function viewConfig() {
  const e = S.empresa;
  const c = config();
  const admin = S.papel === 'admin';
  casca('config', `<div class="topo"><div class="t"><h1>Configurações</h1><p class="muted">${esc(e.nome)}</p></div></div>
    <form class="cartao" id="f-cfg"><h2>Empresa e regras</h2>
      ${formEmpresaHtml(e)}
      <div class="grade3">
        <div class="campo"><label for="c-fase">Regra padrão das escalas</label><select id="c-fase" name="fase">${Object.entries(FASES).map(([k, f]) => `<option value="${k}" ${k === c.fase ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select></div>
        <div class="campo"><label for="c-dom">Folga de domingo pelo menos a cada</label><select id="c-dom" name="domingo">${[2, 3, 4, 7].map((n) => `<option value="${n}" ${n === Number(c.domingoACada) ? 'selected' : ''}>${n} semanas</option>`).join('')}</select><span class="ajuda">Comércio: 3 semanas (Lei 10.101). Confira a convenção.</span></div>
        <div class="campo"><label for="c-enc">Encargos e provisões</label><select id="c-enc" name="encargos">${[[0.35, '35% (Simples)'], [0.4, '40% (padrão)'], [0.7, '70% (Presumido/Real)']].map(([v, t]) => `<option value="${v}" ${Number(v) === Number(c.encargos) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      </div>
      <label class="dias-sel" style="gap:8px"><input type="checkbox" name="feriados" ${c.abreFeriados ? 'checked' : ''}> A empresa abre nos feriados</label>
      <div class="acoes"><button class="btn" type="submit">Salvar</button></div></form>
    <div class="cartao"><div class="topo"><div class="t"><h2>Feriados da cidade e do estado</h2><p class="muted">Os nacionais já entram sozinhos. Adicione os municipais e estaduais.</p></div>
      <div class="acoes"><button class="btn sec" data-acao="novo-feriado">Adicionar feriado</button></div></div>
      ${S.feriados.length ? `<table class="tabela"><tbody>${S.feriados.map((f) => `<tr><td class="tnum">${dma(f.data)}</td><td>${esc(f.nome)}</td><td><button class="btn perigo peq" data-acao="remover-feriado" data-id="${f.id}">Remover</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nenhum feriado local cadastrado.</p>'}</div>
    ${admin ? `<form class="cartao" id="f-marca"><h2>Marca no painel e no link da equipe</h2>
      <div class="grade2"><div class="campo"><label for="m-nome">Nome exibido</label><input id="m-nome" name="nome" value="${esc(S.org.marca?.nome || '')}" placeholder="${esc(S.org.nome)}"></div>
      <div class="campo"><label for="m-cor">Cor principal</label><input id="m-cor" name="cor" type="color" value="${esc(S.org.marca?.cor || '#2546d6')}" style="height:42px;padding:4px"></div></div>
      ${ehEscritorio() ? '<p class="muted">Seus clientes e as equipes deles veem o nome do escritório no painel e no link da escala.</p>' : ''}
      <div class="acoes"><button class="btn" type="submit">Salvar marca</button></div></form>` : ''}
    ${ehEscritorio() ? `<div class="cartao"><h2>Excluir esta empresa</h2><p class="muted">Apaga a equipe, os turnos e todas as escalas de ${esc(e.nome)}.</p><div class="acoes"><button class="btn perigo" data-acao="excluir-empresa">Excluir empresa</button></div></div>` : ''}`);
  document.getElementById('f-cfg').onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const dias = fd.getAll('dia').map(Number);
    if (!dias.length) return toast('Marque pelo menos um dia aberto.', true);
    const cfg = { ...c, diasAbertos: dias, fase: fd.get('fase'), encargos: Number(fd.get('encargos')), domingoACada: Number(fd.get('domingo')), abreFeriados: fd.get('feriados') === 'on' };
    try {
      S.empresa = await q(sb.from('ec_empresas').update({ nome: fd.get('nome').trim(), cidade: fd.get('cidade') || null, uf: (fd.get('uf') || '').toUpperCase() || null, segmento: fd.get('segmento') || null, config: cfg }).eq('id', e.id).select().single(), 'Salvar');
      S.empresas = S.empresas.map((x) => (x.id === e.id ? S.empresa : x));
      toast('Configurações salvas.'); viewConfig();
    } catch (err) { falhou(err, 'Não deu para salvar'); }
  };
  const fm = document.getElementById('f-marca');
  if (fm) fm.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(fm);
    try {
      S.org = await q(sb.from('ec_orgs').update({ marca: { ...(S.org.marca || {}), nome: fd.get('nome').trim() || null, cor: fd.get('cor') } }).eq('id', S.org.id).select().single(), 'Salvar marca');
      aplicarMarca(); toast('Marca salva.'); viewConfig();
    } catch (err) { falhou(err, 'Não deu para salvar a marca'); }
  };
}

// ---------- ações (delegação) ----------
raiz.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-acao]');
  if (!el) return;
  const acao = el.dataset.acao;
  const id = el.dataset.id;
  try {
    switch (acao) {
      case 'cel': return abrirMenuCelula(el);
      case 'nova-escala': return novaEscala();
      case 'salvar': await salvarEscala(); toast('Escala salva.'); return desenharEscala(true);
      case 'regerar': {
        if (!(await confirmar('Gerar de novo apaga as mudanças feitas à mão nesta escala.', 'Gerar de novo'))) return;
        const r = gerarEscala(ED.entrada);
        ED.alocacoes = r.alocacoes; ED.sujo = false;
        await salvarEscala(); toast('Escala gerada de novo.'); return desenharEscala();
      }
      case 'publicar': {
        if (ED.sujo) await salvarEscala();
        const erros = ED.r?.erros || 0;
        if (erros && !(await confirmar(`Esta escala tem <b>${erros}</b> problema(s) de lei. Publicar mesmo assim?`, 'Publicar assim mesmo', true))) return;
        await salvarEscala({ status: 'publicada', publicada_em: new Date().toISOString() });
        toast('Escala publicada. Agora envie para a equipe.'); return desenharEscala();
      }
      case 'arquivar': if (await confirmar('A equipe deixa de ver esta escala no link pessoal.', 'Arquivar')) { await salvarEscala({ status: 'arquivada' }); return desenharEscala(); } return;
      case 'imprimir': return window.print();
      case 'excluir-escala':
        if (await confirmar('Excluir esta escala? Não dá para desfazer.', 'Excluir', true)) { await q(sb.from('ec_escalas').delete().eq('id', ED.escala.id), 'Excluir'); location.hash = '#/escalas'; }
        return;
      case 'aprovar-troca': {
        const t = ED.trocas.find((x) => x.id === id);
        let nova;
        try {
          const sugerido = ED.alocacoes[t.funcionario_id]?.[t.dia_vira_folga]?.turno;
          const turno = melhorTurnoNoDia(ED.entrada, ED.alocacoes, t.dia_vira_trabalho, t.funcionario_id, sugerido);
          nova = trocarFolga(ED.alocacoes, t.funcionario_id, t.dia_vira_folga, t.dia_vira_trabalho, turno);
        } catch (e) { return toast(`Não dá para aplicar: ${e.message}`, true); }
        const antes = avaliarEscala(ED.entrada, ED.alocacoes).erros;
        const depois = avaliarEscala(ED.entrada, nova);
        if (depois.erros > antes && !(await confirmar(`Com essa troca a escala passa a ter <b>${depois.erros}</b> problema(s) de lei (antes: ${antes}). Aprovar mesmo assim?`, 'Aprovar assim mesmo', true))) return;
        ED.alocacoes = nova;
        await salvarEscala();
        await q(sb.from('ec_trocas').update({ status: 'aprovada', decidido_em: new Date().toISOString() }).eq('id', id), 'Aprovar troca');
        ED.trocas = ED.trocas.map((x) => (x.id === id ? { ...x, status: 'aprovada' } : x));
        S.trocasPendentes = Math.max(0, S.trocasPendentes - 1);
        toast('Troca aprovada. A escala já mostra o novo dia.'); return desenharEscala(true);
      }
      case 'recusar-troca': {
        const fd = await dialogo('<div class="campo"><label for="r-mot">Motivo (a pessoa vê no link)</label><input id="r-mot" name="motivo" placeholder="Ex.: dia de reposição de estoque"></div>', { titulo: 'Recusar troca', confirmar: 'Recusar' });
        if (!fd) return;
        await q(sb.from('ec_trocas').update({ status: 'recusada', resposta: fd.get('motivo') || null, decidido_em: new Date().toISOString() }).eq('id', id), 'Recusar troca');
        ED.trocas = ED.trocas.map((x) => (x.id === id ? { ...x, status: 'recusada' } : x));
        S.trocasPendentes = Math.max(0, S.trocasPendentes - 1);
        return desenharEscala(true);
      }
      case 'copiar-link': {
        const f = S.funcionarios.find((x) => x.id === id);
        const txt = mensagemWhats(f);
        try { await navigator.clipboard.writeText(txt); toast('Mensagem com o link copiada.'); } catch { await dialogo(`<textarea rows="4" readonly>${esc(txt)}</textarea>`, { titulo: 'Copie a mensagem', confirmar: 'Fechar' }); }
        return;
      }
      case 'registrar-link':
        sb.from('ec_envios').insert({ escala_id: ED.escala.id, funcionario_id: id, canal: 'link', status: 'enviado' }).then(() => {});
        return;
      case 'enviar-api': {
        const { data: { session } } = await sb.auth.getSession();
        el.disabled = true; el.textContent = 'Enviando…';
        const resp = await fetch('/api/whatsapp/enviar', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ escalaId: ED.escala.id, origem: location.origin }) });
        const r = await resp.json().catch(() => ({}));
        if (!resp.ok) { toast(r.erro || 'Não deu para enviar.', true); el.disabled = false; el.textContent = 'Enviar a todos pelo WhatsApp'; return; }
        toast(`${r.enviados} enviada(s)${r.falhas ? `, ${r.falhas} com falha` : ''}${r.semNumero ? `, ${r.semNumero} sem WhatsApp` : ''}.`);
        ED.envios = await q(sb.from('ec_envios').select('*').eq('escala_id', ED.escala.id).order('criado_em', { ascending: false }), 'Envios');
        return desenharEscala(true);
      }
      case 'nova-pessoa': return formPessoa();
      case 'editar-pessoa': return formPessoa(S.funcionarios.find((f) => f.id === id));
      case 'remover-pessoa': {
        const f = S.funcionarios.find((x) => x.id === id);
        if (!(await confirmar(`Remover <b>${esc(f.nome)}</b> da equipe? As escalas antigas continuam com o histórico.`, 'Remover', true))) return;
        await q(sb.from('ec_funcionarios').update({ ativo: false }).eq('id', id), 'Remover'); await carregarEmpresa(); return viewEquipe();
      }
      case 'importar': return importar();
      case 'novo-turno': return formTurno();
      case 'editar-turno': return formTurno(S.turnos.find((t) => t.id === id));
      case 'remover-turno':
        if (await confirmar('Remover este turno? O movimento ligado a ele também sai. Escalas antigas que usam o turno vão mostrar o dia como inválido.', 'Remover', true)) { await q(sb.from('ec_turnos').delete().eq('id', id), 'Remover turno'); await carregarEmpresa(); viewTurnos(); }
        return;
      case 'dem-cargo': {
        const fd = await dialogo(`<div class="campo"><label for="dc-t">Turno</label><select id="dc-t" name="turno">${S.turnos.map((t) => `<option value="${t.id}">${esc(t.nome)}</option>`).join('')}</select></div>
          <div class="campo"><label for="dc-c">Cargo</label><input id="dc-c" name="cargo" required list="dc-cargos" placeholder="Ex.: caixa"><datalist id="dc-cargos">${[...new Set(S.funcionarios.map((f) => f.cargo).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>`, { titulo: 'Exigir cargo em um turno', confirmar: 'Adicionar linha' });
        if (!fd) return;
        const c = config();
        const reg = c.diasAbertos.map((d) => ({ empresa_id: S.empresa.id, turno_id: fd.get('turno'), cargo: fd.get('cargo').trim(), dia: d, minimo: 1 }));
        await q(sb.from('ec_demanda').insert(reg), 'Adicionar exigência'); await carregarEmpresa(); return viewTurnos();
      }
      case 'novo-feriado': {
        const fd = await dialogo('<div class="grade2"><div class="campo"><label for="fe-d">Data</label><input id="fe-d" name="data" type="date" required></div><div class="campo"><label for="fe-n">Nome</label><input id="fe-n" name="nome" required placeholder="Ex.: Aniversário da cidade"></div></div>', { titulo: 'Adicionar feriado' });
        if (!fd) return;
        await q(sb.from('ec_feriados').upsert({ empresa_id: S.empresa.id, data: fd.get('data'), nome: fd.get('nome').trim() }, { onConflict: 'empresa_id,data' }), 'Feriado');
        await carregarEmpresa(); return viewConfig();
      }
      case 'remover-feriado': await q(sb.from('ec_feriados').delete().eq('id', id), 'Remover feriado'); await carregarEmpresa(); return viewConfig();
      case 'nova-empresa': {
        const fd = await dialogo(formEmpresaHtml(), { titulo: 'Novo cliente', confirmar: 'Criar' });
        if (!fd) return;
        const emp = await criarEmpresa(fd);
        await carregarEmpresas(); S.empresa = S.empresas.find((e) => e.id === emp.id); await carregarEmpresa();
        location.hash = '#/equipe'; return rotear();
      }
      case 'abrir-empresa': S.empresa = S.empresas.find((e) => e.id === id); await carregarEmpresa(); location.hash = '#/escalas'; return rotear();
      case 'excluir-empresa':
        if (!(await confirmar(`Excluir <b>${esc(S.empresa.nome)}</b> com equipe e escalas? Não dá para desfazer.`, 'Excluir', true))) return;
        await q(sb.from('ec_empresas').delete().eq('id', S.empresa.id), 'Excluir empresa');
        try { localStorage.removeItem('ec-empresa'); } catch {}
        await carregarEmpresas(); location.hash = S.empresas.length ? '#/empresas' : '#/'; return rotear();
      default:
    }
  } catch (e) { falhou(e, 'Algo deu errado'); }
});

window.addEventListener('beforeunload', (e) => { if (ED.sujo && location.hash.startsWith('#/escala/')) { e.preventDefault(); e.returnValue = ''; } });

// ---------- rotas ----------
async function rotear() {
  const h = location.hash || '#/escalas';
  if (h === '#/sair') { await sb.auth.signOut(); location.hash = ''; return telaLogin('Você saiu.'); }
  if (!S.usuario) return telaLogin();
  if (!S.org) {
    raiz.innerHTML = `<div class="login"><div class="cartao"><h1 style="font-size:1.3rem">Conta sem empresa</h1><p class="muted">Seu acesso ainda não está ligado a uma empresa. Fale com a NEXA para liberar.</p><a class="btn sec" href="#/sair">Sair</a></div></div>`;
    return;
  }
  if (!S.empresa) return telaPrimeiraEmpresa();
  if (ED.sujo && !h.startsWith('#/escala/') && !(await confirmar('Há mudanças na escala que não foram salvas. Sair sem salvar?', 'Sair sem salvar', true))) { history.back(); return; }
  if (!h.startsWith('#/escala/')) ED.sujo = false;
  try {
    if (h.startsWith('#/escala/')) return await viewEscala(h.split('/')[2]);
    if (h === '#/equipe') return viewEquipe();
    if (h === '#/turnos') return viewTurnos();
    if (h === '#/config') return viewConfig();
    if (h === '#/empresas' && ehEscritorio()) return await viewEmpresas();
    return await viewEscalas();
  } catch (e) { falhou(e, 'Não deu para abrir'); }
}
window.addEventListener('hashchange', rotear);

async function iniciar() {
  try {
    await carregarConta();
  } catch (e) { falhou(e, 'Não deu para carregar a conta'); }
  rotear();
}
iniciar();
