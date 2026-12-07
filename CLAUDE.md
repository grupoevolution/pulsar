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
| 2026-12-04 | Aviso de domínio novo para ~100 mil compradores antigos: sugerido 1º redirecionar o domínio antigo, 2º SMS, 3º WhatsApp com chips separados, recentes primeiro, 1ª mensagem com botões e link só para quem responder. API oficial da Meta não serve (proíbe produto adulto). | Ele levou muitos bloqueios mandando direto pelo WhatsApp. Ele não tem mais o domínio antigo → vai pelo Disparos (chips separados). |
| 2026-12-04 | Chips: desaconselhado comprar número "pronto" no Telegram (CPF de terceiros, dono pode recuperar o número, já vêm marcados). Sugerido chip pré-pago de operadora no CPF/CNPJ dele. | Segurança e legalidade. |
| 2026-12-04 | Status (stories): **desligado de fábrica** | No sistema antigo derrubou números. Testar com 1 número e mostrar o risco antes. NÃO testar no número principal dele. |

## Estado atual (o que já existe)
- **Login** (usuário/senha das variáveis `PAINEL_USUARIO`/`PAINEL_SENHA`), cookie assinado, 5 tentativas erradas = bloqueio de 10 min.
- **Números**: adicionar com nome → QR na tela (renova sozinho, para depois de 5 QRs), estado ao vivo (conectado, aguardando QR, reconectando, desligado, desconectado, bloqueado), enviadas/recebidas hoje, ligar/desligar (desligar = para o socket sem perder o login), reconectar, gerar QR, renomear, desconectar (logout), excluir.
  - Queda comum → reconecta sozinho (espera cada vez maior, até 60 s). Celular removeu o aparelho (401) → apaga a sessão e pede QR. 403 → "bloqueado".
- **Conversas**: caixa unificada (todos os números) ou filtrada por número; etiqueta colorida mostra por qual número veio; busca por nome/telefone; não lidas; abrir conversa marca como lida (tracinhos azuis pro cliente); responder com texto, foto, vídeo, arquivo, áudio gravado no navegador (convertido para ogg/opus com ffmpeg e enviado como áudio de voz); foto/vídeo com opção de visualização única; nova conversa por telefone.
  - Antes de cada envio: simula "digitando..." (ou "gravando áudio...") por um tempo proporcional ao texto.
  - Mensagens mandadas pelo próprio celular também aparecem (origem "pelo celular").
  - Contatos que chegam como `@lid` são convertidos para o telefone quando o WhatsApp informa (`remoteJidAlt` / `lidMapping`).
- **Automações** (tela Automações, `src/automacoes.js`): webhooks Kirvano/PerfectPay em `/webhook/<gateway>/<segredo>` (segredo na tabela `ajustes`, dá para trocar em Ajustes).
  - Pix gerado e não pago → espera X min (padrão 7) → texto + botão "Copiar código Pix". Se pagar antes, cancela. Pagou depois da mensagem = "recuperado".
  - Compra aprovada (precisa colocar o link de acesso), carrinho abandonado (cancela se o cliente voltar e gerar Pix/comprar) e reembolso: desligados de fábrica.
  - Mensagens são uma lista de passos: texto, botão Pix, botão de link, botões de resposta, foto, vídeo, áudio, pausa. Foto/vídeo logo antes de um passo de botões vai junto numa mensagem só (mídia no `header` do interactiveMessage, `prepareWAMessageMedia`). **Falta confirmar no iPhone e no Android.** Variáveis `{nome} {produto} {valor} {pix} {link} {email}` e variações `{Oi|Olá}`.
  - Botões "Testar no meu WhatsApp" e "Simular uma venda" (vendas com id `TESTE-...`).
  - Abas: últimas vendas, fila de envios, avisos dos gateways (JSON completo).
