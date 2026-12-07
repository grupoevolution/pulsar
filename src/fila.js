// Fila de envios automáticos: rodízio entre os números + proteção contra bloqueio.
//
// Exemplo: 100 Pix no dia com 5 números conectados -> cada número manda ~20,
// um de cada vez, com 20–55 s de intervalo, só entre 8h e 22h.
// Cliente que já conversou com um número continua sempre nele.
import fs from 'fs'
import path from 'path'
import { delay } from 'baileys'
import { db, inicioDoDia } from './db.js'
import { PASTA_MIDIA } from './config.js'
import { avisar, barramento } from './eventos.js'
import { lerAjustes, preencher, aleatorio, proximoHorarioPermitido, normalizarTelefone } from './util.js'
import * as wa from './wa/gerenciador.js'
import { enviarTexto, enviarBotoes, enviarMidia, acharOuCriarConversa } from './wa/mensagens.js'

const ocupado = new Set()   // números enviando agora
// número -> quando pode mandar o próximo contato (intervalo variado). Fica salvo no banco para não zerar quando o Pulsar reinicia.
const livreEm = new Map(db.prepare('SELECT id, livre_em FROM numeros WHERE livre_em IS NOT NULL').all().map((n) => [n.id, n.livre_em]))
let girando = false

// ---------- colocar na fila ----------
export function enfileirar({ origem, telefone, nome, passos, vars = {}, quando = Date.now(), prioridade = 5, vendaId = null, numeroFixo = null, disparoContatoId = null }) {
  const tel = normalizarTelefone(telefone)
  if (!tel) return null
  const r = db.prepare(`INSERT INTO fila (origem, venda_id, telefone, nome, passos, vars, agendado_para, prioridade, criado_em, numero_fixo, disparo_contato_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(origem, vendaId, tel, nome || null, JSON.stringify(passos), JSON.stringify(vars), quando, prioridade, Date.now(), numeroFixo, disparoContatoId)
  avisar('fila', { id: Number(r.lastInsertRowid) })
  return Number(r.lastInsertRowid)
}

export function cancelarDaVenda(vendaId, origens) {
  const marcas = origens.map(() => '?').join(',')
  db.prepare(`UPDATE fila SET status = 'cancelada', erro = 'Cliente já pagou / mudou de status' WHERE venda_id = ? AND status = 'pendente' AND origem IN (${marcas})`)
    .run(vendaId, ...origens)
}

// ---------- limites por número ----------
export function limiteDeHoje(n, p = lerAjustes().protecao) {
  const base = n.limite_diario || p.limite_padrao
  if (!n.aquecimento) return base
  // Aquecimento: número novo começa com 20/dia e sobe 15 por dia até o limite
  const dias = Math.floor((Date.now() - n.criado_em) / 86400000)
  return Math.min(base, 20 + 15 * dias)
}

export function enviadasAutoHoje(numeroId) {
  return db.prepare("SELECT COUNT(*) c FROM fila WHERE numero_id = ? AND status = 'enviada' AND enviado_em >= ?").get(numeroId, inicioDoDia()).c
}

// Disparos contam à parte: cada chip tem um limite de contatos novos por dia
export function disparosHoje(numeroId) {
  return db.prepare("SELECT COUNT(*) c FROM fila WHERE numero_id = ? AND origem = 'disparo' AND status = 'enviada' AND enviado_em >= ?").get(numeroId, inicioDoDia()).c
}
export function limiteDisparoHoje(n, p = lerAjustes().protecao) {
  return Math.min(n.limite_disparo || 40, limiteDeHoje(n, p))
}

function disponivel(n, p, semLimite = false) {
  if (!n.ativo || !wa.socketPronto(n.id)) return 'desconectado'
  if (n.pausado_ate && n.pausado_ate > Date.now()) return 'pausado'
  if (!semLimite && enviadasAutoHoje(n.id) >= limiteDeHoje(n, p)) return 'limite'
  if (ocupado.has(n.id)) return 'ocupado'
  // Resposta a quem acabou de falar com a gente (numero_fixo) não espera o intervalo entre contatos
  if (!semLimite && (livreEm.get(n.id) || 0) > Date.now()) return 'ocupado'
  return 'ok'
}

// Intervalo entre contatos: o próprio do chip, se tiver; senão o de Ajustes (em segundos)
export function intervaloDe(n, p = lerAjustes().protecao) {
  const min = n.intervalo_min || p.intervalo_min
  return [min, Math.max(min, n.intervalo_max || (n.intervalo_min ? n.intervalo_min : p.intervalo_max))]
}

// Escolhe o número: primeiro o que já conversa com o cliente; senão o menos usado hoje
function escolherNumero(item, p) {
  const telefone = item.telefone
  let numeros = db.prepare('SELECT * FROM numeros').all()
  // Resposta de um disparo: sai pelo mesmo número da conversa, mesmo fora do limite
  if (item.numero_fixo) {
    const n = numeros.find((x) => x.id === item.numero_fixo)
    return n && disponivel(n, p, true) === 'ok' ? { numero: n } : { esperar: true }
  }
  // Disparo: só os números liberados para disparo e que ainda têm limite hoje
  if (item.origem === 'disparo') numeros = numeros.filter((n) => n.disparos && disparosHoje(n.id) < limiteDisparoHoje(n, p))
  const dono = db.prepare('SELECT numero_id FROM conversas WHERE telefone = ? ORDER BY ultima_em DESC LIMIT 1').get(telefone)
  if (dono) {
    const n = numeros.find((x) => x.id === dono.numero_id)
    const st = n ? disponivel(n, p) : 'sumiu'
    if (st === 'ok') return { numero: n }
    if (st === 'ocupado') return { esperar: true } // continua no mesmo número, só aguarda a vez
    // número dele caiu/pausou/estourou o limite: vai para outro
  }
  const livres = numeros.filter((n) => disponivel(n, p) === 'ok')
  if (!livres.length) return { esperar: true }
  const uso = item.origem === 'disparo' ? (n) => disparosHoje(n.id) / limiteDisparoHoje(n, p) : (n) => enviadasAutoHoje(n.id) / limiteDeHoje(n, p)
  livres.sort((a, b) => uso(a) - uso(b) || Math.random() - 0.5)
  return { numero: livres[0] }
}

// ---------- executar os passos de uma mensagem ----------
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', ogg: 'audio/ogg; codecs=opus', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'audio/webm', pdf: 'application/pdf' }

const BOTOES = ['pix', 'link', 'respostas']
function lerMidia(p) {
  const caminho = path.join(PASTA_MIDIA, String(p.arquivo || ''))
  if (!p.arquivo || !caminho.startsWith(PASTA_MIDIA) || !fs.existsSync(caminho)) throw new Error('Arquivo do passo não encontrado (escolha a foto/vídeo de novo)')
  const ext = path.extname(caminho).slice(1).toLowerCase()
  return { buffer: fs.readFileSync(caminho), mime: MIME[ext] || 'application/octet-stream', nome: path.basename(caminho) }
}

// Monta a mensagem de botões de um passo (ou null se não tem como mandar botão)
function botoesDoPasso(p, vars) {
  const texto = preencher(p.texto || '', vars).trim()
  if (p.tipo === 'pix') {
    if (vars.pix) return { corpo: texto || 'Seu Pix está pronto:', rodape: p.rodape ? preencher(p.rodape, vars) : '', botoes: [{ tipo: 'copiar', texto: p.botao || 'Copiar código Pix', codigo: vars.pix }] }
    if (vars.link) return { corpo: texto || 'Finalize seu pagamento:', botoes: [{ tipo: 'link', texto: p.botao_link || 'Pagar agora', url: vars.link }] }
    return null
  }
  if (p.tipo === 'link') {
    const url = preencher(p.url || '', vars).trim()
    return url ? { corpo: texto || url, rodape: p.rodape || '', botoes: [{ tipo: 'link', texto: preencher(p.botao || 'Acessar', vars), url }] } : null
  }
  const opcoes = (p.opcoes || []).map((o) => preencher(o, vars).trim()).filter(Boolean).slice(0, 3)
  return { corpo: texto || 'Escolha uma opção:', botoes: opcoes.map((o) => ({ tipo: 'resposta', texto: o, id: o })) }
}

export async function executarPassos(sock, conv, passos, vars, origem = 'automatico', filaId = null) {
  for (let i = 0; i < passos.length; i++) {
    const p = passos[i]
    if (i > 0) await delay(aleatorio(1800, 4200))
    if (p.tipo === 'espera') { await delay(Math.min(600, Number(p.segundos) || 5) * 1000); continue }
    const texto = preencher(p.texto || '', vars).trim()
    // Foto/vídeo logo antes de botões: vai tudo junto numa mensagem só (mídia em cima, texto e botões embaixo)
    const prox = passos[i + 1]
    if (['imagem', 'video'].includes(p.tipo) && prox && BOTOES.includes(prox.tipo)) {
      const b = botoesDoPasso(prox, vars)
      if (b) {
        const m = lerMidia(p)
        if (texto && !preencher(prox.texto || '', vars).trim()) b.corpo = texto
        await enviarBotoes(sock, conv, { ...b, midia: { buffer: m.buffer, mime: m.mime } }, origem, filaId)
        i++; continue
      }
    }
    if (BOTOES.includes(p.tipo)) {
      const b = botoesDoPasso(p, vars)
      if (b) await enviarBotoes(sock, conv, b, origem, filaId)
      else if (texto) await enviarTexto(sock, conv, texto, origem, filaId)
    } else if (p.tipo === 'texto') {
      if (texto) await enviarTexto(sock, conv, texto, origem, filaId)
    } else if (['imagem', 'video', 'audio'].includes(p.tipo)) {
      const m = lerMidia(p)
      await enviarMidia(sock, conv, { buffer: m.buffer, mime: m.mime, legenda: texto, visualizacaoUnica: !!p.unica, nomeArquivo: m.nome }, origem, filaId)
    }
  }
}

// ---------- o laço que roda a cada 3 segundos ----------
async function girar() {
  if (girando) return
  girando = true
  try {
    const { protecao: p } = lerAjustes()
    const itens = db.prepare("SELECT * FROM fila WHERE status = 'pendente' AND agendado_para <= ? ORDER BY prioridade, agendado_para LIMIT 30").all(Date.now())
    for (const item of itens) {
      if (!['teste', 'disparo_resposta', 'palavra', 'saudacao'].includes(item.origem)) {
        const abre = proximoHorarioPermitido(p)
        if (abre > Date.now()) { db.prepare('UPDATE fila SET agendado_para = ? WHERE id = ?').run(abre + Math.random() * 600000, item.id); continue }
      }
      if (item.origem !== 'teste' && db.prepare('SELECT 1 FROM bloqueados WHERE telefone = ?').get(item.telefone)) {
        db.prepare("UPDATE fila SET status = 'bloqueado', erro = 'Cliente pediu para sair' WHERE id = ?").run(item.id)
        barramento.emit('fila_fim', { item, status: 'bloqueado' }); continue
      }
      if (item.venda_id && item.origem === 'pix_pendente') {
        const v = db.prepare('SELECT status FROM vendas WHERE id = ?').get(item.venda_id)
        if (v && v.status !== 'pendente') { db.prepare("UPDATE fila SET status = 'cancelada', erro = 'Já pagou antes da mensagem' WHERE id = ?").run(item.id); continue }
      }
      if (item.origem === 'abandono' && db.prepare("SELECT 1 FROM vendas WHERE telefone = ? AND (status = 'aprovada' OR status = 'pendente') AND atualizado_em > ?").get(item.telefone, item.criado_em)) {
        db.prepare("UPDATE fila SET status = 'cancelada', erro = 'Cliente voltou e gerou Pix/comprou' WHERE id = ?").run(item.id); continue
      }
      const escolha = escolherNumero(item, p)
      if (!escolha.numero) continue
      ocupado.add(escolha.numero.id)
      db.prepare("UPDATE fila SET status = 'enviando', numero_id = ? WHERE id = ?").run(escolha.numero.id, item.id)
      processar(item, escolha.numero, p).finally(() => {
        ocupado.delete(escolha.numero.id)
        // Depois de uma resposta, o intervalo que já corria continua valendo (no mínimo 30–60 s até o próximo contato novo)
        const prox = item.numero_fixo ? Math.max(livreEm.get(escolha.numero.id) || 0, Date.now() + aleatorio(30, 60) * 1000)
          : Date.now() + aleatorio(...intervaloDe(escolha.numero, p)) * 1000
        livreEm.set(escolha.numero.id, prox)
        db.prepare('UPDATE numeros SET livre_em = ? WHERE id = ?').run(Math.round(prox), escolha.numero.id)
      })
    }
  } catch (e) { console.error('[fila]', e) }
  finally { girando = false }
}

async function processar(item, numero, p) {
  try {
    const sock = wa.socketPronto(numero.id)
    if (!sock) throw new Error('Número desconectou')
    const [r] = await sock.onWhatsApp(item.telefone).catch(() => [])
    if (!r?.exists) {
      db.prepare("UPDATE fila SET status = 'sem_whatsapp', erro = 'Telefone sem WhatsApp' WHERE id = ?").run(item.id)
      barramento.emit('fila_fim', { item, status: 'sem_whatsapp', numeroId: numero.id })
      return
    }
    const conv = acharOuCriarConversa(numero.id, { jid: r.jid, lid: r.lid || null, nome: item.nome })
    await executarPassos(sock, conv, JSON.parse(item.passos), JSON.parse(item.vars), 'automatico', item.id)
    db.prepare("UPDATE fila SET status = 'enviada', enviado_em = ?, conversa_id = ?, erro = NULL WHERE id = ?").run(Date.now(), conv.id, item.id)
    db.prepare('UPDATE numeros SET falhas_seguidas = 0 WHERE id = ?').run(numero.id)
    if (item.venda_id && item.origem === 'pix_pendente') db.prepare('UPDATE vendas SET cobrado_em = ?, numero_id = ? WHERE id = ?').run(Date.now(), numero.id, item.venda_id)
    avisar('fila', { id: item.id, status: 'enviada' })
    barramento.emit('fila_fim', { item, status: 'enviada', numeroId: numero.id, conversaId: conv.id })
  } catch (e) {
    const tent = item.tentativas + 1
    const final = tent >= 3
    db.prepare('UPDATE fila SET status = ?, tentativas = ?, erro = ?, agendado_para = ?, numero_id = NULL WHERE id = ?')
      .run(final ? 'erro' : 'pendente', tent, String(e.message || e).slice(0, 200), Date.now() + 120000 * tent, item.id)
    if (final) barramento.emit('fila_fim', { item, status: 'erro', numeroId: numero.id })
    const falhas = db.prepare('UPDATE numeros SET falhas_seguidas = falhas_seguidas + 1 WHERE id = ? RETURNING falhas_seguidas').get(numero.id).falhas_seguidas
    if (falhas >= p.pausar_apos_falhas) {
      db.prepare('UPDATE numeros SET pausado_ate = ?, motivo_pausa = ?, falhas_seguidas = 0 WHERE id = ?')
        .run(Date.now() + p.pausa_minutos * 60000, `Pausado automaticamente: ${falhas} falhas seguidas (${String(e.message).slice(0, 80)})`, numero.id)
      avisar('numero', { id: numero.id, pausado: true })
    }
    console.error('[fila] falha ao enviar', item.id, e.message)
  }
}

export function iniciarFila() {
  // Se o servidor reiniciou no meio de um envio, devolve para a fila
  db.prepare("UPDATE fila SET status = 'pendente', numero_id = NULL WHERE status = 'enviando'").run()
  setInterval(girar, 3000)
}
