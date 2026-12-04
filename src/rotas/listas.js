// Tela "Listas": importar planilhas, juntar clientes por telefone, filtrar, salvar listas e exportar
import { Router } from 'express'
import multer from 'multer'
import { db } from '../db.js'
import { lerPlanilha } from '../planilhas.js'

export const rotasListas = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 150 * 1024 * 1024 } })

// mesma regra de chaveTelefone(), em SQL, para as vendas que chegaram por webhook
const CHAVE = (c) => `CASE WHEN length(${c}) = 12 AND substr(${c},1,2) = '55' AND substr(${c},5,1) IN ('6','7','8','9') THEN substr(${c},1,4) || '9' || substr(${c},5) ELSE ${c} END`

// Todas as vendas conhecidas: planilhas importadas + webhooks (sem repetir e sem os testes)
const BASE = `
  SELECT chave, nome, email, produto, valor, status, gateway, criado_em FROM historico
  UNION ALL
  SELECT ${CHAVE('v.telefone')}, v.nome, v.email, v.produto, v.valor, v.status, v.gateway, v.criado_em FROM vendas v
  WHERE v.telefone IS NOT NULL AND v.venda_id NOT LIKE 'TESTE-%'
    AND NOT EXISTS (SELECT 1 FROM historico h WHERE h.gateway = v.gateway AND h.codigo = v.venda_id)`

const NAO_PAGOU = "('pendente','cancelada','abandono','recusada')"

function montarConsulta(q) {
  const onde = [], params = [], ter = []
  const produtos = String(q.produtos || '').split('|').map((s) => s.trim()).filter(Boolean)
  if (produtos.length) { onde.push(`produto IN (${produtos.map(() => '?').join(',')})`); params.push(...produtos) }
  if (q.gateway) { onde.push('gateway = ?'); params.push(String(q.gateway)) }
  const dias = Number(q.dias)
  if (dias > 0) { onde.push('criado_em >= ?'); params.push(Date.now() - dias * 86400000) }
  const busca = String(q.busca || '').trim()
  if (busca) {
    const dig = busca.replace(/\D/g, '')
    onde.push(`(nome LIKE ? OR email LIKE ?${dig.length >= 4 ? ' OR chave LIKE ?' : ''})`)
    params.push(`%${busca}%`, `%${busca}%`); if (dig.length >= 4) params.push(`%${dig}%`)
  }
  const lista = Number(q.lista)
  if (lista) { onde.push('chave IN (SELECT telefone FROM lista_contatos WHERE lista_id = ?)'); params.push(lista) }
  const st = String(q.status || '')
  if (st === 'comprou') ter.push('compras > 0')
  if (st === 'recorrente') ter.push('compras >= 2')
  if (st === 'nao_pagou') ter.push('compras = 0 AND nao_pagos > 0')
  if (st === 'reembolsou') ter.push('reembolsos > 0')
  const tParams = []
  if (Number(q.gasto_min) > 0) { ter.push('gasto >= ?'); tParams.push(Number(q.gasto_min)) }
  const sql = `
    WITH base AS (${BASE}),
    filtrado AS (SELECT * FROM base ${onde.length ? 'WHERE ' + onde.join(' AND ') : ''}),
    agg AS (
      SELECT chave AS telefone,
        COUNT(*) AS pedidos,
        SUM(status = 'aprovada') AS compras,
        ROUND(SUM(CASE WHEN status = 'aprovada' THEN COALESCE(valor, 0) ELSE 0 END), 2) AS gasto,
        SUM(status IN ${NAO_PAGOU}) AS nao_pagos,
        SUM(status = 'reembolsada') AS reembolsos,
        MIN(criado_em) AS primeira, MAX(criado_em) AS ultima,
        group_concat(DISTINCT produto) AS produtos,
        group_concat(DISTINCT gateway) AS gateways
      FROM filtrado GROUP BY chave
    )
    SELECT * FROM agg ${ter.length ? 'WHERE ' + ter.join(' AND ') : ''}`
  return { sql, params: [...params, ...tParams] }
}

const ORDENS = { recentes: 'ultima DESC', antigos: 'ultima ASC', gasto: 'gasto DESC, ultima DESC', compras: 'compras DESC, gasto DESC', nao_pagos: 'nao_pagos DESC, ultima DESC' }

