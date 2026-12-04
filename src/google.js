// Google Contatos: salva sozinho quem interage bem (respondeu "Sim" no disparo ou mandou mensagem).
//
// Usa a API oficial do Google (People API). A conta é conectada uma vez em Ajustes
// (login do Google com o botão "Conectar"); o Pulsar guarda só a autorização.
// Os contatos entram no marcador "Pulsar", um de cada vez, sem repetir.
import crypto from 'crypto'
import { db } from './db.js'
import { barramento } from './eventos.js'
import { chaveTelefone } from './util.js'
import { varsDe, NEGATIVAS, limpar } from './disparos.js'

const ESCOPO = 'https://www.googleapis.com/auth/contacts openid email'
export const LIMITE_GOOGLE = 25000 // máximo de contatos numa conta Google

export function lerGoogle() {
  const l = db.prepare("SELECT valor FROM ajustes WHERE chave = 'google'").get()
  return { ativo: true, salvar_disparo: true, salvar_resposta: true, ...(l ? JSON.parse(l.valor) : {}) }
}
export function salvarGoogle(g) {
  db.prepare("INSERT INTO ajustes (chave, valor) VALUES ('google', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(JSON.stringify(g))
}
export const conectado = (g = lerGoogle()) => !!(g.client_id && g.client_secret && g.refresh_token)

// ---------- login do Google (OAuth) ----------
export function urlConectar(redirectUri) {
  const g = lerGoogle()
  const estado = crypto.randomBytes(16).toString('hex')
  salvarGoogle({ ...g, estado, redirect_uri: redirectUri })
  const q = new URLSearchParams({ client_id: g.client_id, redirect_uri: redirectUri, response_type: 'code', scope: ESCOPO, access_type: 'offline', prompt: 'consent', state: estado })
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + q
}

export async function receberCodigo(code, estado) {
  const g = lerGoogle()
  if (!g.estado || estado !== g.estado) throw new Error('Pedido expirado. Tente conectar de novo.')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: g.client_id, client_secret: g.client_secret, redirect_uri: g.redirect_uri, grant_type: 'authorization_code' })
  })
  const t = await r.json()
  if (!r.ok || !t.refresh_token) throw new Error(t.error_description || t.error || 'O Google não devolveu a autorização')
  let email = null
  try { email = (await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } })).json()).email } catch {}
  salvarGoogle({ ...g, estado: null, refresh_token: t.refresh_token, email, grupo: null, conectado_em: Date.now() })
  tokenCache = { valor: t.access_token, ate: Date.now() + (t.expires_in - 60) * 1000 }
}

export function desconectar() {
  const g = lerGoogle()
  if (g.refresh_token) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(g.refresh_token), { method: 'POST' }).catch(() => {})
  salvarGoogle({ ...g, refresh_token: null, email: null, grupo: null })
  tokenCache = null
}

let tokenCache = null
async function token() {
  if (tokenCache && tokenCache.ate > Date.now()) return tokenCache.valor
  const g = lerGoogle()
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: g.client_id, client_secret: g.client_secret, refresh_token: g.refresh_token, grant_type: 'refresh_token' })
  })
  const t = await r.json()
  if (!r.ok) {
    if (t.error === 'invalid_grant') { salvarGoogle({ ...g, refresh_token: null, erro: 'O Google cancelou a autorização. Conecte de novo em Ajustes.' }) }
    throw new Error(t.error_description || t.error || 'Falha ao renovar o acesso do Google')
  }
  tokenCache = { valor: t.access_token, ate: Date.now() + (t.expires_in - 60) * 1000 }
  return t.access_token
}

