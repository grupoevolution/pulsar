// API da tela Disparos
import { Router } from 'express'
import { db, inicioDoDia } from '../db.js'
import { enfileirar } from '../fila.js'
import { normalizarTelefone } from '../util.js'
import { limparPassos } from './automacoes.js'
import { ETAPAS_PADRAO, numerosDeDisparo } from '../disparos.js'

export const rotasDisparos = Router()

function limparEtapas(etapas) {
  if (!Array.isArray(etapas)) return []
  return etapas.slice(0, 4).map((e) => ({ passos: limparPassos(e?.passos) })).filter((e, i) => i === 0 ? e.passos.length : true)
}

function resumo(d, ritmo) {
  const por = Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM disparo_contatos WHERE disparo_id = ? GROUP BY status').all(d.id).map((x) => [x.status, x.c]))
  const n = db.prepare(`SELECT COUNT(enviado_em) enviados, COUNT(respondeu_em) responderam, SUM(enviado_em >= ?) hoje,
    SUM(etapa > 0 AND status IN ('enviado','concluido','respondeu')) receberam_2 FROM disparo_contatos WHERE disparo_id = ?`).get(inicioDoDia(), d.id)
  const faltam = (por.aguardando || 0) + (por.na_fila || 0)
  return {
    ...d, etapas: JSON.parse(d.etapas), por_status: por,
    enviados: n.enviados || 0, responderam: n.responderam || 0, hoje: n.hoje || 0, receberam_etapa2: n.receberam_2 || 0,
    nao: por.nao || 0, sem_whatsapp: por.sem_whatsapp || 0, bloqueados: por.bloqueado || 0, erros: por.erro || 0, faltam,
    dias_restantes: ritmo ? Math.ceil(faltam / ritmo) : null,
    lista_nome: d.lista_id ? db.prepare('SELECT nome FROM listas WHERE id = ?').get(d.lista_id)?.nome : null
  }
}

rotasDisparos.get('/disparos', (req, res) => {
  const chips = numerosDeDisparo()
  const ritmo = chips.filter((c) => c.conectado).reduce((s, c) => s + c.limite, 0)
  res.json({
    disparos: db.prepare('SELECT * FROM disparos ORDER BY id DESC').all().map((d) => resumo(d, ritmo)),
    chips, ritmo,
    numeros: db.prepare('SELECT id, nome, telefone, disparos, limite_disparo, intervalo_min, intervalo_max FROM numeros ORDER BY id').all(),
    listas: db.prepare('SELECT l.id, l.nome, (SELECT COUNT(*) FROM lista_contatos c WHERE c.lista_id = l.id) total FROM listas l ORDER BY l.id DESC').all(),
    padrao: ETAPAS_PADRAO
  })
})

rotasDisparos.post('/disparos', (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 60)
  const listaId = Number(req.body?.lista_id)
  const etapas = limparEtapas(req.body?.etapas)
  if (!nome) return res.status(400).json({ erro: 'Dê um nome para o disparo' })
  if (!db.prepare('SELECT 1 FROM listas WHERE id = ?').get(listaId)) return res.status(400).json({ erro: 'Escolha uma lista (crie na tela Listas)' })
  if (!etapas.length) return res.status(400).json({ erro: 'Escreva a primeira mensagem' })
  if (etapas.some((e) => e.passos.some((p) => p.tipo === 'link' && !String(p.url || '').trim()))) return res.status(400).json({ erro: 'Coloque o endereço no botão de link' })
  const r = db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO disparos (nome, lista_id, etapas, status, criado_em) VALUES (?, ?, ?, ?, ?)').run(nome, listaId, JSON.stringify(etapas), 'pausado', Date.now()).lastInsertRowid)
    // quem comprou/apareceu mais recente recebe primeiro
    const total = db.prepare(`INSERT OR IGNORE INTO disparo_contatos (disparo_id, telefone, ordem)
      SELECT ?, lc.telefone, -COALESCE((SELECT MAX(h.criado_em) FROM historico h WHERE h.chave = lc.telefone), 0) FROM lista_contatos lc WHERE lc.lista_id = ?`).run(id, listaId).changes
    db.prepare('UPDATE disparos SET total = ? WHERE id = ?').run(total, id)
    return { id, total }
  })()
  if (req.body?.iniciar) db.prepare("UPDATE disparos SET status = 'rodando', iniciado_em = ? WHERE id = ?").run(Date.now(), r.id)
  res.json(r)
})

