// Guarda as mensagens (recebidas e enviadas) e envia texto/mídia.
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { spawn } from 'child_process'
import { downloadMediaMessage, jidNormalizedUser, delay, generateWAMessageFromContent, prepareWAMessageMedia } from 'baileys'
import { db } from '../db.js'
import { PASTA_MIDIA } from '../config.js'
import { avisar, barramento } from '../eventos.js'
import { tempoDigitando } from '../util.js'

const conteudos = new Map() // cache curto do que enviamos (o WhatsApp às vezes pede reenvio)

export function buscarConteudo(numeroId, waId) {
  return conteudos.get(`${numeroId}:${waId}`)
}
function lembrar(numeroId, waId, message) {
  const k = `${numeroId}:${waId}`
  conteudos.set(k, message)
  setTimeout(() => conteudos.delete(k), 30 * 60000).unref()
}

// ---------- quem é o contato (resolve o "@lid" para o telefone de verdade) ----------
async function identificar(sock, key) {
  const remoto = key.remoteJid
  const alt = key.remoteJidAlt
  if (remoto.endsWith('@lid')) {
    let pn = alt && alt.endsWith('@s.whatsapp.net') ? alt : null
    if (!pn) pn = await sock.signalRepository?.lidMapping?.getPNForLID(remoto).catch(() => null)
    return { jid: pn ? jidNormalizedUser(pn) : remoto, lid: remoto }
  }
  return { jid: jidNormalizedUser(remoto), lid: alt && alt.endsWith('@lid') ? alt : null }
}

const telefoneDe = (jid) => (jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null)

export function acharOuCriarConversa(numeroId, { jid, lid, nome }) {
  let conv = db.prepare('SELECT * FROM conversas WHERE numero_id = ? AND jid = ?').get(numeroId, jid)
  if (!conv && lid) conv = db.prepare('SELECT * FROM conversas WHERE numero_id = ? AND (lid = ? OR jid = ?)').get(numeroId, lid, lid)
  if (conv) {
    // Se antes só sabíamos o @lid e agora sabemos o telefone, atualiza
    if (conv.jid !== jid && jid.endsWith('@s.whatsapp.net')) {
      db.prepare('UPDATE conversas SET jid = ?, telefone = ? WHERE id = ?').run(jid, telefoneDe(jid), conv.id)
    }
    if ((lid && !conv.lid) || (nome && !conv.nome)) {
      db.prepare('UPDATE conversas SET lid = COALESCE(lid, ?), nome = COALESCE(nome, ?) WHERE id = ?').run(lid, nome || null, conv.id)
    }
    return db.prepare('SELECT * FROM conversas WHERE id = ?').get(conv.id)
  }
  const r = db.prepare('INSERT INTO conversas (numero_id, jid, lid, telefone, nome, ultima_em) VALUES (?, ?, ?, ?, ?, ?)')
    .run(numeroId, jid, lid || null, telefoneDe(jid), nome || null, Date.now())
  return db.prepare('SELECT * FROM conversas WHERE id = ?').get(r.lastInsertRowid)
}

// ---------- entender o conteúdo da mensagem ----------
function desembrulhar(msg) {
  let m = msg || {}
  for (let i = 0; i < 4; i++) {
    const dentro = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message
      || m.viewOnceMessageV2Extension?.message || m.documentWithCaptionMessage?.message || m.editedMessage?.message
    if (!dentro) break
    m = dentro
  }
  return m
}

