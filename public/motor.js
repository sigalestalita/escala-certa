// Motor de escala da Escala Certa.
// Funções puras: recebem os dados da empresa e devolvem a escala, as violações e o custo.
// Roda no navegador (painel) e no Node (testes). Sem dependências.
//
// Convenções
//   datas: 'AAAA-MM-DD'; dia da semana 0 = domingo ... 6 = sábado
//   semanas começam na segunda-feira; o período é sempre de semanas inteiras
//   horários: 'HH:MM'; um turno que termina depois da meia-noite tem fim < início

export const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export const FASES = {
  atual: { nome: 'Regra atual (44 h, 1 folga)', jornadaSemanal: 44, folgasSemana: 1, maxHorasDia: 8 },
  dez2026: { nome: 'EC 141 · fase 1 (42 h, 1 folga)', jornadaSemanal: 42, folgasSemana: 1, maxHorasDia: 8 },
  dez2027: { nome: 'EC 141 · fase 2 (40 h, 2 folgas)', jornadaSemanal: 40, folgasSemana: 2, maxHorasDia: 8 },
};

export function regrasPadrao(fase = 'dez2027') {
  const f = FASES[fase] || FASES.dez2027;
  return {
    fase,
    jornadaSemanal: f.jornadaSemanal,
    folgasSemana: f.folgasSemana,
    maxHorasDia: f.maxHorasDia,
    interjornadaH: 11, // CLT art. 66
    maxDiasSeguidos: 6, // descanso até o 7º dia (OJ 410 do TST)
    domingoACada: 3, // comércio: ao menos um domingo de folga a cada 3 semanas (Lei 10.101, art. 6º)
    abreFeriados: false,
    adicionalHoraExtra: 0.5,
    reflexosHoraExtra: 0.25,
  };
}

// ---------- datas ----------

export function paraData(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}
export function paraIso(dt) {
  return dt.toISOString().slice(0, 10);
}
export function somaDias(iso, n) {
  const dt = paraData(iso);
  dt.setUTCDate(dt.getUTCDate() + n);
  return paraIso(dt);
}
export function diaSemana(iso) {
  return paraData(iso).getUTCDay();
}
export function segundaDaSemana(iso) {
  const d = diaSemana(iso);
  return somaDias(iso, d === 0 ? -6 : 1 - d);
}

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return paraIso(new Date(Date.UTC(ano, mes - 1, dia)));
}

// Feriados nacionais (Lei 662/1949, Lei 6.802/1980, Lei 14.759/2023) e Sexta-feira Santa.
export function feriadosNacionais(ano) {
  const fixos = [
    ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'],
    ['09-07', 'Independência'], ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'],
    ['11-15', 'Proclamação da República'], ['11-20', 'Consciência Negra'], ['12-25', 'Natal'],
  ].map(([md, nome]) => ({ data: `${ano}-${md}`, nome }));
  fixos.push({ data: somaDias(pascoa(ano), -2), nome: 'Sexta-feira Santa' });
  return fixos.sort((x, y) => x.data.localeCompare(y.data));
}

// ---------- turnos ----------

function minutos(hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return h * 60 + (m || 0);
}
export function duracaoTurno(t) {
  let ini = minutos(t.inicio), fim = minutos(t.fim);
  if (fim <= ini) fim += 24 * 60;
  return Math.max(0, fim - ini - (Number(t.intervaloMin) || 0)) / 60;
}
function janelaTurno(t, iso, origem) {
  // minutos absolutos desde o início do período
  const dia = Math.round((paraData(iso) - paraData(origem)) / 86400000);
  const ini = dia * 1440 + minutos(t.inicio);
  let fim = dia * 1440 + minutos(t.fim);
  if (fim <= ini) fim += 1440;
  return { ini, fim };
}

// ---------- entrada ----------