- **Fila + rodízio + proteção** (`src/fila.js`, roda a cada 3 s): cliente fica no número que já conversou; senão vai pro menos usado. Intervalo sorteado entre contatos por número (na tela em minutos, até 6 h; guardado em segundos; o "livre em" fica salvo em `numeros.livre_em` para não zerar no deploy). Resposta a quem acabou de falar (`numero_fixo`) não espera o intervalo: sai depois de `resposta_min`–`resposta_max` s e deixa 30–60 s até o próximo contato novo. "Digitando…" das mensagens automáticas entre `digitando_min`–`digitando_max` s (texto maior = mais perto do máximo); mensagens do painel continuam rápidas. horário 8h–22h, limite diário por número com aquecimento (20 + 15/dia), "digitando…", pausa automática após 3 falhas, lista de bloqueio (SAIR/PARAR/STOP/CANCELAR responde e bloqueia). Tudo ajustável na tela Ajustes; limite por número no ícone de escudo do cartão.
- **Resultados**: valor recuperado, % de recuperação, mensagens, respostas (cliente escreveu em até 48 h), vendas aprovadas; por dia e por número.
- **Listas** (`src/planilhas.js`, `src/rotas/listas.js`): importa o relatório de vendas da Kirvano (CSV `;` em Windows-1252) e da PerfectPay (.xlsx, lido sem biblioteca: zip + XML) ou qualquer planilha com Nome/Telefone. Vendas vão para a tabela `historico` (sem repetir: gateway + código). Clientes = vendas importadas + vendas dos webhooks, agrupadas por telefone (`chaveTelefone`: celular sem o 9 ganha o 9, para juntar o mesmo cliente). Filtros: compraram / 2+ compras / não pagaram / reembolsaram, produto, plataforma, período, gasto mínimo, busca; ordenar; salvar como lista (lista fixa em `lista_contatos`); exportar CSV para Excel; desfazer importação. Testado com 100 mil vendas (importa em ~1 s, filtra em ~0,3 s).
- **Disparos** (`src/disparos.js`, `src/rotas/disparos.js`): campanha para uma lista salva, com até 4 etapas. Etapa 1 vai para todos (padrão: aviso de domínio novo com botões [Sim, quero] [Não], sem link); a etapa seguinte só vai para quem responder, pelo mesmo número (`numero_fixo` na fila, origem `disparo_resposta`, fura o horário e o limite). "Não"/SAIR para. Quem comprou mais recente recebe primeiro. O alimentador (a cada 10 s) põe só ~2 contatos por chip na fila. Só disparam os números marcados "Usar em disparos" (cartão do número → escudo, ou "Escolher chips"), cada um com `limite_disparo` próprio (padrão 40/dia, e nunca acima do aquecimento). Cada chip pode ter intervalo próprio entre contatos (`numeros.intervalo_min/max` em segundos, vazio = o de Ajustes), em "Escolher chips" ou no escudo do número; o contato vai para o chip livre que usou menos do seu limite de disparo. Pausar devolve à espera quem ainda não recebeu. Fila avisa o fim de cada envio pelo evento `fila_fim` no `barramento`.
- **Respostas** (`src/respostas.js`, tela Respostas): palavra-chave (contém / exata, palavras inteiras, sem acento; não repete para a mesma pessoa por X h) e saudação (1ª mensagem do contato, ou depois de X dias sem conversa). Vêm desligadas: "Saudação" e "Acesso / link" (precisa do link). Saem pelo mesmo número, em 3–8 s, a qualquer hora. Ordem: disparo esperando resposta > palavra-chave > saudação. "Não"/SAIR nunca recebem.
- **Google Contatos** (`src/google.js`, seção em Ajustes): People API com OAuth da conta Google dele (ID e chave secreta do cliente colados em Ajustes — Claude NÃO digita a chave secreta; quem cola é ele). Salva no marcador "Pulsar", um por vez (1,5 s), quem respondeu o disparo (menos "Não") e quem mandou qualquer mensagem (menos SAIR); botão para salvar também quem já conversou. Limite do Google: 25 mil por conta. Endereço de retorno: `<site>/api/google/retorno`.
- **Menu no celular**: Conversas, Números, Disparos, Automações + "Mais" (Listas, Respostas, Resultados, Ajustes).
- **Conversa**: botão para mandar mensagem com botão (copiar código / link / respostas) e bloquear o cliente para envios automáticos.
- Tempo real no painel via SSE (`/api/stream`).
- Grupos, status e canais são ignorados.
- Histórico antigo não é importado (só mensagens a partir da conexão, até 2 dias).

