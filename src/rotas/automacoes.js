// API das telas Automações, Ajustes e Resultados + o endereço público dos webhooks
import { Router } from 'express'
import multer from 'multer'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { db, inicioDoDia } from '../db.js'
import { PASTA_MIDIA } from '../config.js'
import { TIPOS, lerAutomacao, salvarAutomacao, processarEvento, lerKirvano, lerPerfectPay } from '../automacoes.js'
import { enfileirar } from '../fila.js'
import { lerAjustes, salvarAjuste, normalizarTelefone, AJUSTES_PADRAO } from '../util.js'
import { avisar } from '../eventos.js'

export const rotasAutomacoes = Router()
export const rotasWebhook = Router()

// ---------- webhooks (público, protegido pelo segredo no endereço) ----------
const LEITORES = { kirvano: lerKirvano, perfectpay: lerPerfectPay }

rotasWebhook.all('/:gateway/:segredo', (req, res) => {
  const { gateway, segredo } = req.params
  const ler = LEITORES[gateway]
  const certo = lerAjustes().webhook.segredo
  const ok = segredo.length === certo.length && crypto.timingSafeEqual(Buffer.from(segredo), Buffer.from(certo))
  if (!ler || !ok) return res.status(404).json({ erro: 'Endereço inválido' })
  if (req.method !== 'POST') return res.json({ ok: true, mensagem: 'Webhook do Pulsar ativo' })
  let resultado, evento = null
  try {
    const dados = ler(req.body || {})
    evento = dados.evento
    resultado = processarEvento(gateway, dados)
  } catch (e) {
    resultado = 'erro: ' + e.message
    console.error('[webhook]', gateway, e)
  }
  db.prepare('INSERT INTO webhooks (gateway, evento, resultado, corpo, recebido_em) VALUES (?, ?, ?, ?, ?)')
    .run(gateway, evento || String(req.body?.event || req.body?.sale_status_enum_key || '?'), resultado, JSON.stringify(req.body || {}).slice(0, 20000), Date.now())
  db.prepare('DELETE FROM webhooks WHERE id < (SELECT MAX(id) - 2000 FROM webhooks)').run()
  avisar('venda', { gateway, evento, resultado })
  res.json({ ok: true, resultado })
})

// ---------- automações ----------
const PASSOS_VALIDOS = ['texto', 'pix', 'link', 'respostas', 'imagem', 'video', 'audio', 'espera']

export function limparPassos(passos) {
  if (!Array.isArray(passos)) return []
  return passos.slice(0, 12).filter((p) => PASSOS_VALIDOS.includes(p?.tipo)).map((p) => ({
    tipo: p.tipo,
    texto: String(p.texto || '').slice(0, 4000),
    ...(p.botao != null ? { botao: String(p.botao).slice(0, 25) } : {}),
    ...(p.url != null ? { url: String(p.url).slice(0, 500) } : {}),
    ...(p.opcoes ? { opcoes: p.opcoes.slice(0, 3).map((o) => String(o).slice(0, 20)) } : {}),
    ...(p.arquivo ? { arquivo: String(p.arquivo) } : {}),
    ...(p.unica ? { unica: true } : {}),
    ...(p.segundos ? { segundos: Math.min(600, Number(p.segundos) || 5) } : {})
  }))
}

function urlBase(req) {
  return `${req.protocol}://${req.get('host')}`
}

rotasAutomacoes.get('/automacoes', (req, res) => {
  const seg = lerAjustes().webhook.segredo
  const contar = db.prepare("SELECT status, COUNT(*) c FROM fila WHERE origem = ? AND criado_em >= ? GROUP BY status")
  res.json({
    automacoes: TIPOS.map((t) => ({ ...lerAutomacao(t), hoje: Object.fromEntries(contar.all(t, inicioDoDia()).map((x) => [x.status, x.c])) })),
    webhooks: {
      kirvano: `${urlBase(req)}/webhook/kirvano/${seg}`,
      perfectpay: `${urlBase(req)}/webhook/perfectpay/${seg}`
    }
  })
})

rotasAutomacoes.put('/automacoes/:tipo', (req, res) => {
  if (!TIPOS.includes(req.params.tipo)) return res.status(404).json({ erro: 'Automação não existe' })
  const { ativo, atraso_min, passos } = req.body || {}
  const limpos = limparPassos(passos)
  if (!limpos.length) return res.status(400).json({ erro: 'Coloque pelo menos uma mensagem' })
  salvarAutomacao(req.params.tipo, { ativo: !!ativo, atraso_min, passos: limpos })
  res.json(lerAutomacao(req.params.tipo))
})