const nomeEmail = db.prepare(`SELECT nome, email FROM (${BASE}) WHERE chave = ? AND nome IS NOT NULL ORDER BY criado_em DESC LIMIT 1`)
const bloqueado = db.prepare('SELECT 1 FROM bloqueados WHERE telefone = ? OR telefone = ?')
function completar(c) {
  const ne = nomeEmail.get(c.telefone) || {}
  const curto = c.telefone.length === 13 ? c.telefone.slice(0, 4) + c.telefone.slice(5) : c.telefone
  return { ...c, nome: ne.nome || null, email: ne.email || null, bloqueado: !!bloqueado.get(c.telefone, curto) }
}

rotasListas.get('/contatos', (req, res) => {
  const { sql, params } = montarConsulta(req.query)
  const resumo = db.prepare(`SELECT COUNT(*) AS contatos, COALESCE(SUM(compras > 0), 0) AS compradores,
    COALESCE(SUM(compras = 0 AND nao_pagos > 0), 0) AS nao_pagaram, COALESCE(SUM(gasto), 0) AS valor FROM (${sql})`).get(...params)
  const ordem = ORDENS[req.query.ordem] || ORDENS.recentes
  const offset = Math.max(0, Number(req.query.offset) || 0)
  const lista = db.prepare(`${sql} ORDER BY ${ordem} LIMIT 100 OFFSET ?`).all(...params, offset)
  res.json({ resumo, contatos: lista.map(completar), offset })
})

rotasListas.get('/contatos/opcoes', (req, res) => {
  res.json({
    produtos: db.prepare(`SELECT produto, COUNT(*) n FROM (${BASE}) WHERE produto IS NOT NULL GROUP BY produto ORDER BY n DESC LIMIT 300`).all(),
    gateways: db.prepare(`SELECT DISTINCT gateway FROM (${BASE})`).all().map((x) => x.gateway)
  })
})

const NOME_STATUS = { comprou: 'Compraram', recorrente: 'Compraram 2+ vezes', nao_pagou: 'Não pagaram', reembolsou: 'Reembolsaram' }
const csvCampo = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
const dataBr = (ts) => (ts ? new Date(ts).toLocaleDateString('pt-BR') : '')

