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

Sem configuração, o painel envia por **Abrir no WhatsApp**: abre a conversa com a mensagem e o link prontos, e o gestor só aperta enviar. Para enviar a todos de uma vez pela API oficial da Meta:

1. No Meta Business, crie um app com WhatsApp e um número de envio.
2. Crie o modelo de mensagem `escala_publicada`, categoria **Utilidade**, idioma **Português (BR)**, com este texto:
   > Olá, {{1}}! Sua escala na {{2}} de {{3}} está pronta. Veja seus turnos e confirme por aqui: {{4}}
3. Cadastre no Worker os Secrets: `WHATSAPP_TOKEN` (token permanente do usuário do sistema), `WHATSAPP_PHONE_ID`, `WHATSAPP_VERIFY_TOKEN` (qualquer texto) e `WHATSAPP_APP_SECRET` (chave secreta do app).
4. No app da Meta, configure o webhook em `https://escalacerta.nexatech.ia.br/api/whatsapp/webhook`, com o mesmo `WHATSAPP_VERIFY_TOKEN`, e assine o campo `messages`.

Quem responde "ok", "confirmo" ou "sim" tem a escala marcada como confirmada e recebe um obrigado.

## Ver os contatos da lista

```sql
select criado_em, nome, empresa, cargo, funcionarios, whatsapp, email, canal, rastreio->'simulacao' as simulacao
from leads_inbound where produto = 'Escala Certa' order by criado_em desc;
```

Nos anúncios, use links com UTM (ex.: `?utm_source=meta&utm_campaign=6x1-empresa`). A página grava a campanha no contato e dispara o evento `Lead` do pixel da Meta quando ele estiver instalado.
