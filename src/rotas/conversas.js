// Tela "Conversas": caixa de entrada por número ou unificada, e responder
import { Router } from 'express'
import multer from 'multer'
import { db } from '../db.js'
import * as wa from '../wa/gerenciador.js'
import { enviarTexto, enviarMidia, enviarBotoes, marcarLidas, acharOuCriarConversa } from '../wa/mensagens.js'

export const rotasConversas = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 64 * 1024 * 1024 } })

const SELECT_CONVERSA = `SELECT c.*, n.nome AS numero_nome, n.telefone AS numero_telefone
  FROM conversas c JOIN numeros n ON n.id = c.numero_id`

rotasConversas.get('/', (req, res) => {
  const onde = []
  const params = []
  const numero = Number(req.query.numero)
  if (numero) { onde.push('c.numero_id = ?'); params.push(numero) }
  const busca = String(req.query.busca || '').trim()
  if (busca) {
    onde.push('(c.nome LIKE ? OR c.telefone LIKE ?)')
    params.push(`%${busca}%`, `%${busca.replace(/\D/g, '') || busca}%`)
  }
  if (req.query.nao_lidas === '1') onde.push('c.nao_lidas > 0')
  const sql = `${SELECT_CONVERSA} ${onde.length ? 'WHERE ' + onde.join(' AND ') : ''} ORDER BY c.ultima_em DESC LIMIT 300`
  res.json(db.prepare(sql).all(...params))
})

function pegar(req, res) {
  const c = db.prepare(`${SELECT_CONVERSA} WHERE c.id = ?`).get(Number(req.params.id))
  if (!c) res.status(404).json({ erro: 'Conversa não encontrada' })
  return c
}

function socketDa(conv, res) {
  const sock = wa.socketPronto(conv.numero_id)
  if (!sock) res.status(409).json({ erro: `O número "${conv.numero_nome}" não está conectado. Reconecte na tela Números.` })
  return sock
}

rotasConversas.get('/:id', (req, res) => {
  const c = pegar(req, res); if (c) res.json(c)
})

rotasConversas.get('/:id/mensagens', (req, res) => {
  const c = pegar(req, res); if (!c) return
  const antes = Number(req.query.antes) || Date.now() + 1
  const lista = db.prepare('SELECT * FROM mensagens WHERE conversa_id = ? AND criado_em < ? ORDER BY criado_em DESC LIMIT 60').all(c.id, antes)
  res.json(lista.reverse())
})

rotasConversas.post('/:id/lida', async (req, res) => {
  const c = pegar(req, res); if (!c) return
  await marcarLidas(wa.socketPronto(c.numero_id), c.id)
  res.json({ ok: true })
})

rotasConversas.post('/:id/texto', async (req, res) => {
  const c = pegar(req, res); if (!c) return
  const texto = String(req.body?.texto || '').trim()
  if (!texto) return res.status(400).json({ erro: 'Mensagem vazia' })
  const sock = socketDa(c, res); if (!sock) return
  try { res.json(await enviarTexto(sock, c, texto)) } catch (e) { res.status(500).json({ erro: 'Não foi possível enviar: ' + e.message }) }
})

rotasConversas.post('/:id/midia', upload.single('arquivo'), async (req, res) => {
  const c = pegar(req, res); if (!c) return
  if (!req.file) return res.status(400).json({ erro: 'Nenhum arquivo' })
  const sock = socketDa(c, res); if (!sock) return
  try {
    res.json(await enviarMidia(sock, c, {
      buffer: req.file.buffer,
      mime: req.file.mimetype || 'application/octet-stream',
      nomeArquivo: req.file.originalname,
      legenda: String(req.body.legenda || '').trim(),
      visualizacaoUnica: req.body.unica === '1'
    }))
  } catch (e) { res.status(500).json({ erro: 'Não foi possível enviar: ' + e.message }) }
})

// Mensagem com botão (copiar código, link ou respostas rápidas)
rotasConversas.post('/:id/botoes', async (req, res) => {
  const c = pegar(req, res); if (!c) return
  const { texto, tipo, botao, valor, opcoes } = req.body || {}
  if (!String(texto || '').trim()) return res.status(400).json({ erro: 'Escreva o texto da mensagem' })
  let botoes
  if (tipo === 'copiar') botoes = [{ tipo: 'copiar', texto: botao || 'Copiar código', codigo: String(valor || '') }]
  else if (tipo === 'link') botoes = [{ tipo: 'link', texto: botao || 'Acessar', url: String(valor || '') }]
  else botoes = (opcoes || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 3).map((o) => ({ tipo: 'resposta', texto: o.slice(0, 20), id: o }))
  if (!botoes.length || botoes.some((b) => (b.tipo === 'copiar' && !b.codigo) || (b.tipo === 'link' && !/^https?:\/\//.test(b.url)))) {
    return res.status(400).json({ erro: tipo === 'link' ? 'Coloque um link começando com https://' : tipo === 'copiar' ? 'Coloque o código que será copiado' : 'Coloque pelo menos uma opção' })
  }
  const sock = socketDa(c, res); if (!sock) return
  try { res.json(await enviarBotoes(sock, c, { corpo: String(texto).trim(), botoes }, 'painel')) } catch (e) { res.status(500).json({ erro: 'Não foi possível enviar: ' + e.message }) }
})

// Começar conversa nova com um telefone, por um número escolhido
rotasConversas.post('/nova', async (req, res) => {
  const numeroId = Number(req.body?.numero_id)
  let tel = String(req.body?.telefone || '').replace(/\D/g, '')
  if (tel.length === 10 || tel.length === 11) tel = '55' + tel
  if (tel.length < 12) return res.status(400).json({ erro: 'Telefone inválido. Use DDD + número.' })
  const n = db.prepare('SELECT * FROM numeros WHERE id = ?').get(numeroId)
  if (!n) return res.status(400).json({ erro: 'Escolha o número que vai falar' })
  const sock = wa.socketPronto(numeroId)
  if (!sock) return res.status(409).json({ erro: `O número "${n.nome}" não está conectado.` })
  const [r] = await sock.onWhatsApp(tel).catch(() => [])
  if (!r?.exists) return res.status(404).json({ erro: 'Esse telefone não tem WhatsApp' })
  const conv = acharOuCriarConversa(numeroId, { jid: r.jid, lid: r.lid || null })
  res.json(db.prepare(`${SELECT_CONVERSA} WHERE c.id = ?`).get(conv.id))
})
