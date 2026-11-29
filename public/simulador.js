// Cálculo do simulador da Escala Certa.
// Regras usadas (EC 141/2026, a conferir no Diário Oficial):
//   fase 1: jornada máxima de 42 h por semana, dois meses depois da promulgação;
//   fase 2: 40 h por semana e duas folgas semanais, catorze meses depois.
// Premissas, todas visíveis na página:
//   - hoje a equipe trabalha em 6x1, 44 h por semana;
//   - a empresa quer manter a mesma cobertura de hoje;
//   - divisor mensal da hora = jornada semanal x 5 (220, 210, 200);
//   - hora extra a 50%, com reflexos (DSR e FGTS) estimados em 25%;
//   - 4,33 semanas por mês.

const SEMANAS_POR_MES = 4.33;
const ADICIONAL_HE = 1.5;
const REFLEXOS_HE = 1.25;

function arredondaCima(x) {
  // evita 3.0000000004 virar 4
  return Math.ceil(x - 1e-9);
}

function fase(n, salario, encargos, diasAbertos, jornada, folgas) {
  const horasFaltando = n * (44 - jornada); // por semana, para manter as horas de hoje
  const valorHora = salario / (jornada * 5);
  const custoHoraExtra = horasFaltando * SEMANAS_POR_MES * valorHora * ADICIONAL_HE * REFLEXOS_HE;

  const pessoasPorHoras = (n * 44) / jornada;
  // dias-pessoa de hoje: cada pessoa trabalha até 6 dias, limitados aos dias abertos
  const diasTrabalhadosHoje = Math.min(6, diasAbertos);
  const diasPorPessoa = 7 - folgas;
  const pessoasPorDias = (n * diasTrabalhadosHoje) / Math.min(diasPorPessoa, diasAbertos);

  const contratarSoHoras = arredondaCima(pessoasPorHoras - n);
  const contratarMesmaEquipePorDia = arredondaCima(Math.max(pessoasPorHoras, pessoasPorDias) - n);
  const custoPorPessoa = salario * (1 + encargos);

  return {
    jornada,
    folgas,
    valorHora,
    horasFaltandoSemana: horasFaltando,
    contratarSoHoras,
    contratarMesmaEquipePorDia,
    custoContratarMes: contratarMesmaEquipePorDia * custoPorPessoa,
    custoContratarMinimoMes: contratarSoHoras * custoPorPessoa,
    custoHoraExtraMes: custoHoraExtra,
    horaExtraPorPessoaDia: (44 - jornada) / Math.min(diasPorPessoa, diasAbertos),
  };
}

export function simular(entrada) {
  const n = Math.max(1, Math.round(Number(entrada.funcionarios) || 0));
  const salario = Math.max(0, Number(entrada.salario) || 0);
  const encargos = Math.min(1.5, Math.max(0, Number(entrada.encargos ?? 0.4)));
  const diasAbertos = Math.min(7, Math.max(1, Math.round(Number(entrada.diasAbertos) || 6)));

  const folhaMes = n * salario * (1 + encargos);
  const f1 = fase(n, salario, encargos, diasAbertos, 42, 1);
  const f2 = fase(n, salario, encargos, diasAbertos, 40, 2);

  const pct = (v) => (folhaMes > 0 ? v / folhaMes : 0);
  return {
    funcionarios: n,
    salario,
    encargos,
    diasAbertos,
    folhaMes,
    valorHoraHoje: salario / 220,
    aumentoValorHora: 220 / 200 - 1, // +10% com a jornada de 40 h
    fase1: { ...f1, pctFolhaContratar: pct(f1.custoContratarMes), pctFolhaHoraExtra: pct(f1.custoHoraExtraMes) },
    fase2: { ...f2, pctFolhaContratar: pct(f2.custoContratarMes), pctFolhaHoraExtra: pct(f2.custoHoraExtraMes) },
  };
}

// Visão do escritório contábil: soma o impacto numa carteira de clientes parecidos.
export function simularCarteira(entrada) {
  const clientes = Math.max(1, Math.round(Number(entrada.clientes) || 0));
  const porCliente = simular({ ...entrada, funcionarios: entrada.mediaFuncionarios });
  return {
    clientes,
    funcionariosAfetados: clientes * porCliente.funcionarios,
    contratacoesNaCarteira: clientes * porCliente.fase2.contratarMesmaEquipePorDia,
    custoCarteiraMes: clientes * porCliente.fase2.custoContratarMes,
    porCliente,
  };
}

if (typeof window !== 'undefined') window.EscalaCerta = { simular, simularCarteira };
