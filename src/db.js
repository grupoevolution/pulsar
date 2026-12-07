// Banco de dados: um arquivo SQLite dentro do volume (data/pulsar.db)
import Database from 'better-sqlite3'
import path from 'path'
import { DATA_DIR } from './config.js'

export const db = new Database(path.join(DATA_DIR, 'pulsar.db'))
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 5000')

db.exec(`
CREATE TABLE IF NOT EXISTS numeros (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em INTEGER NOT NULL,
  conectado_em INTEGER
);

CREATE TABLE IF NOT EXISTS conversas (
  id INTEGER PRIMARY KEY,
  numero_id INTEGER NOT NULL REFERENCES numeros(id) ON DELETE CASCADE,
  jid TEXT NOT NULL,
  lid TEXT,
  telefone TEXT,
  nome TEXT,
  ultima_msg TEXT,
  ultima_em INTEGER,
  nao_lidas INTEGER NOT NULL DEFAULT 0,
  UNIQUE(numero_id, jid)
);
CREATE INDEX IF NOT EXISTS conversas_ordem ON conversas(ultima_em DESC);
CREATE INDEX IF NOT EXISTS conversas_lid ON conversas(numero_id, lid);

CREATE TABLE IF NOT EXISTS mensagens (
  id INTEGER PRIMARY KEY,
  conversa_id INTEGER NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
  numero_id INTEGER NOT NULL,
  wa_id TEXT,
  chave TEXT,
  de_mim INTEGER NOT NULL DEFAULT 0,
  origem TEXT,            -- painel | celular | cliente | automatico
  tipo TEXT NOT NULL,     -- texto | imagem | video | audio | documento | figurinha | outro
  texto TEXT,
  midia TEXT,
  mime TEXT,
  status INTEGER NOT NULL DEFAULT 0, -- 0 pendente, 1 enviada, 2 servidor, 3 entregue, 4 lida, -1 erro
  criado_em INTEGER NOT NULL,
  UNIQUE(numero_id, wa_id)
);
CREATE INDEX IF NOT EXISTS mensagens_conversa ON mensagens(conversa_id, criado_em);
CREATE INDEX IF NOT EXISTS mensagens_envio ON mensagens(numero_id, de_mim, criado_em);

-- Ajustes gerais (proteção, horários, segredo dos webhooks...) em JSON
CREATE TABLE IF NOT EXISTS ajustes (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);

-- Automações por evento do gateway: pix_pendente, aprovada, abandono, reembolso
CREATE TABLE IF NOT EXISTS automacoes (
  tipo TEXT PRIMARY KEY,
  ativo INTEGER NOT NULL DEFAULT 0,
  atraso_min INTEGER NOT NULL DEFAULT 0,
  passos TEXT NOT NULL DEFAULT '[]'
);

-- Vendas recebidas pelos webhooks (uma linha por venda; o status vai mudando)
CREATE TABLE IF NOT EXISTS vendas (
  id INTEGER PRIMARY KEY,
  gateway TEXT NOT NULL,
  venda_id TEXT NOT NULL,
  status TEXT NOT NULL,          -- pendente | aprovada | abandono | reembolsada | cancelada | recusada
  nome TEXT, telefone TEXT, email TEXT, produto TEXT,
  valor REAL, pix TEXT, link TEXT, metodo TEXT,
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL,
  pago_em INTEGER,
  cobrado_em INTEGER,            -- quando mandamos a mensagem de recuperação
  numero_id INTEGER,
  recuperada INTEGER NOT NULL DEFAULT 0,
  UNIQUE(gateway, venda_id)
);
CREATE INDEX IF NOT EXISTS vendas_tel ON vendas(telefone, criado_em);

-- Registro bruto dos webhooks (para conferir o que o gateway mandou)
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY,
  gateway TEXT, evento TEXT, resultado TEXT, corpo TEXT,
  recebido_em INTEGER NOT NULL
);

-- Fila de envios automáticos (respeita rodízio, limites e horário)
CREATE TABLE IF NOT EXISTS fila (
  id INTEGER PRIMARY KEY,
  origem TEXT NOT NULL,          -- pix_pendente | aprovada | abandono | reembolso | teste | disparo...
  venda_id INTEGER,
  telefone TEXT NOT NULL,
  nome TEXT,
  passos TEXT NOT NULL,
  vars TEXT NOT NULL DEFAULT '{}',
  agendado_para INTEGER NOT NULL,
  prioridade INTEGER NOT NULL DEFAULT 5,  -- menor = mais urgente
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | enviando | enviada | cancelada | erro | bloqueado | sem_whatsapp
  numero_id INTEGER,
  conversa_id INTEGER,
  tentativas INTEGER NOT NULL DEFAULT 0,
  erro TEXT,
  criado_em INTEGER NOT NULL,
  enviado_em INTEGER
);
CREATE INDEX IF NOT EXISTS fila_pendentes ON fila(status, agendado_para);

-- Quem pediu para sair (SAIR / PARAR): nunca mais recebe mensagem automática
CREATE TABLE IF NOT EXISTS bloqueados (telefone TEXT PRIMARY KEY, motivo TEXT, criado_em INTEGER NOT NULL);
`)

