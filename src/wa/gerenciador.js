// Gerencia todos os números de WhatsApp conectados (um "socket" Baileys por número).
// Configuração copiada da Evolution API (Baileys 7.0.0-rc.9), que testamos e ficou estável.
import fs from 'fs'
import path from 'path'
import { release } from 'os'
import QRCode from 'qrcode'
import pino from 'pino'
import NodeCache from 'node-cache'
import {
  makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore, isJidGroup, isJidBroadcast, isJidNewsletter, jidNormalizedUser
} from 'baileys'
import { db } from '../db.js'
import { PASTA_SESSOES } from '../config.js'
import { avisar } from '../eventos.js'
import { salvarRecebida, atualizarStatus, buscarConteudo } from './mensagens.js'

const log = pino({ level: process.env.LOG_BAILEYS || 'error' })
const MAX_QR = 5 // depois de 5 QRs sem ninguém ler, para de gerar (botão "Gerar QR" volta)

const conexoes = new Map() // numero_id -> estado em memória
let versaoWa = null

function estadoDe(id) {
  if (!conexoes.has(id)) conexoes.set(id, { id, sock: null, estado: 'desligado', qr: null, qrs: 0, erro: null, tentativas: 0, timer: null })
  return conexoes.get(id)
}

export function resumo(id) {
  const c = estadoDe(id)
  return { estado: c.estado, qr: c.qr, erro: c.erro }
}

function mudar(c, estado, extra = {}) {
  c.estado = estado
  Object.assign(c, extra)
  avisar('numero', { id: c.id, estado: c.estado, qr: c.qr, erro: c.erro })
}

const pastaSessao = (id) => path.join(PASTA_SESSOES, String(id))
export const temSessao = (id) => fs.existsSync(path.join(pastaSessao(id), 'creds.json'))

export async function ligar(id) {
  const c = estadoDe(id)
  clearTimeout(c.timer)
  encerrarSocket(c)
  mudar(c, 'conectando', { qr: null, erro: null })

  if (!versaoWa) versaoWa = (await fetchLatestWaWebVersion({}).catch(() => ({}))).version
  const { state, saveCreds } = await useMultiFileAuthState(pastaSessao(id))
  const sock = makeWASocket({
    ...(versaoWa ? { version: versaoWa } : {}),
    logger: log,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, log) },
    browser: ['Pulsar', 'Chrome', release()],
    msgRetryCounterCache: new NodeCache(),
    userDevicesCache: new NodeCache({ stdTTL: 300, useClones: false }),
    getMessage: async (key) => buscarConteudo(id, key.id),
    markOnlineOnConnect: false,
    retryRequestDelayMs: 350,
    maxMsgRetryCount: 4,
    fireInitQueries: true,
    connectTimeoutMs: 30_000,
    keepAliveIntervalMs: 30_000,
    qrTimeout: 45_000,
    emitOwnEvents: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false, // proteção contra falha GHSA-qvv5-jq5g-4cgg (Baileys < rc12)
    shouldIgnoreJid: (jid) => isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid),
    transactionOpts: { maxCommitRetries: 10, delayBetweenTriesMs: 3000 }
  })
  c.sock = sock

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (c.sock !== sock) return // evento de um socket antigo
    if (qr) {
      c.qrs++
      if (c.qrs > MAX_QR) { encerrarSocket(c); return mudar(c, 'desligado', { qr: null, erro: 'O QR expirou. Clique em "Gerar QR" para tentar de novo.' }) }
      mudar(c, 'qr', { qr: await QRCode.toDataURL(qr, { margin: 1, width: 320 }) })
    }
    if (connection === 'open') {
      const telefone = jidNormalizedUser(sock.user.id).split('@')[0]
      db.prepare('UPDATE numeros SET telefone = ?, conectado_em = ? WHERE id = ?').run(telefone, Date.now(), id)
      mudar(c, 'conectado', { qr: null, qrs: 0, tentativas: 0, erro: null })
    }
    if (connection === 'close') {
      const codigo = lastDisconnect?.error?.output?.statusCode
      c.sock = null
      if (codigo === DisconnectReason.loggedOut) {
        // O celular removeu o aparelho conectado. O número continua normal no celular.
        fs.rmSync(pastaSessao(id), { recursive: true, force: true })
        return mudar(c, 'desconectado', { qr: null, erro: 'Desconectado pelo celular. Gere um novo QR para conectar.' })
      }
      if (codigo === 403) return mudar(c, 'bloqueado', { qr: null, erro: 'O WhatsApp bloqueou/restringiu este número.' })
      if (c.estado === 'desligado') return // fomos nós que desligamos
      if (c.estado === 'qr' && codigo === DisconnectReason.timedOut && c.qrs >= MAX_QR) {
        return mudar(c, 'desligado', { qr: null, erro: 'O QR expirou. Clique em "Gerar QR" para tentar de novo.' })
      }
      // Queda comum (internet, reinício do WhatsApp): tenta de novo, esperando cada vez mais
      c.tentativas++
      const espera = codigo === DisconnectReason.restartRequired ? 500 : Math.min(60000, 2000 * c.tentativas)
      mudar(c, c.estado === 'qr' ? 'qr' : 'reconectando', { erro: codigo === DisconnectReason.restartRequired ? null : `Conexão caiu (código ${codigo}). Reconectando...` })
      c.timer = setTimeout(() => ligar(id).catch(console.error), espera)
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type, requestId }) => {
    // Proteção (GHSA-qvv5-jq5g-4cgg): mensagens "reenviadas sob pedido" podem ser falsificadas, então são ignoradas
    if (requestId) return
    if (type !== 'notify' && type !== 'append') return
    for (const m of messages) {
      try { await salvarRecebida(id, sock, m) } catch (e) { console.error('[pulsar] erro ao salvar mensagem', e.message) }
    }
  })

  sock.ev.on('messages.update', (ups) => {
    for (const u of ups) if (u.key?.fromMe && u.update?.status) atualizarStatus(id, u.key.id, u.update.status)
  })
}

