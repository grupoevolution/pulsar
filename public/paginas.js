// Telas Automações, Resultados e Ajustes
import { icone } from './icones.js'
import { $, esc, api, aviso, abrirModal, fecharModal, confirmar, telefoneBonito, hora, corNumero } from './app.js'

const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—')
const dataHora = (ts) => { const d = new Date(ts); return d.toDateString() === new Date().toDateString() ? horaMin(ts) : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${horaMin(ts)}` }
const horaMin = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

// ===================== AUTOMAÇÕES =====================
const INFO = {
  pix_pendente: { nome: 'Pix gerado e não pago', icone: 'pix', cor: '#34D399', desc: 'O cliente gerou o Pix e não pagou. Depois do tempo escolhido, recebe o código com o botão "Copiar". Se pagar antes, não recebe nada.' },
  aprovada: { nome: 'Compra aprovada', icone: 'aprovado', cor: '#8C7BEF', desc: 'Pagou: recebe na hora a confirmação e o botão para acessar.' },
  abandono: { nome: 'Carrinho abandonado', icone: 'carrinho', cor: '#F5B766', desc: 'Começou a compra e saiu (só quando o gateway manda o telefone). Se voltar e comprar, a mensagem é cancelada.' },
  reembolso: { nome: 'Reembolso', icone: 'estorno', cor: '#EF7C99', desc: 'Mensagem quando a compra é reembolsada.' }
}
const STATUS_VENDA = { pendente: ['ambar', 'Pix pendente'], aprovada: ['verde', 'Aprovada'], abandono: ['ambar', 'Abandonou'], reembolsada: ['rosa', 'Reembolsada'], cancelada: ['cinza', 'Cancelada'], recusada: ['rosa', 'Recusada'], substituida: ['cinza', 'Gerou outro'] }
const STATUS_FILA = { pendente: ['ambar', 'Agendada'], enviando: ['violeta', 'Enviando'], enviada: ['verde', 'Enviada'], cancelada: ['cinza', 'Cancelada'], erro: ['rosa', 'Erro'], bloqueado: ['rosa', 'Pediu para sair'], sem_whatsapp: ['cinza', 'Sem WhatsApp'] }
const ORIGEM = { pix_pendente: 'Pix pendente', aprovada: 'Aprovada', abandono: 'Abandono', reembolso: 'Reembolso', teste: 'Teste' }
const tag = (mapa, k) => { const [c, t] = mapa[k] || ['cinza', k || '—']; return `<span class="tag ${c}">${esc(t)}</span>` }

let dadosAuto = null
let abaAuto = 'vendas'

export async function desenharAutomacoes() {
  const pg = $('#pagina')
  if (!dadosAuto) pg.innerHTML = `<div class="topo subir"><div><h1>Automações</h1><p>Carregando…</p></div></div>`
  try { dadosAuto = await api('GET', '/api/automacoes') } catch (e) { return aviso(e.message, 'erro') }
  const { automacoes, webhooks } = dadosAuto
  pg.innerHTML = `
    <div class="topo subir"><div><h1>Automações</h1><p>Mensagens que saem sozinhas a partir dos avisos da Kirvano e da PerfectPay.</p></div>
      <button class="btn" id="btnSimular">${icone('play')}Simular uma venda</button></div>

    <div class="grade-auto">${automacoes.map((a, i) => {
      const inf = INFO[a.tipo]
      return `<div class="auto ${a.ativo ? 'ligada' : ''} subir" style="--d:${0.04 + i * 0.04}s;--cor:${inf.cor}">
        <div class="auto-topo"><div class="avatar-num">${icone(inf.icone)}</div>
          <div><div class="auto-titulo">${inf.nome}</div><div class="auto-desc" style="margin-top:2px">${a.atraso_min ? `Espera ${a.atraso_min} min` : 'Envia na hora'}</div></div>
          <span class="pilula ${a.ativo ? 'conectado' : 'desligado'}"><i></i>${a.ativo ? 'Ligada' : 'Desligada'}</span></div>
        <div class="auto-desc">${inf.desc}</div>
        <div class="auto-numeros"><span><b>${a.hoje.enviada || 0}</b>enviadas hoje</span><span><b>${a.hoje.pendente || 0}</b>agendadas</span><span><b>${a.hoje.cancelada || 0}</b>canceladas</span></div>
        <div class="auto-acoes">
          <button class="chave-rotulo" data-ligar="${a.tipo}"><span class="chave ${a.ativo ? 'on' : ''}"></span>${a.ativo ? 'Ligada' : 'Desligada'}</button>
          <span class="espaco"></span>
          <button class="btn pequeno primario" data-editar="${a.tipo}">${icone('lapis')}Editar</button>
        </div></div>`
    }).join('')}</div>

    <div class="secao subir" style="--d:.2s">
      <div class="secao-titulo">${icone('link')}<h2>Conectar a Kirvano e a PerfectPay</h2></div>
      <p class="secao-sub">Copie o endereço e cole no cadastro de webhook de cada plataforma. Marque os eventos: <b>venda aprovada</b>, <b>Pix gerado / aguardando pagamento</b>, <b>carrinho abandonado</b> e <b>reembolso</b>. Não precisa passar pela sua área de membros.</p>
      <div class="url-linha"><b>Kirvano</b><code>${esc(webhooks.kirvano)}</code><button class="btn pequeno" data-copiar="${esc(webhooks.kirvano)}">${icone('copiar')}Copiar</button></div>
      <div class="url-linha"><b>PerfectPay</b><code>${esc(webhooks.perfectpay)}</code><button class="btn pequeno" data-copiar="${esc(webhooks.perfectpay)}">${icone('copiar')}Copiar</button></div>
    </div>

    <div class="secao subir" style="--d:.25s">
      <div class="abas" id="abasAuto">
        <button class="aba" data-aba="vendas">Últimas vendas</button>
        <button class="aba" data-aba="fila">Fila de envios</button>
        <button class="aba" data-aba="avisos">Avisos dos gateways</button>
      </div>
      <div id="conteudoAba"></div>
    </div>`

  pg.querySelectorAll('[data-copiar]').forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Endereço copiado') } catch { aviso('Não deu para copiar. Selecione e copie manualmente.', 'erro') }
  })
  pg.querySelectorAll('[data-ligar]').forEach((b) => b.onclick = async () => {
    const a = automacoes.find((x) => x.tipo === b.dataset.ligar)
    if (!a.ativo && a.tipo === 'aprovada' && a.passos.some((p) => p.tipo === 'link' && !p.url)) {
      aviso('Antes de ligar, coloque o link de acesso no botão (Editar mensagens)', 'erro'); return editarAutomacao(a)
    }
    try { await api('PUT', `/api/automacoes/${a.tipo}`, { ...a, ativo: !a.ativo }); aviso(`${INFO[a.tipo].nome}: ${a.ativo ? 'desligada' : 'ligada'}`); desenharAutomacoes() } catch (e) { aviso(e.message, 'erro') }
  })
  pg.querySelectorAll('[data-editar]').forEach((b) => b.onclick = () => editarAutomacao(automacoes.find((x) => x.tipo === b.dataset.editar)))
  $('#btnSimular').onclick = simularVenda
  pg.querySelectorAll('[data-aba]').forEach((b) => b.onclick = () => { abaAuto = b.dataset.aba; desenharAba() })
  desenharAba()
}

export function atualizarAutomacoesAoVivo() {
  if (location.hash.includes('automacoes') && $('#conteudoAba')) desenharAba()
}

async function desenharAba() {
  document.querySelectorAll('#abasAuto .aba').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === abaAuto))
  const el = $('#conteudoAba'); if (!el) return
  try {
    if (abaAuto === 'vendas') {
      const vendas = await api('GET', '/api/vendas')
      el.innerHTML = vendas.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Quando</th><th>Cliente</th><th>Produto</th><th class="num">Valor</th><th>Status</th><th>Mensagem</th></tr></thead><tbody>
        ${vendas.map((v) => `<tr><td>${dataHora(v.atualizado_em)}</td>
          <td><div>${esc(v.nome || '—')}</div><div style="font-size:11.5px;color:var(--texto-3)">${telefoneBonito(v.telefone) || 'sem telefone'} · ${esc(v.gateway)}</div></td>
          <td>${esc(v.produto || '—')}</td><td class="num">${v.valor != null ? reais(v.valor) : '—'}</td>
          <td>${tag(STATUS_VENDA, v.status)} ${v.recuperada ? '<span class="tag verde">Recuperado</span>' : ''}</td>
          <td>${v.envio_status ? tag(STATUS_FILA, v.envio_status) + (v.envio_status === 'pendente' ? ` <span style="font-size:11.5px;color:var(--texto-3)">às ${horaMin(v.envio_quando)}</span>` : '') : '<span style="color:var(--texto-3)">—</span>'}${v.numero_nome ? `<div style="font-size:11.5px;color:var(--texto-3);margin-top:3px">via ${esc(v.numero_nome)}</div>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : `<p class="vazio-mini">Nenhuma venda recebida ainda. Assim que a Kirvano ou a PerfectPay mandar um aviso, ele aparece aqui.</p>`
    } else if (abaAuto === 'fila') {
      const f = await api('GET', '/api/fila')
      const linha = (x, futuro) => `<tr><td>${futuro ? `${dataHora(x.agendado_para)}` : x.enviado_em ? `${dataHora(x.enviado_em)}` : `${dataHora(x.criado_em)}`}</td>
        <td>${esc(ORIGEM[x.origem] || x.origem)}</td><td>${esc(x.nome || '')} <span style="color:var(--texto-3)">${telefoneBonito(x.telefone)}</span></td>
        <td>${tag(STATUS_FILA, x.status)}${x.erro ? `<div style="font-size:11.5px;color:var(--texto-3);margin-top:3px">${esc(x.erro)}</div>` : ''}</td><td>${esc(x.numero_nome || '—')}</td>
        <td>${futuro && x.status === 'pendente' ? `<button class="btn-icone" data-cancelar="${x.id}" title="Cancelar">${icone('fechar')}</button>` : ''}</td></tr>`
      el.innerHTML = `<p class="secao-sub">Hoje: <b>${f.resumo.enviada || 0}</b> enviadas · <b>${f.resumo.pendente || 0}</b> na fila · <b>${f.resumo.cancelada || 0}</b> canceladas · <b>${f.resumo.erro || 0}</b> com erro. Os envios saem um de cada vez por número, com intervalo variado, só no horário permitido (tela Ajustes).</p>
        <h3 style="font-size:14px;margin:6px 0 4px">Próximos envios</h3>
        ${f.proximos.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Quando</th><th>Tipo</th><th>Cliente</th><th>Status</th><th>Número</th><th></th></tr></thead><tbody>${f.proximos.map((x) => linha(x, true)).join('')}</tbody></table></div>` : '<p class="vazio-mini">Nada na fila agora.</p>'}
        <h3 style="font-size:14px;margin:16px 0 4px">Últimos</h3>
        ${f.recentes.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Quando</th><th>Tipo</th><th>Cliente</th><th>Status</th><th>Número</th><th></th></tr></thead><tbody>${f.recentes.map((x) => linha(x, false)).join('')}</tbody></table></div>` : '<p class="vazio-mini">Nenhum envio ainda.</p>'}`
      el.querySelectorAll('[data-cancelar]').forEach((b) => b.onclick = async () => { await api('POST', `/api/fila/${b.dataset.cancelar}/cancelar`); desenharAba() })
    } else {
      const lista = await api('GET', '/api/webhooks')
      el.innerHTML = lista.length ? `<p class="secao-sub">Tudo que a Kirvano e a PerfectPay mandaram, e o que o Pulsar fez com cada aviso. Toque para ver os dados completos.</p>
        <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Quando</th><th>Plataforma</th><th>Evento</th><th>O que o Pulsar fez</th></tr></thead><tbody>
        ${lista.map((w) => `<tr data-webhook="${w.id}" style="cursor:pointer"><td>${dataHora(w.recebido_em)}</td><td>${esc(w.gateway)}</td><td>${esc(w.evento || '—')}</td><td>${esc(w.resultado || '')}</td></tr>`).join('')}
        </tbody></table></div>` : `<p class="vazio-mini">Nenhum aviso recebido ainda. Depois de colar o endereço na Kirvano/PerfectPay, gere um Pix de teste e ele aparece aqui.</p>`
      el.querySelectorAll('[data-webhook]').forEach((tr) => tr.onclick = async () => {
        const w = await api('GET', `/api/webhooks/${tr.dataset.webhook}`)
        abrirModal(`<h2>Aviso da ${esc(w.gateway)}</h2><p class="sub">${esc(w.resultado || '')}</p><div class="json">${esc(JSON.stringify(w.corpo, null, 2))}</div>
          <div class="modal-botoes"><button class="btn" id="fJson">Fechar</button></div>`)
        $('#fJson').onclick = fecharModal
      })
    }
  } catch (e) { el.innerHTML = `<p class="vazio-mini">${esc(e.message)}</p>` }
}

// ---------- editor de mensagens ----------
const TIPOS_PASSO = {
  texto: { nome: 'Texto', icone: 'texto' },
  pix: { nome: 'Botão copiar Pix', icone: 'pix' },
  link: { nome: 'Botão de link', icone: 'link' },
  respostas: { nome: 'Botões de resposta', icone: 'resposta' },
  imagem: { nome: 'Foto', icone: 'imagem' },
  video: { nome: 'Vídeo', icone: 'video' },
  audio: { nome: 'Áudio', icone: 'microfone' },
  espera: { nome: 'Pausa', icone: 'pausa' }
}
const VARIAVEIS = ['{nome}', '{produto}', '{valor}', '{pix}', '{link}', '{email}']
let campoAtivo = null

export function editorPassos(passos, alvo, aoMudar, variaveis = VARIAVEIS) {
  const desenhar = () => {
    alvo.innerHTML = `
      <div class="variaveis"><span>Toque para inserir:</span>${variaveis.map((v) => `<button class="chip" data-var="${v}">${v}</button>`).join('')}
        <span>· Variações: <code class="chip" style="cursor:default">{Oi|Olá|Opa}</code> sorteia uma</span></div>
      <div id="listaPassos">${passos.map((p, i) => passoHtml(p, i, passos.length, passos[i + 1]?.tipo)).join('')}</div>
      <div class="add-passos">${Object.entries(TIPOS_PASSO).map(([k, t]) => `<button class="btn" data-add="${k}">${icone('mais')}${t.nome}</button>`).join('')}</div>`
    alvo.querySelectorAll('[data-var]').forEach((b) => b.onclick = (e) => {
      e.preventDefault()
      const c = campoAtivo && alvo.contains(campoAtivo) ? campoAtivo : alvo.querySelector('textarea')
      if (!c) return
      const ini = c.selectionStart ?? c.value.length
      c.value = c.value.slice(0, ini) + b.dataset.var + c.value.slice(c.selectionEnd ?? ini)
      c.dispatchEvent(new Event('input')); c.focus()
      c.selectionStart = c.selectionEnd = ini + b.dataset.var.length
    })
    alvo.querySelectorAll('[data-add]').forEach((b) => b.onclick = (e) => {
      e.preventDefault()
      const t = b.dataset.add
      passos.push(t === 'respostas' ? { tipo: t, texto: '', opcoes: ['Sim', 'Não'] } : t === 'espera' ? { tipo: t, segundos: 10 } : t === 'pix' ? { tipo: t, texto: '', botao: 'Copiar código Pix' } : t === 'link' ? { tipo: t, texto: '', botao: 'Acessar', url: '' } : { tipo: t, texto: '' })
      desenhar(); aoMudar?.()
    })
    alvo.querySelectorAll('[data-i]').forEach((el) => {
      const i = Number(el.dataset.i), campo = el.dataset.campo
      el.addEventListener('focus', () => { campoAtivo = el })
      el.addEventListener('input', () => {
        if (campo === 'opcoes') passos[i].opcoes = el.value.split('\n').slice(0, 3)
        else if (campo === 'unica') passos[i].unica = el.checked
        else passos[i][campo] = el.type === 'number' ? Number(el.value) : el.value
        aoMudar?.()
      })
      if (el.type === 'checkbox') el.addEventListener('change', () => { passos[i].unica = el.checked })
    })
    alvo.querySelectorAll('[data-mover]').forEach((b) => b.onclick = (e) => {
      e.preventDefault()
      const [i, d] = b.dataset.mover.split(':').map(Number)
      const j = i + d; if (j < 0 || j >= passos.length) return
      ;[passos[i], passos[j]] = [passos[j], passos[i]]; desenhar()
    })
    alvo.querySelectorAll('[data-tirar]').forEach((b) => b.onclick = (e) => { e.preventDefault(); passos.splice(Number(b.dataset.tirar), 1); desenhar() })
    alvo.querySelectorAll('[data-arquivo]').forEach((inp) => inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return
      const fd = new FormData(); fd.append('arquivo', f)
      try { const r = await api('POST', '/api/arquivos', fd); passos[Number(inp.dataset.arquivo)].arquivo = r.arquivo; desenhar() } catch (e) { aviso(e.message, 'erro') }
    })
  }
  desenhar()
}

function passoHtml(p, i, total, proxTipo) {
  const t = TIPOS_PASSO[p.tipo] || { nome: p.tipo, icone: 'texto' }
  const area = (ph) => `<textarea data-i="${i}" data-campo="texto" placeholder="${ph}">${esc(p.texto || '')}</textarea>`
  let corpo = ''
  if (p.tipo === 'texto') corpo = area('Escreva a mensagem…')
  if (p.tipo === 'pix') corpo = area('Texto acima do botão (ex.: É só copiar o código e pagar no app do banco)') + `<div class="linha2"><input type="text" data-i="${i}" data-campo="botao" maxlength="25" value="${esc(p.botao || 'Copiar código Pix')}" placeholder="Texto do botão"></div><div class="dica">O botão copia o código Pix da venda ({pix}). Se o gateway não mandar o código, vai um botão com o link de pagamento.</div>`
  if (p.tipo === 'link') corpo = area('Texto acima do botão') + `<div class="linha2"><input type="text" data-i="${i}" data-campo="botao" maxlength="25" value="${esc(p.botao || '')}" placeholder="Texto do botão (ex.: Acessar agora)"><input type="text" data-i="${i}" data-campo="url" value="${esc(p.url || '')}" placeholder="https://… ou {link}"></div>`
  if (p.tipo === 'respostas') corpo = area('Pergunta (ex.: Quer que eu te mande o Pix de novo?)') + `<textarea data-i="${i}" data-campo="opcoes" style="min-height:64px;margin-top:8px" placeholder="Uma opção por linha (até 3)">${esc((p.opcoes || []).join('\n'))}</textarea><div class="dica">Cada linha vira um botão. Quando o cliente toca, conta como resposta.</div>`
  if (['imagem', 'video', 'audio'].includes(p.tipo)) {
    const url = p.arquivo ? `/midia/${p.arquivo}` : null
    corpo = `<div class="passo-midia">${url ? (p.tipo === 'imagem' ? `<img src="${url}">` : p.tipo === 'video' ? `<video src="${url}" muted></video>` : `<audio src="${url}" controls style="height:36px"></audio>`) : ''}
      <label class="btn pequeno">${icone('clipe')}${url ? 'Trocar arquivo' : 'Escolher arquivo'}<input type="file" hidden data-arquivo="${i}" accept="${p.tipo === 'imagem' ? 'image/*' : p.tipo === 'video' ? 'video/*' : 'audio/*'}"></label></div>
      ${p.tipo !== 'audio' ? `<input type="text" data-i="${i}" data-campo="texto" value="${esc(p.texto || '')}" placeholder="Legenda (opcional)">
      ${['pix', 'link', 'respostas'].includes(proxTipo) ? `<div class="dica">Vai junto com os botões abaixo, numa mensagem só: ${p.tipo === 'video' ? 'vídeo' : 'foto'} em cima, texto e botões embaixo. O texto que aparece é o dos botões. Visualização única não vale aqui.</div>` : ''}
      <label class="manter" style="margin-top:8px"><input type="checkbox" data-i="${i}" data-campo="unica" ${p.unica ? 'checked' : ''}><span class="caixa"></span>Visualização única</label>` : '<div class="dica">O áudio chega como se você tivesse gravado na hora.</div>'}`
  }
  if (p.tipo === 'espera') corpo = `<div style="display:flex;align-items:center;gap:10px"><input type="number" min="1" max="600" style="max-width:110px" data-i="${i}" data-campo="segundos" value="${p.segundos || 10}"><span style="color:var(--texto-2);font-size:13px">segundos antes da próxima mensagem</span></div>`
  return `<div class="passo"><div class="passo-cabeca">${icone(t.icone)}<span>${i + 1}. ${t.nome}</span><span class="espaco"></span>
    <button class="btn-icone" data-mover="${i}:-1" title="Subir" ${i === 0 ? 'disabled' : ''}>${icone('cima')}</button>
    <button class="btn-icone" data-mover="${i}:1" title="Descer" ${i === total - 1 ? 'disabled' : ''}>${icone('baixo')}</button>
    <button class="btn-icone" data-tirar="${i}" title="Remover">${icone('lixo')}</button></div>${corpo}</div>`
}

function editarAutomacao(a) {
  const passos = JSON.parse(JSON.stringify(a.passos))
  const inf = INFO[a.tipo]
  abrirModal(`<h2>${inf.nome}</h2><p class="sub">${inf.desc}</p>
    <div class="editor-topo">
      <label class="campo"><span>Esperar antes de mandar</span><select id="edAtraso">
        ${[0, 1, 3, 5, 7, 10, 15, 20, 30, 45, 60, 120, 180, 360, 720, 1440].map((m) => `<option value="${m}" ${m === a.atraso_min ? 'selected' : ''}>${m === 0 ? 'Mandar na hora' : m < 60 ? `${m} minutos` : `${m / 60} hora${m > 60 ? 's' : ''}`}</option>`).join('')}
      </select></label>
      <label class="manter" style="margin-bottom:12px"><input type="checkbox" id="edAtivo" ${a.ativo ? 'checked' : ''}><span class="caixa"></span>Automação ligada</label>
    </div>
    <div id="edPassos"></div>
    <div class="teste-linha"><input id="edTel" inputmode="tel" placeholder="Seu WhatsApp para testar (DDD + número)" value="${esc(localStorage.getItem('pulsar_tel_teste') || '')}">
      <button class="btn" id="edTestar">${icone('play')}Testar no meu WhatsApp</button></div>
    <div class="modal-botoes"><button class="btn" id="edCancelar">Cancelar</button><button class="btn primario" id="edSalvar">Salvar</button></div>`)
  $('#modalCaixa').classList.add('larga')
  editorPassos(passos, $('#edPassos'))
  $('#edCancelar').onclick = fecharModal
  $('#edTestar').onclick = async () => {
    const tel = $('#edTel').value
    localStorage.setItem('pulsar_tel_teste', tel)
    try { await api('POST', `/api/automacoes/${a.tipo}/teste`, { telefone: tel, passos }); aviso('Teste na fila. Chega em alguns segundos (precisa ter um número conectado).') } catch (e) { aviso(e.message, 'erro') }
  }
  $('#edSalvar').onclick = async () => {
    if ($('#edAtivo').checked && passos.some((p) => p.tipo === 'link' && !String(p.url || '').trim())) return aviso('Coloque o endereço do botão de link', 'erro')
    try {
      await api('PUT', `/api/automacoes/${a.tipo}`, { ativo: $('#edAtivo').checked, atraso_min: Number($('#edAtraso').value), passos })
      fecharModal(); aviso('Automação salva'); desenharAutomacoes()
    } catch (e) { aviso(e.message, 'erro') }
  }
}

function simularVenda() {
  abrirModal(`<h2>Simular uma venda</h2><p class="sub">Faz de conta que a Kirvano avisou uma venda, para você ver o fluxo de verdade (com o tempo de espera e o rodízio). Nenhum pagamento acontece. O Pix de teste não é válido.</p>
    <label class="campo"><span>Seu WhatsApp (DDD + número)</span><input id="simTel" inputmode="tel" value="${esc(localStorage.getItem('pulsar_tel_teste') || '')}"></label>
    <label class="campo"><span>Evento</span><select id="simEv"><option value="pendente">Pix gerado (não pago)</option><option value="aprovada">Compra aprovada</option><option value="abandono">Carrinho abandonado</option><option value="reembolsada">Reembolso</option></select></label>
    <p class="sub" style="margin:0">Dica: simule "Pix gerado" e, antes do tempo de espera, simule "Compra aprovada" com o mesmo telefone: a cobrança é cancelada sozinha.</p>
    <div class="modal-botoes"><button class="btn" id="simC">Fechar</button><button class="btn primario" id="simOk">Simular</button></div>`)
  $('#simC').onclick = fecharModal
  let ultimaVenda = null
  $('#simOk').onclick = async () => {
    const tel = $('#simTel').value; localStorage.setItem('pulsar_tel_teste', tel)
    const evento = $('#simEv').value
    try {
      const r = await api('POST', '/api/automacoes/simular', { telefone: tel, evento, venda_id: evento === 'aprovada' && ultimaVenda ? ultimaVenda.replace('TESTE-', '') : undefined })
      if (evento === 'pendente') ultimaVenda = r.venda_id
      aviso(r.resultado); abaAuto = 'vendas'; desenharAba()
    } catch (e) { aviso(e.message, 'erro') }
  }
}

// ===================== RESULTADOS =====================
let diasRes = 7
export async function desenharResultados() {
  const pg = $('#pagina')
  let r
  try { r = await api('GET', `/api/resultados?dias=${diasRes}`) } catch (e) { return aviso(e.message, 'erro') }
  const t = r.total
  const max = Math.max(1, ...r.por_dia.map((d) => d.enviadas))
  const rotDia = (k) => { const [, m, d] = k.split('-'); return `${d}/${m}` }
  pg.innerHTML = `
    <div class="topo subir"><div><h1>Resultados</h1><p>O que as mensagens automáticas trouxeram de volta.</p></div>
      <div class="abas" style="margin:0">${[[1, 'Hoje'], [7, '7 dias'], [30, '30 dias']].map(([d, n]) => `<button class="aba ${d === diasRes ? 'ativa' : ''}" data-dias="${d}">${n}</button>`).join('')}</div></div>
    <div class="resumo cinco subir" style="--d:.05s">
      <div class="dado destaque" style="--cor:rgba(52,211,153,.3)"><div class="dado-rotulo">${icone('dinheiro')}Valor recuperado</div><div class="dado-valor">${reais(t.valor_recuperado)}</div><div class="dado-sub">${t.recuperados} Pix pagos depois da mensagem</div></div>
      <div class="dado"><div class="dado-rotulo">${icone('pix')}Recuperação</div><div class="dado-valor">${pct(t.recuperados, t.cobrados)}</div><div class="dado-sub">${t.recuperados} de ${t.cobrados} cobrados</div></div>
      <div class="dado"><div class="dado-rotulo">${icone('enviar')}Mensagens</div><div class="dado-valor">${t.enviadas}</div><div class="dado-sub">automáticas enviadas</div></div>
      <div class="dado" style="--cor:rgba(91,192,235,.2)"><div class="dado-rotulo">${icone('resposta')}Responderam</div><div class="dado-valor">${t.respostas}</div><div class="dado-sub">${pct(t.respostas, t.enviadas)} das mensagens</div></div>
      <div class="dado" style="--cor:rgba(245,183,102,.18)"><div class="dado-rotulo">${icone('aprovado')}Vendas aprovadas</div><div class="dado-valor">${t.aprovadas}</div><div class="dado-sub">${reais(t.valor_aprovado)} · ${t.pix_gerados} Pix gerados</div></div>
    </div>
    ${diasRes > 1 ? `<div class="secao subir" style="--d:.1s"><div class="secao-titulo">${icone('grafico')}<h2>Por dia</h2></div>
      <div class="barras">${r.por_dia.map((d) => `<div class="barra" title="${rotDia(d.dia)}: ${d.enviadas} enviadas, ${d.recuperados} recuperados (${reais(d.valor_recuperado)})">
        <div class="barra-col"><i class="r" style="height:${(d.recuperados / max) * 100}%"></i><i class="e" style="height:${((d.enviadas - d.recuperados) / max) * 100}%"></i></div>
        <span>${diasRes > 14 ? rotDia(d.dia).slice(0, 2) : rotDia(d.dia)}</span></div>`).join('')}</div>
      <div class="legenda"><span><i style="background:var(--violeta)"></i>Mensagens enviadas</span><span><i style="background:var(--verde)"></i>Pix recuperados</span></div></div>` : ''}
    <div class="secao subir" style="--d:.15s"><div class="secao-titulo">${icone('celular')}<h2>Por número</h2></div>
      ${r.por_numero.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Número</th><th class="num">Enviadas</th><th class="num">Responderam</th><th class="num">Pix cobrados</th><th class="num">Recuperados</th><th class="num">Valor</th></tr></thead><tbody>
      ${r.por_numero.map((n) => `<tr><td><span class="etiqueta" style="--cor:${corNumero(n.numero_id)}">${esc(n.nome)}</span></td><td class="num">${n.enviadas}</td><td class="num">${n.respostas}</td><td class="num">${n.cobrados}</td><td class="num">${n.recuperados}</td><td class="num">${reais(n.valor_recuperado)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="vazio-mini">Ainda não há envios automáticos neste período.</p>'}</div>
    <div class="secao subir" style="--d:.2s"><div class="secao-titulo">${icone('fila')}<h2>Dia a dia</h2></div>
      <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Dia</th><th class="num">Pix gerados</th><th class="num">Cobrados</th><th class="num">Recuperados</th><th class="num">Valor recuperado</th><th class="num">Mensagens</th><th class="num">Responderam</th></tr></thead><tbody>
      ${[...r.por_dia].reverse().map((d) => `<tr><td>${rotDia(d.dia)}</td><td class="num">${d.pix_gerados}</td><td class="num">${d.cobrados}</td><td class="num">${d.recuperados}</td><td class="num">${reais(d.valor_recuperado)}</td><td class="num">${d.enviadas}</td><td class="num">${d.respostas}</td></tr>`).join('')}
      </tbody></table></div></div>`
  pg.querySelectorAll('[data-dias]').forEach((b) => b.onclick = () => { diasRes = Number(b.dataset.dias); desenharResultados() })
}

// ===================== AJUSTES =====================
export async function desenharAjustes() {
  const pg = $('#pagina')
  let a, bloq
  try { [a, bloq] = await Promise.all([api('GET', '/api/ajustes'), api('GET', '/api/bloqueados')]) } catch (e) { return aviso(e.message, 'erro') }
  const p = a.protecao
  const num = (k, rot, dica, min, max, valor = p[k], passo = 1) => `<label class="campo"><span>${rot}</span><input type="number" name="${k}" min="${min}" max="${max}" step="${passo}" value="${valor}">${dica ? `<small>${dica}</small>` : ''}</label>`
  const emMin = (s) => Math.round((s / 60) * 10) / 10
  pg.innerHTML = `
    <div class="topo subir"><div><h1>Ajustes</h1><p>Proteção dos números e lista de quem pediu para sair.</p></div></div>
    <form class="secao subir" id="fProt" style="--d:.05s">
      <div class="secao-titulo">${icone('escudo')}<h2>Proteção dos números</h2></div>
      <p class="secao-sub">Vale para tudo que sai sozinho (automações e, depois, disparos). Mensagens que você manda na Conversa não entram no limite.</p>
      <div class="form-grade">
        ${num('hora_inicio', 'Começa a enviar às (hora)', 'Ex.: 8 = 8h da manhã', 0, 23)}
        ${num('hora_fim', 'Para de enviar às (hora)', 'Ex.: 22 = 10h da noite. Fora desse horário, fica na fila.', 0, 24)}
        ${num('intervalo_min', 'Intervalo mínimo (minutos)', 'Tempo entre um contato e outro no mesmo número. Ex.: 90 = 1h30', 0.1, 360, emMin(p.intervalo_min), 0.1)}
        ${num('intervalo_max', 'Intervalo máximo (minutos)', 'O sistema sorteia um tempo entre o mínimo e o máximo', 0.1, 360, emMin(p.intervalo_max), 0.1)}
        ${num('resposta_min', 'Responder depois de, no mínimo (segundos)', 'Quando o cliente responde (disparo, palavra-chave, saudação)', 3, 600)}
        ${num('resposta_max', 'Responder depois de, no máximo (segundos)', 'Não espera o intervalo entre contatos', 3, 600)}
        ${num('digitando_min', '"Digitando…" mínimo (segundos)', 'Mensagem curta fica perto do mínimo', 1, 60)}
        ${num('digitando_max', '"Digitando…" máximo (segundos)', 'Mensagem longa fica perto do máximo', 1, 60)}
        ${num('limite_padrao', 'Limite por número por dia', 'Pode ajustar por número na tela Números', 1, 2000)}
        ${num('pausar_apos_falhas', 'Pausar após falhas seguidas', 'Se o número começar a falhar, para de usar', 1, 20)}
        ${num('pausa_minutos', 'Tempo de pausa (minutos)', '', 5, 1440)}
      </div>
      <label class="manter" style="margin-top:14px"><input type="checkbox" name="responder_sair" ${p.responder_sair ? 'checked' : ''}><span class="caixa"></span>Responder "Pronto, você não vai mais receber" quando o cliente mandar SAIR ou PARAR</label>
      <p class="secao-sub" style="margin:12px 0 0">Número novo começa no <b>aquecimento</b>: 20 mensagens automáticas no 1º dia e sobe 15 por dia até chegar no limite. Também simulamos "digitando…" antes de cada mensagem.</p>
      <div class="modal-botoes"><button class="btn primario">Salvar proteção</button></div>
    </form>
    <div class="secao subir" style="--d:.1s">
      <div class="secao-titulo">${icone('bloquear')}<h2>Lista de bloqueio</h2></div>
      <p class="secao-sub">Quem mandar <b>SAIR</b>, <b>PARAR</b>, <b>STOP</b> ou <b>CANCELAR</b> entra aqui sozinho e nunca mais recebe mensagem automática. Você também pode adicionar alguém.</p>
      <form id="fBloq" class="teste-linha" style="border:0;padding:0;margin:0 0 12px"><input name="telefone" inputmode="tel" placeholder="Telefone com DDD"><button class="btn">${icone('mais')}Bloquear</button></form>
      ${bloq.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Telefone</th><th>Motivo</th><th>Desde</th><th></th></tr></thead><tbody>
      ${bloq.map((b) => `<tr><td>${telefoneBonito(b.telefone)}</td><td>${esc(b.motivo || '')}</td><td>${hora(b.criado_em)}</td><td><button class="btn pequeno" data-desbloq="${b.telefone}">Desbloquear</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="vazio-mini">Ninguém na lista.</p>'}
    </div>
    <div class="secao subir" style="--d:.12s" id="secGoogle"></div>
    <div class="secao subir" style="--d:.15s">
      <div class="secao-titulo">${icone('link')}<h2>Endereço dos webhooks</h2></div>
      <p class="secao-sub">Se achar que alguém descobriu o endereço, gere um novo. Depois cole o novo endereço na Kirvano e na PerfectPay (o antigo para de funcionar).</p>
      <button class="btn perigo" id="novoSegredo">${icone('recarregar')}Gerar novo endereço</button>
    </div>`
  secaoGoogle($('#secGoogle'))
  $('#fProt').onsubmit = async (e) => {
    e.preventDefault()
    const f = new FormData(e.target)
    const corpo = Object.fromEntries([...f.entries()].map(([k, v]) => [k, Number(v)]))
    corpo.responder_sair = f.get('responder_sair') === 'on'
    corpo.intervalo_min = Math.round(corpo.intervalo_min * 60); corpo.intervalo_max = Math.round(corpo.intervalo_max * 60)
    try { await api('PUT', '/api/ajustes/protecao', corpo); aviso('Proteção salva') } catch (err) { aviso(err.message, 'erro') }
  }
  $('#fBloq').onsubmit = async (e) => {
    e.preventDefault()
    try { await api('POST', '/api/bloqueados', { telefone: new FormData(e.target).get('telefone') }); aviso('Bloqueado'); desenharAjustes() } catch (err) { aviso(err.message, 'erro') }
  }
  pg.querySelectorAll('[data-desbloq]').forEach((b) => b.onclick = async () => { await api('DELETE', `/api/bloqueados/${b.dataset.desbloq}`); desenharAjustes() })
  $('#novoSegredo').onclick = async () => {
    if (!await confirmar('Gerar novo endereço?', 'O endereço atual para de funcionar na hora. Você vai precisar colar o novo na Kirvano e na PerfectPay.', 'Gerar novo')) return
    await api('POST', '/api/ajustes/novo-segredo'); aviso('Novo endereço gerado. Veja em Automações.')
  }
}

// ===================== botão na conversa =====================
export function modalBotao(conversaId) {
  abrirModal(`<h2>Mensagem com botão</h2><p class="sub">O cliente vê um botão de verdade no WhatsApp (testado no iPhone e no Android).</p>
    <label class="campo"><span>Tipo de botão</span><select id="bTipo"><option value="copiar">Copiar código (ex.: Pix)</option><option value="link">Abrir link</option><option value="respostas">Respostas rápidas</option></select></label>
    <label class="campo"><span>Texto da mensagem</span><textarea id="bTexto" rows="3" placeholder="Ex.: Aqui está o seu Pix:"></textarea></label>
    <div id="bCampos"></div>
    <div class="modal-botoes"><button class="btn" id="bC">Cancelar</button><button class="btn primario" id="bOk">Enviar</button></div>`)
  const campos = () => {
    const t = $('#bTipo').value
    $('#bCampos').innerHTML = t === 'respostas'
      ? `<label class="campo"><span>Opções (uma por linha, até 3)</span><textarea id="bOpcoes" rows="3">Sim\nNão</textarea></label>`
      : `<label class="campo"><span>Texto do botão</span><input id="bBotao" maxlength="25" value="${t === 'copiar' ? 'Copiar código Pix' : 'Acessar'}"></label>
         <label class="campo"><span>${t === 'copiar' ? 'Código que será copiado' : 'Link (https://…)'}</span><input id="bValor" placeholder="${t === 'copiar' ? 'Cole o código Pix copia e cola' : 'https://'}"></label>`
  }
  campos()
  $('#bTipo').onchange = campos
  $('#bC').onclick = fecharModal
  $('#bOk').onclick = async () => {
    const tipo = $('#bTipo').value
    try {
      await api('POST', `/api/conversas/${conversaId}/botoes`, { tipo, texto: $('#bTexto').value, botao: $('#bBotao')?.value, valor: $('#bValor')?.value, opcoes: $('#bOpcoes')?.value.split('\n') })
      fecharModal()
    } catch (e) { aviso(e.message, 'erro') }
  }
}

// ===================== LISTAS =====================
const STATUS_LISTA = [['', 'Todos'], ['comprou', 'Compraram'], ['recorrente', '2+ compras'], ['nao_pagou', 'Não pagaram'], ['reembolsou', 'Reembolsaram']]
const PERIODOS = [[0, 'Qualquer data'], [7, 'Últimos 7 dias'], [30, 'Últimos 30 dias'], [90, 'Últimos 3 meses'], [180, 'Últimos 6 meses'], [365, 'Último ano']]
const ORDEM_LISTA = [['recentes', 'Mais recentes'], ['antigos', 'Mais antigos'], ['gasto', 'Gastaram mais'], ['compras', 'Mais compras'], ['nao_pagos', 'Mais Pix não pagos']]
const NOME_GW = { kirvano: 'Kirvano', perfectpay: 'PerfectPay', planilha: 'Planilha' }
const filtrosLista = { status: '', produtos: [], gateway: '', dias: 0, gasto_min: '', busca: '', lista: 0, ordem: 'recentes' }
let opcoesLista = { produtos: [], gateways: [] }
let contatosLista = []
const dataCurta = (ts) => (ts ? new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—')

function consultaLista(extra = {}) {
  const f = { ...filtrosLista, ...extra }
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) {
    if (k === 'produtos') { if (v.length) q.set('produtos', v.join('|')) } else if (v) q.set(k, v)
  }
  return q.toString()
}

export async function desenharListas() {
  const pg = $('#pagina')
  let listas
  try { [listas, opcoesLista] = await Promise.all([api('GET', '/api/listas'), api('GET', '/api/contatos/opcoes')]) } catch (e) { return aviso(e.message, 'erro') }
  if (filtrosLista.lista && !listas.some((l) => l.id === filtrosLista.lista)) filtrosLista.lista = 0
  const sel = (id, opcoes, atual) => `<select id="${id}">${opcoes.map(([v, n]) => `<option value="${v}" ${String(v) === String(atual) ? 'selected' : ''}>${n}</option>`).join('')}</select>`
  const vazio = !opcoesLista.gateways.length
  pg.innerHTML = `
    <div class="topo subir"><div><h1>Listas</h1><p>Todos os seus clientes num lugar só, sem repetir: das planilhas e dos avisos da Kirvano e da PerfectPay.</p></div>
      <button class="btn primario" id="btnImportar">${icone('cima')}Importar planilha</button></div>
    ${vazio ? `<div class="vazio subir" style="--d:.05s">${icone('lista')}<h3>Nenhum cliente ainda</h3><p>Exporte o relatório de vendas na Kirvano (CSV) ou na PerfectPay (Excel) e importe aqui. Cada telefone vira um contato, com tudo o que ele já comprou.</p>
      <button class="btn primario" id="btnImportar2">${icone('cima')}Importar planilha</button></div>` : `
    <div class="listas-salvas subir" style="--d:.04s">
      <button class="lista-chip ${!filtrosLista.lista ? 'ativa' : ''}" data-lista="0">${icone('usuario')}<b>Todos os clientes</b></button>
      ${listas.map((l) => `<button class="lista-chip ${filtrosLista.lista === l.id ? 'ativa' : ''}" data-lista="${l.id}">${icone('lista')}<b>${esc(l.nome)}</b><small>${l.total.toLocaleString('pt-BR')}</small></button>`).join('')}
    </div>
    <div class="resumo quatro subir" style="--d:.06s" id="resumoLista"></div>
    <div class="secao subir" style="--d:.1s">
      <div class="filtros-lista">
        <div class="busca">${icone('busca')}<input id="fBusca" placeholder="Buscar nome, telefone ou e-mail" value="${esc(filtrosLista.busca)}"></div>
        <button class="btn" id="fProdutos">${icone('filtro')}${filtrosLista.produtos.length ? `Produtos (${filtrosLista.produtos.length})` : 'Todos os produtos'}</button>
        ${opcoesLista.gateways.length > 1 ? sel('fGateway', [['', 'Todas as plataformas'], ...opcoesLista.gateways.map((g) => [g, NOME_GW[g] || g])], filtrosLista.gateway) : ''}
        ${sel('fDias', PERIODOS, filtrosLista.dias)}
        <input class="entrada-mini" id="fGasto" type="number" min="0" step="1" placeholder="Gastou no mín. R$" value="${esc(filtrosLista.gasto_min)}">
        ${sel('fOrdem', ORDEM_LISTA, filtrosLista.ordem)}
      </div>
      <div class="filtros-lista"><div class="abas">${STATUS_LISTA.map(([v, n]) => `<button class="aba ${filtrosLista.status === v ? 'ativa' : ''}" data-status="${v}">${n}</button>`).join('')}</div></div>
      <div class="barra-acoes">
        <span class="info" id="infoLista"></span>
        ${filtrosLista.lista ? `<button class="btn pequeno" id="btnRenomearLista">${icone('lapis')}Renomear</button><button class="btn pequeno perigo" id="btnApagarLista">${icone('lixo')}Apagar lista</button>` : ''}
        <button class="btn pequeno" id="btnExportar">${icone('baixo')}Exportar Excel</button>
        <button class="btn pequeno primario" id="btnSalvarLista">${icone('mais')}Salvar como lista</button>
      </div>
      <div id="tabelaLista"><p class="vazio-mini">Carregando…</p></div>
    </div>`}`

  $('#btnImportar').onclick = importarPlanilha
  $('#btnImportar2')?.addEventListener('click', importarPlanilha)
  if (vazio) return
  pg.querySelectorAll('[data-lista]').forEach((b) => b.onclick = () => { filtrosLista.lista = Number(b.dataset.lista); desenharListas() })
  pg.querySelectorAll('[data-status]').forEach((b) => b.onclick = () => {
    filtrosLista.status = b.dataset.status
    pg.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('ativa', x === b))
    carregarContatos()
  })
  let tBusca
  $('#fBusca').oninput = (e) => { clearTimeout(tBusca); tBusca = setTimeout(() => { filtrosLista.busca = e.target.value.trim(); carregarContatos() }, 350) }
  $('#fGateway')?.addEventListener('change', (e) => { filtrosLista.gateway = e.target.value; carregarContatos() })
  $('#fDias').onchange = (e) => { filtrosLista.dias = Number(e.target.value); carregarContatos() }
  $('#fOrdem').onchange = (e) => { filtrosLista.ordem = e.target.value; carregarContatos() }
  $('#fGasto').onchange = (e) => { filtrosLista.gasto_min = e.target.value; carregarContatos() }
  $('#fProdutos').onclick = escolherProdutos
  $('#btnExportar').onclick = () => { location.href = '/api/contatos/exportar?' + consultaLista() }
  $('#btnSalvarLista').onclick = salvarLista
  $('#btnApagarLista')?.addEventListener('click', async () => {
    const l = listas.find((x) => x.id === filtrosLista.lista)
    if (!await confirmar('Apagar lista?', `A lista "${l.nome}" some, mas os clientes continuam em "Todos os clientes".`, 'Apagar')) return
    await api('DELETE', `/api/listas/${l.id}`); filtrosLista.lista = 0; desenharListas()
  })
  $('#btnRenomearLista')?.addEventListener('click', () => {
    const l = listas.find((x) => x.id === filtrosLista.lista)
    abrirModal(`<h2>Renomear lista</h2><form id="fRenL"><label class="campo"><span>Nome</span><input name="nome" maxlength="60" value="${esc(l.nome)}" required></label>
      <div class="modal-botoes"><button type="button" class="btn" id="cRenL">Cancelar</button><button class="btn primario">Salvar</button></div></form>`)
    $('#cRenL').onclick = fecharModal
    $('#fRenL').onsubmit = async (e) => { e.preventDefault(); await api('PATCH', `/api/listas/${l.id}`, { nome: new FormData(e.target).get('nome') }); fecharModal(); desenharListas() }
  })
  carregarContatos()
}

async function carregarContatos(mais = false) {
  const alvo = $('#tabelaLista'); if (!alvo) return
  const offset = mais ? contatosLista.length : 0
  let r
  try { r = await api('GET', '/api/contatos?' + consultaLista({ offset })) } catch (e) { alvo.innerHTML = `<p class="vazio-mini">${esc(e.message)}</p>`; return }
  contatosLista = mais ? contatosLista.concat(r.contatos) : r.contatos
  const s = r.resumo
  const n = (x) => Number(x || 0).toLocaleString('pt-BR')
  $('#resumoLista').innerHTML = `
    <div class="dado"><div class="dado-rotulo">${icone('usuario')}Contatos</div><div class="dado-valor">${n(s.contatos)}</div><div class="dado-sub">sem repetir telefone</div></div>
    <div class="dado" style="--cor:rgba(52,211,153,.22)"><div class="dado-rotulo">${icone('aprovado')}Compraram</div><div class="dado-valor">${n(s.compradores)}</div><div class="dado-sub">${pct(s.compradores, s.contatos)} dos contatos</div></div>
    <div class="dado" style="--cor:rgba(245,183,102,.18)"><div class="dado-rotulo">${icone('pix')}Não pagaram</div><div class="dado-valor">${n(s.nao_pagaram)}</div><div class="dado-sub">geraram Pix e nunca compraram</div></div>
    <div class="dado"><div class="dado-rotulo">${icone('dinheiro')}Valor gasto</div><div class="dado-valor">${reais(s.valor)}</div><div class="dado-sub">soma das compras aprovadas</div></div>`
  $('#infoLista').textContent = s.contatos ? `Mostrando ${n(contatosLista.length)} de ${n(s.contatos)}` : ''
  if (!contatosLista.length) { alvo.innerHTML = '<p class="vazio-mini">Ninguém com esses filtros.</p>'; return }
  alvo.innerHTML = `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Cliente</th><th class="num">Compras</th><th class="num">Gastou</th><th class="num">Não pagos</th><th>Produtos</th><th>Última vez</th><th></th></tr></thead><tbody>
    ${contatosLista.map((c) => `<tr><td class="cel-cliente"><div>${esc(c.nome || 'Sem nome')}</div><div>${telefoneBonito(c.telefone)}${c.email ? ' · ' + esc(c.email) : ''}</div></td>
      <td class="num">${c.compras}</td><td class="num">${c.gasto ? reais(c.gasto) : '—'}</td><td class="num">${c.nao_pagos || '—'}</td>
      <td><div class="cel-produtos" title="${esc(c.produtos || '')}">${esc(c.produtos || '—')}</div></td><td>${dataCurta(c.ultima)}</td>
      <td>${c.bloqueado ? '<span class="tag rosa">Bloqueado</span>' : c.reembolsos ? '<span class="tag cinza">Reembolsou</span>' : ''}</td></tr>`).join('')}
    </tbody></table></div>
    ${contatosLista.length < s.contatos ? `<div style="text-align:center;margin-top:12px"><button class="btn pequeno" id="maisContatos">Carregar mais</button></div>` : ''}`
  $('#maisContatos')?.addEventListener('click', () => carregarContatos(true))
}

function escolherProdutos() {
  const marcados = new Set(filtrosLista.produtos)
  abrirModal(`<h2>Produtos</h2><p class="sub">Mostra só quem comprou ou gerou Pix destes produtos. Ex.: "Não pagaram" + "Grupo VIP" = quem gerou Pix do Grupo VIP e não pagou.</p>
    <div class="busca" style="margin-bottom:6px">${icone('busca')}<input id="pBusca" placeholder="Buscar produto"></div>
    <div class="lista-checks" id="pLista">${opcoesLista.produtos.map((p) => `<label data-nome="${esc(p.produto.toLowerCase())}"><input type="checkbox" value="${esc(p.produto)}" ${marcados.has(p.produto) ? 'checked' : ''}>${esc(p.produto)}<small>${p.n.toLocaleString('pt-BR')} vendas</small></label>`).join('')}</div>
    <div class="modal-botoes"><button class="btn" id="pLimpar">Todos os produtos</button><button class="btn primario" id="pOk">Aplicar</button></div>`)
  $('#pBusca').oninput = (e) => { const t = e.target.value.toLowerCase(); $('#pLista').querySelectorAll('label').forEach((l) => { l.style.display = l.dataset.nome.includes(t) ? '' : 'none' }) }
  $('#pLimpar').onclick = () => { filtrosLista.produtos = []; fecharModal(); desenharListas() }
  $('#pOk').onclick = () => { filtrosLista.produtos = [...$('#pLista').querySelectorAll('input:checked')].map((i) => i.value); fecharModal(); desenharListas() }
}

function salvarLista() {
  const partes = [STATUS_LISTA.find(([v]) => v === filtrosLista.status)?.[1], filtrosLista.produtos.join(', '), PERIODOS.find(([v]) => v === filtrosLista.dias && v)?.[1]].filter((x) => x && x !== 'Todos')
  abrirModal(`<h2>Salvar como lista</h2><p class="sub">Guarda quem aparece agora com estes filtros (${esc($('#infoLista').textContent.replace('Mostrando', '').split(' de ').pop() || '')} contatos). Depois você usa a lista nos Disparos.</p>
    <form id="fSalvarL"><label class="campo"><span>Nome da lista</span><input name="nome" maxlength="60" required value="${esc(partes.join(' · ') || 'Todos os clientes')}"></label>
    <div class="modal-botoes"><button type="button" class="btn" id="cSalvarL">Cancelar</button><button class="btn primario">Salvar</button></div></form>`)
  $('#cSalvarL').onclick = fecharModal
  $('#fSalvarL input').select()
  $('#fSalvarL').onsubmit = async (e) => {
    e.preventDefault()
    const filtros = Object.fromEntries(new URLSearchParams(consultaLista()))
    try {
      const r = await api('POST', '/api/listas', { nome: new FormData(e.target).get('nome'), filtros })
      fecharModal(); aviso(`Lista "${r.nome}" salva com ${r.total.toLocaleString('pt-BR')} contatos`)
      Object.assign(filtrosLista, { status: '', produtos: [], gateway: '', dias: 0, gasto_min: '', busca: '', lista: r.id }); desenharListas()
    } catch (err) { aviso(err.message, 'erro') }
  }
}

async function importarPlanilha() {
  let importacoes = []
  try { importacoes = await api('GET', '/api/importacoes') } catch {}
  abrirModal(`<h2>Importar planilha</h2><p class="sub">Aceita o relatório de vendas da <b>Kirvano</b> (CSV) e da <b>PerfectPay</b> (Excel), ou qualquer planilha com colunas <b>Nome</b> e <b>Telefone</b>. Pode importar a mesma planilha de novo: nada se repete, só atualiza.</p>
    <label class="arquivo-zona" id="zonaArq">${icone('cima')}<b id="nomeArq">Escolher arquivo</b><span>CSV ou Excel (.xlsx)</span><input type="file" id="arqLista" hidden accept=".csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
    <label class="campo" style="margin-top:14px"><span>Salvar também como lista (opcional)</span><input id="nomeListaImp" maxlength="60" placeholder="Ex.: Compradores Kirvano 2025"></label>
    <div id="resImp"></div>
    ${importacoes.length ? `<h3 style="font-size:13.5px;margin:16px 0 6px;color:var(--texto-2)">Importações anteriores</h3>
      <div class="lista-checks" style="max-height:none">${importacoes.slice(0, 8).map((i) => `<div class="cel-cliente" style="display:flex;align-items:center;gap:10px;padding:6px 4px"><div style="flex:1;min-width:0"><div class="cel-produtos" style="max-width:none">${esc(i.arquivo)}</div><div>${NOME_GW[i.gateway] || i.gateway} · ${dataCurta(i.criado_em)} · ${(i.contatos || 0).toLocaleString('pt-BR')} contatos</div></div><button class="btn-icone" data-desfazer="${i.id}" title="Desfazer importação">${icone('lixo')}</button></div>`).join('')}</div>` : ''}
    <div class="modal-botoes"><button class="btn" id="cImp">Fechar</button><button class="btn primario" id="okImp" disabled>Importar</button></div>`)
  const inp = $('#arqLista'), zona = $('#zonaArq')
  const escolher = (f) => { if (!f) return; zona.arquivo = f; $('#nomeArq').textContent = f.name; $('#okImp').disabled = false }
  inp.onchange = () => escolher(inp.files[0])
  zona.ondragover = (e) => { e.preventDefault(); zona.classList.add('sobre') }
  zona.ondragleave = () => zona.classList.remove('sobre')
  zona.ondrop = (e) => { e.preventDefault(); zona.classList.remove('sobre'); escolher(e.dataTransfer.files[0]) }
  $('#cImp').onclick = () => { fecharModal(); desenharListas() }
  $('#modalCaixa').querySelectorAll('[data-desfazer]').forEach((b) => b.onclick = async () => {
    if (!await confirmar('Desfazer importação?', 'As vendas que vieram dessa planilha saem da base. Os avisos da Kirvano/PerfectPay continuam.', 'Desfazer')) return importarPlanilha()
    await api('DELETE', `/api/importacoes/${b.dataset.desfazer}`); aviso('Importação desfeita'); importarPlanilha()
  })
  $('#okImp').onclick = async () => {
    const b = $('#okImp'); b.disabled = true; b.textContent = 'Lendo planilha…'
    const fd = new FormData(); fd.append('arquivo', zona.arquivo); fd.append('lista', $('#nomeListaImp').value)
    try {
      const r = await api('POST', '/api/listas/importar', fd)
      const n = (x) => x.toLocaleString('pt-BR')
      $('#resImp').innerHTML = `<div class="resultado-import">
        <div class="mini"><b>${n(r.contatos)}</b><span>contatos (${NOME_GW[r.gateway]})</span></div>
        <div class="mini"><b>${n(r.novas)}</b><span>vendas novas</span></div>
        <div class="mini"><b>${n(r.atualizadas)}</b><span>já existiam</span></div></div>
        ${r.sem_telefone ? `<p class="sub" style="margin:0">${n(r.sem_telefone)} linhas sem telefone foram ignoradas.</p>` : ''}`
      if (r.lista_id) filtrosLista.lista = r.lista_id
      b.textContent = 'Importado'; aviso('Planilha importada')
    } catch (e) { aviso(e.message, 'erro'); b.disabled = false; b.textContent = 'Importar' }
  }
}

// ===================== DISPAROS =====================
let dadosDisp = null
const ST_DISP = { rodando: ['conectado', 'Enviando'], pausado: ['desligado', 'Pausado'], concluido: ['conectado', 'Concluído'] }

export function atualizarDisparosAoVivo() {
  if (location.hash.includes('disparos') && $('#listaDisparos') && $('#modal').classList.contains('escondido')) desenharDisparos()
}

export async function desenharDisparos() {
  const pg = $('#pagina')
  try { dadosDisp = await api('GET', '/api/disparos') } catch (e) { return aviso(e.message, 'erro') }
  const { disparos, chips, ritmo } = dadosDisp
  const n = (x) => Number(x || 0).toLocaleString('pt-BR')
  pg.innerHTML = `
    <div class="topo subir"><div><h1>Disparos</h1><p>Mensagens para uma lista, aos poucos e com rodízio. A 2ª mensagem só vai para quem responder.</p></div>
      <button class="btn primario" id="btnNovoDisp">${icone('mais')}Novo disparo</button></div>
    <div class="secao subir" style="--d:.04s">
      <div class="secao-titulo">${icone('celular')}<h2>Chips de disparo</h2><span class="espaco"></span><button class="btn pequeno" id="btnChips">${icone('engrenagem')}Escolher chips</button></div>
      ${chips.length ? `<div class="chips-linha">${chips.map((c) => `<div class="chip-num ${c.conectado && !c.pausado ? 'on' : ''}"><i></i><b>${esc(c.nome)}</b><small>${c.hoje}/${c.limite} hoje · ${c.intervalo ? `${minutos(c.intervalo[0])}–${minutos(c.intervalo[1])} min` : 'intervalo padrão'}${c.pausado ? ' · pausado' : !c.conectado ? ' · desconectado' : ''}</small></div>`).join('')}</div>
        <p class="secao-sub" style="margin:8px 0 0">Ritmo atual: até <b>${n(ritmo)}</b> contatos novos por dia, entre ${lerHoras()}. Para ir mais rápido, conecte mais chips (nunca aumente muito o limite de um chip só).</p>`
      : `<div class="aviso-caixa">${icone('alerta')}<div>Nenhum chip liberado ainda. Toque em <b>Escolher chips</b> e marque os números que podem disparar. <b>Deixe o seu número principal de fora</b>: se um chip for bloqueado, os outros e o principal continuam funcionando.</div></div>`}
    </div>
    <div id="listaDisparos" class="subir" style="--d:.08s">
      ${disparos.length ? disparos.map(cartaoDisparo).join('') : `<div class="vazio">${icone('disparo')}<h3>Nenhum disparo ainda</h3><p>1. Na tela Listas, filtre quem você quer (ex.: Compraram) e salve como lista.<br>2. Aqui, crie o disparo para essa lista.</p></div>`}
    </div>`
  $('#btnNovoDisp').onclick = () => editarDisparo()
  $('#btnChips').onclick = escolherChips
  pg.querySelectorAll('[data-disp]').forEach((b) => b.onclick = () => acaoDisparo(b.dataset.disp, Number(b.dataset.id)))
}

let horasCache = '8h e 22h'
function lerHoras() { return horasCache }
api('GET', '/api/ajustes').then((a) => { horasCache = `${a.protecao.hora_inicio}h e ${a.protecao.hora_fim}h` }).catch(() => {})

function cartaoDisparo(d) {
  const n = (x) => Number(x || 0).toLocaleString('pt-BR')
  const [cls, rot] = ST_DISP[d.status] || ['desligado', d.status]
  const feito = d.total - d.faltam
  return `<div class="disparo ${d.status}">
    <div class="disparo-topo"><div style="flex:1;min-width:0"><h3>${esc(d.nome)}</h3><div class="sub">Lista: ${esc(d.lista_nome || 'apagada')} · ${n(d.total)} contatos · ${d.etapas.length} etapa${d.etapas.length > 1 ? 's' : ''}</div></div>
      <span class="pilula ${cls}"><i></i>${rot}</span></div>
    <div class="progresso"><i style="width:${d.total ? Math.max(1, (feito / d.total) * 100) : 0}%"></i></div>
    <div class="progresso-legenda"><span>${n(feito)} de ${n(d.total)} processados${d.hoje ? ` · ${n(d.hoje)} hoje` : ''}</span><span>${d.status !== 'concluido' && d.faltam ? (d.dias_restantes ? `faltam ${n(d.faltam)} · ~${n(d.dias_restantes)} dia${d.dias_restantes > 1 ? 's' : ''}` : `faltam ${n(d.faltam)}`) : ''}</span></div>
    <div class="disparo-dados">
      <div class="mini"><b>${n(d.enviados)}</b><span>receberam</span></div>
      <div class="mini"><b>${n(d.responderam)}</b><span>responderam ${d.enviados ? `(${pct(d.responderam, d.enviados)})` : ''}</span></div>
      <div class="mini"><b>${n(d.receberam_etapa2)}</b><span>receberam a 2ª</span></div>
      <div class="mini"><b>${n(d.nao)}</b><span>disseram não</span></div>
      <div class="mini"><b>${n(d.sem_whatsapp)}</b><span>sem WhatsApp</span></div>
      <div class="mini"><b>${n(d.bloqueados + d.erros)}</b><span>bloq./erro</span></div>
    </div>
    <div class="disparo-acoes">
      ${d.status === 'rodando' ? `<button class="btn pequeno" data-disp="pausar" data-id="${d.id}">${icone('pausa')}Pausar</button>`
        : d.status === 'pausado' ? `<button class="btn pequeno primario" data-disp="iniciar" data-id="${d.id}">${icone('play')}${d.iniciado_em ? 'Continuar' : 'Começar'}</button>` : ''}
      <button class="btn pequeno" data-disp="respostas" data-id="${d.id}">${icone('resposta')}Ver respostas</button>
      <button class="btn pequeno" data-disp="editar" data-id="${d.id}">${icone('lapis')}Mensagens</button>
      <span class="espaco"></span>
      <button class="btn-icone" data-disp="excluir" data-id="${d.id}" title="Excluir">${icone('lixo')}</button>
    </div></div>`
}

async function acaoDisparo(acao, id) {
  const d = dadosDisp.disparos.find((x) => x.id === id)
  try {
    if (acao === 'iniciar') { await api('POST', `/api/disparos/${id}/iniciar`); aviso('Disparo começou. As mensagens saem aos poucos.') }
    if (acao === 'pausar') { await api('POST', `/api/disparos/${id}/pausar`); aviso('Pausado. Quem responder ainda recebe a próxima etapa.') }
    if (acao === 'editar') return editarDisparo(d)
    if (acao === 'respostas') return verRespostas(d)
    if (acao === 'excluir') {
      if (!await confirmar('Excluir disparo?', `"${d.nome}" para de enviar e some da lista. As conversas continuam na tela Conversas.`, 'Excluir')) return
      await api('DELETE', `/api/disparos/${id}`)
    }
  } catch (e) { aviso(e.message, 'erro') }
  desenharDisparos()
}

const minutos = (s) => Math.round((s / 60) * 10) / 10

async function escolherChips() {
  const [numeros, aj] = await Promise.all([api('GET', '/api/numeros'), api('GET', '/api/ajustes')])
  const pMin = minutos(aj.protecao.intervalo_min), pMax = minutos(aj.protecao.intervalo_max)
  abrirModal(`<h2>Chips de disparo</h2><p class="sub">Marque os números que podem disparar, quantos contatos novos cada um fala por dia e de quanto em quanto tempo. Intervalo vazio = usa o de Ajustes (${pMin} a ${pMax} min). Chip novo: 20–40 por dia e intervalo maior. Chip aquecido há semanas: pode ir a 60–150 com intervalo menor.</p>
    <div class="lista-checks" style="max-height:none">${numeros.map((x) => `<div class="cel-cliente chip-config">
      <label class="manter" style="margin:0;min-width:0"><input type="checkbox" data-chip="${x.id}" ${x.disparos ? 'checked' : ''}><span class="caixa"></span><span><b>${esc(x.nome)}</b> <small style="color:var(--texto-3)">${x.telefone ? telefoneBonito(x.telefone) : ''} · ${x.estado === 'conectado' ? 'conectado' : 'desconectado'}</small></span></label>
      <div class="chip-campos">
        <label><input type="number" min="1" max="500" data-lim="${x.id}" value="${x.limite_disparo || 40}"><small>por dia</small></label>
        <label><small>a cada</small><input type="number" min="0.1" max="360" step="0.1" data-imin="${x.id}" value="${x.intervalo_min ? minutos(x.intervalo_min) : ''}" placeholder="${pMin}"><small>a</small><input type="number" min="0.1" max="360" step="0.1" data-imax="${x.id}" value="${x.intervalo_max ? minutos(x.intervalo_max) : ''}" placeholder="${pMax}"><small>min</small></label>
      </div></div>`).join('') || '<p class="vazio-mini">Nenhum número. Adicione na tela Números.</p>'}</div>
    <div class="modal-botoes"><button class="btn" id="cChips">Cancelar</button><button class="btn primario" id="okChips">Salvar</button></div>`)
  $('#cChips').onclick = fecharModal
  $('#okChips').onclick = async () => {
    try {
      for (const x of numeros) {
        const imin = $(`[data-imin="${x.id}"]`).value, imax = $(`[data-imax="${x.id}"]`).value
        await api('PATCH', `/api/numeros/${x.id}`, { disparos: $(`[data-chip="${x.id}"]`).checked, limite_disparo: Number($(`[data-lim="${x.id}"]`).value),
          intervalo_min: imin ? Math.round(Number(imin) * 60) : null, intervalo_max: imin ? Math.round(Number(imax || imin) * 60) : null })
      }
      fecharModal(); aviso('Chips salvos'); desenharDisparos()
    } catch (e) { aviso(e.message, 'erro') }
  }
}

function editarDisparo(d) {
  const novo = !d
  const etapas = JSON.parse(JSON.stringify(d ? d.etapas : dadosDisp.padrao))
  const listas = dadosDisp.listas
  const desenharEtapas = () => {
    $('#etapas').innerHTML = etapas.map((e, i) => `${i ? `<div class="etapa-seta">${icone('baixo')}Só se o cliente responder (qualquer coisa, menos "Não" ou "SAIR")</div>` : ''}
      <div class="etapa"><div class="etapa-cabeca"><span class="num-etapa">${i + 1}</span><b>${i === 0 ? 'Primeira mensagem' : `Etapa ${i + 1}`}</b><small>${i === 0 ? 'vai para todos da lista' : 'vai pelo mesmo número, em segundos'}</small><span class="espaco"></span>
        <button class="btn pequeno" data-testar="${i}">${icone('play')}Testar</button>${i > 0 ? `<button class="btn-icone" data-tirar-etapa="${i}" title="Remover etapa">${icone('lixo')}</button>` : ''}</div>
        <div id="etapa${i}"></div></div>`).join('')
      + (etapas.length < 4 ? `<button class="btn" id="maisEtapa">${icone('mais')}Adicionar etapa ${etapas.length + 1}</button>` : '')
    etapas.forEach((e, i) => editorPassos(e.passos, $(`#etapa${i}`), null, ['{nome}', '{produto}', '{email}']))
    $('#maisEtapa')?.addEventListener('click', (ev) => { ev.preventDefault(); etapas.push({ passos: [{ tipo: 'texto', texto: '' }] }); desenharEtapas() })
    $('#modalCaixa').querySelectorAll('[data-tirar-etapa]').forEach((b) => b.onclick = (ev) => { ev.preventDefault(); etapas.splice(Number(b.dataset.tirarEtapa), 1); desenharEtapas() })
    $('#modalCaixa').querySelectorAll('[data-testar]').forEach((b) => b.onclick = async (ev) => {
      ev.preventDefault()
      const tel = $('#dTel').value
      if (!tel) { $('#dTel').focus(); return aviso('Coloque seu WhatsApp para testar', 'erro') }
      localStorage.setItem('pulsar_tel_teste', tel)
      try { await api('POST', '/api/disparos/teste', { telefone: tel, etapas, etapa: Number(b.dataset.testar) }); aviso('Teste na fila. Chega em alguns segundos.') } catch (e) { aviso(e.message, 'erro') }
    })
  }
  abrirModal(`<h2>${novo ? 'Novo disparo' : 'Mensagens do disparo'}</h2>
    <p class="sub">A 1ª mensagem vai sem link, com botões de resposta. Quem tocar em "Sim" (ou responder qualquer coisa) recebe a próxima etapa na hora. Quem não responde não recebe mais nada: isso protege os chips.</p>
    <div class="form-grade">
      <label class="campo"><span>Nome do disparo</span><input id="dNome" maxlength="60" value="${esc(d?.nome || 'Novo endereço de acesso')}"></label>
      ${novo ? `<label class="campo"><span>Para qual lista</span><select id="dLista">${listas.length ? listas.map((l) => `<option value="${l.id}">${esc(l.nome)} (${l.total.toLocaleString('pt-BR')})</option>`).join('') : '<option value="">Nenhuma lista. Crie na tela Listas.</option>'}</select></label>` : ''}
    </div>
    <div id="etapas"></div>
    <div class="teste-linha"><input id="dTel" inputmode="tel" placeholder="Seu WhatsApp para testar (DDD + número)" value="${esc(localStorage.getItem('pulsar_tel_teste') || '')}"></div>
    <div class="modal-botoes"><button class="btn" id="dCancelar">Cancelar</button>
      ${novo ? `<button class="btn" id="dSalvar">Salvar pausado</button><button class="btn primario" id="dComecar">${icone('play')}Salvar e começar</button>` : '<button class="btn primario" id="dSalvar">Salvar</button>'}</div>`)
  $('#modalCaixa').classList.add('larga')
  desenharEtapas()
  $('#dCancelar').onclick = fecharModal
  const salvar = async (iniciar) => {
    try {
      if (novo) {
        const r = await api('POST', '/api/disparos', { nome: $('#dNome').value, lista_id: Number($('#dLista').value), etapas, iniciar: false })
        if (iniciar) await api('POST', `/api/disparos/${r.id}/iniciar`)
        aviso(iniciar ? `Disparo começou para ${r.total.toLocaleString('pt-BR')} contatos` : 'Disparo salvo (pausado)')
      } else {
        await api('PUT', `/api/disparos/${d.id}`, { nome: $('#dNome').value, etapas }); aviso('Mensagens salvas')
      }
      fecharModal(); desenharDisparos()
    } catch (e) { aviso(e.message, 'erro'); if (novo && iniciar) desenharDisparos() }
  }
  $('#dSalvar').onclick = () => salvar(false)
  $('#dComecar')?.addEventListener('click', () => salvar(true))
}

const ST_DC = { aguardando: ['cinza', 'Aguardando'], na_fila: ['violeta', 'Na fila'], enviado: ['ambar', 'Sem resposta'], respondeu: ['verde', 'Respondeu'], concluido: ['verde', 'Recebeu tudo'], nao: ['rosa', 'Disse não'], sem_whatsapp: ['cinza', 'Sem WhatsApp'], bloqueado: ['rosa', 'Bloqueado'], erro: ['rosa', 'Erro'] }
async function verRespostas(d, filtro = 'responderam') {
  let lista = []
  try { lista = await api('GET', `/api/disparos/${d.id}/contatos?status=${filtro}`) } catch (e) { return aviso(e.message, 'erro') }
  abrirModal(`<h2>${esc(d.nome)}</h2>
    <div class="abas" style="margin:10px 0">${[['responderam', 'Responderam'], ['', 'Receberam'], ['nao', 'Disseram não'], ['sem_whatsapp', 'Sem WhatsApp'], ['erro', 'Erros']].map(([v, t]) => `<button class="aba ${v === filtro ? 'ativa' : ''}" data-f="${v}">${t}</button>`).join('')}</div>
    ${lista.length ? `<div class="tabela-wrap"><table class="tabela" style="min-width:0"><tbody>${lista.map((c) => `<tr><td class="cel-cliente"><div>${telefoneBonito(c.telefone)}</div><div>${c.numero_nome ? 'via ' + esc(c.numero_nome) : ''}${c.respondeu_em ? ' · ' + dataHora(c.respondeu_em) : c.enviado_em ? ' · ' + dataHora(c.enviado_em) : ''}</div></td>
      <td>${c.resposta ? `<div class="cel-produtos" style="max-width:200px">"${esc(c.resposta)}"</div>` : ''}</td><td>${tag(ST_DC, c.status)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="vazio-mini">Ninguém aqui ainda.</p>'}
    <p class="sub" style="margin:10px 0 0">As conversas completas ficam na tela Conversas.</p>
    <div class="modal-botoes"><button class="btn" id="fResp">Fechar</button></div>`)
  $('#modalCaixa').classList.add('larga')
  $('#fResp').onclick = fecharModal
  $('#modalCaixa').querySelectorAll('[data-f]').forEach((b) => b.onclick = () => verRespostas(d, b.dataset.f))
}

// ===================== RESPOSTAS (palavra-chave e saudação) =====================
let dadosResp = null
export async function desenharRespostas() {
  const pg = $('#pagina')
  try { dadosResp = await api('GET', '/api/respostas') } catch (e) { return aviso(e.message, 'erro') }
  const { regras } = dadosResp
  const saud = regras.find((r) => r.tipo === 'saudacao')
  const palavras = regras.filter((r) => r.tipo === 'palavra')
  const cartao = (r, i) => `<div class="auto ${r.ativo ? 'ligada' : ''} subir" style="--d:${0.04 + i * 0.03}s;--cor:${r.tipo === 'saudacao' ? '#5BC0EB' : '#8C7BEF'}">
    <div class="auto-topo"><div class="avatar-num">${icone(r.tipo === 'saudacao' ? 'conversas' : 'resposta')}</div>
      <div style="min-width:0"><div class="auto-titulo">${esc(r.nome)}</div><div class="auto-desc" style="margin-top:2px">${r.tipo === 'saudacao' ? (r.dias_sem_conversa ? `Contato novo ou ${r.dias_sem_conversa} dias sem conversa` : 'Primeira mensagem de um contato novo') : `Quando tiver: ${esc(r.palavras.slice(0, 4).join(', '))}${r.palavras.length > 4 ? '…' : ''}`}</div></div>
      <span class="pilula ${r.ativo ? 'conectado' : 'desligado'}"><i></i>${r.ativo ? 'Ligada' : 'Desligada'}</span></div>
    <div class="auto-numeros"><span><b>${r.usos}</b>vezes respondida</span><span><b>${r.numeros ? r.numeros.length : 'Todos'}</b>${r.numeros ? 'números' : 'os números'}</span>${r.tipo === 'saudacao' ? `<span><b>${r.dias_sem_conversa ? r.dias_sem_conversa + ' dias' : '1 vez'}</b>${r.dias_sem_conversa ? 'sem conversa' : 'por contato'}</span>` : `<span><b>${r.repetir_horas ? r.repetir_horas + ' h' : 'sempre'}</b>${r.repetir_horas ? 'para repetir' : 'responde'}</span>`}</div>
    <div class="auto-acoes">
      <button class="chave-rotulo" data-ligar-r="${r.id}"><span class="chave ${r.ativo ? 'on' : ''}"></span>${r.ativo ? 'Ligada' : 'Desligada'}</button>
      <span class="espaco"></span>
      <button class="btn pequeno primario" data-editar-r="${r.id}">${icone('lapis')}Editar</button></div></div>`
  pg.innerHTML = `
    <div class="topo subir"><div><h1>Respostas</h1><p>O cliente manda uma palavra e recebe a resposta na hora, a qualquer hora, pelo mesmo número.</p></div>
      <button class="btn primario" id="btnNovaPalavra">${icone('mais')}Nova palavra-chave</button></div>
    <div class="secao subir" style="--d:.03s"><div class="secao-titulo">${icone('busca')}<h2>Testar</h2></div>
      <p class="secao-sub">Escreva o que um cliente mandaria e veja qual resposta sai.</p>
      <div class="teste-linha" style="border:0;padding:0;margin:0"><input id="simTexto" placeholder='Ex.: "não consigo entrar na área de membros"'><button class="btn" id="btnSimTexto">${icone('play')}Testar</button></div>
      <p class="secao-sub" id="resSimTexto" style="margin:10px 0 0"></p></div>
    <div class="grade-auto">${[saud, ...palavras].filter(Boolean).map(cartao).join('')}</div>
    <p class="secao-sub subir" style="--d:.2s;margin-top:4px">Ordem: se a mensagem tiver uma palavra-chave, sai essa resposta. Se não tiver e for a primeira mensagem do contato, sai a saudação. Quem manda "Não" ou "SAIR" nunca recebe resposta automática. Quem está respondendo um disparo segue o disparo.</p>`
  $('#btnNovaPalavra').onclick = () => editarResposta({ tipo: 'palavra', nome: '', palavras: [], modo: 'contem', passos: [{ tipo: 'texto', texto: '' }], ativo: true, numeros: null, repetir_horas: 24, dias_sem_conversa: 0 })
  pg.querySelectorAll('[data-editar-r]').forEach((b) => b.onclick = () => editarResposta(regras.find((r) => r.id === Number(b.dataset.editarR))))
  pg.querySelectorAll('[data-ligar-r]').forEach((b) => b.onclick = async () => {
    const r = regras.find((x) => x.id === Number(b.dataset.ligarR))
    if (!r.ativo && r.passos.some((p) => p.tipo === 'link' && !p.url)) { aviso('Antes de ligar, coloque o link no botão', 'erro'); return editarResposta(r) }
    try { await api('PUT', `/api/respostas/${r.id}`, { ...r, ativo: !r.ativo }); desenharRespostas() } catch (e) { aviso(e.message, 'erro') }
  })
  const simular = async () => {
    const t = $('#simTexto').value.trim(); if (!t) return
    const r = await api('POST', '/api/respostas/simular', { texto: t })
    $('#resSimTexto').innerHTML = r.regra ? `Sai a resposta <b>${esc(r.regra)}</b>${r.ativo ? '' : ' (mas ela está desligada)'}.` : 'Nenhuma palavra-chave. Se for a 1ª mensagem do contato, sai a saudação (se ligada).'
  }
  $('#btnSimTexto').onclick = simular
  $('#simTexto').onkeydown = (e) => { if (e.key === 'Enter') simular() }
}

function editarResposta(r) {
  const novo = !r.id
  const passos = JSON.parse(JSON.stringify(r.passos))
  const numeros = dadosResp.numeros
  const saud = r.tipo === 'saudacao'
  abrirModal(`<h2>${novo ? 'Nova palavra-chave' : esc(r.nome)}</h2>
    <p class="sub">${saud ? 'Sai quando um contato novo manda a primeira mensagem.' : 'Sai quando a mensagem do cliente tiver uma destas palavras (maiúscula e acento não importam).'}</p>
    ${saud ? '' : `<div class="form-grade">
      <label class="campo"><span>Nome</span><input id="rNome" maxlength="50" value="${esc(r.nome)}" placeholder="Ex.: Acesso"></label>
      <label class="campo"><span>Como comparar</span><select id="rModo"><option value="contem" ${r.modo !== 'exata' ? 'selected' : ''}>A mensagem contém a palavra</option><option value="exata" ${r.modo === 'exata' ? 'selected' : ''}>A mensagem é exatamente a palavra</option></select></label></div>
    <label class="campo"><span>Palavras (separe por vírgula)</span><textarea id="rPalavras" rows="2" placeholder="acesso, link, não consigo entrar">${esc(r.palavras.join(', '))}</textarea></label>`}
    <div class="form-grade">
      ${saud ? `<label class="campo"><span>Mandar de novo depois de quantos dias sem conversa</span><input id="rDias" type="number" min="0" max="365" value="${r.dias_sem_conversa}"><small>0 = só na primeira vez que a pessoa fala com o número</small></label>`
        : `<label class="campo"><span>Não repetir para a mesma pessoa por</span><select id="rRepetir">${[[0, 'Sempre responder'], [1, '1 hora'], [6, '6 horas'], [24, '24 horas'], [72, '3 dias'], [168, '7 dias']].map(([v, t]) => `<option value="${v}" ${v === r.repetir_horas ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`}
      <label class="campo"><span>Em quais números</span><select id="rNumeros"><option value="">Todos os números</option>${numeros.map((n) => `<option value="${n.id}" ${r.numeros?.length === 1 && r.numeros[0] === n.id ? 'selected' : ''}>Só ${esc(n.nome)}</option>`).join('')}</select></label>
    </div>
    <label class="manter" style="margin-bottom:12px"><input type="checkbox" id="rAtivo" ${r.ativo ? 'checked' : ''}><span class="caixa"></span>Ligada</label>
    <div id="rPassos"></div>
    <div class="teste-linha"><input id="rTel" inputmode="tel" placeholder="Seu WhatsApp para testar (DDD + número)" value="${esc(localStorage.getItem('pulsar_tel_teste') || '')}"><button class="btn" id="rTestar">${icone('play')}Testar no meu WhatsApp</button></div>
    <div class="modal-botoes">${novo || saud ? '' : `<button class="btn perigo" id="rApagar" style="margin-right:auto">${icone('lixo')}Apagar</button>`}<button class="btn" id="rCancelar">Cancelar</button><button class="btn primario" id="rSalvar">Salvar</button></div>`)
  $('#modalCaixa').classList.add('larga')
  editorPassos(passos, $('#rPassos'), null, ['{nome}', '{produto}', '{email}'])
  $('#rCancelar').onclick = fecharModal
  $('#rTestar').onclick = async () => {
    const tel = $('#rTel').value; localStorage.setItem('pulsar_tel_teste', tel)
    try { await api('POST', '/api/respostas/teste', { telefone: tel, passos }); aviso('Teste na fila. Chega em alguns segundos.') } catch (e) { aviso(e.message, 'erro') }
  }
  $('#rApagar')?.addEventListener('click', async () => {
    if (!await confirmar('Apagar palavra-chave?', `"${r.nome}" deixa de responder.`, 'Apagar')) return
    await api('DELETE', `/api/respostas/${r.id}`); desenharRespostas()
  })
  $('#rSalvar').onclick = async () => {
    const corpo = {
      nome: saud ? r.nome : $('#rNome').value, palavras: saud ? [] : $('#rPalavras').value.split(','), modo: saud ? 'contem' : $('#rModo').value,
      passos, ativo: $('#rAtivo').checked, numeros: $('#rNumeros').value ? [Number($('#rNumeros').value)] : null,
      repetir_horas: saud ? 0 : Number($('#rRepetir').value), dias_sem_conversa: saud ? Number($('#rDias').value) : 0
    }
    try { await api(novo ? 'POST' : 'PUT', novo ? '/api/respostas' : `/api/respostas/${r.id}`, corpo); fecharModal(); aviso('Resposta salva'); desenharRespostas() } catch (e) { aviso(e.message, 'erro') }
  }
}

// ===================== GOOGLE CONTATOS (dentro de Ajustes) =====================
export async function secaoGoogle(alvo) {
  let g
  try { g = await api('GET', '/api/google') } catch (e) { alvo.innerHTML = ''; return }
  const n = (x) => Number(x || 0).toLocaleString('pt-BR')
  const params = new URLSearchParams(location.hash.split('?')[1] || '')
  if (params.get('google')) {
    const st = params.get('google')
    aviso(st === 'ok' ? 'Conta Google conectada' : st === 'cancelado' ? 'Conexão com o Google cancelada' : 'Erro do Google: ' + (params.get('msg') || ''), st === 'ok' ? 'ok' : 'erro')
    history.replaceState(null, '', '#/ajustes')
  }
  alvo.innerHTML = `<div class="secao-titulo">${icone('usuario')}<h2>Google Contatos</h2>${g.conectado ? `<span class="espaco"></span><span class="pilula conectado"><i></i>Conectado</span>` : ''}</div>
    ${!g.configurado ? `
      <p class="secao-sub">Salva sozinho no seu Google Contatos (marcador "Pulsar") quem responde "Sim" no disparo e quem manda mensagem. Precisa de uma chave do Google, criada uma vez no Google Cloud. Cole aqui o <b>ID do cliente</b> e a <b>chave secreta</b>.</p>
      <div class="url-linha"><b>Endereço de retorno</b><code>${esc(g.redirect_uri)}</code><button class="btn pequeno" data-copiar-g="${esc(g.redirect_uri)}">${icone('copiar')}Copiar</button></div>
      <form id="fGoogle" class="form-grade" style="margin-top:12px">
        <label class="campo"><span>ID do cliente</span><input name="client_id" autocomplete="off" placeholder="....apps.googleusercontent.com"></label>
        <label class="campo"><span>Chave secreta do cliente</span><input name="client_secret" type="password" autocomplete="off"></label>
        <div class="modal-botoes" style="grid-column:1/-1;margin:0"><button class="btn primario">Salvar chave</button></div></form>`
    : !g.conectado ? `
      <p class="secao-sub">Chave salva. Agora conecte a conta Google onde os contatos vão ficar (faça login e permita "contatos").${g.erro ? `<br><span style="color:var(--rosa)">${esc(g.erro)}</span>` : ''}</p>
      <div class="modal-botoes" style="justify-content:flex-start"><a class="btn primario" href="/api/google/conectar">${icone('link')}Conectar conta Google</a><button class="btn" id="gTrocar">Trocar chave</button></div>`
    : `
      <p class="secao-sub">Salvando em <b>${esc(g.email || 'sua conta Google')}</b>, no marcador "Pulsar".${g.erro ? `<br><span style="color:var(--rosa)">Último erro: ${esc(g.erro)}</span>` : ''}</p>
      <div class="resultado-import" style="max-width:520px"><div class="mini"><b>${n(g.salvos)}</b><span>salvos (de ${n(g.limite)})</span></div><div class="mini"><b>${n(g.pendentes)}</b><span>na fila</span></div><div class="mini"><b>${n(g.erros)}</b><span>com erro</span></div></div>
      ${g.salvos > g.limite * 0.9 ? `<p class="secao-sub" style="color:var(--ambar)">Perto do limite de ${n(g.limite)} contatos do Google. Depois disso, conecte outra conta Google.</p>` : ''}
      <label class="manter"><input type="checkbox" id="gAtivo" ${g.ativo ? 'checked' : ''}><span class="caixa"></span>Salvar contatos automaticamente</label>
      <label class="manter"><input type="checkbox" id="gDisparo" ${g.salvar_disparo ? 'checked' : ''}><span class="caixa"></span>Quem responde o disparo (menos "Não")</label>
      <label class="manter"><input type="checkbox" id="gResposta" ${g.salvar_resposta ? 'checked' : ''}><span class="caixa"></span>Quem manda qualquer mensagem (menos SAIR)</label>
      <div class="modal-botoes" style="justify-content:flex-start;flex-wrap:wrap">
        <button class="btn" id="gAntigas">${icone('fila')}Salvar também quem já conversou</button>
        ${g.erros ? `<button class="btn" id="gRepetir">${icone('recarregar')}Tentar os erros de novo</button>` : ''}
        <button class="btn perigo" id="gSair">${icone('desligar')}Desconectar</button></div>`}`
  alvo.querySelectorAll('[data-copiar-g]').forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copiarG).catch(() => {}); aviso('Copiado') })
  $('#fGoogle')?.addEventListener('submit', async (e) => {
    e.preventDefault()
    try { await api('PUT', '/api/google/credenciais', Object.fromEntries(new FormData(e.target))); aviso('Chave salva'); secaoGoogle(alvo) } catch (err) { aviso(err.message, 'erro') }
  })
  $('#gTrocar')?.addEventListener('click', async () => { await api('DELETE', '/api/google/credenciais'); secaoGoogle(alvo) })
  const opcoes = async () => { try { await api('PUT', '/api/google/opcoes', { ativo: $('#gAtivo').checked, salvar_disparo: $('#gDisparo').checked, salvar_resposta: $('#gResposta').checked }); aviso('Salvo') } catch (e) { aviso(e.message, 'erro') } }
  ;['#gAtivo', '#gDisparo', '#gResposta'].forEach((s) => $(s)?.addEventListener('change', opcoes))
  $('#gAntigas')?.addEventListener('click', async () => { const r = await api('POST', '/api/google/antigas'); aviso(`${n(r.marcados)} contatos entraram na fila do Google`); secaoGoogle(alvo) })
  $('#gRepetir')?.addEventListener('click', async () => { await api('POST', '/api/google/repetir'); secaoGoogle(alvo) })
  $('#gSair')?.addEventListener('click', async () => {
    if (!await confirmar('Desconectar o Google?', 'O Pulsar para de salvar contatos. Os que já foram salvos continuam no seu Google Contatos.', 'Desconectar')) return
    await api('POST', '/api/google/desconectar'); secaoGoogle(alvo)
  })
}
