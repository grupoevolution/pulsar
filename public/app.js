// Pulsar — painel (sem framework, leve)
import { icone, marca } from './icones.js'
import { desenharRespostas, desenharDisparos, atualizarDisparosAoVivo, desenharListas, desenharAutomacoes, desenharResultados, desenharAjustes, atualizarAutomacoesAoVivo, modalBotao } from './paginas.js'

const $ = (s, el = document) => el.querySelector(s)
const CORES = ['#8C7BEF', '#34D399', '#F5B766', '#EF7C99', '#5BC0EB', '#C9BBFF', '#FF9F68', '#7EE0C3', '#F472B6', '#A3E635']
const corNumero = (id) => CORES[(Number(id) - 1) % CORES.length]

const estado = {
  numeros: [],
  conversas: [],
  filtro: 'todos',
  busca: '',
  conversaId: null,
  mensagens: [],
  anexo: null,
  gravador: null,
  modalQr: null
}

// ---------- utilidades ----------
function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function linkar(t) {
  return esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
}
function telefoneBonito(t) {
  if (!t) return ''
  const d = String(t).replace(/\D/g, '')
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4), resto = d.slice(4)
    return `(${ddd}) ${resto.slice(0, resto.length - 4)}-${resto.slice(-4)}`
  }
  return '+' + d
}
function iniciais(nome, tel) {
  const base = (nome || '').trim()
  if (!base) return (tel || '?').slice(-2)
  const p = base.split(/\s+/).filter((x) => /\p{L}/u.test(x))
  return ((p[0]?.[0] || base[0]) + (p[1]?.[0] || '')).toUpperCase()
}
function hora(ts) {
  const d = new Date(ts), hoje = new Date()
  if (d.toDateString() === hoje.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1)
  if (d.toDateString() === ontem.toDateString()) return 'Ontem'
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}
function rotuloDia(ts) {
  const d = new Date(ts), hoje = new Date()
  if (d.toDateString() === hoje.toDateString()) return 'Hoje'
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1)
  if (d.toDateString() === ontem.toDateString()) return 'Ontem'
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
}

function aviso(texto, tipo = 'ok') {
  const el = document.createElement('div')
  el.className = `aviso ${tipo}`
  el.innerHTML = `${icone(tipo === 'erro' ? 'alerta' : 'check')}<span>${esc(texto)}</span>`
  $('#avisos').append(el)
  setTimeout(() => el.remove(), 4200)
}

async function api(metodo, url, corpo) {
  const opcoes = { method: metodo, headers: {} }
  if (corpo instanceof FormData) opcoes.body = corpo
  else if (corpo !== undefined) { opcoes.body = JSON.stringify(corpo); opcoes.headers['Content-Type'] = 'application/json' }
  const r = await fetch(url, opcoes)
  if (r.status === 401 && url !== '/api/login') { mostrarLogin(); throw new Error('Faça login novamente') }
  const dados = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(dados.erro || 'Algo deu errado')
  return dados
}

// ---------- modal ----------
function abrirModal(html, aoFechar) {
  $('#modalCaixa').innerHTML = html
  $('#modalCaixa').classList.remove('larga')
  $('#modal').classList.remove('escondido')
  $('#modal').onclick = (e) => { if (e.target.classList.contains('modal-fundo')) fecharModal() }
  estado.aoFecharModal = aoFechar
}
function fecharModal() {
  $('#modal').classList.add('escondido')
  estado.modalQr = null
  const f = estado.aoFecharModal; estado.aoFecharModal = null
  if (f) f()
}
function confirmar(titulo, texto, rotulo = 'Confirmar', perigo = true) {
  return new Promise((ok) => {
    abrirModal(`<h2>${esc(titulo)}</h2><p class="sub">${esc(texto)}</p>
      <div class="modal-botoes"><button class="btn" data-r="0">Cancelar</button><button class="btn ${perigo ? 'perigo' : 'primario'}" data-r="1">${esc(rotulo)}</button></div>`, () => ok(false))
    $('#modalCaixa').querySelectorAll('[data-r]').forEach((b) => b.onclick = () => { estado.aoFecharModal = null; fecharModal(); ok(b.dataset.r === '1') })
  })
}

// ---------- login ----------
function mostrarLogin() {
  $('#app').classList.add('escondido')
  $('#telaLogin').classList.remove('escondido')
  $('#marcaLogin').innerHTML = marca('login')
  fonte?.close(); fonte = null
}

$('#formLogin').addEventListener('submit', async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  const btn = e.target.querySelector('button')
  btn.disabled = true
  $('#loginErro').textContent = ''
  try {
    await api('POST', '/api/login', { usuario: f.get('usuario'), senha: f.get('senha'), manter: f.get('manter') === 'on' })
    iniciarApp()
  } catch (err) { $('#loginErro').textContent = err.message }
  btn.disabled = false
})

// ---------- menu ----------
const PAGINAS = [
  { id: 'conversas', nome: 'Conversas', icone: 'conversas' },
  { id: 'numeros', nome: 'Números', icone: 'celular' },
  { id: 'automacoes', nome: 'Automações', icone: 'raio' },
  { id: 'listas', nome: 'Listas', icone: 'lista' },
  { id: 'disparos', nome: 'Disparos', icone: 'disparo' },
  { id: 'respostas', nome: 'Respostas', icone: 'resposta' },
  { id: 'resultados', nome: 'Resultados', icone: 'grafico' },
  { id: 'ajustes', nome: 'Ajustes', icone: 'engrenagem' }
]
const EM_BREVE = [
]

