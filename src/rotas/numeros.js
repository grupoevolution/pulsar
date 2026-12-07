// Tela "Números": adicionar, conectar por QR, ligar/desligar, reconectar, excluir
import { Router } from 'express'
import { db, inicioDoDia } from '../db.js'
import * as wa from '../wa/gerenciador.js'
import { limiteDeHoje, enviadasAutoHoje, disparosHoje, limiteDisparoHoje } from '../fila.js'

export const rotasNumeros = Router()

function montar(n) {
  const hoje = inicioDoDia()
  const enviadas = db.prepare('SELECT COUNT(*) c FROM mensagens WHERE numero_id = ? AND de_mim = 1 AND criado_em >= ?').get(n.id, hoje).c
  const recebidas = db.prepare('SELECT COUNT(*) c FROM mensagens WHERE numero_id = ? AND de_mim = 0 AND criado_em >= ?').get(n.id, hoje).c
  const pausado = n.pausado_ate && n.pausado_ate > Date.now()
  return { ...n, ...wa.resumo(n.id), enviadas_hoje: enviadas, recebidas_hoje: recebidas, auto_hoje: enviadasAutoHoje(n.id), limite_hoje: limiteDeHoje(n), disparos_hoje: disparosHoje(n.id), limite_disparo_hoje: limiteDisparoHoje(n), pausado: !!pausado }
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
  const { nome, ativo, limite_diario, aquecimento, disparos, limite_disparo, intervalo_min, intervalo_max } = req.body || {}
  // intervalo próprio do chip, em segundos (vazio/0 = usa o de Ajustes)
  const seg = (v) => (v === null || v === '' || !Number(v) ? null : Math.max(5, Math.min(21600, Math.round(Number(v)))))
  if (intervalo_min !== undefined || intervalo_max !== undefined) {
    let a = seg(intervalo_min), b = seg(intervalo_max)
    if (a && b && b < a) b = a
    if (!a) b = null
    db.prepare('UPDATE numeros SET intervalo_min = ?, intervalo_max = ? WHERE id = ?').run(a, b, n.id)
  }
  if (typeof disparos === 'boolean') db.prepare('UPDATE numeros SET disparos = ? WHERE id = ?').run(disparos ? 1 : 0, n.id)
  if (limite_disparo !== undefined) db.prepare('UPDATE numeros SET limite_disparo = ? WHERE id = ?').run(Math.max(1, Math.min(500, Number(limite_disparo) || 40)), n.id)
  if (limite_diario !== undefined) db.prepare('UPDATE numeros SET limite_diario = ? WHERE id = ?').run(Math.max(1, Math.min(2000, Number(limite_diario) || 200)), n.id)
  if (typeof aquecimento === 'boolean') db.prepare('UPDATE numeros SET aquecimento = ? WHERE id = ?').run(aquecimento ? 1 : 0, n.id)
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

rotasNumeros.post('/:id/retomar', (req, res) => {
  const n = pegar(req, res); if (!n) return
  db.prepare('UPDATE numeros SET pausado_ate = NULL, motivo_pausa = NULL, falhas_seguidas = 0 WHERE id = ?').run(n.id)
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
