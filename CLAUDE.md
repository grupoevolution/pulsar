# Pulsar — CLAUDE.md

Sistema de WhatsApp para vendas de produtos digitais (Kirvano e PerfectPay). Feito do zero.
**Leia este arquivo inteiro antes de mexer em qualquer coisa. Atualize-o a cada mudança.**

## Como trabalhar com o dono
- Ele é leigo em programação: explicar simples, curto, com exemplo prático ("o cliente gera o Pix → acontece X").
- Claude faz tudo: código, testes locais, commits (pequenos, em português) e push na `main` do repo `grupoevolution/pulsar` (privado).
- O dono só faz o deploy no EasyPanel (VPS Hostinger, Docker). Sempre dizer exatamente o que mudar lá (variáveis, porta, volume).
- Testar localmente antes de cada push.
- Escolhas com prós e contras (leve x completo, grátis x pago): mostrar os dois lados e ELE decide.
- Sugestões de funções novas: perguntar antes de fazer.
- Visual: SaaS moderno, escuro, degradês e brilho (referência: `~/Downloads/andromeda`), fonte Space Grotesk nos títulos, **só ícones SVG (nunca emoji na interface)**, tem que funcionar bem no celular.
- Login único (ele e o sócio usam o mesmo).

## Decisões tomadas
| Data | Decisão | Por quê |
|---|---|---|
| 2026-12-03 | Motor: **Baileys direto** dentro do sistema (sem Evolution/WAHA/API paga) | Grátis por número, um serviço só no EasyPanel, controle total. Ele escolheu. |
| 2026-12-03 | Baileys **7.0.0-rc.9** (fixo, sem `^`) | A 7.0.1 fazia o celular remover o aparelho ~1 min depois de conectar (`device_removed`). A rc.9 é a que a Evolution usa em produção e ficou estável no teste. Configuração do socket copiada da Evolution (`src/wa/gerenciador.js`). |
| 2026-12-03 | Nome do navegador: `['Pulsar', 'Chrome', release()]` | Com `Browsers.macOS('Desktop')` o WhatsApp fechava a conexão antes do QR (erro 428). |
| 2026-12-03 | Botões no formato **"embrulhado"** (`viewOnceMessage` + `interactiveMessage` + nó `biz` native_flow) | Testado no iPhone e no Android: copiar código, link e resposta rápida funcionaram. O formato "simples" (sem embrulho) NÃO chegou no iPhone. Ver `enviarBotoes()` em `src/wa/mensagens.js`. |
| 2026-12-03 | Pix vai **sempre no botão "Copiar código Pix"** | Ele não quer o plano B (código em mensagem separada). |
| 2026-12-03 | Foto/vídeo de visualização única: funciona (`viewOnce: true`) | Testado. |
| 2026-12-04 | Banco: **SQLite** (arquivo no volume) | Leve, sem serviço extra. |
| 2026-12-04 | Painel sem framework (HTML + CSS + JS puro, sem build) | Leve e simples de manter. |
| 2026-12-04 | **Falha de segurança no Baileys rc.9** (GHSA-qvv5-jq5g-4cgg, crítica: mensagens falsificadas). Paliativo aplicado: ignorar `messages.upsert` com `requestId` e `shouldSyncHistoryMessage: () => false` | Corrigida só a partir da 7.0.0-rc12 / 7.0.0. **PENDENTE: testar 7.0.x (conexão estável por vários minutos + botões iPhone/Android) e trocar.** |
| 2026-12-04 | Status (stories): **desligado de fábrica** | No sistema antigo derrubou números. Testar com 1 número e mostrar o risco antes. NÃO testar no número principal dele. |

## Estado atual (o que já existe)
- **Login** (usuário/senha das variáveis `PAINEL_USUARIO`/`PAINEL_SENHA`), cookie assinado, 5 tentativas erradas = bloqueio de 10 min.
- **Números**: adicionar com nome → QR na tela (renova sozinho, para depois de 5 QRs), estado ao vivo (conectado, aguardando QR, reconectando, desligado, desconectado, bloqueado), enviadas/recebidas hoje, ligar/desligar (desligar = para o socket sem perder o login), reconectar, gerar QR, renomear, desconectar (logout), excluir.
  - Queda comum → reconecta sozinho (espera cada vez maior, até 60 s). Celular removeu o aparelho (401) → apaga a sessão e pede QR. 403 → "bloqueado".