function encerrarSocket(c) {
  if (!c.sock) return
  const s = c.sock
  c.sock = null
  try { s.ev.removeAllListeners(); s.end(undefined) } catch {}
}

// Desliga sem perder o login (para religar sem QR)
export function desligar(id) {
  const c = estadoDe(id)
  clearTimeout(c.timer)
  encerrarSocket(c)
  mudar(c, 'desligado', { qr: null, erro: null })
}

// Desconecta de vez (sai do "Aparelhos conectados" do celular) e apaga a sessão
export async function sair(id) {
  const c = estadoDe(id)
  clearTimeout(c.timer)
  if (c.sock) { try { await c.sock.logout() } catch {} }
  encerrarSocket(c)
  fs.rmSync(pastaSessao(id), { recursive: true, force: true })
  mudar(c, 'desconectado', { qr: null, erro: null })
}

export async function gerarQr(id) {
  fs.rmSync(pastaSessao(id), { recursive: true, force: true })
  estadoDe(id).qrs = 0
  await ligar(id)
}

export function remover(id) {
  desligar(id)
  conexoes.delete(id)
  fs.rmSync(pastaSessao(id), { recursive: true, force: true })
}

export function socketPronto(id) {
  const c = estadoDe(id)
  if (c.estado !== 'conectado' || !c.sock) return null
  return c.sock
}

// Ao iniciar o servidor: religa todos os números ligados que já têm login salvo
export async function iniciarTodos() {
  const lista = db.prepare('SELECT id, ativo FROM numeros').all()
  for (const n of lista) {
    if (n.ativo && temSessao(n.id)) ligar(n.id).catch((e) => console.error('[pulsar] falha ao ligar', n.id, e.message))
    else mudar(estadoDe(n.id), temSessao(n.id) ? 'desligado' : 'desconectado', {})
  }
}
