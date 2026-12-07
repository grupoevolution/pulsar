// Disparos para listas, feitos para não queimar os chips.
//
// Exemplo (aviso de domínio novo):
//   Etapa 1 (todo mundo): "Oi Ana, mudamos o endereço do seu acesso. Quer o novo link?" [Sim, quero] [Não]
//   Etapa 2 (só quem respondeu): "Aqui está:" [Acessar agora]
// Quem responde "Não" / SAIR para ali. Quem não responde não recebe mais nada.
//
// A lista não vai inteira para a fila: o alimentador põe poucos de cada vez,
// e a fila respeita os chips liberados, o limite de cada um, o intervalo e o horário.
import { db } from './db.js'
import { barramento, avisar } from './eventos.js'
import { enfileirar, disparosHoje, limiteDisparoHoje } from './fila.js'
import { chaveTelefone, primeiroNome, aleatorio, lerAjustes, atrasoResposta } from './util.js'
import * as wa from './wa/gerenciador.js'

export const limpar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
export const NEGATIVAS = /^(nao|n|no|nope|negativo|agora nao|nao quero|nao obrigad|nao precisa|sair|parar|pare|stop|cancelar|remover|descadastrar)\b/

export const ETAPAS_PADRAO = [
  { passos: [{ tipo: 'respostas', texto: '{Oi|Olá} {nome}, tudo bem? Aqui é da equipe do *{produto}*.\n\nMudamos o endereço da área de membros e alguns clientes ficaram sem conseguir entrar. Quer que eu te mande o seu novo link de acesso?', opcoes: ['Sim, quero', 'Não'] }] },
  { passos: [{ tipo: 'link', texto: '{Prontinho|Aqui está}! É só tocar no botão abaixo e entrar com o mesmo e-mail da compra.', botao: 'Acessar agora', url: '' }] }
]

// Nome e produto mais recentes do contato (das planilhas ou dos webhooks)
const dadosContato = db.prepare(`SELECT nome, produto, email FROM (
    SELECT nome, produto, email, criado_em FROM historico WHERE chave = ?
    UNION ALL SELECT nome, produto, email, criado_em FROM vendas WHERE telefone = ? OR telefone = ?
  ) ORDER BY (nome IS NULL), criado_em DESC LIMIT 1`)
export function varsDe(tel) {
  const curto = tel.length === 13 ? tel.slice(0, 4) + tel.slice(5) : tel
  const d = dadosContato.get(tel, tel, curto) || {}
  return { nome: primeiroNome(d.nome) || '', nome_completo: d.nome || '', produto: d.produto || '', email: d.email || '' }
}

export function numerosDeDisparo() {
  const p = lerAjustes().protecao
  return db.prepare('SELECT * FROM numeros WHERE disparos = 1 ORDER BY id').all().map((n) => ({
    id: n.id, nome: n.nome, conectado: !!wa.socketPronto(n.id), pausado: !!(n.pausado_ate && n.pausado_ate > Date.now()),
    hoje: disparosHoje(n.id), limite: limiteDisparoHoje(n, p), intervalo: n.intervalo_min ? [n.intervalo_min, n.intervalo_max || n.intervalo_min] : null
  }))
}

// ---------- alimentador: põe poucos contatos por vez na fila ----------
function alimentar() {
  // fila cancelada/bloqueada no painel -> atualiza o contato do disparo
  db.prepare(`UPDATE disparo_contatos SET status = CASE (SELECT status FROM fila WHERE id = disparo_contatos.fila_id) WHEN 'bloqueado' THEN 'bloqueado' ELSE 'erro' END
    WHERE status = 'na_fila' AND fila_id IN (SELECT id FROM fila WHERE status IN ('cancelada','bloqueado'))`).run()

  const rodando = db.prepare("SELECT * FROM disparos WHERE status = 'rodando' ORDER BY id").all()
  if (!rodando.length) return
  const chips = numerosDeDisparo().filter((n) => n.conectado && !n.pausado && n.hoje < n.limite)
  for (const d of rodando) {
    const naFila = db.prepare("SELECT COUNT(*) c FROM fila WHERE origem = 'disparo' AND status IN ('pendente','enviando') AND disparo_contato_id IN (SELECT id FROM disparo_contatos WHERE disparo_id = ?)").get(d.id).c
    const vagas = Math.max(0, chips.length * 2 - naFila)
    if (vagas) {
      const etapa0 = JSON.parse(d.etapas)[0]?.passos || []
      const proximos = db.prepare("SELECT * FROM disparo_contatos WHERE disparo_id = ? AND status = 'aguardando' ORDER BY ordem LIMIT ?").all(d.id, vagas)
      for (const c of proximos) {
        if (db.prepare('SELECT 1 FROM bloqueados WHERE telefone = ? OR telefone = ?').get(c.telefone, c.telefone.length === 13 ? c.telefone.slice(0, 4) + c.telefone.slice(5) : c.telefone)) {
          db.prepare("UPDATE disparo_contatos SET status = 'bloqueado' WHERE id = ?").run(c.id); continue
        }
        const v = varsDe(c.telefone)
        const filaId = enfileirar({ origem: 'disparo', telefone: c.telefone, nome: v.nome_completo, passos: etapa0, vars: v, prioridade: 8, disparoContatoId: c.id })
        db.prepare("UPDATE disparo_contatos SET status = 'na_fila', fila_id = ? WHERE id = ?").run(filaId, c.id)
      }
    }
    // acabou: ninguém aguardando nem na fila
    const resta = db.prepare("SELECT COUNT(*) c FROM disparo_contatos WHERE disparo_id = ? AND status IN ('aguardando','na_fila') AND etapa = 0").get(d.id).c
    if (!resta) {
      db.prepare("UPDATE disparos SET status = 'concluido', concluido_em = ? WHERE id = ?").run(Date.now(), d.id)
      avisar('disparo', { id: d.id })
    }
  }
}