function paginaAtual() {
  const h = location.hash.replace('#/', '').split('?')[0]
  return PAGINAS.some((p) => p.id === h) ? h : 'conversas'
}

function desenharMenu() {
  const atual = paginaAtual()
  const naoLidas = estado.conversas.reduce((s, c) => s + (c.nao_lidas ? 1 : 0), 0)
  const item = (p) => `<a href="#/${p.id}" class="menu-item ${p.id === atual ? 'ativo' : ''}">${icone(p.icone)}<span>${p.nome}</span>${p.id === 'conversas' && naoLidas ? `<span class="contador">${naoLidas}</span>` : ''}</a>`
  $('#menu').innerHTML = PAGINAS.map(item).join('')
    + (EM_BREVE.length ? '<div class="menu-titulo">Em breve</div>' : '')
    + EM_BREVE.map((p) => `<div class="menu-item breve">${icone(p.icone)}<span>${p.nome}</span></div>`).join('')
  const principais = ['conversas', 'numeros', 'disparos', 'automacoes']
  const outras = PAGINAS.filter((p) => !principais.includes(p.id))
  $('#menuCelular').innerHTML = PAGINAS.filter((p) => principais.includes(p.id)).map(item).join('')
    + `<button class="menu-item ${outras.some((p) => p.id === atual) ? 'ativo' : ''}" id="btnMais">${icone('fila')}<span>Mais</span></button>`
  $('#btnMais').onclick = () => {
    abrirModal(`<h2>Menu</h2><div class="lista-checks" style="max-height:none">${outras.map((p) => `<a href="#/${p.id}" class="menu-item ${p.id === atual ? 'ativo' : ''}" data-fechar>${icone(p.icone)}<span>${p.nome}</span></a>`).join('')}</div>`)
    $('#modalCaixa').querySelectorAll('[data-fechar]').forEach((a) => a.addEventListener('click', fecharModal))
  }
}

window.addEventListener('hashchange', () => { desenharMenu(); desenharPagina() })

$('#btnSair').innerHTML = `${icone('sair')}<span>Sair</span>`
$('#btnSair').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); mostrarLogin() }

// ---------- tempo real ----------
let fonte = null
function ligarTempoReal() {
  fonte?.close()
  fonte = new EventSource('/api/stream')
  fonte.addEventListener('numero', (e) => {
    const d = JSON.parse(e.data)
    const n = estado.numeros.find((x) => x.id === d.id)
    if (n) Object.assign(n, d)
    if (d.estado === 'conectado') carregarNumeros()
    if (estado.modalQr === d.id) desenharModalQr()
    if (paginaAtual() === 'numeros') desenharNumeros()
  })
  fonte.addEventListener('mensagem', (e) => {
    const { conversa_id, mensagem } = JSON.parse(e.data)
    if (conversa_id === estado.conversaId && !estado.mensagens.some((m) => m.id === mensagem.id)) {
      estado.mensagens.push(mensagem)
      desenharMensagens(true)
      if (!mensagem.de_mim && document.visibilityState === 'visible') api('POST', `/api/conversas/${conversa_id}/lida`).catch(() => {})
    }
    agendarConversas()
  })
  let timerAuto = null
  const vivo = () => { clearTimeout(timerAuto); timerAuto = setTimeout(atualizarAutomacoesAoVivo, 600) }
  fonte.addEventListener('fila', vivo)
  fonte.addEventListener('venda', vivo)
  let timerDisp = null
  fonte.addEventListener('disparo', () => { clearTimeout(timerDisp); timerDisp = setTimeout(atualizarDisparosAoVivo, 1500) })
  fonte.addEventListener('status', (e) => {
    const s = JSON.parse(e.data)
    const m = estado.mensagens.find((x) => x.id === s.id)
    if (m) { m.status = s.status; desenharMensagens() }
  })
}

let timerConversas = null
function agendarConversas() {
  clearTimeout(timerConversas)
  timerConversas = setTimeout(carregarConversas, 250)
}

// ---------- dados ----------
async function carregarNumeros() {
  estado.numeros = await api('GET', '/api/numeros')
  if (paginaAtual() === 'numeros') desenharNumeros()
  if (paginaAtual() === 'conversas') desenharFiltros()
}

async function carregarConversas() {
  const q = new URLSearchParams()
  if (estado.filtro !== 'todos') q.set('numero', estado.filtro)
  if (estado.busca) q.set('busca', estado.busca)
  estado.conversas = await api('GET', '/api/conversas?' + q)
  desenharMenu()
  if (paginaAtual() === 'conversas') desenharListaConversas()
}

// ---------- páginas ----------
function desenharPagina() {
  const p = paginaAtual()
  $('#pagina').classList.toggle('cheia', p === 'conversas')
  $('#app').classList.remove('em-chat')
  if (p === 'numeros') { desenharNumeros(); carregarNumeros() }
  else if (p === 'automacoes') desenharAutomacoes()
  else if (p === 'listas') desenharListas()
  else if (p === 'disparos') desenharDisparos()
  else if (p === 'respostas') desenharRespostas()
  else if (p === 'resultados') desenharResultados()
  else if (p === 'ajustes') desenharAjustes()
  else desenharConversas()
}

