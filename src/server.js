// Pulsar — servidor principal
import express from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import { PORT, PASTA_MIDIA } from './config.js'
import './db.js'
import { exigirLogin, rotaLogin, rotaLogout, logado } from './auth.js'
import { conectarPainel } from './eventos.js'
import { rotasNumeros } from './rotas/numeros.js'
import { rotasConversas } from './rotas/conversas.js'
import { iniciarTodos } from './wa/gerenciador.js'
import { rotasRespostas } from './rotas/respostas.js'
import { iniciarGoogle } from './google.js'
import './respostas.js'
import { rotasDisparos } from './rotas/disparos.js'
import { iniciarDisparos } from './disparos.js'
import { rotasListas } from './rotas/listas.js'
import { rotasAutomacoes, rotasWebhook } from './rotas/automacoes.js'
import { iniciarFila } from './fila.js'
import './automacoes.js'

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const app = express()
app.set('trust proxy', 1) // EasyPanel fica na frente (HTTPS)
app.disable('x-powered-by')

app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "frame-ancestors 'none'"
  ].join('; '))
  next()
})

app.use(express.json({ limit: '2mb' }))
app.use(express.urlencoded({ extended: true, limit: '2mb' }))

app.get('/saude', (req, res) => res.json({ ok: true }))
app.use('/webhook', rotasWebhook) // Kirvano / PerfectPay (endereço com segredo)
app.post('/api/login', rotaLogin)
app.post('/api/logout', rotaLogout)
app.get('/api/eu', (req, res) => res.json({ logado: logado(req) }))

app.use('/api', exigirLogin)
app.get('/api/stream', conectarPainel)
app.use('/api/numeros', rotasNumeros)
app.use('/api/conversas', rotasConversas)
app.use('/api', rotasListas)
app.use('/api', rotasDisparos)
app.use('/api', rotasRespostas)
app.use('/api', rotasAutomacoes)

// Fotos, áudios e vídeos das conversas (só para quem está logado)
app.use('/midia', exigirLogin, express.static(PASTA_MIDIA, { dotfiles: 'deny', maxAge: '7d', immutable: true }))

app.use(express.static(path.join(raiz, 'public'), { index: 'index.html' }))
app.get('*', (req, res) => res.sendFile(path.join(raiz, 'public', 'index.html')))

app.use((err, req, res, next) => {
  console.error('[pulsar]', err)
  res.status(err.status || 500).json({ erro: err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo grande demais (máx. 64 MB)' : 'Erro interno' })
})

app.listen(PORT, () => {
  console.log(`[pulsar] rodando na porta ${PORT}`)
  iniciarTodos().catch(console.error)
  iniciarFila()
  iniciarDisparos()
  iniciarGoogle()
})
