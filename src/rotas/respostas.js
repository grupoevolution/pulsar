// API da tela Respostas (palavra-chave e saudação) e do Google Contatos (em Ajustes)
import { Router } from 'express'
import { db } from '../db.js'
import { enfileirar } from '../fila.js'
import { normalizarTelefone } from '../util.js'
import { limparPassos } from './automacoes.js'
import { bate } from '../respostas.js'
import * as G from '../google.js'

export const rotasRespostas = Router()

const montar = (r) => ({ ...r, palavras: JSON.parse(r.palavras), passos: JSON.parse(r.passos), numeros: r.numeros ? JSON.parse(r.numeros) : null, ativo: !!r.ativo })

rotasRespostas.get('/respostas', (req, res) => {
  res.json({
    regras: db.prepare("SELECT * FROM respostas_auto ORDER BY tipo = 'saudacao' DESC, id").all().map(montar),
    numeros: db.prepare('SELECT id, nome FROM numeros ORDER BY id').all()
  })
})

function validar(b, tipo) {
  const passos = limparPassos(b.passos)
  if (!passos.length) return { erro: 'Coloque pelo menos uma mensagem' }
  const palavras = (Array.isArray(b.palavras) ? b.palavras : String(b.palavras || '').split(',')).map((p) => String(p).trim().slice(0, 60)).filter(Boolean).slice(0, 50)
  if (tipo === 'palavra' && !palavras.length) return { erro: 'Coloque pelo menos uma palavra' }
  if (b.ativo && passos.some((p) => p.tipo === 'link' && !String(p.url || '').trim())) return { erro: 'Coloque o endereço no botão de link' }
  return {
    nome: String(b.nome || '').trim().slice(0, 50) || (tipo === 'saudacao' ? 'Saudação' : palavras[0]),
    palavras: JSON.stringify(palavras), modo: b.modo === 'exata' ? 'exata' : 'contem', passos: JSON.stringify(passos),
    ativo: b.ativo ? 1 : 0, numeros: Array.isArray(b.numeros) && b.numeros.length ? JSON.stringify(b.numeros.map(Number)) : null,
    repetir_horas: Math.max(0, Math.min(720, Number(b.repetir_horas ?? 24) || 0)), dias_sem_conversa: Math.max(0, Math.min(365, Number(b.dias_sem_conversa) || 0))
  }
}

rotasRespostas.post('/respostas', (req, res) => {
  const v = validar(req.body || {}, 'palavra'); if (v.erro) return res.status(400).json(v)
  const id = Number(db.prepare(`INSERT INTO respostas_auto (tipo, nome, palavras, modo, passos, ativo, numeros, repetir_horas, dias_sem_conversa, criado_em)
    VALUES ('palavra', @nome, @palavras, @modo, @passos, @ativo, @numeros, @repetir_horas, @dias_sem_conversa, ?)`).run(Date.now(), v).lastInsertRowid)
  res.json(montar(db.prepare('SELECT * FROM respostas_auto WHERE id = ?').get(id)))
})

rotasRespostas.put('/respostas/:id', (req, res) => {
  const r = db.prepare('SELECT * FROM respostas_auto WHERE id = ?').get(Number(req.params.id))
  if (!r) return res.status(404).json({ erro: 'Não encontrada' })
  const v = validar(req.body || {}, r.tipo); if (v.erro) return res.status(400).json(v)
  db.prepare(`UPDATE respostas_auto SET nome = @nome, palavras = @palavras, modo = @modo, passos = @passos, ativo = @ativo, numeros = @numeros,
    repetir_horas = @repetir_horas, dias_sem_conversa = @dias_sem_conversa WHERE id = @id`).run({ ...v, id: r.id })
  res.json(montar(db.prepare('SELECT * FROM respostas_auto WHERE id = ?').get(r.id)))
})

