// Tela "Números": adicionar, conectar por QR, ligar/desligar, reconectar, excluir
import { Router } from 'express'
import { db, inicioDoDia } from '../db.js'
import * as wa from '../wa/gerenciador.js'

export const rotasNumeros = Router()

function montar(n) {
  const hoje = inicioDoDia()
  const enviadas = db.prepare('SELECT COUNT(*) c FROM mensagens WHERE numero_id = ? AND de_mim = 1 AND criado_em >= ?').get(n.id, hoje).c
  const recebidas = db.prepare('SELECT COUNT(*) c FROM mensagens WHERE numero_id = ? AND de_mim = 0 AND criado_em >= ?').get(n.id, hoje).c
  return { ...n, ...wa.resumo(n.id), enviadas_hoje: enviadas, recebidas_hoje: recebidas }
}

rotasNumeros.get('/', (req, res) => {
  res.json(db.prepare('SELECT * FROM numeros ORDER BY id').all().map(montar))
})

rotasNumeros.post('/', async (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 40)
  if (!nome) return res.status(400).json({ erro: 'Dê um nome para o número (ex.: Suporte 1)' })
  const r = db.prepare('INSERT INTO numeros (nome, criado_em) VALUES (?, ?)').run(nome, Date.now())
  const id = Number(r.lastInsertRowid)
  await wa.gerarQr(id)
  res.json(montar(db.prepare('SELECT * FROM numeros WHERE id = ?').get(id)))
})

function pegar(req, res) {
  const n = db.prepare('SELECT * FROM numeros WHERE id = ?').get(Number(req.params.id))
  if (!n) res.status(404).json({ erro: 'Número não encontrado' })
  return n
}

rotasNumeros.patch('/:id', async (req, res) => {
  const n = pegar(req, res); if (!n) return
  const { nome, ativo } = req.body || {}
  if (typeof nome === 'string' && nome.trim()) db.prepare('UPDATE numeros SET nome = ? WHERE id = ?').run(nome.trim().slice(0, 40), n.id)
  if (typeof ativo === 'boolean' && ativo !== !!n.ativo) {
    db.prepare('UPDATE numeros SET ativo = ? WHERE id = ?').run(ativo ? 1 : 0, n.id)
    if (!ativo) wa.desligar(n.id)
    else if (wa.temSessao(n.id)) await wa.ligar(n.id)
  }
  res.json(montar(db.prepare('SELECT * FROM numeros WHERE id = ?').get(n.id)))
})

rotasNumeros.post('/:id/qr', async (req, res) => {
  const n = pegar(req, res); if (!n) return
  db.prepare('UPDATE numeros SET ativo = 1 WHERE id = ?').run(n.id)
  await wa.gerarQr(n.id)
  res.json(montar(db.prepare('SELECT * FROM numeros WHERE id = ?').get(n.id)))
})

rotasNumeros.post('/:id/reconectar', async (req, res) => {
  const n = pegar(req, res); if (!n) return
  db.prepare('UPDATE numeros SET ativo = 1 WHERE id = ?').run(n.id)
  if (wa.temSessao(n.id)) await wa.ligar(n.id)
  else await wa.gerarQr(n.id)
  res.json(montar(db.prepare('SELECT * FROM numeros WHERE id = ?').get(n.id)))
})

rotasNumeros.post('/:id/sair', async (req, res) => {
  const n = pegar(req, res); if (!n) return
  await wa.sair(n.id)
  res.json(montar(db.prepare('SELECT * FROM numeros WHERE id = ?').get(n.id)))
})

rotasNumeros.delete('/:id', async (req, res) => {
  const n = pegar(req, res); if (!n) return
  await wa.sair(n.id).catch(() => {})
  wa.remover(n.id)
  db.prepare('DELETE FROM numeros WHERE id = ?').run(n.id)
  res.json({ ok: true })
})
