// Automações por evento: o gateway avisa (webhook) -> o Pulsar agenda a mensagem certa.
//
//   Pix gerado      -> espera X min -> se ainda não pagou, manda o Pix com botão "Copiar código"
//   Compra aprovada -> manda o acesso na hora (e cancela a cobrança do Pix, se ainda não foi)
//   Carrinho abandonado (quando vier telefone) e reembolso -> mensagens próprias
import { db } from './db.js'
import { barramento } from './eventos.js'
import { enfileirar, cancelarDaVenda } from './fila.js'
import { normalizarTelefone, primeiroNome, reais, lerAjustes } from './util.js'
import { enviarTexto } from './wa/mensagens.js'

// ---------- textos de fábrica (editáveis na tela Automações) ----------
export const PADRAO = {
  pix_pendente: {
    ativo: 1, atraso_min: 7,
    passos: [
      { tipo: 'texto', texto: '{Oi|Olá|Opa} {nome}, tudo bem? {Vi que|Notei que} você gerou o Pix do *{produto}* mas ainda não finalizou o pagamento.' },
      { tipo: 'pix', texto: 'É só tocar no botão abaixo para copiar o código e colar no app do seu banco, na opção *Pix Copia e Cola*.\n\nValor: *{valor}*', botao: 'Copiar código Pix' }
    ]
  },
  aprovada: {
    ativo: 0, atraso_min: 0,
    passos: [
      { tipo: 'texto', texto: '{Parabéns|Show|Perfeito}, {nome}! Seu pagamento do *{produto}* foi aprovado.' },
      { tipo: 'link', texto: 'Seu acesso já está liberado. Toque no botão abaixo para entrar:', botao: 'Acessar agora', url: '' }
    ]
  },
  abandono: {
    ativo: 0, atraso_min: 30,
    passos: [
      { tipo: 'texto', texto: '{Oi|Olá} {nome}! Vi que você começou a compra do *{produto}* e não terminou. Ficou alguma dúvida? Posso te ajudar.' },
      { tipo: 'link', texto: 'Se quiser finalizar, é por aqui:', botao: 'Finalizar compra', url: '{link}' }
    ]
  },
  reembolso: {
    ativo: 0, atraso_min: 0,
    passos: [{ tipo: 'texto', texto: 'Oi {nome}, seu reembolso do *{produto}* foi processado. Se mudar de ideia, é só chamar aqui.' }]
  }
}
export const TIPOS = Object.keys(PADRAO)

export function lerAutomacao(tipo) {
  const a = db.prepare('SELECT * FROM automacoes WHERE tipo = ?').get(tipo)
  if (a) return { ...a, passos: JSON.parse(a.passos) }
  return { tipo, ...PADRAO[tipo] }
}

export function salvarAutomacao(tipo, { ativo, atraso_min, passos }) {
  db.prepare(`INSERT INTO automacoes (tipo, ativo, atraso_min, passos) VALUES (?, ?, ?, ?)
    ON CONFLICT(tipo) DO UPDATE SET ativo = excluded.ativo, atraso_min = excluded.atraso_min, passos = excluded.passos`)
    .run(tipo, ativo ? 1 : 0, Math.max(0, Math.min(1440, Number(atraso_min) || 0)), JSON.stringify(passos))
}

// ---------- tradução do que cada gateway manda ----------
function preco(v) {
  if (typeof v === 'number') return v
  if (!v) return null
  const n = parseFloat(String(v).replace(/R\$\s*/i, '').replace(/\./g, '').replace(',', '.'))
  return isNaN(n) ? null : n
}

export function lerKirvano(b) {
  const ev = String(b.event || '').toUpperCase()
  const st = String(b.status || '').toUpperCase()
  const pay = b.payment || {}
  const metodo = String(pay.method || b.payment_method || '').toUpperCase()
  let evento = null
  if (ev === 'SALE_APPROVED' || st === 'APPROVED') evento = 'aprovada'
  else if (ev === 'SALE_REFUNDED' || st === 'REFUNDED') evento = 'reembolsada'
  else if (ev === 'SALE_CHARGEBACK' || st === 'CHARGEBACK') evento = 'chargeback'
  else if (['SALE_CANCELED', 'SALE_EXPIRED'].includes(ev) || ['CANCELED', 'EXPIRED'].includes(st)) evento = 'cancelada'
  else if (ev === 'SALE_REFUSED' || st === 'REFUSED') evento = 'recusada'
  else if (['ABANDONED_CART', 'CART_ABANDONED', 'CHECKOUT_ABANDONED'].includes(ev)) evento = 'abandono'
  else if (['SALE_PENDING', 'SALE_WAITING_PAYMENT', 'PIX_GENERATED', 'BANK_SLIP_GENERATED'].includes(ev) || ['PENDING', 'WAITING_PAYMENT'].includes(st)) evento = 'pendente'
  const c = b.customer || {}
  const produtos = Array.isArray(b.products) ? b.products : []
  return {
    evento,
    venda_id: String(b.sale_id || b.checkout_id || b.id || ''),
    nome: c.name, email: c.email, telefone: c.phone_number || c.phone,
    produto: produtos.filter((p) => !p.is_order_bump).map((p) => p.name || p.offer_name).filter(Boolean).join(' + ') || produtos[0]?.name || b.product?.name,
    valor: preco(b.fiscal?.total_value) ?? preco(b.total_price),
    pix: pay.qrcode || pay.qr_code || pay.pix_code || pay.copy_paste || b.pix?.qrcode || b.pix?.code || null,
    link: b.checkout_url || pay.link || pay.url || null,
    metodo
  }
}