function normalizar(entrada) {
  const regras = { ...regrasPadrao(entrada.regras?.fase), ...(entrada.regras || {}) };
  const inicio = segundaDaSemana(entrada.inicio);
  const semanas = Math.max(1, Math.min(8, Math.round(entrada.semanas || 4)));
  const dias = Array.from({ length: semanas * 7 }, (_, i) => somaDias(inicio, i));
  const turnos = (entrada.turnos || []).map((t) => ({ ...t, horas: duracaoTurno(t) }));
  const turnoPorId = Object.fromEntries(turnos.map((t) => [t.id, t]));
  const diasAbertos = new Set(entrada.diasAbertos ?? [1, 2, 3, 4, 5, 6]);
  const anos = new Set(dias.map((d) => d.slice(0, 4)));
  const feriados = new Map();
  if (entrada.usarFeriadosNacionais !== false) for (const a of anos) for (const f of feriadosNacionais(+a)) feriados.set(f.data, f.nome);
  for (const f of entrada.feriados || []) feriados.set(f.data, f.nome || 'Feriado');
  const aberto = (iso) => diasAbertos.has(diaSemana(iso)) && (regras.abreFeriados || !feriados.has(iso));
  const demanda = (entrada.demanda || []).filter((d) => turnoPorId[d.turno] && d.minimo > 0);
  const funcionarios = (entrada.funcionarios || []).map((f) => ({
    ...f,
    jornada: Math.min(regras.jornadaSemanal, Number(f.jornadaSemanal) || regras.jornadaSemanal),
    indisponivel: new Set(f.indisponivel || []),
    ausencias: new Set(f.ausencias || []),
    turnosPermitidos: f.turnos && f.turnos.length ? new Set(f.turnos) : null,
    folgaPreferida: new Set(f.folgaPreferida || []),
  }));
  return { regras, inicio, semanas, dias, turnos, turnoPorId, aberto, feriados, demanda, funcionarios };
}

function demandaDoDia(ctx, iso) {
  if (!ctx.aberto(iso)) return [];
  const ds = diaSemana(iso);
  return ctx.demanda.filter((d) => d.dia === ds);
}

// O que cada turno precisa no dia. As linhas com cargo são exigências DENTRO do total do turno:
// "manhã com 7, sendo pelo menos 3 caixas" pede 7 pessoas, não 10.
// Se o turno só tem linhas com cargo, o total é a soma delas.
function exigencias(ctx, iso) {
  const out = {};
  for (const d of demandaDoDia(ctx, iso)) {
    const e = (out[d.turno] = out[d.turno] || { geral: 0, cargos: {} });
    if (d.cargo) e.cargos[d.cargo] = (e.cargos[d.cargo] || 0) + d.minimo;
    else e.geral += d.minimo;
  }
  for (const e of Object.values(out)) {
    e.somaCargos = Object.values(e.cargos).reduce((a, b) => a + b, 0);
    e.total = Math.max(e.geral, e.somaCargos);
  }
  return out;
}

// ---------- geração ----------