// ===================== NÚMEROS =====================
const NOME_ESTADO = { conectado: 'Conectado', qr: 'Aguardando QR', conectando: 'Conectando', reconectando: 'Reconectando', desligado: 'Desligado', desconectado: 'Desconectado', bloqueado: 'Bloqueado' }

function desenharNumeros() {
  const ns = estado.numeros
  const conectados = ns.filter((n) => n.estado === 'conectado').length
  const enviadas = ns.reduce((s, n) => s + n.enviadas_hoje, 0)
  const recebidas = ns.reduce((s, n) => s + n.recebidas_hoje, 0)
  $('#pagina').innerHTML = `
    <div class="topo subir">
      <div><h1>Números</h1><p>Conecte seus WhatsApps e acompanhe cada um.</p></div>
      <button class="btn primario" id="btnNovoNumero">${icone('mais')}Adicionar número</button>
    </div>
    <div class="resumo subir" style="--d:.05s">
      <div class="dado" style="--cor:rgba(52,211,153,.22)"><div class="dado-rotulo">${icone('celular')}Conectados</div><div class="dado-valor">${conectados}<small> / ${ns.length}</small></div></div>
      <div class="dado"><div class="dado-rotulo">${icone('enviar')}Enviadas hoje</div><div class="dado-valor">${enviadas}</div></div>
      <div class="dado" style="--cor:rgba(91,192,235,.2)"><div class="dado-rotulo">${icone('entrada')}Recebidas hoje</div><div class="dado-valor">${recebidas}</div></div>
    </div>
    ${ns.length ? `<div class="grade-numeros">${ns.map(cartaoNumero).join('')}</div>` : `
      <div class="vazio subir" style="--d:.1s">${icone('celular')}<h3>Nenhum número ainda</h3><p>Adicione seu primeiro WhatsApp. É só ler um QR Code com o celular.</p>
      <button class="btn primario" id="btnNovoNumero2">${icone('mais')}Adicionar número</button></div>`}`
  $('#btnNovoNumero').onclick = novoNumero
  $('#btnNovoNumero2')?.addEventListener('click', novoNumero)
  $('#pagina').querySelectorAll('[data-acao]').forEach((b) => b.onclick = () => acaoNumero(b.dataset.acao, Number(b.dataset.id)))
}

