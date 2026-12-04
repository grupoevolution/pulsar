// Respostas automáticas: palavra-chave e saudação.
//
// Palavra-chave: cliente manda "não consigo entrar" -> recebe o link de acesso na hora.
// Saudação: primeira mensagem de um contato novo -> "Oi! Já te respondo".
// Sai pelo mesmo número da conversa, em poucos segundos, a qualquer hora.
import { db } from './db.js'
import { barramento } from './eventos.js'
import { enfileirar } from './fila.js'
import { aleatorio, chaveTelefone, atrasoResposta } from './util.js'
import { varsDe, NEGATIVAS, limpar } from './disparos.js'

const PADRAO = [
  { tipo: 'saudacao', nome: 'Saudação', palavras: [], passos: [{ tipo: 'texto', texto: '{Oi|Olá|Opa} {nome}! {Tudo bem?|Como vai?} Recebi sua mensagem e já te respondo.' }] },
  { tipo: 'palavra', nome: 'Acesso / link', palavras: ['acesso', 'link', 'nao consigo entrar', 'nao consigo acessar', 'login', 'senha', 'area de membros', 'entrar'],
    passos: [{ tipo: 'link', texto: '{Oi|Olá} {nome}! Aqui está o seu acesso. É só tocar no botão e entrar com o e-mail da compra:', botao: 'Acessar agora', url: '' }] }
]
if (!db.prepare('SELECT 1 FROM respostas_auto LIMIT 1').get()) {
  for (const r of PADRAO) {
    db.prepare('INSERT INTO respostas_auto (tipo, nome, palavras, passos, ativo, criado_em) VALUES (?, ?, ?, ?, 0, ?)').run(r.tipo, r.nome, JSON.stringify(r.palavras), JSON.stringify(r.passos), Date.now())
  }
}

export function bate(regra, texto) {
  const t = limpar(texto)
  if (!t) return false
  return JSON.parse(regra.palavras).some((p) => {
    const w = limpar(p)
    if (!w) return false
    return regra.modo === 'exata' ? t === w : (` ${t} `).includes(` ${w} `)
  })
}

function vale(regra, numeroId) {
  const ns = regra.numeros ? JSON.parse(regra.numeros) : null
  return !ns || !ns.length || ns.includes(numeroId)
}

function jaUsou(regra, tel) {
  const desde = Date.now() - Math.max(0, regra.repetir_horas) * 3600000
  return !!db.prepare('SELECT 1 FROM respostas_log WHERE regra_id = ? AND telefone = ? AND em > ?').get(regra.id, tel, desde)
}

function responder(regra, conversa) {
  const tel = chaveTelefone(conversa.telefone)
  const v = varsDe(tel)
  if (!v.nome && conversa.nome) { v.nome = String(conversa.nome).split(/\s+/)[0]; v.nome_completo = conversa.nome }
  enfileirar({ origem: regra.tipo, telefone: conversa.telefone, nome: v.nome_completo, passos: JSON.parse(regra.passos), vars: v, prioridade: 1, quando: Date.now() + atrasoResposta(), numeroFixo: conversa.numero_id })
  db.prepare('INSERT INTO respostas_log (regra_id, telefone, em) VALUES (?, ?, ?)').run(regra.id, tel, Date.now())
  db.prepare('UPDATE respostas_auto SET usos = usos + 1 WHERE id = ?').run(regra.id)
}

barramento.on('recebida', ({ conversa, mensagem }) => {
  if (!conversa.telefone || mensagem.tratadaPorDisparo) return
  const t = limpar(mensagem.texto)
  if (t && NEGATIVAS.test(t)) return // SAIR / Não: não responde nada
  const tel = chaveTelefone(conversa.telefone)
  const regras = db.prepare('SELECT * FROM respostas_auto WHERE ativo = 1 ORDER BY id').all().filter((r) => vale(r, conversa.numero_id))

  // 1º palavra-chave
  if (mensagem.tipo === 'texto') {
    const r = regras.find((x) => x.tipo === 'palavra' && bate(x, mensagem.texto))
    if (r) { if (!jaUsou(r, tel)) responder(r, conversa); return }
  }
  // 2º saudação: primeira mensagem do contato (ou depois de X dias sem conversa)
  const s = regras.find((x) => x.tipo === 'saudacao')
  if (!s) return
  const anterior = db.prepare('SELECT MAX(criado_em) em FROM mensagens WHERE conversa_id = ? AND id != ?').get(conversa.id, mensagem.id).em
  const novo = !anterior || (s.dias_sem_conversa > 0 && Date.now() - anterior > s.dias_sem_conversa * 86400000)
  if (novo && !jaUsou(s, tel)) responder(s, conversa)
})