export function gerarEscala(entrada) {
  const ctx = normalizar(entrada);
  const { regras, dias, funcionarios } = ctx;
  const plano = {}; // plano[fid][iso] = true se trabalha
  const alocacoes = {};
  for (const f of funcionarios) { plano[f.id] = {}; alocacoes[f.id] = {}; }

  // estado entre semanas
  const semanasSemDomingo = {};
  const sequencia = {};
  for (const f of funcionarios) {
    semanasSemDomingo[f.id] = Number(f.semanasSemDomingo) || 0;
    sequencia[f.id] = Number(f.diasSeguidos) || 0;
  }

  // ---- fase A: folgas de cada semana ----
  for (let s = 0; s < ctx.semanas; s++) {
    const semana = dias.slice(s * 7, s * 7 + 7);
    const pessoasNoDia = semana.map((iso) => Object.values(exigencias(ctx, iso)).reduce((t, e) => t + e.total, 0));
    const podeTrabalhar = (f, iso) => ctx.aberto(iso) && !f.indisponivel.has(diaSemana(iso)) && !f.ausencias.has(iso);
    const capacidade = semana.map((iso) => funcionarios.filter((f) => podeTrabalhar(f, iso)).length);
    const ordem = [...funcionarios].sort((a, b) =>
      semana.filter((iso) => podeTrabalhar(a, iso)).length - semana.filter((iso) => podeTrabalhar(b, iso)).length);
    const domingoAberto = ctx.aberto(semana[6]);

    // primeiro as folgas obrigatórias de todos (ausência, indisponível, domingo vencido)
    const folgas = {};
    const forcadas = {};
    for (const f of ordem) {
      const folga = semana.map((iso) => !podeTrabalhar(f, iso));
      const prazoDomingo = f.domingoQuinzenal ? 2 : regras.domingoACada;
      if (domingoAberto && !folga[6] && semanasSemDomingo[f.id] >= prazoDomingo - 1) {
        folga[6] = true; capacidade[6]--;
      }
      folgas[f.id] = folga;
      forcadas[f.id] = [...folga];
    }

    for (const f of ordem) {
      const folga = folgas[f.id];
      const forcada = forcadas[f.id];
      let faltam = regras.folgasSemana - folga.filter(Boolean).length;
      while (faltam > 0) {
        let melhor = -1, melhorNota = -Infinity;
        for (let d = 0; d < 7; d++) {
          if (folga[d]) continue;
          // folga vai para o dia com mais gente sobrando em relação ao movimento daquele dia
          let nota = (capacidade[d] / Math.max(pessoasNoDia[d], 0.5)) * 20 + (capacidade[d] - pessoasNoDia[d]);
          if (f.folgaPreferida.has(diaSemana(semana[d]))) nota += 6;
          if ((d > 0 && folga[d - 1]) || (d < 6 && folga[d + 1])) nota += 3; // folgas juntas
          // domingo em rodízio: quem trabalhou mais domingos seguidos tem prioridade
          if (d === 6) nota += semanasSemDomingo[f.id] * 4 - 2;
          if (nota > melhorNota) { melhorNota = nota; melhor = d; }
        }
        if (melhor < 0) break;
        folga[melhor] = true; capacidade[melhor]--; faltam--;
      }
    }

    // ajuste: folga que caiu em dia com falta (de gente ou de um cargo) vai para um dia com sobra na mesma semana
    const exigSemana = semana.map((iso) => exigencias(ctx, iso));
    const precisaCargo = semana.map((_, d) => {
      const r = {};
      for (const e of Object.values(exigSemana[d])) for (const [c, n] of Object.entries(e.cargos)) r[c] = (r[c] || 0) + n;
      return r;
    });
    const temCargo = (d, c) => ordem.filter((f) => f.cargo === c && !folgas[f.id][d]).length;
    const folgaDeTrabalho = (f, d) => folgas[f.id][d] && !forcadas[f.id][d];
    for (let volta = 0; volta < 60; volta++) {
      // o dia mais apertado: primeiro falta de cargo, depois falta de gente
      let alvo = null;
      for (let d = 0; d < 7; d++) {
        if (!ctx.aberto(semana[d])) continue;
        for (const [c, n] of Object.entries(precisaCargo[d])) {
          const falta = n - temCargo(d, c);
          if (falta > 0 && (!alvo || falta > alvo.falta)) alvo = { d, c, falta };
        }
      }
      if (!alvo) {
        for (let d = 0; d < 7; d++) {
          const falta = pessoasNoDia[d] - capacidade[d];
          if (falta > 0 && (!alvo || falta > alvo.falta)) alvo = { d, c: null, falta };
        }
      }
      if (!alvo) break;
      let melhor = null;
      for (const f of ordem) {
        if (!folgaDeTrabalho(f, alvo.d)) continue;
        if (alvo.c && f.cargo !== alvo.c) continue;
        for (let k = 0; k < 7; k++) {
          if (k === alvo.d || folgas[f.id][k] || forcadas[f.id][k] || !podeTrabalhar(f, semana[k])) continue;
          const sobra = capacidade[k] - 1 - pessoasNoDia[k];
          if (sobra < 0) continue;
          if (f.cargo && precisaCargo[k][f.cargo] && temCargo(k, f.cargo) - 1 < precisaCargo[k][f.cargo]) continue;
          const nota = sobra * 10 + (f.folgaPreferida.has(diaSemana(semana[k])) ? 5 : 0) + (k === 6 ? 2 : 0);
          if (!melhor || nota > melhor.nota) melhor = { f, k, nota };
        }
      }
      if (!melhor) break;
      folgas[melhor.f.id][alvo.d] = false; capacidade[alvo.d]++;
      folgas[melhor.f.id][melhor.k] = true; capacidade[melhor.k]--;
    }

    for (const f of ordem) {
      const folga = folgas[f.id];
      const forcada = forcadas[f.id];
      // nunca mais de N dias seguidos de trabalho
      let seq = sequencia[f.id];
      for (let d = 0; d < 7; d++) {
        if (folga[d]) { seq = 0; continue; }
        if (seq + 1 > regras.maxDiasSeguidos) {
          folga[d] = true; capacidade[d]--; seq = 0;
          // devolve uma folga escolhida (não obrigatória) mais adiante, se sobrar
          const extras = folga.filter(Boolean).length - regras.folgasSemana;
          if (extras > 0) {
            for (let k = 6; k > d; k--) if (folga[k] && !forcada[k]) { folga[k] = false; capacidade[k]++; break; }
          }
          continue;
        }
        seq++;
      }
      sequencia[f.id] = seq;
      semanasSemDomingo[f.id] = folga[6] ? 0 : semanasSemDomingo[f.id] + 1;
      semana.forEach((iso, d) => { plano[f.id][iso] = !folga[d]; });
    }
  }

  // ---- fase B: turnos de cada dia ----
  const horasSemana = {}; // horasSemana[fid][s]
  const ultimoFim = {};
  const ultimoTurno = {};
  for (const f of funcionarios) { horasSemana[f.id] = Array(ctx.semanas).fill(0); ultimoFim[f.id] = -Infinity; }
  const buracos = [];

  dias.forEach((iso, i) => {
    const s = Math.floor(i / 7);
    const quem = funcionarios.filter((f) => plano[f.id][iso]);
    const usados = new Set();
    const cabe = (f, t) => {
      if (f.turnosPermitidos && !f.turnosPermitidos.has(t.id)) return false;
      if (t.horas > regras.maxHorasDia + 1e-9) return false;
      if (horasSemana[f.id][s] + t.horas > f.jornada + 1e-9) return false;
      const j = janelaTurno(t, iso, ctx.inicio);
      return j.ini - ultimoFim[f.id] >= regras.interjornadaH * 60;
    };
    const vagas = [];
    const exig = exigencias(ctx, iso);
    for (const [turno, e] of Object.entries(exig)) {
      for (const [cargo, n] of Object.entries(e.cargos)) for (let k = 0; k < n; k++) vagas.push({ turno, cargo });
      for (let k = 0; k < e.total - e.somaCargos; k++) vagas.push({ turno, cargo: null });
    }
    vagas.sort((a, b) => (b.cargo ? 1 : 0) - (a.cargo ? 1 : 0) || minutos(ctx.turnoPorId[a.turno].inicio) - minutos(ctx.turnoPorId[b.turno].inicio));

    const atribui = (f, t) => {
      usados.add(f.id);
      alocacoes[f.id][iso] = { turno: t.id };
      horasSemana[f.id][s] += t.horas;
      ultimoFim[f.id] = janelaTurno(t, iso, ctx.inicio).fim;
      ultimoTurno[f.id] = t.id;
    };

    for (const v of vagas) {
      const t = ctx.turnoPorId[v.turno];
      const candidatos = quem.filter((f) => !usados.has(f.id) && (!v.cargo || f.cargo === v.cargo) && cabe(f, t));
      if (!candidatos.length) { buracos.push({ data: iso, turno: t.id, cargo: v.cargo || null, horas: t.horas }); continue; }
      candidatos.sort((a, b) =>
        (ultimoTurno[b.id] === t.id) - (ultimoTurno[a.id] === t.id) ||
        (b.jornada - horasSemana[b.id][s]) - (a.jornada - horasSemana[a.id][s]) ||
        String(a.nome).localeCompare(String(b.nome)));
      atribui(candidatos[0], t);
    }

    // quem foi escalado para trabalhar e sobrou: reforça o turno do dia que está mais apertado
    const peso = {};
    for (const [turno, e] of Object.entries(exig)) peso[turno] = e.total;
    const noTurno = {};
    for (const f of quem) { const c = alocacoes[f.id][iso]; if (c && c.turno) noTurno[c.turno] = (noTurno[c.turno] || 0) + 1; }
    for (const f of quem) {
      if (usados.has(f.id)) continue;
      const opcoes = ctx.turnos.filter((t) => peso[t.id] > 0 && cabe(f, t));
      opcoes.sort((a, b) =>
        (noTurno[a.id] || 0) / peso[a.id] - (noTurno[b.id] || 0) / peso[b.id] ||
        (ultimoTurno[f.id] === b.id) - (ultimoTurno[f.id] === a.id));
      if (opcoes.length) { atribui(f, opcoes[0]); noTurno[opcoes[0].id] = (noTurno[opcoes[0].id] || 0) + 1; }
      else alocacoes[f.id][iso] = { folga: true, motivo: peso && Object.keys(peso).length ? 'folga extra' : 'sem movimento' };
    }
    for (const f of funcionarios) {
      if (alocacoes[f.id][iso]) continue;
      const motivo = !ctx.aberto(iso) ? (ctx.feriados.has(iso) ? 'feriado' : 'fechado')
        : f.ausencias.has(iso) ? 'ausência' : f.indisponivel.has(diaSemana(iso)) ? 'indisponível' : 'folga';
      alocacoes[f.id][iso] = { folga: true, motivo };
      if (motivo !== 'folga' && motivo !== 'fechado' && motivo !== 'feriado') continue;
    }
  });

  const resultado = avaliarEscala(entrada, alocacoes);
  return { ...resultado, alocacoes };
}

