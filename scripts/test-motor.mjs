// node scripts/test-motor.mjs
import assert from 'node:assert/strict';
import { gerarEscala, avaliarEscala, trocarFolga, melhorTurnoNoDia, regrasPadrao, feriadosNacionais, duracaoTurno, segundaDaSemana, diaSemana } from '../public/motor.js';

const turnos = [
  { id: 'm', nome: 'Manhã', inicio: '08:00', fim: '16:20', intervaloMin: 60 },
  { id: 't', nome: 'Tarde', inicio: '13:40', fim: '22:00', intervaloMin: 60 },
  { id: 'd', nome: 'Domingo', inicio: '10:00', fim: '18:00', intervaloMin: 60 },
];
const demanda = [];
for (const d of [1, 2, 3, 4, 5]) demanda.push({ dia: d, turno: 'm', minimo: 3 }, { dia: d, turno: 't', minimo: 3 });
demanda.push({ dia: 6, turno: 'm', minimo: 4 }, { dia: 6, turno: 't', minimo: 4 }, { dia: 0, turno: 'd', minimo: 3 });
const equipe = (n) => Array.from({ length: n }, (_, i) => ({ id: 'f' + i, nome: 'Pessoa ' + (i + 1), salario: 2100 }));
const base = (extra = {}) => ({ inicio: '2027-12-20', semanas: 4, diasAbertos: [0, 1, 2, 3, 4, 5, 6], turnos, demanda, funcionarios: equipe(12), regras: regrasPadrao('dez2027'), ...extra });

// utilidades
assert.equal(duracaoTurno(turnos[0]), 7 + 20 / 60);
assert.equal(duracaoTurno({ inicio: '22:00', fim: '06:00', intervaloMin: 60 }), 7);
assert.equal(segundaDaSemana('2027-12-23'), '2027-12-20');
assert.equal(diaSemana('2027-12-26'), 0);
const f2027 = feriadosNacionais(2027).map((f) => f.data);
assert.ok(f2027.includes('2027-03-26'), 'Sexta-feira Santa de 2027 é 26/03');
assert.ok(f2027.includes('2027-11-20'));

// 1. loja viável: nenhuma violação, nenhum buraco
const r = gerarEscala(base());
assert.equal(r.erros, 0, JSON.stringify(r.violacoes.slice(0, 3)));
assert.equal(r.buracos.length, 0);
for (const p of Object.values(r.porPessoa)) {
  p.horasSemana.forEach((h) => assert.ok(h <= 40 + 1e-9));
  p.folgasSemana.forEach((f) => assert.ok(f >= 2));
}
// feriados fechados: ninguém trabalha no Natal
for (const f of equipe(12)) assert.ok(!r.alocacoes[f.id]['2027-12-25'].turno);

// 2. equipe pequena: aparecem buracos, mas nunca violação de lei
const pequena = gerarEscala(base({ funcionarios: equipe(5) }));
assert.equal(pequena.erros, 0);
assert.ok(pequena.buracos.length > 0);
assert.ok(pequena.custo.custoHoraExtraMes > 0);

// 3. interjornada: tarde até 22h e manhã às 8h no dia seguinte é proibido
const manual = JSON.parse(JSON.stringify(r.alocacoes));
const fid = 'f0';
const dias = r.periodo.dias;
manual[fid][dias[0]] = { turno: 't' };
manual[fid][dias[1]] = { turno: 'm' };
const v1 = avaliarEscala(base(), manual);
assert.ok(v1.violacoes.some((v) => v.tipo === 'interjornada' && v.funcionarioId === fid));

// 4. sete dias seguidos e folgas a menos
const semFolga = JSON.parse(JSON.stringify(r.alocacoes));
for (let i = 0; i < 7; i++) semFolga.f1[dias[i]] = { turno: diaSemana(dias[i]) === 0 ? 'd' : 'm' };
const v2 = avaliarEscala(base(), semFolga);
assert.ok(v2.violacoes.some((v) => v.tipo === 'dias-seguidos' && v.funcionarioId === 'f1'));
assert.ok(v2.violacoes.some((v) => v.tipo === 'folgas' && v.funcionarioId === 'f1'));
assert.ok(v2.violacoes.some((v) => v.tipo === 'horas-semana' && v.funcionarioId === 'f1'));

// 5. domingo: três domingos seguidos trabalhando viola a regra do comércio
const domingos = JSON.parse(JSON.stringify(r.alocacoes));
for (const d of dias.filter((x) => diaSemana(x) === 0).slice(0, 3)) domingos.f2[d] = { turno: 'd' };
const v3 = avaliarEscala(base(), domingos);
assert.ok(v3.violacoes.some((v) => v.tipo === 'domingo' && v.funcionarioId === 'f2'));

