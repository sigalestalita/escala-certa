# Escala Certa

Escala de trabalho dentro da lei para o fim da 6x1 (EC 141/2026). Um produto NEXA em **https://escalacerta.nexatech.ia.br**.

O que é o produto, as regras, os planos e os próximos passos estão em [PRODUTO.md](PRODUTO.md).

| Endereço | O que é |
|---|---|
| `/` | Landing com o simulador de custo e a lista de lançamento |
| `/app/` | Painel do cliente (empresa, RH ou escritório contábil) |
| `/app/admin.html` | Admin da NEXA: clientes, acessos, lista de lançamento |
| `/e/<token>` | Link pessoal do funcionário: ver a escala, confirmar, pedir troca |

## Código

- `public/motor.js`: o motor de escala (gerar, conferir a lei, custo, troca de folga). Funções puras.
- `public/simulador.js`: o cálculo do simulador da landing.
- `public/app/`: o painel (`app.js`, `painel.css`; o cliente do Supabase fica em `vendor/`).
- `public/funcionario/index.html`: a página do link pessoal.
- `worker.js`: serve tudo e responde a API (`/api/lead`, `/api/funcionario/*`, `/api/whatsapp/*`, `/api/admin/*`).
- `supabase/0001_escala.sql`: tabelas `ec_*` e regras de acesso (já aplicado no projeto nexa-comercial).
- Testes: `npm test` (simulador e motor).

Sem etapa de build: o Cloudflare publica a pasta `public/` e o `worker.js` a cada push na `main`.

## Configuração no Cloudflare (Worker `escala-certa`)

Em **Settings → Variables and Secrets**, todos como **Secret**:

| Nome | Valor | Para quê |
|---|---|---|
| `SUPABASE_URL` | `https://atzwinvlemkyttkrdumn.supabase.co` | banco |
| `SUPABASE_SERVICE_KEY` | chave secreta do Supabase (`sb_secret_...`) | link do funcionário, admin, lista |
| `ADMIN_TOKEN` | uma senha longa, com 16 caracteres ou mais | entrar em `/app/admin.html` |

O domínio `escalacerta.nexatech.ia.br` está declarado em `wrangler.jsonc` e é criado no deploy.

## Como dar acesso a um cliente

1. Abra `/app/admin.html` e entre com o `ADMIN_TOKEN`.
2. Em **Novo cliente**, crie a empresa ou o escritório. Ou clique em **Virar cliente** num contato da lista de lançamento.
3. Em **Dar acesso**, informe o e-mail. A senha aparece uma vez só: copie a mensagem e mande ao cliente.
4. No primeiro acesso, o cliente cadastra a empresa, a equipe e os turnos, e gera a primeira escala.

## WhatsApp automático (opcional)

Sem configuração, o painel envia por **Abrir no WhatsApp**: abre a conversa com a mensagem e o link prontos, e o gestor só aperta enviar. Com a API oficial da Meta ligada, o botão **Enviar a todos pelo WhatsApp** manda a escala de cada pessoa de uma vez.

Modelo de mensagem `escala_pronta` (categoria **Utilidade**, idioma **pt_BR**):

> Olá, {{1}}! Sua escala na {{2}} de {{3}} está pronta. Toque em "Ver minha escala" para conferir seus turnos e confirmar.

Botões: **Ver minha escala** (link `https://escalacerta.nexatech.ia.br/e/{{1}}`, com o código pessoal da pessoa) e **Confirmo que vi** (resposta rápida).

Segredos no Worker (tipo Secret):

| Nome | O que é |
|---|---|
| `WHATSAPP_TOKEN` | token permanente de um usuário do sistema no Meta Business, com `whatsapp_business_messaging` |
| `WHATSAPP_PHONE_ID` | o ID do número que envia (não é o número de telefone) |
| `WHATSAPP_VERIFY_TOKEN` | texto combinado para a Meta confirmar o webhook |
| `WHATSAPP_APP_SECRET` | chave secreta do app da Meta, para conferir a assinatura do webhook |

Webhook: `https://escalacerta.nexatech.ia.br/api/whatsapp/webhook`, configurado só no número da Escala Certa (override por número), para não interferir no webhook do Compass. Quem toca em **Confirmo que vi** ou responde "ok", "confirmo" ou "sim" tem a escala marcada como confirmada.

## Ver os contatos da lista

```sql
select criado_em, nome, empresa, cargo, funcionarios, whatsapp, email, canal, rastreio->'simulacao' as simulacao
from leads_inbound where produto = 'Escala Certa' order by criado_em desc;
```

Nos anúncios, use links com UTM (ex.: `?utm_source=meta&utm_campaign=6x1-empresa`). A página grava a campanha no contato e dispara o evento `Lead` do pixel da Meta quando ele estiver instalado.
