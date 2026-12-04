// Avisa o painel aberto em tempo real (QR novo, mensagem chegou, número caiu...)
const clientes = new Set()

export function conectarPainel(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  res.write('retry: 3000\n\n')
  clientes.add(res)
  const pulso = setInterval(() => res.write(': ok\n\n'), 25000)
  req.on('close', () => { clearInterval(pulso); clientes.delete(res) })
}

export function avisar(tipo, dados) {
  const linha = `event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`
  for (const res of clientes) res.write(linha)
}

// Barramento interno: um módulo avisa, outro reage (ex.: mensagem recebida -> checar "SAIR")
import { EventEmitter } from 'events'
export const barramento = new EventEmitter()
barramento.setMaxListeners(50)