- **Conversas**: caixa unificada (todos os números) ou filtrada por número; etiqueta colorida mostra por qual número veio; busca por nome/telefone; não lidas; abrir conversa marca como lida (tracinhos azuis pro cliente); responder com texto, foto, vídeo, arquivo, áudio gravado no navegador (convertido para ogg/opus com ffmpeg e enviado como áudio de voz); foto/vídeo com opção de visualização única; nova conversa por telefone.
  - Antes de cada envio: simula "digitando..." (ou "gravando áudio...") por um tempo proporcional ao texto.
  - Mensagens mandadas pelo próprio celular também aparecem (origem "pelo celular").
  - Contatos que chegam como `@lid` são convertidos para o telefone quando o WhatsApp informa (`remoteJidAlt` / `lidMapping`).
- Tempo real no painel via SSE (`/api/stream`).
- Grupos, status e canais são ignorados.
- Histórico antigo não é importado (só mensagens a partir da conexão, até 2 dias).

## Próximos passos (ordem combinada)
1. **Webhooks Kirvano e PerfectPay** → Pix gerado e não pago em X min (padrão 7, configurável) → mensagem com botão "Copiar código Pix"; compra aprovada → mensagem com acesso (botão de link); carrinho abandonado e reembolso → mensagens próprias. Textos com `{nome} {produto} {valor} {pix}` editáveis. Para entender os formatos: LER (sem alterar) `~/Downloads/areademembros2-0-main/lib/gateways/kirvano.js` e `perfectpay.js`.
2. **Rodízio de números**: dividir os envios entre os conectados; cliente que já falou com um número fica sempre nele; número desligado/caído sai da fila.
3. **Proteção dos números** (obrigatório em tudo que for automático): intervalo variado, limite diário por número (aquecimento para número novo), variações de texto, pausa automática quando falhar, lista de bloqueio "SAIR/PARAR", horário permitido (ex.: 8h–22h).
4. Listas de clientes (importar CSV/Excel da Kirvano e PerfectPay — pedir arquivo de exemplo antes).
5. Disparos e funis (continua só quando o cliente responde).
6. Palavra-chave / saudação.
7. Status e salvar contatos (Google Contacts).
8. Painel de resultados (Pix recuperados, valor recuperado, por dia e por número).

## Estrutura
```
src/server.js            servidor Express, segurança, rotas
src/config.js            variáveis de ambiente e pastas
src/db.js                SQLite (tabelas: numeros, conversas, mensagens)
src/auth.js              login único
src/eventos.js           tempo real (SSE)
src/wa/gerenciador.js    conexões Baileys (uma por número), QR, reconexão
src/wa/mensagens.js      salvar recebidas, enviar texto/mídia/botões, marcar lidas
src/rotas/numeros.js     API da tela Números
src/rotas/conversas.js   API da tela Conversas
public/                  painel (index.html, style.css, app.js, icones.js)
data/                    (não vai pro git) banco, sessões do WhatsApp, mídias
```

## Rodar localmente
```
npm install
npm run dev        # http://localhost:3000
```
Sem `PAINEL_SENHA`, o sistema cria uma senha temporária em `data/.senha-temporaria` (e mostra no log). Usuário padrão: `admin`.

## EasyPanel (deploy)
- Painel do EasyPanel: http://46.202.150.129:3000 (projeto `iago`, serviço `pulsar`). Endereço do Pulsar: https://iago-pulsar.jq3pgw.easypanel.host
- Deploy é manual (botão Implantar); "Deploy Automático" está desligado.
- Serviço tipo **App**, fonte GitHub `grupoevolution/pulsar`, branch `main`, build por **Dockerfile**.
- Porta do container: **3000**.
- Volume (Mounts → Volume): nome `pulsar-data`, caminho **`/app/data`**. Sem isso, toda atualização desconecta os números e apaga as conversas.
- Variáveis de ambiente:
  - `PAINEL_USUARIO` — usuário do login
  - `PAINEL_SENHA` — senha do login (forte)
  - `SESSION_SECRET` — texto aleatório longo (se faltar, é gerado e salvo no volume)
  - opcional `LOG_BAILEYS=warn` para ver mais detalhes no log
- Domínio com HTTPS (o EasyPanel faz). Gravar áudio no navegador exige HTTPS.

## Cuidados
- Build no EasyPanel precisa de python3/make/g++ (o better-sqlite3 compila lá) e de git (libsignal). Já está no Dockerfile.
- Dockerfile em 2 etapas: a 1ª tem git + ferramentas de compilação, porque o Baileys baixa o `libsignal` direto do GitHub (o package-lock aponta por SSH; o Dockerfile troca para HTTPS). Sem isso o build quebra no `npm ci`.
- Nunca atualizar o Baileys sem testar conexão por alguns minutos + botões no iPhone e no Android.
- `data/` nunca vai pro git (tem as sessões do WhatsApp = acesso aos números).
- Uma pasta de sessão por número em `data/sessoes/<id>`.