// Colunas novas em tabelas antigas (o banco do servidor já existe)
function colunaNova(tabela, coluna, tipo) {
  const existe = db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)
  if (!existe) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`)
}
colunaNova('numeros', 'limite_diario', 'INTEGER NOT NULL DEFAULT 200')
colunaNova('numeros', 'aquecimento', 'INTEGER NOT NULL DEFAULT 1')
colunaNova('numeros', 'pausado_ate', 'INTEGER')
colunaNova('numeros', 'motivo_pausa', 'TEXT')
colunaNova('numeros', 'falhas_seguidas', 'INTEGER NOT NULL DEFAULT 0')
colunaNova('mensagens', 'fila_id', 'INTEGER')
colunaNova('numeros', 'disparos', 'INTEGER NOT NULL DEFAULT 0')
colunaNova('numeros', 'limite_disparo', 'INTEGER NOT NULL DEFAULT 40')
colunaNova('fila', 'numero_fixo', 'INTEGER')
colunaNova('fila', 'disparo_contato_id', 'INTEGER')
colunaNova('numeros', 'livre_em', 'INTEGER')
colunaNova('numeros', 'intervalo_min', 'INTEGER') // segundos; vazio = usa o de Ajustes
colunaNova('numeros', 'intervalo_max', 'INTEGER')
db.exec('CREATE INDEX IF NOT EXISTS conversas_tel ON conversas(telefone)')

// Listas de clientes: vendas importadas das planilhas + listas salvas
db.exec(`
CREATE TABLE IF NOT EXISTS importacoes (
  id INTEGER PRIMARY KEY, arquivo TEXT, gateway TEXT, linhas INTEGER, novas INTEGER, atualizadas INTEGER,
  sem_telefone INTEGER, contatos INTEGER, criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY,
  gateway TEXT NOT NULL, codigo TEXT NOT NULL,
  telefone TEXT NOT NULL, chave TEXT NOT NULL,
  nome TEXT, email TEXT, produto TEXT, valor REAL, status TEXT, metodo TEXT,
  criado_em INTEGER, pago_em INTEGER, importacao_id INTEGER,
  UNIQUE(gateway, codigo)
);
CREATE INDEX IF NOT EXISTS historico_chave ON historico(chave);
CREATE INDEX IF NOT EXISTS historico_produto ON historico(produto);
CREATE TABLE IF NOT EXISTS listas (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, filtros TEXT, criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lista_contatos (
  lista_id INTEGER NOT NULL REFERENCES listas(id) ON DELETE CASCADE,
  telefone TEXT NOT NULL,
  PRIMARY KEY (lista_id, telefone)
);
CREATE INDEX IF NOT EXISTS vendas_tel ON vendas(telefone);

-- Disparos: campanha para uma lista, com etapas que só avançam quando o cliente responde
CREATE TABLE IF NOT EXISTS disparos (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, lista_id INTEGER,
  etapas TEXT NOT NULL,                       -- [{ passos: [...] }, ...]
  status TEXT NOT NULL DEFAULT 'pausado',      -- rodando | pausado | concluido
  total INTEGER NOT NULL DEFAULT 0,
  criado_em INTEGER NOT NULL, iniciado_em INTEGER, concluido_em INTEGER
);
CREATE TABLE IF NOT EXISTS disparo_contatos (
  id INTEGER PRIMARY KEY,
  disparo_id INTEGER NOT NULL REFERENCES disparos(id) ON DELETE CASCADE,
  telefone TEXT NOT NULL, ordem INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'aguardando',  -- aguardando | na_fila | enviado | respondeu | concluido | nao | sem_whatsapp | bloqueado | erro
  etapa INTEGER NOT NULL DEFAULT 0,
  fila_id INTEGER, numero_id INTEGER, enviado_em INTEGER, respondeu_em INTEGER, resposta TEXT,
  UNIQUE(disparo_id, telefone)
);
CREATE INDEX IF NOT EXISTS dc_fila ON disparo_contatos(disparo_id, status, ordem);
CREATE INDEX IF NOT EXISTS dc_tel ON disparo_contatos(telefone, status);

-- Respostas automáticas: palavra-chave e saudação
CREATE TABLE IF NOT EXISTS respostas_auto (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL,                 -- palavra | saudacao
  nome TEXT NOT NULL,
  palavras TEXT NOT NULL DEFAULT '[]',
  modo TEXT NOT NULL DEFAULT 'contem', -- contem | exata
  passos TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 0,
  numeros TEXT,                       -- null = todos; [ids]
  repetir_horas INTEGER NOT NULL DEFAULT 24,
  dias_sem_conversa INTEGER NOT NULL DEFAULT 0,
  usos INTEGER NOT NULL DEFAULT 0,
  criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS respostas_log (regra_id INTEGER, telefone TEXT, em INTEGER);
CREATE INDEX IF NOT EXISTS respostas_log_i ON respostas_log(regra_id, telefone, em);

-- Google Contatos: quem foi (ou vai ser) salvo
CREATE TABLE IF NOT EXISTS google_contatos (
  telefone TEXT PRIMARY KEY, nome TEXT, motivo TEXT,
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | salvo | erro
  erro TEXT, recurso TEXT, tentativas INTEGER NOT NULL DEFAULT 0,
  criado_em INTEGER NOT NULL, salvo_em INTEGER
);
`)

export const agora = () => Date.now()

// Começo do dia de hoje no horário de Brasília (o container roda com TZ=America/Sao_Paulo)
export function inicioDoDia() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