// ---------- validação e custo ----------

export function avaliarEscala(entrada, alocacoes) {
  const ctx = normalizar(entrada);
  const { regras, dias, funcionarios, turnoPorId } = ctx;
  const violacoes = [];
  const erro = (tipo, f, data, mensagem) => violacoes.push({ tipo, severidade: 'erro', funcionarioId: f?.id ?? null, data, mensagem });
  const aviso = (tipo, f, data, mensagem) => violacoes.push({ tipo, severidade: 'aviso', funcionarioId: f?.id ?? null, data, mensagem });
  const domingoAberto = dias.some((iso) => diaSemana(iso) === 0 && ctx.aberto(iso));

  const porPessoa = {};
  for (const f of funcionarios) {
    const a = alocacoes[f.id] || {};
    const horas = Array(ctx.semanas).fill(0);
    const folgas = Array(ctx.semanas).fill(0);
    let seq = Number(f.diasSeguidos) || 0;
    let semDomingo = Number(f.semanasSemDomingo) || 0;
    let fimAnterior = -Infinity;
    let domingosDeFolga = 0;
    const prazoDomingo = f.domingoQuinzenal ? 2 : regras.domingoACada;

    dias.forEach((iso, i) => {
      const s = Math.floor(i / 7);
      const cel = a[iso];
      const t = cel && cel.turno ? turnoPorId[cel.turno] : null;
      if (cel && cel.turno && !t) erro('turno', f, iso, `${f.nome}: turno inexistente em ${iso}.`);
      if (t) {
        horas[s] += t.horas;
        if (t.horas > regras.maxHorasDia + 1e-9) erro('horas-dia', f, iso, `${f.nome} passa de ${regras.maxHorasDia} h em ${fmt(iso)}.`);
        const j = janelaTurno(t, iso, ctx.inicio);
        if (j.ini - fimAnterior < regras.interjornadaH * 60) {
          const h = ((j.ini - fimAnterior) / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
          erro('interjornada', f, iso, `${f.nome} descansa só ${h} h antes do turno de ${fmt(iso)} (mínimo ${regras.interjornadaH} h).`);
        }
        fimAnterior = j.fim;
        seq++;
        if (seq > regras.maxDiasSeguidos) erro('dias-seguidos', f, iso, `${f.nome} trabalha ${seq} dias seguidos até ${fmt(iso)} (máximo ${regras.maxDiasSeguidos}).`);
        if (f.ausencias.has(iso)) erro('ausencia', f, iso, `${f.nome} está ausente em ${fmt(iso)}, mas foi escalado.`);
        else if (f.indisponivel.has(diaSemana(iso))) erro('indisponivel', f, iso, `${f.nome} não pode trabalhar às ${DIAS_CURTOS[diaSemana(iso)]}s.`);
        if (!ctx.aberto(iso)) aviso('fechado', f, iso, `${f.nome} escalado em ${fmt(iso)}, dia em que a empresa fecha${ctx.feriados.has(iso) ? ' (feriado)' : ''}.`);
        if (f.turnosPermitidos && !f.turnosPermitidos.has(t.id)) aviso('turno-permitido', f, iso, `${f.nome} não costuma fazer o turno ${t.nome}.`);
      } else {
        folgas[s]++;
        seq = 0;
      }
      if (diaSemana(iso) === 0) {
        if (!t) { semDomingo = 0; domingosDeFolga++; }
        else {
          semDomingo++;
          if (domingoAberto && semDomingo >= prazoDomingo) {
            erro('domingo', f, iso, `${f.nome} está há ${semDomingo} domingos sem folga (máximo ${prazoDomingo - 1} seguidos).`);
          }
        }
      }
    });

    horas.forEach((h, s) => {
      if (h > f.jornada + 1e-9) erro('horas-semana', f, dias[s * 7], `${f.nome} faz ${fmtH(h)} na semana de ${fmt(dias[s * 7])} (limite ${fmtH(f.jornada)}).`);
      if (folgas[s] < regras.folgasSemana) erro('folgas', f, dias[s * 7], `${f.nome} tem ${folgas[s]} folga(s) na semana de ${fmt(dias[s * 7])} (mínimo ${regras.folgasSemana}).`);
    });
    porPessoa[f.id] = { horasSemana: horas, folgasSemana: folgas, domingosDeFolga, horasTotal: horas.reduce((a2, b) => a2 + b, 0) };
  }

  // cobertura
  const cobertura = {};
  const buracos = [];
  for (const iso of dias) {
    const cont = {};
    for (const f of funcionarios) {
      const cel = (alocacoes[f.id] || {})[iso];
      if (cel && cel.turno) {
        cont[cel.turno] = cont[cel.turno] || { total: 0, cargos: {} };
        cont[cel.turno].total++;
        if (f.cargo) cont[cel.turno].cargos[f.cargo] = (cont[cel.turno].cargos[f.cargo] || 0) + 1;
      }
    }
    cobertura[iso] = {};
    const exigDia = exigencias(ctx, iso);
    for (const t of ctx.turnos) {
      const e = exigDia[t.id] || { total: 0, cargos: {} };
      const minimo = e.total;
      const tem = cont[t.id]?.total || 0;
      cobertura[iso][t.id] = { minimo, tem };
      let faltaCargos = 0;
      for (const [cargo, n] of Object.entries(e.cargos)) {
        const falta = n - (cont[t.id]?.cargos[cargo] || 0);
        if (falta > 0) { faltaCargos += falta; buracos.push({ data: iso, turno: t.id, cargo, faltam: falta, horas: falta * t.horas }); }
      }
      const resto = minimo - tem - faltaCargos;
      if (resto > 0) buracos.push({ data: iso, turno: t.id, cargo: null, faltam: resto, horas: resto * t.horas });
    }
  }
  for (const b of buracos) {
    const t = turnoPorId[b.turno];
    aviso('cobertura', null, b.data, `Faltam ${b.faltam} ${b.faltam === 1 ? 'pessoa' : 'pessoas'}${b.cargo ? ` (${b.cargo})` : ''} no turno ${t.nome} de ${fmt(b.data)}.`);
  }

  // custo
  const enc = Number(entrada.encargos ?? 0.4);
  const salarios = funcionarios.map((f) => Number(f.salario) || 0).filter((x) => x > 0);
  const salarioMedio = salarios.length ? salarios.reduce((a2, b) => a2 + b, 0) / salarios.length : Number(entrada.salarioMedio) || 0;
  const valorHora = salarioMedio / (regras.jornadaSemanal * 5);
  const horasFaltando = buracos.reduce((a2, b) => a2 + b.horas, 0);
  const semanasNoMes = 4.33;
  const fatorMes = semanasNoMes / ctx.semanas;
  const custoHoraExtraMes = horasFaltando * fatorMes * valorHora * (1 + regras.adicionalHoraExtra) * (1 + regras.reflexosHoraExtra);
  const folhaMes = funcionarios.reduce((a2, f) => a2 + (Number(f.salario) || salarioMedio) * (1 + enc), 0);
  const horasContratadas = funcionarios.reduce((a2, f) => a2 + f.jornada, 0) * ctx.semanas;
  const horasEscaladas = Object.values(porPessoa).reduce((a2, p) => a2 + p.horasTotal, 0);

  return {
    periodo: { inicio: ctx.inicio, fim: dias[dias.length - 1], dias, semanas: ctx.semanas },
    regras,
    feriados: Object.fromEntries(dias.filter((d) => ctx.feriados.has(d)).map((d) => [d, ctx.feriados.get(d)])),
    violacoes,
    erros: violacoes.filter((v) => v.severidade === 'erro').length,
    avisos: violacoes.filter((v) => v.severidade === 'aviso').length,
    cobertura,
    buracos,
    porPessoa,
    custo: {
      folhaMes,
      valorHora,
      horasFaltando,
      horasFaltandoMes: horasFaltando * fatorMes,
      custoHoraExtraMes,
      aproveitamento: horasContratadas ? horasEscaladas / horasContratadas : 0,
    },
  };
}

// Troca a folga de um dia pelo trabalho de outro, na mesma pessoa.
// O dia que vira trabalho recebe o turno do dia que vira folga.
// Turno mais indicado para alguém trabalhar num dia: o que está com mais falta de gente,
// depois o de mais movimento; se o dia não tem movimento, o turno sugerido.
export function melhorTurnoNoDia(entrada, alocacoes, iso, funcionarioId, sugerido) {
  const r = avaliarEscala(entrada, alocacoes);
  const ctx = normalizar(entrada);
  const f = (entrada.funcionarios || []).find((x) => x.id === funcionarioId);
  const permitidos = f && f.turnos && f.turnos.length ? new Set(f.turnos) : null;
  const a = alocacoes[funcionarioId] || {};
  // respeita as 11 h de descanso em relação ao dia anterior e ao seguinte
  const descansa = (id) => {
    const t = ctx.turnoPorId[id];
    if (!t) return false;
    const j = janelaTurno(t, iso, ctx.inicio);
    const antes = ctx.turnoPorId[a[somaDias(iso, -1)]?.turno];
    const depois = ctx.turnoPorId[a[somaDias(iso, 1)]?.turno];
    if (antes && j.ini - janelaTurno(antes, somaDias(iso, -1), ctx.inicio).fim < ctx.regras.interjornadaH * 60) return false;
    if (depois && janelaTurno(depois, somaDias(iso, 1), ctx.inicio).ini - j.fim < ctx.regras.interjornadaH * 60) return false;
    return true;
  };
  if (sugerido && !descansa(sugerido)) sugerido = ctx.turnos.map((t) => t.id).find((id) => descansa(id) && (!permitidos || permitidos.has(id))) || sugerido;
  const opcoes = Object.entries(r.cobertura[iso] || {})
    .filter(([id, c]) => c.minimo > 0 && (!permitidos || permitidos.has(id)) && descansa(id))
    .sort((a, b) => (b[1].minimo - b[1].tem) - (a[1].minimo - a[1].tem) || b[1].minimo - a[1].minimo || (b[0] === sugerido) - (a[0] === sugerido));
  return opcoes.length ? opcoes[0][0] : sugerido;
}

export function trocarFolga(alocacoes, funcionarioId, diaQueViraFolga, diaQueViraTrabalho, turnoNovo) {
  const nova = JSON.parse(JSON.stringify(alocacoes));
  const a = nova[funcionarioId];
  if (!a) throw new Error('Funcionário não está na escala.');
  const trabalho = a[diaQueViraFolga];
  const folga = a[diaQueViraTrabalho];
  if (!trabalho || !trabalho.turno) throw new Error('O primeiro dia precisa ser um dia de trabalho.');
  if (!folga || folga.turno) throw new Error('O segundo dia precisa ser uma folga.');
  a[diaQueViraTrabalho] = { turno: turnoNovo || trabalho.turno };
  a[diaQueViraFolga] = { folga: true, motivo: 'troca' };
  return nova;
}

function fmt(iso) {
  const [, m, d] = iso.split('-');
  return `${DIAS_CURTOS[diaSemana(iso)]} ${d}/${m}`;
}
function fmtH(h) {
  const hh = Math.floor(h + 1e-9);
  const mm = Math.round((h - hh) * 60);
  return mm ? `${hh}h${String(mm).padStart(2, '0')}` : `${hh} h`;
}
export { fmt as formatarDia, fmtH as formatarHoras };
