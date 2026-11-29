# Escala Certa · especificação do produto

Um produto NEXA. Versão 1, novembro de 2026.

## O problema

A Emenda Constitucional 141/2026 acaba com a escala 6x1. A jornada cai para 42 h dois meses depois da publicação (dezembro de 2026) e para 40 h, com duas folgas por semana, catorze meses depois (dezembro de 2027). Pequenos varejos, restaurantes, farmácias e serviços que funcionam 6 ou 7 dias por semana vão ter de refazer a escala da equipe, contratar ou pagar hora extra. Hoje a escala é feita em planilha, papel ou grupo de WhatsApp, sem conferir a lei.

## Para quem

| Perfil | O que compra | Como chega |
|---|---|---|
| Dono ou gerente de empresa com 5 a 80 pessoas em turno | A escala pronta, dentro da lei, e a equipe avisada | Anúncio e simulador |
| RH ou DP de rede pequena | Custo de cada cenário para a diretoria e escala por loja | Anúncio, LinkedIn |
| Escritório contábil ou de DP | A escala de todos os clientes, com a marca do escritório | Venda direta, parceria |

## O que o produto faz (v1, no ar)

**Painel** (`/app`)
- Cadastro da empresa: dias em que abre, regra (atual, fase 1 ou fase 2 da EC 141), encargos, domingos, feriados locais.
- Equipe: nome, cargo, WhatsApp, salário, jornada do contrato, dias em que não pode, folga preferida, turnos que faz, férias e ausências, domingo quinzenal. Importação colando a lista da planilha.
- Turnos e movimento: turnos com entrada, saída e intervalo; mínimo de pessoas por turno e dia; exigência de cargo (ex.: pelo menos 1 caixa na manhã).
- Escala: gera 1 a 6 semanas em segundos, mostra a grade, a cobertura de cada turno, os problemas de lei, os buracos e a hora extra estimada. Cada dia se edita com um clique, e a checagem roda na hora. Publicar, imprimir, arquivar.
- Envio: link pessoal de cada pessoa, mandado por "Abrir no WhatsApp" (sem custo) ou pela API oficial do WhatsApp (quando ligada). Lista de quem confirmou.
- Trocas de folga: a pessoa pede pelo link, o gestor aprova ou recusa, e a escala se ajusta. O sistema avisa se a troca cria problema de lei.
- Escritório contábil: várias empresas clientes no mesmo acesso, com a marca e a cor do escritório no painel e no link da equipe.

**Link do funcionário** (`/e/<token>`): sem login e sem app. Mostra as próximas semanas, destaca o dia de hoje, confirma o recebimento e pede troca de folga.

**Admin da NEXA** (`/app/admin.html`): cria clientes e acessos, gera senha nova, mostra a lista de lançamento e transforma um contato em cliente.

## Regras que o motor confere

| Regra | Padrão | Base |
|---|---|---|
| Jornada semanal | 44, 42 ou 40 h, conforme a fase | CF art. 7º, XIII, com a EC 141/2026 |
| Folgas por semana | 1, ou 2 na fase de 40 h | EC 141/2026 |
| Máximo por dia | 8 h, fora o intervalo | CF art. 7º, XIII |
| Descanso entre jornadas | 11 h | CLT art. 66 |
| Dias seguidos | no máximo 6 | OJ 410 da SDI-1 do TST |
| Domingo de folga | pelo menos 1 a cada 3 semanas (ajustável) | Lei 10.101/2000, art. 6º |
| Domingo quinzenal | a cada 2 semanas, por pessoa | CLT art. 386 |
| Feriados nacionais | fechados, salvo configuração | Leis 662/1949, 6.802/1980, 14.759/2023 |

As regras da convenção coletiva de cada categoria ainda entram à mão (ajuste de domingos, abrir em feriado). A revisão por um advogado trabalhista é condição para sair do piloto.

## Planos e preço (proposta)

Faixa dos concorrentes: de R$ 20 a R$ 250 por mês por loja (Escala 5x2, Gerador de Escala, Operance).

| Plano | Para quem | Preço por mês |
|---|---|---|
| Loja | até 15 pessoas | R$ 89 |
| Equipe | de 16 a 40 pessoas | R$ 169 |
| Rede | a partir de 2 lojas | R$ 129 por loja |
| Escritório | contador ou DP, com a marca do escritório | R$ 39 por empresa cliente (mínimo de 10) |

- Fundador (lista de lançamento): 40% de desconto por 12 meses.
- WhatsApp automático: incluso até 4 envios por pessoa por mês. O custo da Meta é baixo por mensagem.
- Implantação assistida opcional: R$ 297 (a NEXA cadastra equipe, turnos e a primeira escala).

## Como o piloto roda

1. Quem entra na lista recebe contato pelo WhatsApp.
2. A NEXA cria o cliente e o acesso no admin e, se precisar, monta a primeira escala junto.
3. O cliente publica e manda os links pelo WhatsApp.
4. A cobrança é manual no piloto (Pix ou boleto pelo Asaas, ou pela conta da NEXA).
5. A meta do piloto é de 5 a 10 clientes pagando antes de investir em cobrança automática e no autoatendimento completo.

## Próximas versões

- **v1.1:** cadastro sozinho com teste grátis e cobrança recorrente (Asaas ou Stripe com Pix); recuperação de senha por e-mail.
- **v1.2:** troca de turno entre dois colegas; banco de horas; escala 12x36.
- **v1.3:** exportação para ponto e folha (arquivo e API dos sistemas mais usados); relatório mensal para o contador.
- **v2:** motor que busca a escala mais barata (contratar, hora extra ou freelancer), leitura da convenção coletiva por IA e app do gestor.

## Arquitetura

- Página, painel e link do funcionário: arquivos estáticos servidos por um Worker do Cloudflare (`escalacerta.nexatech.ia.br`), sem etapa de build.
- Motor de escala: `public/motor.js`, funções puras, mesmo código no navegador e nos testes.
- Dados: Supabase (projeto nexa-comercial, tabelas `ec_*`, regras de acesso por organização). Quando houver vaga ou plano pago, as tabelas podem mudar para um projeto próprio rodando `supabase/0001_escala.sql`.
- API no Worker: link do funcionário, envio e retorno do WhatsApp, admin da NEXA e lista de lançamento.
