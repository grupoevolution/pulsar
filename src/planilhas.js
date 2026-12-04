// Lê os relatórios de vendas exportados da Kirvano (CSV) e da PerfectPay (Excel),
// ou qualquer planilha com colunas de nome e telefone.
// Sem bibliotecas extras: o .xlsx é um zip com XML dentro, lido aqui mesmo.
import zlib from 'zlib'
import { normalizarTelefone, chaveTelefone } from './util.js'

// ---------- texto: descobre a codificação (o CSV da Kirvano vem em Windows-1252) ----------
function decodificar(buf) {
  let txt
  try { txt = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { txt = new TextDecoder('windows-1252').decode(buf) }
  return txt.replace(/^﻿/, '')
}

function lerCsv(txt) {
  const primeira = txt.slice(0, txt.indexOf('\n') > 0 ? txt.indexOf('\n') : txt.length)
  const conta = (c) => primeira.split(c).length
  const sep = [';', ',', '\t'].sort((a, b) => conta(b) - conta(a))[0]
  const linhas = []
  let linha = [], campo = '', aspas = false
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i]
    if (aspas) {
      if (c === '"') { if (txt[i + 1] === '"') { campo += '"'; i++ } else aspas = false }
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === sep) { linha.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && txt[i + 1] === '\n') i++
      linha.push(campo); campo = ''
      if (linha.some((x) => x.trim())) linhas.push(linha)
      linha = []
    } else campo += c
  }
  linha.push(campo)
  if (linha.some((x) => x.trim())) linhas.push(linha)
  return linhas
}

// ---------- xlsx ----------
function abrirZip(buf) {
  let fim = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break }
  if (fim < 0) throw new Error('Arquivo Excel inválido')
  const total = buf.readUInt16LE(fim + 10)
  let p = buf.readUInt32LE(fim + 16)
  const arquivos = {}
  for (let k = 0; k < total; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break
    const metodo = buf.readUInt16LE(p + 10), tam = buf.readUInt32LE(p + 20)
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const nome = buf.toString('utf8', p + 46, p + 46 + nl)
    arquivos[nome] = () => {
      const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      const dados = buf.subarray(ini, ini + tam)
      return (metodo === 8 ? zlib.inflateRawSync(dados) : dados).toString('utf8')
    }
    p += 46 + nl + el + cl
  }
  return arquivos
}

const desXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&')
const textosT = (s) => [...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => desXml(m[1])).join('')
const colunaIndice = (ref) => [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

function lerXlsx(buf) {
  const z = abrirZip(buf)
  const compartilhados = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml']().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textosT(m[1])) : []
  const folha = z['xl/worksheets/sheet1.xml'] ? 'xl/worksheets/sheet1.xml' : Object.keys(z).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
  if (!folha) throw new Error('Planilha vazia')
  const linhas = []
  for (const r of z[folha]().matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = []
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], corpo = c[2] || ''
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1]
      const tipo = /\bt="(\w+)"/.exec(attrs)?.[1]
      let v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1]
      if (tipo === 's') v = compartilhados[Number(v)]
      else if (tipo === 'inlineStr') v = textosT(corpo)
      else if (v != null) v = desXml(v)
      linha[ref ? colunaIndice(ref) : linha.length] = v ?? ''
    }
    if (linha.some((x) => String(x ?? '').trim())) linhas.push(Array.from(linha, (x) => x ?? ''))
  }
  return linhas
}

// ---------- entender as colunas ----------
const limpar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const COLUNAS = {
  codigo: ['codigo', 'codigotransacao', 'codigodavenda', 'transacao', 'idvenda', 'iddavenda', 'pedido', 'id'],
  produto: ['produto', 'nomedoproduto', 'product'],
  status: ['status', 'statusdavenda', 'situacao'],
  metodo: ['metododepagamento', 'formapagamento', 'formadepagamento', 'pagamento'],
  criado: ['iniciadaem', 'datavenda', 'datadavenda', 'datadecriacao', 'data', 'criadoem', 'datadecompra'],
  pago: ['finalizadaem', 'dataaprovacao', 'datadeaprovacao', 'pagoem'],
  valor: ['valorpago', 'valortotalvenda', 'total', 'valorvenda', 'valor'],
  nome: ['clientenome', 'nomecliente', 'nome', 'cliente', 'name', 'nomecompleto', 'nomedocliente'],
  email: ['clienteemail', 'emailcliente', 'email'],
  telefone: ['clientetelefone', 'telefonecliente', 'telefone', 'celular', 'whatsapp', 'fone', 'phone', 'telefonedocliente']
}