rotasListas.get('/contatos/exportar', (req, res) => {
  const { sql, params } = montarConsulta(req.query)
  const linhas = db.prepare(`${sql} ORDER BY ${ORDENS[req.query.ordem] || ORDENS.recentes}`).all(...params)
  const cab = ['Nome', 'Telefone', 'Email', 'Compras', 'Valor gasto', 'Não pagos', 'Reembolsos', 'Produtos', 'Primeira vez', 'Última vez', 'Plataformas', 'Bloqueado']
  const corpo = linhas.map((c) => {
    const x = completar(c)
    return [x.nome, x.telefone, x.email, x.compras, String(x.gasto).replace('.', ','), x.nao_pagos, x.reembolsos, x.produtos, dataBr(x.primeira), dataBr(x.ultima), x.gateways, x.bloqueado ? 'sim' : ''].map(csvCampo).join(';')
  })
  const nome = `contatos-${NOME_STATUS[req.query.status] ? req.query.status + '-' : ''}${new Date().toISOString().slice(0, 10)}.csv`
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`)
  res.send('﻿' + [cab.join(';'), ...corpo].join('\r\n'))
})

// ---------- importar ----------
rotasListas.post('/listas/importar', upload.single('arquivo'), (req, res) => {
  if (!req.file) return res.status(400).json({ erro: 'Escolha o arquivo' })
  let r
  try { r = lerPlanilha(req.file.buffer, req.file.originalname) } catch (e) { return res.status(400).json({ erro: e.message }) }
  if (!r.linhas.length) return res.status(400).json({ erro: 'Nenhuma linha com telefone encontrada na planilha' })
  const nomeLista = String(req.body?.lista || '').trim().slice(0, 60)
  const existe = db.prepare('SELECT 1 FROM historico WHERE gateway = ? AND codigo = ?')
  const gravar = db.prepare(`INSERT INTO historico (gateway, codigo, telefone, chave, nome, email, produto, valor, status, metodo, criado_em, pago_em, importacao_id)
    VALUES (@gateway, @codigo, @telefone, @chave, @nome, @email, @produto, @valor, @status, @metodo, @criado_em, @pago_em, @importacao_id)
    ON CONFLICT(gateway, codigo) DO UPDATE SET telefone = excluded.telefone, chave = excluded.chave,
      nome = COALESCE(excluded.nome, nome), email = COALESCE(excluded.email, email), produto = COALESCE(excluded.produto, produto),
      valor = COALESCE(excluded.valor, valor), status = COALESCE(excluded.status, status), metodo = COALESCE(excluded.metodo, metodo),
      criado_em = COALESCE(excluded.criado_em, criado_em), pago_em = COALESCE(excluded.pago_em, pago_em), importacao_id = excluded.importacao_id`)
  const resultado = db.transaction(() => {
    const imp = Number(db.prepare('INSERT INTO importacoes (arquivo, gateway, linhas, criado_em) VALUES (?, ?, ?, ?)')
      .run(req.file.originalname.slice(0, 120), r.gateway, r.linhas.length, Date.now()).lastInsertRowid)
    let novas = 0, atualizadas = 0
    const chaves = new Set()
    for (const l of r.linhas) {
      if (existe.get(r.gateway, l.codigo)) atualizadas++; else novas++
      gravar.run({ ...l, gateway: r.gateway, importacao_id: imp })
      chaves.add(l.chave)
    }
    db.prepare('UPDATE importacoes SET novas = ?, atualizadas = ?, sem_telefone = ?, contatos = ? WHERE id = ?').run(novas, atualizadas, r.semTelefone, chaves.size, imp)
    let listaId = null
    if (nomeLista) {
      listaId = Number(db.prepare('INSERT INTO listas (nome, filtros, criado_em) VALUES (?, ?, ?)').run(nomeLista, JSON.stringify({ importacao: imp }), Date.now()).lastInsertRowid)
      const add = db.prepare('INSERT OR IGNORE INTO lista_contatos (lista_id, telefone) VALUES (?, ?)')
      for (const c of chaves) add.run(listaId, c)
    }
    return { importacao_id: imp, gateway: r.gateway, linhas: r.linhas.length, novas, atualizadas, sem_telefone: r.semTelefone, contatos: chaves.size, lista_id: listaId }
  })()
  res.json(resultado)
})

rotasListas.get('/importacoes', (req, res) => {
  res.json(db.prepare('SELECT * FROM importacoes ORDER BY id DESC LIMIT 50').all())
})
rotasListas.delete('/importacoes/:id', (req, res) => {
  const id = Number(req.params.id)
  db.transaction(() => {
    db.prepare('DELETE FROM historico WHERE importacao_id = ?').run(id)
    db.prepare('DELETE FROM importacoes WHERE id = ?').run(id)
  })()
  res.json({ ok: true })
})

// ---------- listas salvas ----------
rotasListas.get('/listas', (req, res) => {
  res.json(db.prepare('SELECT l.*, (SELECT COUNT(*) FROM lista_contatos c WHERE c.lista_id = l.id) AS total FROM listas l ORDER BY l.id DESC').all())
})

// Salva quem aparece com os filtros de agora (a lista fica fixa, não muda sozinha)
rotasListas.post('/listas', (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 60)
  if (!nome) return res.status(400).json({ erro: 'Dê um nome para a lista' })
  const filtros = req.body?.filtros || {}
  const { sql, params } = montarConsulta(filtros)
  const r = db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO listas (nome, filtros, criado_em) VALUES (?, ?, ?)').run(nome, JSON.stringify(filtros), Date.now()).lastInsertRowid)
    const n = db.prepare(`INSERT OR IGNORE INTO lista_contatos (lista_id, telefone) SELECT ?, telefone FROM (${sql})`).run(id, ...params).changes
    return { id, nome, total: n }
  })()
  if (!r.total) { db.prepare('DELETE FROM listas WHERE id = ?').run(r.id); return res.status(400).json({ erro: 'Nenhum contato com esses filtros' }) }
  res.json(r)
})

rotasListas.patch('/listas/:id', (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 60)
  if (nome) db.prepare('UPDATE listas SET nome = ? WHERE id = ?').run(nome, Number(req.params.id))
  res.json({ ok: true })
})

rotasListas.delete('/listas/:id', (req, res) => {
  db.prepare('DELETE FROM listas WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true })
})
