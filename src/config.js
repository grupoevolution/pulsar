// Configurações lidas das variáveis de ambiente (no EasyPanel: aba "Environment")
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const PORT = Number(process.env.PORT) || 3000
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(RAIZ, 'data'))
export const PASTA_SESSOES = path.join(DATA_DIR, 'sessoes')
export const PASTA_MIDIA = path.join(DATA_DIR, 'midia')
for (const p of [DATA_DIR, PASTA_SESSOES, PASTA_MIDIA]) fs.mkdirSync(p, { recursive: true })

export const USUARIO = process.env.PAINEL_USUARIO || 'admin'
export let SENHA = process.env.PAINEL_SENHA || ''
if (!SENHA) {
  // Sem senha configurada: gera uma e mostra no log, para nunca ficar aberto
  const arq = path.join(DATA_DIR, '.senha-temporaria')
  SENHA = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').trim() : crypto.randomBytes(9).toString('base64url')
  fs.writeFileSync(arq, SENHA)
  console.warn(`[pulsar] PAINEL_SENHA não definida. Senha temporária: ${SENHA} (usuário: ${USUARIO})`)
}

// Segredo que assina o cookie de login. Se não vier do ambiente, fica salvo no volume.
function segredo() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  const arq = path.join(DATA_DIR, '.segredo')
  if (!fs.existsSync(arq)) fs.writeFileSync(arq, crypto.randomBytes(32).toString('hex'))
  return fs.readFileSync(arq, 'utf8').trim()
}
export const SEGREDO = segredo()