export function lerPerfectPay(b) {
  const st = String(b.sale_status_enum_key || '').toLowerCase()
  const sub = String(b.subscription?.status_event || '').toLowerCase()
  let evento = null
  if (st === 'approved') evento = 'aprovada'
  else if (st === 'refunded') evento = 'reembolsada'
  else if (st === 'chargeback' || st === 'refund_chargeback') evento = 'chargeback'
  else if (['canceled', 'expired'].includes(st) || ['subscription_expired', 'subscription_canceled'].includes(sub)) evento = 'cancelada'
  else if (st === 'refused') evento = 'recusada'
  else if (['abandoned_checkout', 'abandoned_cart', 'checkout_abandoned'].includes(st)) evento = 'abandono'
  else if (['pending', 'waiting_payment', 'in_process'].includes(st)) evento = 'pendente'
  const c = b.customer || {}
  const tel = c.phone_number ? `${c.phone_area_code || ''}${c.phone_number}` : c.phone
  return {
    evento,
    venda_id: String(b.code || b.sale_code || ''),
    nome: c.full_name || c.name, email: c.email, telefone: tel,
    produto: b.product?.name || b.plan?.name,
    valor: preco(b.sale_amount),
    pix: b.pix_qr_code || b.pix_code || b.qr_code || null,
    link: b.checkout_url || b.billet_url || null,
    metodo: String(b.payment_type_enum_key || b.payment_method || '').toUpperCase()
  }
}

// ---------- o que fazer com cada evento ----------
const STATUS = { pendente: 'pendente', aprovada: 'aprovada', abandono: 'abandono', reembolsada: 'reembolsada', chargeback: 'reembolsada', cancelada: 'cancelada', recusada: 'recusada' }

function varsDa(v) {
  return { nome: primeiroNome(v.nome), nome_completo: v.nome || '', produto: v.produto || '', valor: reais(v.valor), pix: v.pix || '', link: v.link || '', email: v.email || '' }
}

function agendar(tipo, venda, prioridade) {
  const a = lerAutomacao(tipo)
  if (!a.ativo || !venda.telefone) return false
  const ja = db.prepare("SELECT 1 FROM fila WHERE venda_id = ? AND origem = ? AND status IN ('pendente','enviando','enviada')").get(venda.id, tipo)
  if (ja) return false
  enfileirar({ origem: tipo, vendaId: venda.id, telefone: venda.telefone, nome: venda.nome, passos: a.passos, vars: varsDa(venda), quando: Date.now() + a.atraso_min * 60000, prioridade })
  return true
}