export function mapearStatus(s) {
  const t = limpar(s)
  if (!t) return null
  if (/estorn|reembol|devolv|chargeback|contest/.test(t)) return 'reembolsada'
  if (/aprov|pago|paga|complet|conclu/.test(t)) return 'aprovada'
  if (/abandon/.test(t)) return 'abandono'
  if (/pend|aguard|gerad|process|analise/.test(t)) return 'pendente'
  return 'cancelada' // cancelada, expirada, recusada...
}

function lerValor(v) {
  if (v === '' || v == null) return null
  if (typeof v === 'number') return v
  let s = String(v).replace(/[^\d,.-]/g, '')
  if (!s) return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function lerData(v) {
  if (v === '' || v == null) return null
  const s = String(v).trim()
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s)
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime()
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s)
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime()
  if (/^\d+(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) { // data do Excel (número de dias)
    const d = new Date(Math.round((+s - 25569) * 86400000))
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime()
  }
  return null
}

export function lerPlanilha(buf, nomeArquivo = '') {
  const ehXlsx = buf[0] === 0x50 && buf[1] === 0x4b // "PK" = zip
  if (/\.xls$/i.test(nomeArquivo) && !ehXlsx) throw new Error('Formato .xls antigo. No Excel, salve como .xlsx ou .csv e envie de novo.')
  const tabela = ehXlsx ? lerXlsx(buf) : lerCsv(decodificar(buf))
  if (tabela.length < 2) throw new Error('A planilha está vazia')
  // cabeçalho = primeira linha que tem uma coluna de telefone
  let iCab = tabela.findIndex((l, i) => i < 10 && l.some((c) => COLUNAS.telefone.includes(limpar(c))))
  if (iCab < 0) throw new Error('Não achei a coluna de telefone. A primeira linha precisa ter os nomes das colunas (ex.: Nome; Telefone).')
  const cab = tabela[iCab].map(limpar)
  const col = {}
  for (const [campo, nomes] of Object.entries(COLUNAS)) {
    for (const n of nomes) { const i = cab.indexOf(n); if (i >= 0) { col[campo] = i; break } }
  }
  const gateway = cab.includes('clientetelefone') && cab.includes('iniciadaem') ? 'kirvano'
    : cab.includes('telefonecliente') && cab.includes('codigotransacao') ? 'perfectpay' : 'planilha'
  const pega = (l, c) => (col[c] == null ? '' : String(l[col[c]] ?? '').trim())
  const linhas = []
  let semTelefone = 0
  for (const l of tabela.slice(iCab + 1)) {
    const telefone = normalizarTelefone(pega(l, 'telefone'))
    if (!telefone) { semTelefone++; continue }
    const chave = chaveTelefone(telefone)
    const status = mapearStatus(pega(l, 'status'))
    linhas.push({
      codigo: pega(l, 'codigo') || `tel:${chave}`,
      telefone, chave,
      nome: pega(l, 'nome') || null,
      email: pega(l, 'email').toLowerCase() || null,
      produto: pega(l, 'produto') || null,
      valor: lerValor(col.valor == null ? '' : l[col.valor]),
      status,
      metodo: pega(l, 'metodo') || null,
      criado_em: lerData(pega(l, 'criado')) || lerData(pega(l, 'pago')),
      pago_em: status === 'aprovada' ? lerData(pega(l, 'pago')) || lerData(pega(l, 'criado')) : null
    })
  }
  return { gateway, linhas, semTelefone, colunas: Object.keys(col) }
}