rotasRespostas.delete('/respostas/:id', (req, res) => {
  db.prepare("DELETE FROM respostas_auto WHERE id = ? AND tipo = 'palavra'").run(Number(req.params.id))
  res.json({ ok: true })
})

// "O que acontece se o cliente mandar X?"
rotasRespostas.post('/respostas/simular', (req, res) => {
  const texto = String(req.body?.texto || '')
  const r = db.prepare("SELECT * FROM respostas_auto WHERE tipo = 'palavra' ORDER BY id").all().find((x) => bate(x, texto))
  res.json(r ? { regra: r.nome, ativo: !!r.ativo } : { regra: null })
})

rotasRespostas.post('/respostas/teste', (req, res) => {
  const tel = normalizarTelefone(req.body?.telefone)
  if (!tel) return res.status(400).json({ erro: 'Telefone inválido. Use DDD + número.' })
  const passos = limparPassos(req.body?.passos)
  if (!passos.length) return res.status(400).json({ erro: 'Mensagem vazia' })
  enfileirar({ origem: 'teste', telefone: tel, nome: 'Teste', passos, prioridade: 0, vars: { nome: 'Cliente', nome_completo: 'Cliente Teste', produto: 'Produto de teste', email: 'cliente@exemplo.com' } })
  res.json({ ok: true })
})

// ---------- Google Contatos ----------
const retornoUrl = (req) => `${req.protocol}://${req.get('host')}/api/google/retorno`

rotasRespostas.get('/google', (req, res) => res.json({ ...G.resumoGoogle(), redirect_uri: retornoUrl(req), origem: `${req.protocol}://${req.get('host')}` }))

rotasRespostas.put('/google/credenciais', (req, res) => {
  const client_id = String(req.body?.client_id || '').trim()
  const client_secret = String(req.body?.client_secret || '').trim()
  if (!/\.apps\.googleusercontent\.com$/.test(client_id)) return res.status(400).json({ erro: 'O ID do cliente termina com .apps.googleusercontent.com' })
  if (client_secret.length < 10) return res.status(400).json({ erro: 'Cole a chave secreta do cliente' })
  G.salvarGoogle({ ...G.lerGoogle(), client_id, client_secret, refresh_token: null, grupo: null, erro: null })
  res.json(G.resumoGoogle())
})

rotasRespostas.delete('/google/credenciais', (req, res) => {
  G.desconectar()
  G.salvarGoogle({ ...G.lerGoogle(), client_id: null, client_secret: null })
  res.json(G.resumoGoogle())
})

rotasRespostas.put('/google/opcoes', (req, res) => {
  const b = req.body || {}
  G.salvarGoogle({ ...G.lerGoogle(), ativo: !!b.ativo, salvar_disparo: !!b.salvar_disparo, salvar_resposta: !!b.salvar_resposta })
  res.json(G.resumoGoogle())
})

rotasRespostas.get('/google/conectar', (req, res) => {
  if (!G.lerGoogle().client_id) return res.redirect('/#/ajustes')
  res.redirect(G.urlConectar(retornoUrl(req)))
})

rotasRespostas.get('/google/retorno', async (req, res) => {
  if (req.query.error) return res.redirect('/#/ajustes?google=cancelado')
  try { await G.receberCodigo(String(req.query.code || ''), String(req.query.state || '')); res.redirect('/#/ajustes?google=ok') }
  catch (e) { console.error('[google]', e.message); res.redirect('/#/ajustes?google=erro&msg=' + encodeURIComponent(e.message.slice(0, 120))) }
})

rotasRespostas.post('/google/desconectar', (req, res) => { G.desconectar(); res.json(G.resumoGoogle()) })
rotasRespostas.post('/google/antigas', (req, res) => res.json({ marcados: G.marcarConversasAntigas() }))
rotasRespostas.post('/google/repetir', (req, res) => {
  db.prepare("UPDATE google_contatos SET status = 'pendente', tentativas = 0 WHERE status = 'erro'").run()
  res.json(G.resumoGoogle())
})
