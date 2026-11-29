# Escala Certa

Landing e simulador gratuito do fim da escala 6x1, um produto NEXA. Serve para validar a demanda antes de construir o gerador de escala.

- `public/index.html`: a página (hero, prazos, simulador com três perfis, lista de lançamento, dúvidas).
- `public/simulador.js`: o cálculo. Funções puras, testadas em `scripts/test.mjs` (`npm test`).
- `worker.js`: serve a página e recebe o formulário em `POST /api/lead`, gravando na tabela `leads_inbound` do Supabase **nexa-comercial** com `produto = 'Escala Certa'` e `material = 'simulador-6x1'`.

## Regras e premissas do simulador

Base: Emenda Constitucional 141/2026 (promulgada em 16/10/2026). **Confirmar as datas no Diário Oficial.**

| Fase | Quando | Regra usada |
|---|---|---|
| 1 | 2 meses após a publicação (dez/2026) | 42 h por semana, uma folga |
| 2 | 14 meses após a publicação (dez/2027) | 40 h por semana, duas folgas |

- Hoje a equipe trabalha em 6x1, 44 h, e a empresa quer manter a mesma cobertura.
- Contratações: o maior número entre "repor as horas" e "manter as mesmas pessoas em cada dia aberto".
- Valor da hora = salário ÷ (jornada × 5): 220, 210, 200.
- Hora extra: adicional de 50% e reflexos (DSR, FGTS) estimados em 25%; 4,33 semanas por mês.
- Encargos e provisões: 35%, 40% (padrão) ou 70%, escolhidos na página.
- Ponto a confirmar: se as duas folgas já valem na fase de 42 h. Hoje o simulador aplica só na fase de 40 h.

## Publicação (Cloudflare, igual ao nexa-cowork e ao nexa-brain)

1. Worker do Cloudflare ligado a este repositório. Build command vazio; deploy command `npx wrangler deploy`. Cada push em `main` publica.
2. Em **Settings → Variables and Secrets**, cadastre como **Secret**:
   - `SUPABASE_URL`: `https://atzwinvlemkyttkrdumn.supabase.co`
   - `SUPABASE_SERVICE_KEY`: a chave secreta do projeto nexa-comercial (Supabase → Project Settings → API Keys): a `secret` (sb_secret_...) ou a `service_role` da aba Legacy. As duas funcionam.
3. Domínio: `escalacerta.nexatech.ia.br`, declarado em `wrangler.jsonc` (`routes`). O deploy cria o DNS e o certificado.

Sem os segredos, a página funciona e o formulário responde que o cadastro está fora do ar.

## Ver os contatos

```sql
select criado_em, nome, empresa, cargo, funcionarios, whatsapp, email, canal, rastreio->'simulacao' as simulacao
from leads_inbound where produto = 'Escala Certa' order by criado_em desc;
```

## Anúncios

Use links com UTM (ex.: `?utm_source=meta&utm_campaign=6x1-empresa`). A página guarda os parâmetros e grava no contato. Se o pixel da Meta for instalado, o envio do formulário dispara o evento `Lead`.