function cartaoNumero(n, i) {
  const ligado = !!n.ativo
  const precisaQr = ['desconectado'].includes(n.estado) || (n.estado === 'desligado' && n.erro)
  return `<div class="numero ${n.estado === 'conectado' ? 'conectado' : ''} subir" style="--d:${0.08 + i * 0.04}s;--cor:${corNumero(n.id)}">
    <div class="numero-topo">
      <div class="avatar-num">${icone('celular')}</div>
      <div><div class="numero-nome">${esc(n.nome)}</div><div class="numero-tel">${n.telefone ? telefoneBonito(n.telefone) : 'Ainda não conectado'}</div></div>
      <span class="pilula ${n.estado}"><i></i>${NOME_ESTADO[n.estado] || n.estado}</span>
    </div>
    <div class="numero-numeros">
      <div class="mini"><b>${n.enviadas_hoje}</b><span>enviadas hoje</span></div>
      <div class="mini"><b>${n.recebidas_hoje}</b><span>recebidas hoje</span></div>
      <div class="mini" title="Mensagens automáticas hoje / limite de hoje"><b>${n.auto_hoje}<small style="opacity:.6;font-weight:500"> / ${n.limite_hoje}</small></b><span>automáticas${n.aquecimento && n.limite_hoje < n.limite_diario ? ' (aquecendo)' : ''}</span></div>
    </div>
    ${n.pausado ? `<div class="numero-erro">${icone('pausa')}<span>${esc(n.motivo_pausa || 'Pausado')}. Volta sozinho às ${new Date(n.pausado_ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</span><button class="btn pequeno" data-acao="retomar" data-id="${n.id}">Retomar já</button></div>` : ''}
    ${n.erro ? `<div class="numero-erro">${icone('alerta')}<span>${esc(n.erro)}</span></div>` : ''}
    <div class="numero-acoes">
      <button class="chave-rotulo" data-acao="alternar" data-id="${n.id}" title="Ligar/desligar este número"><span class="chave ${ligado ? 'on' : ''}"></span>${ligado ? 'Ligado' : 'Desligado'}</button>
      <span class="espaco"></span>
      ${n.estado === 'qr' ? `<button class="btn pequeno primario" data-acao="verqr" data-id="${n.id}">${icone('qr')}Ver QR</button>` : ''}
      ${precisaQr ? `<button class="btn pequeno primario" data-acao="qr" data-id="${n.id}">${icone('qr')}Gerar QR</button>` : ''}
      ${['reconectando', 'desligado'].includes(n.estado) && !precisaQr ? `<button class="btn-icone" data-acao="reconectar" data-id="${n.id}" title="Reconectar">${icone('recarregar')}</button>` : ''}
      <button class="btn-icone" data-acao="renomear" data-id="${n.id}" title="Renomear">${icone('lapis')}</button>
      <button class="btn-icone" data-acao="limites" data-id="${n.id}" title="Limite diário e aquecimento">${icone('escudo')}</button>
      ${n.estado === 'conectado' ? `<button class="btn-icone" data-acao="sair" data-id="${n.id}" title="Desconectar do WhatsApp">${icone('desligar')}</button>` : ''}
      <button class="btn-icone" data-acao="excluir" data-id="${n.id}" title="Excluir">${icone('lixo')}</button>
    </div>
  </div>`
}

async function acaoNumero(acao, id) {
  const n = estado.numeros.find((x) => x.id === id)
  try {
    if (acao === 'alternar') {
      Object.assign(n, await api('PATCH', `/api/numeros/${id}`, { ativo: !n.ativo }))
      aviso(n.ativo ? `${n.nome} ligado` : `${n.nome} desligado. Ele sai da fila de envios.`)
    }
    if (acao === 'qr') { Object.assign(n, await api('POST', `/api/numeros/${id}/qr`)); abrirModalQr(id) }
    if (acao === 'verqr') abrirModalQr(id)
    if (acao === 'reconectar') { Object.assign(n, await api('POST', `/api/numeros/${id}/reconectar`)); if (n.estado === 'qr') abrirModalQr(id) }
    if (acao === 'renomear') return renomear(n)
    if (acao === 'limites') return limitesNumero(n)
    if (acao === 'retomar') { await api('POST', `/api/numeros/${id}/retomar`); aviso(`${n.nome} voltou para a fila`) }
    if (acao === 'sair') {
      if (!await confirmar('Desconectar número?', `"${n.nome}" sai dos aparelhos conectados do celular. Para voltar, será preciso ler um QR de novo. O número continua normal no celular.`, 'Desconectar')) return
      Object.assign(n, await api('POST', `/api/numeros/${id}/sair`))
    }
    if (acao === 'excluir') {
      if (!await confirmar('Excluir número?', `"${n.nome}" e todas as conversas dele serão apagados do Pulsar. O WhatsApp no celular não é afetado.`, 'Excluir')) return
      await api('DELETE', `/api/numeros/${id}`)
      aviso('Número excluído')
    }
  } catch (e) { aviso(e.message, 'erro') }
  carregarNumeros()
}

function renomear(n) {
  abrirModal(`<h2>Renomear número</h2><p class="sub">Um nome para você reconhecer (ex.: Vendas 1, Suporte).</p>
    <form id="fRen"><label class="campo"><span>Nome</span><input name="nome" maxlength="40" value="${esc(n.nome)}" required></label>
    <div class="modal-botoes"><button type="button" class="btn" id="cRen">Cancelar</button><button class="btn primario">Salvar</button></div></form>`)
  $('#cRen').onclick = fecharModal
  $('#fRen input').select()
  $('#fRen').onsubmit = async (e) => {
    e.preventDefault()
    try { await api('PATCH', `/api/numeros/${n.id}`, { nome: new FormData(e.target).get('nome') }); fecharModal(); carregarNumeros() } catch (err) { aviso(err.message, 'erro') }
  }
}

function limitesNumero(n) {
  abrirModal(`<h2>Proteção de ${esc(n.nome)}</h2><p class="sub">Quantas mensagens automáticas este número pode mandar por dia. Mensagens que você manda na Conversa não contam.</p>
    <form id="fLim"><label class="campo"><span>Limite por dia (automações + disparos)</span><input name="limite" type="number" min="1" max="2000" value="${n.limite_diario || 200}" required></label>
    <label class="manter"><input type="checkbox" name="aquecimento" ${n.aquecimento ? 'checked' : ''}><span class="caixa"></span>Aquecimento (começa com 20/dia e sobe 15 por dia)</label>
    <p class="sub" style="margin:10px 0 14px">Hoje o limite está em <b>${n.limite_hoje}</b>. Número novo ou que já levou bloqueio: deixe o aquecimento ligado.</p>
    <label class="manter"><input type="checkbox" name="disparos" ${n.disparos ? 'checked' : ''}><span class="caixa"></span>Usar este número em disparos</label>
    <label class="campo" style="margin-top:10px"><span>Contatos novos de disparo por dia</span><input name="limite_disparo" type="number" min="1" max="500" value="${n.limite_disparo || 40}"><small>Sugestão: 20–40 em chip novo, até 60–150 em chip aquecido há semanas. Deixe o seu número principal fora dos disparos.</small></label>
    <div class="form-grade" style="margin-top:10px">
      <label class="campo"><span>Intervalo próprio: mínimo (min)</span><input name="imin" type="number" min="0.1" max="360" step="0.1" value="${n.intervalo_min ? Math.round(n.intervalo_min / 6) / 10 : ''}" placeholder="padrão"></label>
      <label class="campo"><span>Intervalo próprio: máximo (min)</span><input name="imax" type="number" min="0.1" max="360" step="0.1" value="${n.intervalo_max ? Math.round(n.intervalo_max / 6) / 10 : ''}" placeholder="padrão"></label>
    </div><small style="color:var(--texto-3)">Tempo entre um contato e outro só deste número. Vazio = usa o de Ajustes.</small>
    <div class="modal-botoes"><button type="button" class="btn" id="cLim">Cancelar</button><button class="btn primario">Salvar</button></div></form>`)
  $('#cLim').onclick = fecharModal
  $('#fLim').onsubmit = async (e) => {
    e.preventDefault()
    const f = new FormData(e.target)
    try { await api('PATCH', `/api/numeros/${n.id}`, { limite_diario: Number(f.get('limite')), aquecimento: f.get('aquecimento') === 'on', disparos: f.get('disparos') === 'on', limite_disparo: Number(f.get('limite_disparo')), intervalo_min: f.get('imin') ? Math.round(Number(f.get('imin')) * 60) : null, intervalo_max: f.get('imin') ? Math.round(Number(f.get('imax') || f.get('imin')) * 60) : null }); fecharModal(); aviso('Salvo'); carregarNumeros() } catch (err) { aviso(err.message, 'erro') }
  }
}

function novoNumero() {
  abrirModal(`<h2>Adicionar número</h2><p class="sub">Dê um nome para identificar este WhatsApp. Em seguida aparece o QR Code.</p>
    <form id="fNovo"><label class="campo"><span>Nome do número</span><input name="nome" maxlength="40" placeholder="Ex.: Vendas 1" required autofocus></label>
    <div class="modal-botoes"><button type="button" class="btn" id="cNovo">Cancelar</button><button class="btn primario">Continuar</button></div></form>`)
  $('#cNovo').onclick = fecharModal
  setTimeout(() => $('#fNovo input')?.focus(), 50)
  $('#fNovo').onsubmit = async (e) => {
    e.preventDefault()
    const btn = e.target.querySelector('.primario'); btn.disabled = true
    try {
      const n = await api('POST', '/api/numeros', { nome: new FormData(e.target).get('nome') })
      estado.numeros.push(n)
      abrirModalQr(n.id)
      carregarNumeros()
    } catch (err) { aviso(err.message, 'erro'); btn.disabled = false }
  }
}

function abrirModalQr(id) {
  estado.modalQr = id
  abrirModal('<div id="qrConteudo"></div>')
  desenharModalQr()
}

function desenharModalQr() {
  const n = estado.numeros.find((x) => x.id === estado.modalQr)
  const alvo = $('#qrConteudo')
  if (!n || !alvo) return
  if (n.estado === 'conectado') {
    alvo.innerHTML = `<div class="qr-area"><div class="sucesso">${icone('check')}</div><h2>Conectado!</h2>
      <p class="sub">${esc(n.nome)} ${n.telefone ? '· ' + telefoneBonito(n.telefone) : ''} já está pronto para usar.</p>
      <button class="btn primario largo" id="qrOk">Pronto</button></div>`
    $('#qrOk').onclick = fecharModal
    return
  }
  const temQr = n.estado === 'qr' && n.qr
  const parou = n.estado === 'desligado' || n.estado === 'desconectado'
  alvo.innerHTML = `<h2>Conectar "${esc(n.nome)}"</h2><p class="sub">Use o celular do número que você quer conectar.</p>
    <div class="qr-area">
      <div class="qr-moldura ${temQr ? '' : 'carregando'}">${temQr ? `<img src="${n.qr}" alt="QR Code">` : parou ? icone('qr') : '<div class="girando"></div>'}</div>
      ${parou ? `<p class="sub">${esc(n.erro || 'O QR expirou.')}</p><button class="btn primario" id="qrDeNovo">${icone('recarregar')}Gerar novo QR</button>` : `
      <ol class="passos">
        <li><span>Abra o <b>WhatsApp</b> no celular</span></li>
        <li><span>Toque em <b>Mais opções ⋮</b> (Android) ou <b>Configurações</b> (iPhone)</span></li>
        <li><span>Toque em <b>Aparelhos conectados</b> e depois em <b>Conectar aparelho</b></span></li>
        <li><span>Aponte a câmera para este QR. Ele se renova sozinho.</span></li>
      </ol>`}
      <button class="btn largo" id="qrFechar">Fechar</button>
    </div>`
  $('#qrFechar').onclick = fecharModal
  $('#qrDeNovo')?.addEventListener('click', async () => {
    try { Object.assign(n, await api('POST', `/api/numeros/${n.id}/qr`)); desenharModalQr() } catch (e) { aviso(e.message, 'erro') }
  })
}

// ===================== CONVERSAS =====================
function desenharConversas() {
  $('#pagina').innerHTML = `
    <div class="inbox ${estado.conversaId ? 'com-chat' : ''}" id="inbox">
      <section class="inbox-lista">
        <div class="inbox-cabeca">
          <div class="linha"><h1>Conversas</h1><button class="btn-icone" id="btnNovaConversa" title="Nova conversa">${icone('nova')}</button></div>
          <div class="busca">${icone('busca')}<input id="campoBusca" placeholder="Buscar nome ou telefone" value="${esc(estado.busca)}"></div>
          <div class="filtros" id="filtros"></div>
        </div>
        <div class="lista-conversas" id="listaConversas"></div>
      </section>
      <section class="chat" id="chat"></section>
    </div>`
  let t
  $('#campoBusca').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { estado.busca = e.target.value.trim(); carregarConversas() }, 250) }
  $('#btnNovaConversa').onclick = novaConversa
  desenharFiltros()
  desenharListaConversas()
  desenharChat()
  carregarConversas()
  if (!estado.numeros.length) carregarNumeros()
  if (estado.conversaId) $('#app').classList.add('em-chat')
}