function interpretar(message) {
  const m = desembrulhar(message)
  if (m.conversation) return { tipo: 'texto', texto: m.conversation }
  if (m.extendedTextMessage) return { tipo: 'texto', texto: m.extendedTextMessage.text }
  if (m.imageMessage) return { tipo: 'imagem', texto: m.imageMessage.caption, mime: m.imageMessage.mimetype, unica: !!m.imageMessage.viewOnce }
  if (m.videoMessage) return { tipo: 'video', texto: m.videoMessage.caption, mime: m.videoMessage.mimetype, unica: !!m.videoMessage.viewOnce }
  if (m.audioMessage) return { tipo: 'audio', mime: m.audioMessage.mimetype }
  if (m.documentMessage) return { tipo: 'documento', texto: m.documentMessage.fileName || m.documentMessage.caption, mime: m.documentMessage.mimetype }
  if (m.stickerMessage) return { tipo: 'figurinha', mime: m.stickerMessage.mimetype }
  if (m.buttonsResponseMessage) return { tipo: 'texto', texto: m.buttonsResponseMessage.selectedDisplayText }
  if (m.templateButtonReplyMessage) return { tipo: 'texto', texto: m.templateButtonReplyMessage.selectedDisplayText }
  if (m.listResponseMessage) return { tipo: 'texto', texto: m.listResponseMessage.title }
  if (m.interactiveResponseMessage) {
    // botão de resposta rápida: o texto vem no corpo ou no id (que é o próprio texto da opção)
    let id = ''
    try { id = JSON.parse(m.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson || '{}').id || '' } catch {}
    return { tipo: 'texto', texto: m.interactiveResponseMessage.body?.text || id || 'Tocou em um botão' }
  }
  if (m.interactiveMessage) return { tipo: 'texto', texto: m.interactiveMessage.body?.text || '[mensagem com botão]' }
  if (m.locationMessage) return { tipo: 'outro', texto: 'Localização enviada' }
  if (m.contactMessage || m.contactsArrayMessage) return { tipo: 'outro', texto: 'Contato enviado' }
  return null // reações, avisos internos etc. não entram na conversa
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'application/pdf': 'pdf' }
function extensao(mime) {
  const base = (mime || '').split(';')[0].trim()
  return EXT[base] || base.split('/')[1]?.replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin'
}

