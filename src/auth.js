// Login único (você e seu sócio usam o mesmo). Cookie assinado, sem guardar senha em lugar nenhum.
import crypto from 'crypto'
import { USUARIO, SENHA, SEGREDO } from './config.js'

const COOKIE = 'pulsar_sessao'
const tentativas = new Map() // ip -> { n, ate }

function assinar(texto) {
  return crypto.createHmac('sha256', SEGREDO).update(texto).digest('base64url')
}

function iguais(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest()
  const hb = crypto.createHash('sha256').update(String(b)).digest()
  return crypto.timingSafeEqual(ha, hb)
}

function lerCookie(req) {
  const bruto = req.headers.cookie || ''
  for (const parte of bruto.split(';')) {
    const [k, ...v] = parte.trim().split('=')
    if (k === COOKIE) return decodeURIComponent(v.join('='))
  }
  return null
}

export function logado(req) {
  const valor = lerCookie(req)
  if (!valor) return false
  const [dados, assinatura] = valor.split('.')
  if (!dados || !assinatura || !iguais(assinar(dados), assinatura)) return false
  try {
    const { exp } = JSON.parse(Buffer.from(dados, 'base64url').toString())
    return exp > Date.now()
  } catch { return false }
}

export function exigirLogin(req, res, next) {
  if (logado(req)) return next()
  res.status(401).json({ erro: 'Faça login novamente' })
}

export function rotaLogin(req, res) {
  const ip = req.ip
  const t = tentativas.get(ip)
  if (t && t.n >= 5 && t.ate > Date.now()) {
    const min = Math.ceil((t.ate - Date.now()) / 60000)
    return res.status(429).json({ erro: `Muitas tentativas. Tente de novo em ${min} min.` })
  }
  const { usuario, senha, manter } = req.body || {}
  if (!iguais(usuario || '', USUARIO) || !iguais(senha || '', SENHA)) {
    const n = (t && t.ate > Date.now() ? t.n : 0) + 1
    tentativas.set(ip, { n, ate: Date.now() + 10 * 60000 })
    return res.status(401).json({ erro: 'Usuário ou senha incorretos' })
  }
  tentativas.delete(ip)
  const dias = manter ? 30 : 1
  const dados = Buffer.from(JSON.stringify({ exp: Date.now() + dias * 86400000 })).toString('base64url')
  const partes = [`${COOKIE}=${dados}.${assinar(dados)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax']
  if (manter) partes.push(`Max-Age=${dias * 86400}`)
  if (req.secure) partes.push('Secure')
  res.setHeader('Set-Cookie', partes.join('; '))
  res.json({ ok: true })
}

export function rotaLogout(req, res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
  res.json({ ok: true })
}