async function google(metodo, caminho, corpo) {
  const r = await fetch('https://people.googleapis.com/v1/' + caminho, {
    method: metodo, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) { const e = new Error(d.error?.message || `Google ${r.status}`); e.status = r.status; throw e }
  return d
}

// marcador "Pulsar" no Google Contatos
async function grupo() {
  const g = lerGoogle()
  if (g.grupo) return g.grupo
  const lista = await google('GET', 'contactGroups?pageSize=200')
  let gr = (lista.contactGroups || []).find((x) => x.name === 'Pulsar')?.resourceName
  if (!gr) gr = (await google('POST', 'contactGroups', { contactGroup: { name: 'Pulsar' } })).resourceName
  salvarGoogle({ ...lerGoogle(), grupo: gr })
  return gr
}

// ---------- quem salvar ----------
export function marcarParaSalvar(telefone, nome, motivo) {
  const tel = chaveTelefone(telefone)
  if (!tel || tel.length < 12) return
  db.prepare('INSERT OR IGNORE INTO google_contatos (telefone, nome, motivo, criado_em) VALUES (?, ?, ?, ?)').run(tel, nome || null, motivo, Date.now())
}

barramento.on('recebida', ({ conversa, mensagem }) => {
  if (!conversa.telefone) return
  const g = lerGoogle()
  if (!g.ativo) return
  const t = limpar(mensagem.texto)
  if (mensagem.negativa || (t && NEGATIVAS.test(t))) return
  if (mensagem.tratadaPorDisparo ? g.salvar_disparo : g.salvar_resposta) {
    marcarParaSalvar(conversa.telefone, conversa.nome, mensagem.tratadaPorDisparo ? 'Respondeu o disparo' : 'Mandou mensagem')
  }
})

// Salvar também quem já conversou antes (de uma vez)
export function marcarConversasAntigas() {
  const r = db.prepare(`SELECT c.telefone, c.nome FROM conversas c
    WHERE c.telefone IS NOT NULL AND EXISTS (SELECT 1 FROM mensagens m WHERE m.conversa_id = c.id AND m.de_mim = 0)`).all()
  let n = 0
  for (const c of r) {
    const antes = db.prepare('SELECT 1 FROM google_contatos WHERE telefone = ?').get(chaveTelefone(c.telefone))
    if (!antes && !db.prepare('SELECT 1 FROM bloqueados WHERE telefone = ?').get(c.telefone)) { marcarParaSalvar(c.telefone, c.nome, 'Conversa antiga'); n++ }
  }
  return n
}

// ---------- trabalhador: salva um por vez ----------
let trabalhando = false
async function trabalhar() {
  if (trabalhando) return
  const g = lerGoogle()
  if (!g.ativo || !conectado(g)) return
  trabalhando = true
  try {
    const salvos = db.prepare("SELECT COUNT(*) c FROM google_contatos WHERE status = 'salvo'").get().c
    if (salvos >= LIMITE_GOOGLE - 200) return
    const lote = db.prepare("SELECT * FROM google_contatos WHERE status = 'pendente' ORDER BY criado_em LIMIT 10").all()
    if (!lote.length) return
    const gr = await grupo()
    for (const c of lote) {
      try {
        const v = varsDe(c.telefone)
        const nome = (v.nome_completo || c.nome || '').trim() || `Cliente ${c.telefone.slice(-4)}`
        const p = await google('POST', 'people:createContact?personFields=names', {
          names: [{ unstructuredName: nome }],
          phoneNumbers: [{ value: '+' + c.telefone, type: 'mobile' }],
          ...(v.email ? { emailAddresses: [{ value: v.email }] } : {}),
          memberships: [{ contactGroupMembership: { contactGroupResourceName: gr } }]
        })
        db.prepare("UPDATE google_contatos SET status = 'salvo', recurso = ?, nome = ?, salvo_em = ?, erro = NULL WHERE telefone = ?").run(p.resourceName, nome, Date.now(), c.telefone)
      } catch (e) {
        if (e.status === 429) break // limite de velocidade do Google: tenta no próximo ciclo
        if (e.status === 401 || e.status === 403) throw e
        const tent = c.tentativas + 1
        db.prepare('UPDATE google_contatos SET status = ?, tentativas = ?, erro = ? WHERE telefone = ?').run(tent >= 3 ? 'erro' : 'pendente', tent, String(e.message).slice(0, 200), c.telefone)
      }
      await new Promise((r) => setTimeout(r, 1500)) // calma: o Google pede um de cada vez
    }
    if (lerGoogle().erro) salvarGoogle({ ...lerGoogle(), erro: null })
  } catch (e) {
    console.error('[google]', e.message)
    salvarGoogle({ ...lerGoogle(), erro: e.message })
  } finally { trabalhando = false }
}

export function iniciarGoogle() {
  setInterval(trabalhar, 20000)
}

export function resumoGoogle() {
  const g = lerGoogle()
  const por = Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM google_contatos GROUP BY status').all().map((x) => [x.status, x.c]))
  return {
    configurado: !!(g.client_id && g.client_secret), conectado: conectado(g), email: g.email || null,
    ativo: g.ativo, salvar_disparo: g.salvar_disparo, salvar_resposta: g.salvar_resposta,
    client_id: g.client_id || '', erro: g.erro || null,
    salvos: por.salvo || 0, pendentes: por.pendente || 0, erros: por.erro || 0, limite: LIMITE_GOOGLE
  }
}
