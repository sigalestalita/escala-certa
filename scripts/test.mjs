// node scripts/test.mjs
import assert from 'node:assert/strict';
import { simular, simularCarteira } from '../public/simulador.js';

const quase = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

// 10 pessoas, R$ 2.000, 40% de encargos, abre 6 dias
const r = simular({ funcionarios: 10, salario: 2000, encargos: 0.4, diasAbertos: 6 });
quase(r.folhaMes, 28000);
quase(r.valorHoraHoje, 2000 / 220);
quase(r.aumentoValorHora, 0.1);

// fase 2: horas pedem 11 pessoas (+1); folgas pedem 12 (+2)
assert.equal(r.fase2.contratarSoHoras, 1);
assert.equal(r.fase2.contratarMesmaEquipePorDia, 2);
quase(r.fase2.custoContratarMes, 2 * 2800);
assert.equal(r.fase2.horasFaltandoSemana, 40);
// 40 h x 4,33 x (2000/200) x 1,5 x 1,25
quase(r.fase2.custoHoraExtraMes, 40 * 4.33 * 10 * 1.5 * 1.25);

// fase 1: 42 h, uma folga; horas pedem 10,48 pessoas (+1), dias não mudam
assert.equal(r.fase1.contratarSoHoras, 1);
assert.equal(r.fase1.contratarMesmaEquipePorDia, 1);

// empresa que abre só 5 dias: as folgas não pesam, só as horas
const cinco = simular({ funcionarios: 10, salario: 2000, diasAbertos: 5 });
assert.equal(cinco.fase2.contratarMesmaEquipePorDia, 1);

// abre 7 dias, 25 pessoas: dias pedem 30 (+5)
const sete = simular({ funcionarios: 25, salario: 2200, diasAbertos: 7 });
assert.equal(sete.fase2.contratarMesmaEquipePorDia, 5);

// número exato não arredonda para cima por erro de ponto flutuante
const exato = simular({ funcionarios: 20, salario: 2000, diasAbertos: 6 });
assert.equal(exato.fase2.contratarSoHoras, 2);

// entrada ruim não quebra
const ruim = simular({ funcionarios: 'abc', salario: -5, diasAbertos: 99 });
assert.equal(ruim.funcionarios, 1);
assert.equal(ruim.diasAbertos, 7);
assert.equal(ruim.fase2.custoContratarMes, 0);

// carteira do contador
const c = simularCarteira({ clientes: 40, mediaFuncionarios: 10, salario: 2000, diasAbertos: 6 });
assert.equal(c.funcionariosAfetados, 400);
assert.equal(c.contratacoesNaCarteira, 80);

console.log('simulador: todos os testes passaram');