function desenharFiltros() {
  const el = $('#filtros'); if (!el) return
  const f = estado.filtro
  el.innerHTML = `<button class="filtro ${f === 'todos' ? 'ativo' : ''}" data-f="todos">Todos os números</button>`
    + estado.numeros.map((n) => `<button class="filtro ${String(f) === String(n.id) ? 'ativo' : ''}" data-f="${n.id}" style="--cor:${corNumero(n.id)}"><i></i>${esc(n.nome)}</button>`).join('')
  el.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { estado.filtro = b.dataset.f; desenharFiltros(); carregarConversas() })
}

function desenharListaConversas() {
  const el = $('#listaConversas'); if (!el) return
  if (!estado.conversas.length) {
    el.innerHTML = `<div class="chat-vazio">${icone('conversas')}<p>${estado.busca ? 'Nada encontrado.' : 'As conversas aparecem aqui assim que alguém mandar mensagem para um número conectado.'}</p></div>`
    return
  }
  const varios = estado.numeros.length > 1 && estado.filtro === 'todos'
  el.innerHTML = estado.conversas.map((c) => `
    <button class="item-conversa ${c.id === estado.conversaId ? 'ativo' : ''}" data-id="${c.id}" style="--cor:${corNumero(c.numero_id)}">
      <div class="foto">${esc(iniciais(c.nome, c.telefone))}</div>
      <div class="item-meio">
        <div class="item-linha"><span class="item-nome">${esc(c.nome || telefoneBonito(c.telefone) || 'Contato')}</span><span class="item-hora ${c.nao_lidas ? 'nova' : ''}">${c.ultima_em ? hora(c.ultima_em) : ''}</span></div>
        <div class="item-linha"><span class="item-msg">${esc(c.ultima_msg || '')}</span>${varios ? `<span class="etiqueta">${esc(c.numero_nome)}</span>` : ''}${c.nao_lidas ? `<span class="bolinha">${c.nao_lidas}</span>` : ''}</div>
      </div>
    </button>`).join('')
  el.querySelectorAll('.item-conversa').forEach((b) => b.onclick = () => abrirConversa(Number(b.dataset.id)))
}