function guardarArquivo(numeroId, buffer, mime) {
  const pasta = path.join(PASTA_MIDIA, String(numeroId))
  fs.mkdirSync(pasta, { recursive: true })
  const nome = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${extensao(mime)}`
  fs.writeFileSync(path.join(pasta, nome), buffer)
  return `${numeroId}/${nome}`
}

function resumoTexto(tipo, texto) {
  const rotulos = { imagem: 'Foto', video: 'Vídeo', audio: 'Áudio', documento: 'Arquivo', figurinha: 'Figurinha' }
  if (tipo === 'texto' || tipo === 'outro') return (texto || '').slice(0, 140)
  return rotulos[tipo] + (texto ? `: ${texto.slice(0, 120)}` : '')
}

// ---------- mensagem chegou (do cliente, ou enviada pelo próprio celular) ----------
export async function salvarRecebida(numeroId, sock, m) {
  if (!m.message || !m.key?.remoteJid) return
  const info = interpretar(m.message)
  if (!info) return
  const ts = Number(m.messageTimestamp || 0) * 1000 || Date.now()
  if (Date.now() - ts > 2 * 86400000) return // ignora histórico antigo
  if (db.prepare('SELECT 1 FROM mensagens WHERE numero_id = ? AND wa_id = ?').get(numeroId, m.key.id)) return

  const quem = await identificar(sock, m.key)
  const conv = acharOuCriarConversa(numeroId, { ...quem, nome: m.key.fromMe ? null : m.pushName })

  let midia = null
  if (['imagem', 'video', 'audio', 'documento', 'figurinha'].includes(info.tipo)) {
    try {
      const buf = await downloadMediaMessage(m, 'buffer', {}, { logger: undefined, reuploadRequest: sock.updateMediaMessage })
      midia = guardarArquivo(numeroId, buf, info.mime)
    } catch (e) { console.error('[pulsar] não baixou mídia', e.message) }
  }

  const deMim = m.key.fromMe ? 1 : 0
  const r = db.prepare(`INSERT OR IGNORE INTO mensagens (conversa_id, numero_id, wa_id, chave, de_mim, origem, tipo, texto, midia, mime, status, criado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(conv.id, numeroId, m.key.id, JSON.stringify(m.key), deMim, deMim ? 'celular' : 'cliente', info.tipo, info.texto || null, midia, info.mime || null, deMim ? 2 : 0, ts)
  if (!r.changes) return

  db.prepare(`UPDATE conversas SET ultima_msg = ?, ultima_em = ?, nao_lidas = nao_lidas + ?,
    nome = CASE WHEN ? IS NOT NULL THEN ? ELSE nome END WHERE id = ?`)
    .run(resumoTexto(info.tipo, info.texto), ts, deMim ? 0 : 1, deMim ? null : m.pushName || null, deMim ? null : m.pushName || null, conv.id)

  const salva = db.prepare('SELECT * FROM mensagens WHERE id = ?').get(r.lastInsertRowid)
  avisar('mensagem', { conversa_id: conv.id, numero_id: numeroId, mensagem: salva })
  if (!deMim) barramento.emit('recebida', { numeroId, sock, conversa: db.prepare('SELECT * FROM conversas WHERE id = ?').get(conv.id), mensagem: salva })
}

export function atualizarStatus(numeroId, waId, status) {
  const r = db.prepare('UPDATE mensagens SET status = ? WHERE numero_id = ? AND wa_id = ? AND status < ?').run(status, numeroId, waId, status)
  if (r.changes) {
    const msg = db.prepare('SELECT id, conversa_id, status FROM mensagens WHERE numero_id = ? AND wa_id = ?').get(numeroId, waId)
    avisar('status', msg)
  }
}

// ---------- envio ----------
// Simula pessoa: "digitando..." (ou "gravando áudio...") antes de mandar
async function simularDigitando(sock, jid, ms, tipo = 'composing') {
  try {
    await sock.presenceSubscribe(jid)
    await sock.sendPresenceUpdate(tipo, jid)
    await delay(ms)
    await sock.sendPresenceUpdate('paused', jid)
  } catch {}
}

function registrarEnviada(conv, numeroId, enviada, { tipo, texto, midia, mime, origem, filaId }) {
  const ts = Date.now()
  const r = db.prepare(`INSERT OR IGNORE INTO mensagens (conversa_id, numero_id, wa_id, chave, de_mim, origem, tipo, texto, midia, mime, status, criado_em, fila_id)
    VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 1, ?, ?)`)
    .run(conv.id, numeroId, enviada.key.id, JSON.stringify(enviada.key), origem, tipo, texto || null, midia || null, mime || null, ts, filaId || null)
  db.prepare('UPDATE conversas SET ultima_msg = ?, ultima_em = ? WHERE id = ?').run(resumoTexto(tipo, texto), ts, conv.id)
  const msg = db.prepare('SELECT * FROM mensagens WHERE id = ?').get(r.lastInsertRowid)
  avisar('mensagem', { conversa_id: conv.id, numero_id: numeroId, mensagem: msg })
  return msg
}

export async function enviarTexto(sock, conv, texto, origem = 'painel', filaId = null) {
  const ms = origem === 'painel' ? Math.min(4500, 900 + texto.length * 35) + Math.random() * 600 : tempoDigitando(texto.length)
  await simularDigitando(sock, conv.jid, ms)
  const enviada = await sock.sendMessage(conv.jid, { text: texto })
  lembrar(conv.numero_id, enviada.key.id, enviada.message)
  return registrarEnviada(conv, conv.numero_id, enviada, { tipo: 'texto', texto, origem, filaId })
}

// Converte qualquer áudio para o formato de "áudio gravado" do WhatsApp (ogg/opus)
function paraOggOpus(buffer) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '48k', '-f', 'ogg', 'pipe:1'])
    const saida = []
    ff.stdout.on('data', (d) => saida.push(d))
    ff.on('error', reject)
    ff.on('close', (code) => (code === 0 ? resolve(Buffer.concat(saida)) : reject(new Error('Falha ao converter o áudio'))))
    ff.stdin.on('error', () => {})
    ff.stdin.end(buffer)
  })
}