// Manda a automação agora para um telefone, com dados de exemplo (para testar no seu celular)
rotasAutomacoes.post('/automacoes/:tipo/teste', (req, res) => {
  if (!TIPOS.includes(req.params.tipo)) return res.status(404).json({ erro: 'Automação não existe' })
  const tel = normalizarTelefone(req.body?.telefone)
  if (!tel) return res.status(400).json({ erro: 'Telefone inválido. Use DDD + número.' })
  const passos = req.body?.passos ? limparPassos(req.body.passos) : lerAutomacao(req.params.tipo).passos
  const id = enfileirar({
    origem: 'teste', telefone: tel, nome: 'Teste', passos, prioridade: 0,
    vars: { nome: 'Cliente', nome_completo: 'Cliente Teste', produto: 'Produto de teste', valor: 'R$ 19,90', pix: '00020126580014br.gov.bcb.pix0136TESTE-NAO-PAGUE-ESTE-CODIGO5204000053039865405' + '19.905802BR5910LOJA TESTE6009SAO PAULO62070503***6304ABCD', link: 'https://exemplo.com', email: 'cliente@exemplo.com' }
  })
  res.json({ ok: true, fila_id: id })
})

// Simula um webhook (para testar o fluxo completo sem pagar nada)
rotasAutomacoes.post('/automacoes/simular', (req, res) => {
  const { evento, telefone, gateway = 'kirvano' } = req.body || {}
  const tel = normalizarTelefone(telefone)
  if (!tel) return res.status(400).json({ erro: 'Telefone inválido' })
  const id = 'TESTE-' + (req.body.venda_id || crypto.randomBytes(3).toString('hex').toUpperCase())
  const r = processarEvento(gateway, { evento, venda_id: id, nome: 'Cliente Teste', telefone: tel, produto: 'Produto de teste', valor: 19.9, pix: '00020126TESTE-NAO-PAGUE', link: 'https://exemplo.com', metodo: 'PIX' })
  res.json({ ok: true, venda_id: id, resultado: r })
})

