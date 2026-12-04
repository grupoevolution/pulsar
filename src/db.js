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
`)

export const agora = () => Date.now()

// Começo do dia de hoje no horário de Brasília (o container roda com TZ=America/Sao_Paulo)
export function inicioDoDia() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