// ---------- resultado de cada envio ----------
barramento.on('fila_fim', ({ item, status, numeroId }) => {
  if (!item.disparo_contato_id) return
  const c = db.prepare('SELECT dc.*, d.etapas FROM disparo_contatos dc JOIN disparos d ON d.id = dc.disparo_id WHERE dc.id = ?').get(item.disparo_contato_id)
  if (!c) return
  if (status === 'enviada') {
    const ultima = c.etapa >= JSON.parse(c.etapas).length - 1
    db.prepare('UPDATE disparo_contatos SET status = ?, numero_id = ?, enviado_em = COALESCE(enviado_em, ?) WHERE id = ?')
      .run(ultima && c.etapa > 0 ? 'concluido' : 'enviado', numeroId, Date.now(), c.id)
  } else {
    db.prepare('UPDATE disparo_contatos SET status = ? WHERE id = ?').run(status === 'erro' ? 'erro' : status, c.id)
  }
  avisar('disparo', { id: c.disparo_id })
})

// ---------- o cliente respondeu: manda a próxima etapa pelo mesmo número ----------
barramento.on('recebida', ({ conversa, mensagem }) => {
  if (!conversa.telefone) return
  const tel = chaveTelefone(conversa.telefone)
  const c = db.prepare(`SELECT dc.*, d.etapas, d.status AS d_status FROM disparo_contatos dc JOIN disparos d ON d.id = dc.disparo_id
    WHERE dc.telefone = ? AND dc.status = 'enviado' ORDER BY dc.enviado_em DESC LIMIT 1`).get(tel)
  if (!c) return
  mensagem.tratadaPorDisparo = true
  const texto = mensagem.texto || ''
  const agora = Date.now()
  db.prepare('UPDATE disparo_contatos SET respondeu_em = COALESCE(respondeu_em, ?), resposta = COALESCE(resposta, ?) WHERE id = ?').run(agora, texto.slice(0, 200) || mensagem.tipo, c.id)
  if (NEGATIVAS.test(limpar(texto))) {
    mensagem.negativa = true
    db.prepare("UPDATE disparo_contatos SET status = 'nao' WHERE id = ?").run(c.id)
    return avisar('disparo', { id: c.disparo_id })
  }
  const etapas = JSON.parse(c.etapas)
  const prox = etapas[c.etapa + 1]
  if (!prox || !prox.passos?.length) {
    db.prepare("UPDATE disparo_contatos SET status = 'respondeu' WHERE id = ?").run(c.id)
    return avisar('disparo', { id: c.disparo_id })
  }
  const v = varsDe(tel)
  const filaId = enfileirar({
    origem: 'disparo_resposta', telefone: conversa.telefone, nome: v.nome_completo || conversa.nome, passos: prox.passos, vars: v,
    prioridade: 1, quando: agora + atrasoResposta(), numeroFixo: conversa.numero_id, disparoContatoId: c.id
  })
  db.prepare("UPDATE disparo_contatos SET status = 'na_fila', etapa = etapa + 1, fila_id = ? WHERE id = ?").run(filaId, c.id)
  avisar('disparo', { id: c.disparo_id })
})

export function iniciarDisparos() {
  setInterval(() => { try { alimentar() } catch (e) { console.error('[disparos]', e) } }, 10000)
}