async function abrirConversa(id) {
  estado.conversaId = id
  estado.mensagens = []
  estado.anexo = null
  $('#inbox')?.classList.add('com-chat')
  $('#app').classList.add('em-chat')
  desenharListaConversas()
  desenharChat()
  try {
    estado.mensagens = await api('GET', `/api/conversas/${id}/mensagens`)
    desenharMensagens(true)
    await api('POST', `/api/conversas/${id}/lida`)
    const c = estado.conversas.find((x) => x.id === id); if (c) c.nao_lidas = 0
    desenharListaConversas(); desenharMenu()
  } catch (e) { aviso(e.message, 'erro') }
}

function fecharConversa() {
  estado.conversaId = null
  pararGravacao(false)
  $('#inbox')?.classList.remove('com-chat')
  $('#app').classList.remove('em-chat')
  desenharListaConversas()
  desenharChat()
}

function desenharChat() {
  const el = $('#chat'); if (!el) return
  const c = estado.conversas.find((x) => x.id === estado.conversaId)
  if (!c) {
    el.innerHTML = `<div class="chat-vazio">${icone('conversas')}<h3>Escolha uma conversa</h3><p>Responda seus clientes de qualquer número, aqui mesmo.</p></div>`
    return
  }
  const sock = estado.numeros.find((n) => n.id === c.numero_id)
  el.innerHTML = `
    <header class="chat-cabeca" style="--cor:${corNumero(c.numero_id)}">
      <button class="btn-icone voltar" id="btnVoltar">${icone('voltar')}</button>
      <div class="foto">${esc(iniciais(c.nome, c.telefone))}</div>
      <div><div class="chat-nome">${esc(c.nome || telefoneBonito(c.telefone) || 'Contato')}</div>
      <div class="chat-sub">${c.telefone ? telefoneBonito(c.telefone) : ''}<span class="etiqueta">via ${esc(c.numero_nome)}</span>${sock && sock.estado !== 'conectado' ? `<span class="etiqueta" style="--cor:#EF7C99">número ${NOME_ESTADO[sock.estado]?.toLowerCase() || 'offline'}</span>` : ''}</div></div>
      <div class="chat-acoes">
        <button class="btn-icone" id="btnBotao" title="Mandar mensagem com botão">${icone('botao')}</button>
        ${c.telefone ? `<button class="btn-icone" id="btnBloquear" title="Não mandar mais mensagens automáticas">${icone('bloquear')}</button>` : ''}
      </div>
    </header>
    <div class="mensagens" id="mensagens"></div>
    <div class="compositor" id="compositor"></div>`
  $('#btnVoltar').onclick = fecharConversa
  $('#btnBotao').onclick = () => modalBotao(c.id)
  $('#btnBloquear')?.addEventListener('click', async () => {
    if (!await confirmar('Bloquear envios automáticos?', `${c.nome || telefoneBonito(c.telefone)} não vai mais receber mensagens automáticas (Pix, disparos). Você ainda pode conversar manualmente. Dá para desfazer em Ajustes.`, 'Bloquear')) return
    try { await api('POST', '/api/bloqueados', { telefone: c.telefone, motivo: 'Bloqueado na conversa' }); aviso('Bloqueado para envios automáticos') } catch (e) { aviso(e.message, 'erro') }
  })
  desenharCompositor()
  desenharMensagens(true)
}