// ---------- arquivos usados nas automações (foto, vídeo, áudio) ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 64 * 1024 * 1024 } })
rotasAutomacoes.post('/arquivos', upload.single('arquivo'), (req, res) => {
  if (!req.file) return res.status(400).json({ erro: 'Nenhum arquivo' })
  const ext = (path.extname(req.file.originalname).slice(1) || req.file.mimetype.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
  const pasta = path.join(PASTA_MIDIA, 'automacoes')
  fs.mkdirSync(pasta, { recursive: true })
  const nome = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`
  fs.writeFileSync(path.join(pasta, nome), req.file.buffer)
  res.json({ arquivo: `automacoes/${nome}`, mime: req.file.mimetype, nome_original: req.file.originalname })
})

// ---------- vendas e registro dos webhooks ----------
rotasAutomacoes.get('/vendas', (req, res) => {
  res.json(db.prepare(`SELECT v.*, n.nome AS numero_nome,
    (SELECT status FROM fila f WHERE f.venda_id = v.id ORDER BY f.id DESC LIMIT 1) AS envio_status,
    (SELECT agendado_para FROM fila f WHERE f.venda_id = v.id ORDER BY f.id DESC LIMIT 1) AS envio_quando
    FROM vendas v LEFT JOIN numeros n ON n.id = v.numero_id ORDER BY v.atualizado_em DESC LIMIT 100`).all())
})

rotasAutomacoes.get('/webhooks', (req, res) => {
  res.json(db.prepare('SELECT id, gateway, evento, resultado, recebido_em FROM webhooks ORDER BY id DESC LIMIT 60').all())
})
rotasAutomacoes.get('/webhooks/:id', (req, res) => {
  const w = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(Number(req.params.id))
  if (!w) return res.status(404).json({ erro: 'Não encontrado' })
  res.json({ ...w, corpo: JSON.parse(w.corpo || '{}') })
})

// ---------- fila ----------
rotasAutomacoes.get('/fila', (req, res) => {
  res.json({
    resumo: Object.fromEntries(db.prepare("SELECT status, COUNT(*) c FROM fila WHERE criado_em >= ? GROUP BY status").all(inicioDoDia()).map((x) => [x.status, x.c])),
    proximos: db.prepare(`SELECT f.id, f.origem, f.telefone, f.nome, f.agendado_para, f.status, f.erro, n.nome AS numero_nome
      FROM fila f LEFT JOIN numeros n ON n.id = f.numero_id WHERE f.status IN ('pendente','enviando') ORDER BY f.prioridade, f.agendado_para LIMIT 50`).all(),
    recentes: db.prepare(`SELECT f.id, f.origem, f.telefone, f.nome, f.enviado_em, f.criado_em, f.status, f.erro, n.nome AS numero_nome
      FROM fila f LEFT JOIN numeros n ON n.id = f.numero_id WHERE f.status NOT IN ('pendente','enviando') ORDER BY f.id DESC LIMIT 50`).all()
  })
})
rotasAutomacoes.post('/fila/:id/cancelar', (req, res) => {
  db.prepare("UPDATE fila SET status = 'cancelada', erro = 'Cancelada no painel' WHERE id = ? AND status = 'pendente'").run(Number(req.params.id))
  res.json({ ok: true })
})

// ---------- ajustes (proteção dos números) ----------
rotasAutomacoes.get('/ajustes', (req, res) => {
  const a = lerAjustes()
  res.json({ protecao: a.protecao, padrao: AJUSTES_PADRAO.protecao })
})

rotasAutomacoes.put('/ajustes/protecao', (req, res) => {
  const b = req.body || {}
  const n = (v, min, max, pad) => Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Number(v) : pad))
  const P = AJUSTES_PADRAO.protecao
  const p = {
    hora_inicio: n(b.hora_inicio, 0, 23, P.hora_inicio),
    hora_fim: n(b.hora_fim, 0, 24, P.hora_fim),
    intervalo_min: n(b.intervalo_min, 5, 21600, P.intervalo_min),
    intervalo_max: n(b.intervalo_max, 5, 21600, P.intervalo_max),
    resposta_min: n(b.resposta_min, 3, 600, P.resposta_min),
    resposta_max: n(b.resposta_max, 3, 600, P.resposta_max),
    digitando_min: n(b.digitando_min, 1, 60, P.digitando_min),
    digitando_max: n(b.digitando_max, 1, 60, P.digitando_max),
    limite_padrao: n(b.limite_padrao, 1, 2000, P.limite_padrao),
    pausar_apos_falhas: n(b.pausar_apos_falhas, 1, 20, P.pausar_apos_falhas),
    pausa_minutos: n(b.pausa_minutos, 5, 1440, P.pausa_minutos),
    responder_sair: !!b.responder_sair
  }
  if (p.intervalo_max < p.intervalo_min) p.intervalo_max = p.intervalo_min
  if (p.resposta_max < p.resposta_min) p.resposta_max = p.resposta_min
  if (p.digitando_max < p.digitando_min) p.digitando_max = p.digitando_min
  salvarAjuste('protecao', p)
  res.json({ protecao: p })
})

rotasAutomacoes.post('/ajustes/novo-segredo', (req, res) => {
  salvarAjuste('webhook', { segredo: crypto.randomBytes(12).toString('hex') })
  res.json({ ok: true })
})

// ---------- lista de bloqueio (SAIR / PARAR) ----------
rotasAutomacoes.get('/bloqueados', (req, res) => res.json(db.prepare('SELECT * FROM bloqueados ORDER BY criado_em DESC LIMIT 500').all()))
rotasAutomacoes.post('/bloqueados', (req, res) => {
  const tel = normalizarTelefone(req.body?.telefone)
  if (!tel) return res.status(400).json({ erro: 'Telefone inválido' })
  db.prepare('INSERT OR IGNORE INTO bloqueados (telefone, motivo, criado_em) VALUES (?, ?, ?)').run(tel, req.body?.motivo || 'Bloqueado no painel', Date.now())
  db.prepare("UPDATE fila SET status = 'bloqueado', erro = 'Bloqueado no painel' WHERE telefone = ? AND status = 'pendente'").run(tel)
  res.json({ ok: true })
})
rotasAutomacoes.delete('/bloqueados/:tel', (req, res) => {
  db.prepare('DELETE FROM bloqueados WHERE telefone = ?').run(String(req.params.tel))
  res.json({ ok: true })
})

// ---------- resultados ----------
rotasAutomacoes.get('/resultados', (req, res) => {
  const dias = Math.max(1, Math.min(90, Number(req.query.dias) || 7))
  const desde = inicioDoDia() - (dias - 1) * 86400000
  const dia = (col) => `strftime('%Y-%m-%d', ${col} / 1000, 'unixepoch', 'localtime')`

  const enviadas = db.prepare(`SELECT ${dia('enviado_em')} d, numero_id, COUNT(*) c FROM fila WHERE status = 'enviada' AND origem != 'teste' AND enviado_em >= ? GROUP BY d, numero_id`).all(desde)
  // Respondeu = cliente mandou mensagem depois de receber a mensagem automática (até 48 h)
  const respostas = db.prepare(`SELECT ${dia('f.enviado_em')} d, f.numero_id, COUNT(DISTINCT f.conversa_id) c FROM fila f
    WHERE f.status = 'enviada' AND f.origem != 'teste' AND f.enviado_em >= ? AND EXISTS (
      SELECT 1 FROM mensagens m WHERE m.conversa_id = f.conversa_id AND m.de_mim = 0 AND m.criado_em > f.enviado_em AND m.criado_em < f.enviado_em + 172800000)
    GROUP BY d, f.numero_id`).all(desde)
  const cobrados = db.prepare(`SELECT ${dia('cobrado_em')} d, numero_id, COUNT(*) c FROM vendas WHERE cobrado_em >= ? GROUP BY d, numero_id`).all(desde)
  const recuperados = db.prepare(`SELECT ${dia('pago_em')} d, numero_id, COUNT(*) c, SUM(COALESCE(valor,0)) v FROM vendas WHERE recuperada = 1 AND pago_em >= ? GROUP BY d, numero_id`).all(desde)
  const pix = db.prepare(`SELECT ${dia('criado_em')} d, COUNT(*) c FROM vendas WHERE criado_em >= ? AND (metodo LIKE '%PIX%' OR pix IS NOT NULL) GROUP BY d`).all(desde)
  const aprovadas = db.prepare(`SELECT ${dia('pago_em')} d, COUNT(*) c, SUM(COALESCE(valor,0)) v FROM vendas WHERE status = 'aprovada' AND pago_em >= ? GROUP BY d`).all(desde)

  const numeros = db.prepare('SELECT id, nome FROM numeros').all()
  const porDia = {}
  const porNumero = {}
  for (let i = 0; i < dias; i++) {
    const d = new Date(desde + i * 86400000 + 3600000)
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    porDia[k] = { dia: k, enviadas: 0, respostas: 0, cobrados: 0, recuperados: 0, valor_recuperado: 0, pix_gerados: 0, aprovadas: 0, valor_aprovado: 0 }
  }
  const soma = (lista, campo, campoV) => {
    for (const x of lista) {
      if (porDia[x.d]) { porDia[x.d][campo] += x.c; if (campoV) porDia[x.d][campoV] += x.v || 0 }
      if (x.numero_id !== undefined) {
        const k = x.numero_id ?? 0
        porNumero[k] ||= { numero_id: k, nome: numeros.find((n) => n.id === k)?.nome || 'Sem número', enviadas: 0, respostas: 0, cobrados: 0, recuperados: 0, valor_recuperado: 0 }
        if (campo in porNumero[k]) porNumero[k][campo] += x.c
        if (campoV && campoV in porNumero[k]) porNumero[k][campoV] += x.v || 0
      }
    }
  }
  soma(enviadas, 'enviadas'); soma(respostas, 'respostas'); soma(cobrados, 'cobrados'); soma(recuperados, 'recuperados', 'valor_recuperado')
  for (const x of pix) if (porDia[x.d]) porDia[x.d].pix_gerados += x.c
  for (const x of aprovadas) if (porDia[x.d]) { porDia[x.d].aprovadas += x.c; porDia[x.d].valor_aprovado += x.v || 0 }

  const lista = Object.values(porDia)
  const total = lista.reduce((t, d) => { for (const k of Object.keys(d)) if (k !== 'dia') t[k] = (t[k] || 0) + d[k]; return t }, {})
  res.json({ dias, total, por_dia: lista, por_numero: Object.values(porNumero).filter((n) => n.numero_id !== 0 || n.enviadas) })
})
