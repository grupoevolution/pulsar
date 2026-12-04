// Funções pequenas usadas em vários lugares
import crypto from 'crypto'
import { db } from './db.js'

// "(11) 99999-8888" / "11999998888" / "+55 11 9..." -> "5511999998888"
export function normalizarTelefone(valor) {
  let d = String(valor ?? '').replace(/\D/g, '')
  if (!d) return null
  d = d.replace(/^0+/, '')
  if (d.length === 10 || d.length === 11) d = '55' + d
  if (!d.startsWith('55') || d.length < 12 || d.length > 13) return d.length >= 10 ? d : null
  return d
}

// Chave para juntar o mesmo cliente: celular antigo sem o 9 (55 + DDD + 8 dígitos) ganha o 9
export function chaveTelefone(tel) {
  const d = String(tel || '')
  if (d.length === 12 && d.startsWith('55') && '6789'.includes(d[4])) return d.slice(0, 4) + '9' + d.slice(4)
  return d
}

export const primeiroNome = (nome) => {
  const p = String(nome || '').trim().split(/\s+/)[0] || ''
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ''
}

export const reais = (v) => (v == null || isNaN(v) ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))

// Variações: "{Oi|Olá|E aí} {nome}" -> escolhe uma opção de cada {a|b|c} ao acaso
export function variar(texto) {
  return String(texto || '').replace(/\{([^{}]*\|[^{}]*)\}/g, (_, op) => {
    const opcoes = op.split('|')
    return opcoes[Math.floor(Math.random() * opcoes.length)]
  })
}

// Troca {nome}, {produto}, {valor}, {pix}, {link}, {email} pelos dados do cliente
export function preencher(texto, vars = {}) {
  return variar(texto).replace(/\{(\w+)\}/g, (inteiro, chave) => {
    const k = chave.toLowerCase()
    return vars[k] != null && vars[k] !== '' ? String(vars[k]) : k in vars ? '' : inteiro
  })
}

export const aleatorio = (min, max) => min + Math.random() * (max - min)

// ---------- ajustes ----------
export const AJUSTES_PADRAO = {
  protecao: {
    hora_inicio: 8,          // só envia automático entre 8h
    hora_fim: 22,            // e 22h
    intervalo_min: 20,       // segundos entre um contato e outro no MESMO número (na tela aparece em minutos)
    intervalo_max: 55,
    resposta_min: 15,        // segundos até responder quem falou com a gente (disparo, palavra-chave, saudação)
    resposta_max: 45,
    digitando_min: 3,        // segundos de "digitando..." antes de cada mensagem automática
    digitando_max: 9,
    limite_padrao: 200,      // mensagens automáticas por número por dia
    pausar_apos_falhas: 3,   // falhas seguidas -> pausa o número
    pausa_minutos: 30,
    responder_sair: true     // responde "ok, não vai mais receber" quando pedir SAIR
  },
  webhook: { segredo: null } // gerado no primeiro uso
}

export function lerAjustes() {
  const linhas = db.prepare('SELECT chave, valor FROM ajustes').all()
  const salvo = Object.fromEntries(linhas.map((l) => [l.chave, JSON.parse(l.valor)]))
  const a = {}
  for (const k of Object.keys(AJUSTES_PADRAO)) a[k] = { ...AJUSTES_PADRAO[k], ...(salvo[k] || {}) }
  if (!a.webhook.segredo) {
    a.webhook.segredo = crypto.randomBytes(12).toString('hex')
    salvarAjuste('webhook', a.webhook)
  }
  return a
}

export function salvarAjuste(chave, valor) {
  db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .run(chave, JSON.stringify(valor))
}

// Está dentro do horário permitido? Se não, devolve quando abre de novo.
export function proximoHorarioPermitido(p, quando = Date.now()) {
  const d = new Date(quando)
  const h = d.getHours() + d.getMinutes() / 60
  if (p.hora_inicio === p.hora_fim) return quando
  const dentro = p.hora_inicio < p.hora_fim ? h >= p.hora_inicio && h < p.hora_fim : h >= p.hora_inicio || h < p.hora_fim
  if (dentro) return quando
  const abre = new Date(d)
  abre.setHours(p.hora_inicio, Math.floor(Math.random() * 20), 0, 0) // abre com alguns minutos variados
  if (abre.getTime() <= quando) abre.setDate(abre.getDate() + 1)
  return abre.getTime()
}

// Quanto esperar antes de responder quem falou com a gente
export function atrasoResposta() {
  const p = lerAjustes().protecao
  return aleatorio(p.resposta_min, p.resposta_max) * 1000
}
// Quanto tempo fica "digitando..." (texto maior = mais perto do máximo)
export function tempoDigitando(tamanho = 0) {
  const p = lerAjustes().protecao
  const base = p.digitando_min + (p.digitando_max - p.digitando_min) * Math.min(1, tamanho / 300)
  return Math.min(p.digitando_max, base * aleatorio(0.85, 1.15)) * 1000
}