// 6. restrições da pessoa são respeitadas
const restrito = equipe(12);
restrito[0].indisponivel = [6];
restrito[1].ausencias = ['2027-12-21', '2027-12-22'];
restrito[2].turnos = ['m'];
restrito[3].domingoQuinzenal = true;
const r6 = gerarEscala(base({ funcionarios: restrito }));
assert.equal(r6.erros, 0, JSON.stringify(r6.violacoes.filter((v) => v.severidade === 'erro').slice(0, 3)));
for (const d of dias) {
  if (diaSemana(d) === 6) assert.ok(!r6.alocacoes.f0[d].turno, 'f0 não trabalha sábado');
  const c = r6.alocacoes.f2[d];
  if (c.turno) assert.equal(c.turno, 'm');
}
assert.ok(!r6.alocacoes.f1['2027-12-21'].turno && !r6.alocacoes.f1['2027-12-22'].turno);

// 7. troca de folga
const diaTrab = dias.find((d) => r.alocacoes.f4[d].turno && diaSemana(d) !== 0);
const semanaDoDia = dias.slice(Math.floor(dias.indexOf(diaTrab) / 7) * 7, Math.floor(dias.indexOf(diaTrab) / 7) * 7 + 7);
const diaFolga = semanaDoDia.find((d) => !r.alocacoes.f4[d].turno && d !== '2027-12-25');
const trocada = trocarFolga(r.alocacoes, 'f4', diaTrab, diaFolga);
assert.ok(!trocada.f4[diaTrab].turno);
assert.equal(trocada.f4[diaFolga].turno, r.alocacoes.f4[diaTrab].turno);
assert.throws(() => trocarFolga(r.alocacoes, 'f4', diaFolga, diaTrab));
// trocar para o domingo usa o turno de domingo, não o turno do dia de semana
const domSemana = semanaDoDia[6];
if (!r.alocacoes.f4[domSemana].turno) {
  assert.equal(melhorTurnoNoDia(base(), r.alocacoes, domSemana, 'f4', 'm'), 'd');
}

// 8. fase 1 (42 h, 1 folga) e regra atual
const r8 = gerarEscala(base({ regras: regrasPadrao('dez2026'), funcionarios: equipe(10) }));
assert.equal(r8.erros, 0);
for (const p of Object.values(r8.porPessoa)) p.horasSemana.forEach((h) => assert.ok(h <= 42 + 1e-9));

// 9. cargo: demanda por caixa só é atendida por caixa
const comCargo = equipe(12).map((f, i) => ({ ...f, cargo: i < 4 ? 'caixa' : 'vendedor' }));
const demCargo = [...demanda, ...[1, 2, 3, 4, 5, 6].map((d) => ({ dia: d, turno: 'm', cargo: 'caixa', minimo: 1 }))];
const r9 = gerarEscala(base({ funcionarios: comCargo, demanda: demCargo }));
assert.equal(r9.erros, 0);
for (const d of dias.filter((x) => diaSemana(x) >= 1 && diaSemana(x) <= 6 && x !== '2027-12-25' && x !== '2028-01-01')) {
  const caixas = comCargo.filter((f) => f.cargo === 'caixa' && r9.alocacoes[f.id][d].turno === 'm').length;
  if (!r9.buracos.some((b) => b.data === d && b.cargo === 'caixa')) assert.ok(caixas >= 1, `caixa na manhã de ${d}`);
}

// 10. exigência de cargo fica DENTRO do total do turno (7 pessoas, sendo 3 caixas = 7, não 10)
const demDentro = [];
for (const d of [1, 2, 3, 4, 5, 6]) demDentro.push({ dia: d, turno: 'm', minimo: 4 }, { dia: d, turno: 'm', cargo: 'caixa', minimo: 2 }, { dia: d, turno: 't', minimo: 3 });
const r10 = gerarEscala(base({ funcionarios: comCargo, demanda: demDentro, diasAbertos: [1, 2, 3, 4, 5, 6] }));
assert.equal(r10.cobertura['2027-12-20'].m.minimo, 4);
assert.equal(r10.erros, 0);
assert.equal(r10.buracos.length, 0, JSON.stringify(r10.buracos.slice(0, 3)));
// só linhas com cargo: o total é a soma delas
const soCargo = [1, 2, 3, 4, 5].flatMap((d) => [{ dia: d, turno: 'm', cargo: 'caixa', minimo: 1 }, { dia: d, turno: 'm', cargo: 'vendedor', minimo: 2 }]);
const r11 = gerarEscala(base({ funcionarios: comCargo, demanda: soCargo, diasAbertos: [1, 2, 3, 4, 5] }));
assert.equal(r11.cobertura['2027-12-20'].m.minimo, 3);

console.log('motor: todos os testes passaram');