## Próximos passos (ordem combinada)
1. ~~Webhooks, rodízio, proteção, resultados~~ (feito 2026-12-04). Falta: confirmar com um webhook real da Kirvano e da PerfectPay (ver aba "Avisos dos gateways").
4. ~~Listas~~ (feito 2026-12-04).
5. ~~Disparos~~ (feito 2026-12-04). Falta testar com chip real: botão de resposta "Sim" chegando como texto (lido de `interactiveResponseMessage` body ou `paramsJson.id`).
6. ~~Palavra-chave / saudação~~ (feito 2026-12-04).
   **Google Contatos: PAUSADO a pedido dele (2026-12-04).** O que está no ar salva numa conta só, mas ele vai usar 2 celulares com 3 WhatsApps cada e uma conta Google por celular → precisa de várias contas, cada uma com seus WhatsApps. Versão com várias contas começada em `git stash` ("Google Contatos com várias contas"): falta tabela `google_contas` + `contatos_google` no db.js, rotas e tela. No Google Cloud (conta Grupo Evolution) já existe o projeto "Pulsar" (tranquil-buffer-516704-c7) com a People API ativada; a tela de consentimento parou no último passo (aceitar a política de dados do Google: precisa do OK dele). Depois: criar cliente OAuth (Web, endereço de retorno `<site>/api/google/retorno`), publicar o app (sair do modo teste, senão a autorização expira em 7 dias), e ele cola ID + chave secreta no Pulsar.
7. Status: ele NÃO quer (2026-12-04).
8. Trocar Baileys para 7.0.x (falha de segurança) testando dentro do Pulsar.
9. **Ideia futura (ele pediu para depois, 2026-12-05):** áudios prontos. Uma biblioteca de áudios salvos e, na conversa aberta, um botão que abre a lista e manda o áudio escolhido como gravado na hora.

## Estrutura
```
src/server.js            servidor Express, segurança, rotas
src/config.js            variáveis de ambiente e pastas
src/db.js                SQLite (numeros, conversas, mensagens, ajustes, automacoes, vendas, webhooks, fila, bloqueados)
src/util.js              telefone, variáveis/variações de texto, ajustes de proteção
src/automacoes.js        leitura dos webhooks Kirvano/PerfectPay e regras de cada automação
src/fila.js              fila de envios, rodízio, limites, pausa automática
src/planilhas.js         leitura das planilhas (CSV/Excel) da Kirvano, PerfectPay ou manual
src/rotas/listas.js      API de contatos, listas, importar e exportar
src/disparos.js          motor dos disparos (alimentador, respostas, etapas)
src/rotas/disparos.js    API de disparos
src/respostas.js         palavra-chave e saudação
src/google.js            Google Contatos (OAuth + People API)
src/rotas/respostas.js   API de respostas e do Google
src/rotas/automacoes.js  API de automações, webhooks, fila, ajustes, bloqueio, resultados
src/auth.js              login único
src/eventos.js           tempo real (SSE)
src/wa/gerenciador.js    conexões Baileys (uma por número), QR, reconexão
src/wa/mensagens.js      salvar recebidas, enviar texto/mídia/botões, marcar lidas
src/rotas/numeros.js     API da tela Números
src/rotas/conversas.js   API da tela Conversas
public/                  painel (index.html, style.css, app.js, paginas.js = Automações/Resultados/Ajustes, icones.js)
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