function pegar(req, res) {
  const d = db.prepare('SELECT * FROM disparos WHERE id = ?').get(Number(req.params.id))
  if (!d) res.status(404).json({ erro: 'Disparo não encontrado' })
  return d
}

rotasDisparos.put('/disparos/:id', (req, res) => {
  const d = pegar(req, res); if (!d) return
  const etapas = limparEtapas(req.body?.etapas)
  if (!etapas.length) return res.status(400).json({ erro: 'Escreva a primeira mensagem' })
  if (etapas.some((e) => e.passos.some((p) => p.tipo === 'link' && !String(p.url || '').trim()))) return res.status(400).json({ erro: 'Coloque o endereço no botão de link' })
  db.prepare('UPDATE disparos SET nome = COALESCE(?, nome), etapas = ? WHERE id = ?').run(String(req.body?.nome || '').trim().slice(0, 60) || null, JSON.stringify(etapas), d.id)
  res.json({ ok: true })
})

rotasDisparos.post('/disparos/:id/iniciar', (req, res) => {
  const d = pegar(req, res); if (!d) return
  if (!numerosDeDisparo().length) return res.status(400).json({ erro: 'Nenhum número liberado para disparo. Na tela Números, toque no escudo do chip e marque "Usar em disparos".' })
  db.prepare("UPDATE disparos SET status = 'rodando', iniciado_em = COALESCE(iniciado_em, ?), concluido_em = NULL WHERE id = ?").run(Date.now(), d.id)
  res.json({ ok: true })
})

rotasDisparos.post('/disparos/:id/pausar', (req, res) => {
  const d = pegar(req, res); if (!d) return
  db.transaction(() => {
    db.prepare("UPDATE disparos SET status = 'pausado' WHERE id = ?").run(d.id)
    // tira da fila quem ainda não recebeu a 1ª mensagem (respostas continuam)
    const ids = db.prepare("SELECT dc.id, dc.fila_id FROM disparo_contatos dc JOIN fila f ON f.id = dc.fila_id WHERE dc.disparo_id = ? AND dc.status = 'na_fila' AND dc.etapa = 0 AND f.status = 'pendente'").all(d.id)
    for (const x of ids) {
      db.prepare("UPDATE fila SET status = 'cancelada', erro = 'Disparo pausado' WHERE id = ?").run(x.fila_id)
      db.prepare("UPDATE disparo_contatos SET status = 'aguardando', fila_id = NULL WHERE id = ?").run(x.id)
    }
  })()
  res.json({ ok: true })
})

rotasDisparos.delete('/disparos/:id', (req, res) => {
  const d = pegar(req, res); if (!d) return
  db.transaction(() => {
    db.prepare("UPDATE fila SET status = 'cancelada', erro = 'Disparo excluído' WHERE status = 'pendente' AND disparo_contato_id IN (SELECT id FROM disparo_contatos WHERE disparo_id = ?)").run(d.id)
    db.prepare('DELETE FROM disparos WHERE id = ?').run(d.id)
  })()
  res.json({ ok: true })
})

rotasDisparos.get('/disparos/:id/contatos', (req, res) => {
  const d = pegar(req, res); if (!d) return
  const st = String(req.query.status || '')
  const onde = st === 'responderam' ? 'AND respondeu_em IS NOT NULL' : st ? 'AND status = ?' : 'AND enviado_em IS NOT NULL'
  const params = st && st !== 'responderam' ? [d.id, st] : [d.id]
  res.json(db.prepare(`SELECT dc.*, n.nome AS numero_nome FROM disparo_contatos dc LEFT JOIN numeros n ON n.id = dc.numero_id
    WHERE dc.disparo_id = ? ${onde} ORDER BY COALESCE(dc.respondeu_em, dc.enviado_em) DESC LIMIT 200`).all(...params))
})

// Testar as etapas no seu WhatsApp (sai na hora, pelo número disponível)
rotasDisparos.post('/disparos/teste', (req, res) => {
  const tel = normalizarTelefone(req.body?.telefone)
  if (!tel) return res.status(400).json({ erro: 'Telefone inválido. Use DDD + número.' })
  const etapas = limparEtapas(req.body?.etapas)
  const etapa = etapas[Number(req.body?.etapa) || 0]
  if (!etapa?.passos.length) return res.status(400).json({ erro: 'Etapa vazia' })
  enfileirar({ origem: 'teste', telefone: tel, nome: 'Teste', passos: etapa.passos, prioridade: 0, vars: { nome: 'Cliente', nome_completo: 'Cliente Teste', produto: 'Produto de teste', email: 'cliente@exemplo.com' } })
  res.json({ ok: true })
})