export async function enviarMidia(sock, conv, { buffer, mime, nomeArquivo, legenda, visualizacaoUnica }, origem = 'painel', filaId = null) {
  let conteudo, tipo
  if (mime.startsWith('image/')) {
    tipo = 'imagem'; conteudo = { image: buffer, caption: legenda || undefined, viewOnce: !!visualizacaoUnica }
  } else if (mime.startsWith('video/')) {
    tipo = 'video'; conteudo = { video: buffer, caption: legenda || undefined, viewOnce: !!visualizacaoUnica }
  } else if (mime.startsWith('audio/')) {
    tipo = 'audio'
    if (!/ogg/.test(mime)) buffer = await paraOggOpus(buffer)
    mime = 'audio/ogg; codecs=opus'
    conteudo = { audio: buffer, mimetype: mime, ptt: true }
  } else {
    tipo = 'documento'; conteudo = { document: buffer, mimetype: mime, fileName: nomeArquivo || 'arquivo', caption: legenda || undefined }
  }
  const msDig = origem === 'painel' ? (tipo === 'audio' ? 2500 + Math.random() * 1500 : 1200 + Math.random() * 800) : tempoDigitando(tipo === 'audio' ? 300 : 60)
  await simularDigitando(sock, conv.jid, msDig, tipo === 'audio' ? 'recording' : 'composing')
  const enviada = await sock.sendMessage(conv.jid, conteudo)
  lembrar(conv.numero_id, enviada.key.id, enviada.message)
  const midia = guardarArquivo(conv.numero_id, buffer, mime)
  return registrarEnviada(conv, conv.numero_id, enviada, { tipo, texto: tipo === 'documento' ? nomeArquivo : legenda, midia, mime, origem, filaId })
}

// Botões (formato "embrulhado", o que funcionou no iPhone e no Android no nosso teste).
// botoes: [{ tipo: 'copiar', texto, codigo } | { tipo: 'link', texto, url } | { tipo: 'resposta', texto, id }]
// midia (opcional): { buffer, mime } -> foto/vídeo em cima, texto embaixo e os botões, tudo numa mensagem só
export async function enviarBotoes(sock, conv, { corpo, rodape, botoes, midia }, origem = 'automatico', filaId = null) {
  const buttons = botoes.map((b) => {
    if (b.tipo === 'copiar') return { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: b.texto, copy_code: b.codigo }) }
    if (b.tipo === 'link') return { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: b.texto, url: b.url, merchant_url: b.url }) }
    return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: b.texto, id: b.id || b.texto }) }
  })
  const interactiveMessage = {
    body: { text: corpo },
    footer: { text: rodape || '' },
    header: { title: '', hasMediaAttachment: false },
    nativeFlowMessage: { buttons, messageParamsJson: '' }
  }
  let tipoMidia = null
  if (midia) {
    tipoMidia = midia.mime.startsWith('video/') ? 'video' : 'image'
    const prep = await prepareWAMessageMedia({ [tipoMidia]: midia.buffer, mimetype: midia.mime }, { upload: sock.waUploadToServer })
    interactiveMessage.header = { title: '', hasMediaAttachment: true, ...(tipoMidia === 'video' ? { videoMessage: prep.videoMessage } : { imageMessage: prep.imageMessage }) }
  }
  const conteudo = { viewOnceMessage: { message: { messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 }, interactiveMessage } } }
  await simularDigitando(sock, conv.jid, origem === 'painel' ? Math.min(4500, 900 + corpo.length * 30) : tempoDigitando(corpo.length))
  const msg = generateWAMessageFromContent(conv.jid, conteudo, { userJid: sock.user.id })
  lembrar(conv.numero_id, msg.key.id, msg.message)
  await sock.relayMessage(conv.jid, msg.message, {
    messageId: msg.key.id,
    additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }]
  })
  const texto = corpo + '\n' + botoes.map((b) => `[${b.texto}]`).join(' ')
  if (midia) {
    const arq = guardarArquivo(conv.numero_id, midia.buffer, midia.mime)
    return registrarEnviada(conv, conv.numero_id, msg, { tipo: tipoMidia === 'video' ? 'video' : 'imagem', texto, midia: arq, mime: midia.mime, origem, filaId })
  }
  return registrarEnviada(conv, conv.numero_id, msg, { tipo: 'texto', texto, origem, filaId })
}

// Confirma leitura (dois tracinhos azuis) quando você abre a conversa no painel
export async function marcarLidas(sock, conversaId) {
  const naoLidas = db.prepare('SELECT chave FROM mensagens WHERE conversa_id = ? AND de_mim = 0 AND status < 4 ORDER BY criado_em DESC LIMIT 30').all(conversaId)
  db.prepare('UPDATE mensagens SET status = 4 WHERE conversa_id = ? AND de_mim = 0').run(conversaId)
  db.prepare('UPDATE conversas SET nao_lidas = 0 WHERE id = ?').run(conversaId)
  if (sock && naoLidas.length) {
    try { await sock.readMessages(naoLidas.map((x) => JSON.parse(x.chave))) } catch {}
  }
}