export function processarEvento(gateway, d) {
  if (!d.evento) return 'ignorado: evento desconhecido'
  if (!d.venda_id) return 'ignorado: sem id da venda'
  const agora = Date.now()
  const tel = normalizarTelefone(d.telefone)
  const status = STATUS[d.evento]
  const antes = db.prepare('SELECT * FROM vendas WHERE gateway = ? AND venda_id = ?').get(gateway, d.venda_id)

  // Venda já aprovada não "volta" para pendente (os webhooks podem chegar fora de ordem)
  if (antes && antes.status === 'aprovada' && ['pendente', 'abandono'].includes(status)) return 'ignorado: já aprovada'

  if (antes) {
    db.prepare(`UPDATE vendas SET status = ?, nome = COALESCE(?, nome), telefone = COALESCE(?, telefone), email = COALESCE(?, email),
      produto = COALESCE(?, produto), valor = COALESCE(?, valor), pix = COALESCE(?, pix), link = COALESCE(?, link), metodo = COALESCE(?, metodo), atualizado_em = ? WHERE id = ?`)
      .run(status, d.nome || null, tel, d.email || null, d.produto || null, d.valor ?? null, d.pix || null, d.link || null, d.metodo || null, agora, antes.id)
  } else {
    db.prepare(`INSERT INTO vendas (gateway, venda_id, status, nome, telefone, email, produto, valor, pix, link, metodo, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(gateway, d.venda_id, status, d.nome || null, tel, d.email || null, d.produto || null, d.valor ?? null, d.pix || null, d.link || null, d.metodo || null, agora, agora)
  }
  const venda = db.prepare('SELECT * FROM vendas WHERE gateway = ? AND venda_id = ?').get(gateway, d.venda_id)

  if (status === 'pendente') {
    const ehPix = /PIX/.test(venda.metodo || '') || !!venda.pix
    if (!ehPix) return 'pendente (boleto/cartão): sem mensagem'
    return agendar('pix_pendente', venda, 1) ? 'Pix pendente: mensagem agendada' : 'Pix pendente: automação desligada ou sem telefone'
  }

  if (status === 'aprovada') {
    // Pix pago: cancela a cobrança que ainda não saiu e vê se foi "recuperado" (pagou depois da nossa mensagem)
    const pendentes = db.prepare(`SELECT * FROM vendas WHERE (id = ? OR (telefone = ? AND telefone IS NOT NULL AND status IN ('pendente','abandono') AND criado_em > ?))`)
      .all(venda.id, tel, agora - 48 * 3600000)
    let recuperada = 0, numeroId = venda.numero_id
    for (const p of pendentes) {
      cancelarDaVenda(p.id, ['pix_pendente', 'abandono'])
      if (p.cobrado_em && p.cobrado_em < agora) { recuperada = 1; numeroId = p.numero_id }
      if (p.id !== venda.id) db.prepare("UPDATE vendas SET status = 'substituida', atualizado_em = ? WHERE id = ?").run(agora, p.id)
    }
    db.prepare('UPDATE vendas SET pago_em = COALESCE(pago_em, ?), recuperada = ?, numero_id = COALESCE(?, numero_id) WHERE id = ?').run(agora, recuperada, numeroId, venda.id)
    const enviou = agendar('aprovada', venda, 2)
    return (recuperada ? 'Aprovada (Pix RECUPERADO)' : 'Aprovada') + (enviou ? ': acesso agendado' : '')
  }

  if (status === 'abandono') {
    if (tel && db.prepare("SELECT 1 FROM vendas WHERE telefone = ? AND status IN ('aprovada','pendente') AND criado_em > ?").get(tel, agora - 6 * 3600000)) {
      return 'Abandono ignorado: cliente já tem Pix/compra recente'
    }
    return agendar('abandono', venda, 4) ? 'Abandono: mensagem agendada' : 'Abandono: automação desligada ou sem telefone'
  }

  if (status === 'reembolsada') {
    cancelarDaVenda(venda.id, ['pix_pendente', 'abandono', 'aprovada'])
    return agendar('reembolso', venda, 3) ? 'Reembolso: mensagem agendada' : 'Reembolso registrado'
  }

  cancelarDaVenda(venda.id, ['pix_pendente', 'abandono'])
  return `Status ${status} registrado`
}

// ---------- quem pede SAIR / PARAR não recebe mais nada automático ----------
const PALAVRAS_SAIR = ['sair', 'parar', 'pare', 'stop', 'cancelar', 'descadastrar', 'remover', 'nao quero mais', 'para de mandar', 'nao mande mais']
const limpar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()

barramento.on('recebida', async ({ sock, conversa, mensagem }) => {
  if (mensagem.tipo !== 'texto' || !conversa.telefone) return
  const t = limpar(mensagem.texto)
  if (!PALAVRAS_SAIR.includes(t)) return
  const ja = db.prepare('SELECT 1 FROM bloqueados WHERE telefone = ?').get(conversa.telefone)
  db.prepare('INSERT OR IGNORE INTO bloqueados (telefone, motivo, criado_em) VALUES (?, ?, ?)').run(conversa.telefone, `Pediu: "${mensagem.texto.slice(0, 40)}"`, Date.now())
  db.prepare("UPDATE fila SET status = 'bloqueado', erro = 'Cliente pediu para sair' WHERE telefone = ? AND status = 'pendente'").run(conversa.telefone)
  if (!ja && lerAjustes().protecao.responder_sair) {
    try { await enviarTexto(sock, conversa, 'Pronto! Você não vai mais receber nossas mensagens automáticas. Se precisar de algo, é só chamar aqui.', 'automatico') } catch {}
  }
})