function conteudoMensagem(m) {
  const url = m.midia ? `/midia/${m.midia}` : null
  let h = ''
  if (m.tipo === 'imagem') h += url ? `<img src="${url}" loading="lazy" data-abrir="${url}">` : `<div class="selo-unica">${icone('imagem')}Foto</div>`
  if (m.tipo === 'video') h += url ? `<video src="${url}" controls preload="metadata" playsinline></video>` : `<div class="selo-unica">${icone('imagem')}Vídeo</div>`
  if (m.tipo === 'audio') h += url ? `<audio src="${url}" controls preload="metadata"></audio>` : `<div class="selo-unica">${icone('microfone')}Áudio</div>`
  if (m.tipo === 'figurinha' && url) h += `<img class="figurinha" src="${url}" loading="lazy">`
  if (m.tipo === 'documento') return h + `<a class="doc" href="${url || '#'}" target="_blank" rel="noopener">${icone('arquivo')}<span>${esc(m.texto || 'Arquivo')}</span></a>`
  if (m.texto) h += `<div class="txt">${linkar(m.texto)}</div>`
  return h
}

function ticks(m) {
  if (!m.de_mim) return ''
  if (m.status === -1) return `<span class="erro">${icone('alerta')}</span>`
  if (m.status >= 4) return `<span class="lida">${icone('check2')}</span>`
  if (m.status >= 3) return icone('check2')
  if (m.status >= 1) return icone('check')
  return icone('relogio')
}

const ORIGEM = { celular: 'pelo celular', automatico: 'automático' }

function desenharMensagens(rolar) {
  const el = $('#mensagens'); if (!el) return
  const pertoDoFim = el.scrollHeight - el.scrollTop - el.clientHeight < 120
  let dia = ''
  el.innerHTML = estado.mensagens.map((m) => {
    const d = new Date(m.criado_em).toDateString()
    const sep = d !== dia ? `<div class="dia">${rotuloDia(m.criado_em)}</div>` : ''
    dia = d
    return `${sep}<div class="bolha ${m.de_mim ? 'minha' : 'dele'}">${conteudoMensagem(m)}
      <div class="bolha-rodape">${m.de_mim && ORIGEM[m.origem] ? `<span class="origem">${ORIGEM[m.origem]}</span>` : ''}${new Date(m.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${ticks(m)}</div></div>`
  }).join('')
  el.querySelectorAll('[data-abrir]').forEach((img) => img.onclick = () => window.open(img.dataset.abrir, '_blank'))
  el.querySelectorAll('img,video').forEach((x) => x.addEventListener('load', () => { if (rolar) el.scrollTop = el.scrollHeight }, { once: true }))
  if (rolar || pertoDoFim) el.scrollTop = el.scrollHeight
}

// ---------- compositor (escrever, anexar, gravar áudio) ----------
function desenharCompositor() {
  const el = $('#compositor'); if (!el) return
  const a = estado.anexo
  if (estado.gravador) {
    el.innerHTML = `<div class="compositor-linha">
      <button class="btn-icone" id="cancelarGravacao" title="Cancelar">${icone('lixo')}</button>
      <div class="gravacao"><i></i><span id="tempoGravacao">0:00</span><span style="font-weight:500;opacity:.8">Gravando áudio…</span></div>
      <button class="btn-enviar" id="enviarGravacao" title="Enviar áudio">${icone('enviar')}</button></div>`
    $('#cancelarGravacao').onclick = () => pararGravacao(false)
    $('#enviarGravacao').onclick = () => pararGravacao(true)
    return
  }
  el.innerHTML = `
    ${a ? `<div class="anexo">
      ${a.tipo === 'imagem' ? `<img src="${a.url}">` : a.tipo === 'video' ? `<video src="${a.url}" muted></video>` : `<div class="btn-icone">${icone(a.tipo === 'audio' ? 'microfone' : 'arquivo')}</div>`}
      <div class="anexo-meio"><span class="anexo-nome">${esc(a.arquivo.name)}</span>
        ${['imagem', 'video'].includes(a.tipo) ? `<input type="text" id="legenda" placeholder="Legenda (opcional)">
        <label class="manter" style="margin:0"><input type="checkbox" id="unica"><span class="caixa"></span>Visualização única</label>` : ''}
      </div>
      <button class="btn-icone" id="tirarAnexo" title="Remover">${icone('fechar')}</button></div>` : ''}
    <div class="compositor-linha">
      <button class="btn-icone" id="btnAnexar" title="Enviar foto, vídeo ou arquivo">${icone('clipe')}</button>
      <input type="file" id="arquivo" accept="image/*,video/*,audio/*,application/pdf" hidden>
      <textarea id="texto" rows="1" placeholder="${a ? 'Enviar anexo' : 'Escreva uma mensagem'}" ${a ? 'disabled' : ''}></textarea>
      <button class="btn-enviar" id="btnEnviar" title="Enviar">${icone(a ? 'enviar' : 'microfone')}</button>
    </div>`
  const ta = $('#texto'), btn = $('#btnEnviar')
  const ajustar = () => {
    ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'
    if (!estado.anexo) btn.innerHTML = icone(ta.value.trim() ? 'enviar' : 'microfone')
  }
  ta.oninput = ajustar
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(max-width:900px)').matches) { e.preventDefault(); enviar() } }
  btn.onclick = () => (estado.anexo || ta.value.trim() ? enviar() : comecarGravacao())
  $('#btnAnexar').onclick = () => $('#arquivo').click()
  $('#arquivo').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return
    const tipo = f.type.startsWith('image/') ? 'imagem' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'documento'
    estado.anexo = { arquivo: f, tipo, url: URL.createObjectURL(f) }
    desenharCompositor()
  }
  $('#tirarAnexo')?.addEventListener('click', () => { URL.revokeObjectURL(estado.anexo.url); estado.anexo = null; desenharCompositor() })
}

async function enviar() {
  const id = estado.conversaId
  const btn = $('#btnEnviar'); if (btn) btn.disabled = true
  try {
    if (estado.anexo) {
      const fd = new FormData()
      fd.append('arquivo', estado.anexo.arquivo)
      fd.append('legenda', $('#legenda')?.value || '')
      fd.append('unica', $('#unica')?.checked ? '1' : '0')
      const a = estado.anexo
      estado.anexo = null; desenharCompositor()
      await api('POST', `/api/conversas/${id}/midia`, fd)
      URL.revokeObjectURL(a.url)
    } else {
      const ta = $('#texto'); const texto = ta.value.trim(); if (!texto) return
      ta.value = ''; ta.style.height = 'auto'; ta.focus()
      btn.innerHTML = icone('microfone')
      await api('POST', `/api/conversas/${id}/texto`, { texto })
    }
  } catch (e) { aviso(e.message, 'erro') }
  finally { const b = $('#btnEnviar'); if (b) b.disabled = false }
}

async function comecarGravacao() {
  if (!navigator.mediaDevices?.getUserMedia) return aviso('Este navegador não grava áudio', 'erro')
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const tipo = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) || ''
    const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined)
    const pedacos = []
    rec.ondataavailable = (e) => e.data.size && pedacos.push(e.data)
    const inicio = Date.now()
    estado.gravador = { rec, stream, pedacos, enviar: false, timer: setInterval(() => {
      const s = Math.floor((Date.now() - inicio) / 1000); const t = $('#tempoGravacao')
      if (t) t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    }, 300) }
    rec.onstop = async () => {
      const g = estado.gravador; estado.gravador = null
      clearInterval(g.timer); stream.getTracks().forEach((t) => t.stop())
      desenharCompositor()
      if (!g.enviar || !pedacos.length) return
      const mime = rec.mimeType || 'audio/webm'
      const fd = new FormData()
      fd.append('arquivo', new File(pedacos, 'audio.' + (mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'), { type: mime.split(';')[0] }))
      try { await api('POST', `/api/conversas/${estado.conversaId}/midia`, fd) } catch (e) { aviso(e.message, 'erro') }
    }
    rec.start(250)
    desenharCompositor()
  } catch { aviso('Permita o uso do microfone para gravar áudio', 'erro') }
}

function pararGravacao(enviarAudio) {
  const g = estado.gravador; if (!g) return
  g.enviar = enviarAudio
  g.rec.stop()
}

function novaConversa() {
  const conectados = estado.numeros.filter((n) => n.estado === 'conectado')
  if (!conectados.length) return aviso('Conecte um número primeiro (tela Números)', 'erro')
  abrirModal(`<h2>Nova conversa</h2><p class="sub">Comece a falar com um cliente por um dos seus números.</p>
    <form id="fConv">
      <label class="campo"><span>Falar pelo número</span><select name="numero_id">${conectados.map((n) => `<option value="${n.id}">${esc(n.nome)} · ${telefoneBonito(n.telefone)}</option>`).join('')}</select></label>
      <label class="campo"><span>Telefone do cliente (com DDD)</span><input name="telefone" inputmode="tel" placeholder="(11) 99999-8888" required></label>
      <div class="modal-botoes"><button type="button" class="btn" id="cConv">Cancelar</button><button class="btn primario">Abrir conversa</button></div>
    </form>`)
  $('#cConv').onclick = fecharModal
  $('#fConv').onsubmit = async (e) => {
    e.preventDefault()
    const f = new FormData(e.target)
    try {
      const c = await api('POST', '/api/conversas/nova', { numero_id: Number(f.get('numero_id')), telefone: f.get('telefone') })
      fecharModal()
      if (!estado.conversas.some((x) => x.id === c.id)) estado.conversas.unshift(c)
      abrirConversa(c.id)
    } catch (err) { aviso(err.message, 'erro') }
  }
}

export { $, esc, api, aviso, abrirModal, fecharModal, confirmar, telefoneBonito, hora, corNumero }

// ---------- início ----------
async function iniciarApp() {
  $('#telaLogin').classList.add('escondido')
  $('#app').classList.remove('escondido')
  $('#marcaLateral').innerHTML = marca('lateral')
  ligarTempoReal()
  desenharMenu()
  desenharPagina()
  await carregarNumeros().catch(() => {})
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').classList.contains('escondido')) fecharModal() })

api('GET', '/api/eu').then((r) => (r.logado ? iniciarApp() : mostrarLogin())).catch(mostrarLogin)
