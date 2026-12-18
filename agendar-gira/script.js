import {
    supabase,
    exigirSessao,
    realizarLogoutGlobal,
    mostrarToast,
    formatarDataBR,
    dataHoje,
    mesesNomesCompletos,
    estaOnline
} from '../shared/config.js';

const adminAtivo = exigirSessao(true);
const CHAVE_TEMA_ADMIN = 'oya_admin_theme';

let girasCacheLocal = [];
let escalasCacheLocal = [];
let presencasCacheLocal = [];
let avisosCacheLocal = [];
let filhosCacheLocal = [];

let filtroTextoGiras = '';
let filtroMesGiras = 'TODOS';
let timerRealtime = null;
let colunaValidadeAvisosSuportada = true;

function obterTemaAtual() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    try {
        return localStorage.getItem(CHAVE_TEMA_ADMIN) === 'dark' ? 'dark' : 'light';
    } catch {
        return 'light';
    }
}

function sincronizarControleTema(tema) {
    const isDark = tema === 'dark';
    document.documentElement.setAttribute('data-theme', tema);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
        metaTheme.setAttribute('content', isDark ? '#171419' : '#641629');
    }

    const icones = ['icone-tema-header', 'icone-tema-mobile'];
    icones.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.className = isDark ? 'fa-regular fa-sun' : 'fa-regular fa-moon';
    });

    const label = document.getElementById('label-tema-header');
    if (label) label.textContent = isDark ? 'Modo Claro' : 'Modo Escuro';

    ['btn-tema-header', 'btn-tema-mobile'].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) {
            btn.setAttribute('aria-pressed', String(isDark));
            btn.setAttribute('title', isDark ? 'Ativar Modo Claro' : 'Ativar Modo Escuro');
        }
    });
}

export function aplicarTemaAdmin(tema) {
    const normalizado = tema === 'dark' ? 'dark' : 'light';
    try {
        localStorage.setItem(CHAVE_TEMA_ADMIN, normalizado);
    } catch {
        // Ignora indisponibilidade de storage
    }
    sincronizarControleTema(normalizado);
}

export function alternarTemaAdmin() {
    const proximo = obterTemaAtual() === 'dark' ? 'light' : 'dark';
    aplicarTemaAdmin(proximo);
}

export function abrirDrawerAdmin() {
    const drawer = document.getElementById('drawer-admin-mobile');
    const backdrop = document.getElementById('drawer-backdrop');
    const btn = document.getElementById('btn-menu-hamburguer');

    if (backdrop) backdrop.classList.remove('hidden');
    if (drawer) {
        drawer.classList.add('is-open');
        drawer.setAttribute('aria-hidden', 'false');
    }
    if (btn) btn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
}

export function fecharDrawerAdmin() {
    const drawer = document.getElementById('drawer-admin-mobile');
    const backdrop = document.getElementById('drawer-backdrop');
    const btn = document.getElementById('btn-menu-hamburguer');

    if (drawer) {
        drawer.classList.remove('is-open');
        drawer.setAttribute('aria-hidden', 'true');
    }
    if (backdrop) backdrop.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
}

function sincronizarBadgesDrawer() {
    const pares = [
        ['badge-oracao-admin', 'badge-oracao-drawer'],
        ['badge-doacoes-admin', 'badge-doacoes-drawer'],
        ['badge-comprovantes-menu', 'badge-comprovantes-drawer']
    ];
    pares.forEach(([origemId, destinoId]) => {
        const origem = document.getElementById(origemId);
        const destino = document.getElementById(destinoId);
        if (!origem || !destino) return;
        destino.textContent = origem.textContent;
        destino.classList.toggle('hidden', origem.classList.contains('hidden'));
    });
}

function escapeHtml(texto) {
    return String(texto ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function normalizar(texto) {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function formatarDataSegura(iso) {
    if (!iso) return 'Sem data';
    const limpo = String(iso).slice(0, 10);
    if (typeof formatarDataBR === 'function') {
        const formatada = formatarDataBR(limpo);
        if (formatada && formatada !== '—') return formatada;
    }
    const partes = limpo.split('-');
    return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : iso;
}

function obterDataLocalISO() {
    if (typeof dataHoje === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dataHoje)) {
        return dataHoje;
    }
    const agora = new Date();
    const ano = agora.getFullYear();
    const mes = String(agora.getMonth() + 1).padStart(2, '0');
    const dia = String(agora.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

function extrairColunaAusente(err) {
    const msg = String(err?.message || '');
    const match = msg.match(/Could not find the '([^']+)' column/i);
    return match ? match[1] : null;
}

async function gravarComFallbackColunas(tabela, payload, editId = '') {
    let dados = { ...payload };
    let ultimaResposta = null;

    for (let tentativa = 0; tentativa < 8; tentativa++) {
        ultimaResposta = editId
            ? await supabase.from(tabela).update(dados).eq('id', editId).select()
            : await supabase.from(tabela).insert([dados]).select();

        if (!ultimaResposta.error) return ultimaResposta;

        const colunaFaltante = extrairColunaAusente(ultimaResposta.error);
        if (!colunaFaltante || !(colunaFaltante in dados)) {
            return ultimaResposta;
        }
        delete dados[colunaFaltante];
    }

    return ultimaResposta;
}

export function atualizarResumoGira() {
    const inputLinha = document.getElementById('gira-template');
    const inputRoupa = document.getElementById('gira-roupa');
    if (!inputLinha || !inputRoupa) return;

    const linha = normalizar(inputLinha.value);
    if (!linha) return;

    const atualRoupa = String(inputRoupa.value || '').trim();
    if (!atualRoupa || atualRoupa === 'Branca') {
        if (linha.includes('exu') || linha.includes('pombagira')) {
            inputRoupa.value = 'Preta e Vermelha ou Branca';
        } else if (linha.includes('caboclo')) {
            inputRoupa.value = 'Branca com guia de Caboclo';
        } else if (linha.includes('preto velho')) {
            inputRoupa.value = 'Branca';
        }
    }
}

function resetarFormularioGira() {
    const form = document.getElementById('form-agendar-gira');
    if (form) form.reset();

    const editId = document.getElementById('gira-edit-id');
    const titulo = document.getElementById('titulo-form-gira');
    const labelBtn = document.getElementById('label-btn-salvar-gira');
    const btnCancelar = document.getElementById('btn-cancelar-edicao-gira');
    const abertura = document.getElementById('gira-abertura');
    const fechamento = document.getElementById('gira-fechamento');
    const roupa = document.getElementById('gira-roupa');

    if (editId) editId.value = '';
    if (titulo) titulo.textContent = 'Calendário Oficial';
    if (labelBtn) labelBtn.textContent = 'Publicar Agendamento no Calendário';
    if (btnCancelar) btnCancelar.classList.add('hidden');
    if (abertura) abertura.value = '19:00';
    if (fechamento) fechamento.value = '22:00';
    if (roupa) roupa.value = 'Branca';
}

export function cancelarEdicaoGira() {
    resetarFormularioGira();
}

export async function salvarGira(event) {
    event.preventDefault();

    if (!estaOnline()) {
        mostrarToast('Sem conexão', 'Aguarde a internet voltar para gravar a gira.', 'aviso');
        return;
    }

    const editId = document.getElementById('gira-edit-id')?.value?.trim() || '';
    const data = document.getElementById('gira-data')?.value || '';
    const linhaTrabalho = document.getElementById('gira-template')?.value?.trim() || '';
    const horarioInicio = String(document.getElementById('gira-abertura')?.value || '').trim() || '19:00';
    const horarioFim = String(document.getElementById('gira-fechamento')?.value || '').trim() || '22:00';
    const roupa = document.getElementById('gira-roupa')?.value?.trim() || 'Branca';
    const banhoPreceito = document.getElementById('gira-banho')?.value?.trim() || '';

    if (!data || !linhaTrabalho) {
        mostrarToast('Campos obrigatórios', 'Preencha a data e a linha de trabalho.', 'aviso');
        return;
    }

    const btnSalvar = document.getElementById('btn-salvar-gira');
    if (btnSalvar) btnSalvar.disabled = true;

    const payload = {
        data,
        linha_trabalho: linhaTrabalho,
        horario_abertura: horarioInicio,
        horario_fechamento: horarioFim,
        horario_inicio: horarioInicio,
        horario_fim: horarioFim,
        roupa,
        banho_preceito: banhoPreceito
    };

    try {
        const resposta = await gravarComFallbackColunas('giras', payload, editId);
        if (resposta.error) throw resposta.error;

        mostrarToast(
            editId ? 'Gira atualizada' : 'Gira publicada',
            `${linhaTrabalho} em ${formatarDataSegura(data)}.`,
            'sucesso'
        );
        resetarFormularioGira();
        await carregarGirasAdmin();
    } catch (err) {
        console.error('Erro ao salvar gira:', err);
        mostrarToast('Erro ao gravar', err?.message || 'Não foi possível salvar a gira.', 'erro');
    } finally {
        if (btnSalvar) btnSalvar.disabled = false;
    }
}

export function editarGira(id) {
    const gira = girasCacheLocal.find((g) => String(g.id) === String(id));
    if (!gira) return;

    document.getElementById('gira-edit-id').value = gira.id;
    document.getElementById('gira-data').value = String(gira.data || '').slice(0, 10);
    document.getElementById('gira-template').value = gira.linha_trabalho || '';
    document.getElementById('gira-abertura').value =
        String(gira.horario_abertura || gira.horario_inicio || '19:00').slice(0, 5);
    document.getElementById('gira-fechamento').value =
        String(gira.horario_fechamento || gira.horario_fim || '22:00').slice(0, 5);
    document.getElementById('gira-roupa').value = gira.roupa || 'Branca';
    document.getElementById('gira-banho').value = gira.banho_preceito || '';

    document.getElementById('titulo-form-gira').textContent = 'Editar Gira Agendada';
    document.getElementById('label-btn-salvar-gira').textContent = 'Guardar Alterações da Gira';
    document.getElementById('btn-cancelar-edicao-gira')?.classList.remove('hidden');
    document.getElementById('form-gira')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export async function excluirGira(id) {
    if (!estaOnline()) {
        mostrarToast('Sem conexão', 'Aguarde a internet voltar para excluir.', 'aviso');
        return;
    }
    if (!window.confirm('Deseja realmente excluir esta gira do calendário?')) return;

    try {
        const { error } = await supabase.from('giras').delete().eq('id', id);
        if (error) throw error;
        mostrarToast('Gira removida', 'O agendamento foi excluído.', 'sucesso');
        await carregarGirasAdmin();
    } catch (err) {
        console.error('Erro ao excluir gira:', err);
        mostrarToast('Erro ao excluir', err?.message || 'Não foi possível excluir a gira.', 'erro');
    }
}

function resetarFormularioAviso() {
    const form = document.getElementById('form-criar-aviso');
    if (form) form.reset();

    const editId = document.getElementById('aviso-edit-id');
    const titulo = document.getElementById('titulo-form-aviso');
    const labelBtn = document.getElementById('label-btn-salvar-aviso');
    const btnCancelar = document.getElementById('btn-cancelar-edicao-aviso');

    if (editId) editId.value = '';
    if (titulo) titulo.textContent = 'Mural da Corrente';
    if (labelBtn) labelBtn.textContent = 'Distribuir Comunicado';
    if (btnCancelar) btnCancelar.classList.add('hidden');
}

export function cancelarEdicaoAviso() {
    resetarFormularioAviso();
}

export async function salvarAviso(event) {
    event.preventDefault();

    if (!estaOnline()) {
        mostrarToast('Sem conexão', 'Aguarde a internet voltar para publicar o aviso.', 'aviso');
        return;
    }

    const editId = document.getElementById('aviso-edit-id')?.value?.trim() || '';
    const validade = document.getElementById('aviso-validade')?.value || '';
    const tipo = document.getElementById('aviso-tipo')?.value || 'normal';
    const titulo = document.getElementById('aviso-titulo')?.value?.trim() || '';
    const mensagem = document.getElementById('aviso-mensagem')?.value?.trim() || '';

    if (!validade || !titulo || !mensagem) {
        mostrarToast('Campos obrigatórios', 'Preencha validade, título e mensagem.', 'aviso');
        return;
    }

    const btnSalvar = document.getElementById('btn-salvar-aviso');
    if (btnSalvar) btnSalvar.disabled = true;

    const payload = { validade, tipo, titulo, mensagem };

    try {
        const resposta = await gravarComFallbackColunas('avisos', payload, editId);
        if (resposta.error) throw resposta.error;

        if (!('validade' in (resposta.data?.[0] || {})) && validade) {
            colunaValidadeAvisosSuportada = false;
        }

        mostrarToast(
            editId ? 'Comunicado atualizado' : 'Comunicado publicado',
            titulo,
            'sucesso'
        );
        resetarFormularioAviso();
        await carregarAvisosAdmin();
    } catch (err) {
        console.error('Erro ao salvar aviso:', err);
        mostrarToast('Erro ao gravar', err?.message || 'Não foi possível salvar o aviso.', 'erro');
    } finally {
        if (btnSalvar) btnSalvar.disabled = false;
    }
}

export function editarAviso(id) {
    const aviso = avisosCacheLocal.find((a) => String(a.id) === String(id));
    if (!aviso) return;

    document.getElementById('aviso-edit-id').value = aviso.id;
    document.getElementById('aviso-validade').value = String(aviso.validade || '').slice(0, 10);
    document.getElementById('aviso-tipo').value = aviso.tipo || 'normal';
    document.getElementById('aviso-titulo').value = aviso.titulo || '';
    document.getElementById('aviso-mensagem').value = aviso.mensagem || '';

    document.getElementById('titulo-form-aviso').textContent = 'Editar Comunicado';
    document.getElementById('label-btn-salvar-aviso').textContent = 'Guardar Comunicado';
    document.getElementById('btn-cancelar-edicao-aviso')?.classList.remove('hidden');
}

export async function excluirAviso(id) {
    if (!estaOnline()) {
        mostrarToast('Sem conexão', 'Aguarde a internet voltar para excluir.', 'aviso');
        return;
    }
    if (!window.confirm('Deseja remover este comunicado do mural?')) return;

    try {
        const { error } = await supabase.from('avisos').delete().eq('id', id);
        if (error) throw error;
        mostrarToast('Aviso removido', 'O comunicado saiu do mural.', 'sucesso');
        await carregarAvisosAdmin();
    } catch (err) {
        console.error('Erro ao excluir aviso:', err);
        mostrarToast('Erro ao excluir', err?.message || 'Não foi possível excluir o aviso.', 'erro');
    }
}

function renderizarAvisosAdmin() {
    const lista = document.getElementById('admin-lista-avisos');
    if (!lista) return;

    if (!avisosCacheLocal.length) {
        lista.innerHTML = '<p class="text-xs text-slate-500 py-2">Nenhum comunicado ativo no mural.</p>';
        return;
    }

    lista.innerHTML = avisosCacheLocal.map((av) => `
        <div class="aviso-item-card">
            <div class="aviso-item-top">
                <div class="aviso-item-meta">
                    <span class="oya-card-tag text-[11px] font-bold uppercase">${escapeHtml(av.tipo || 'normal')}</span>
                    ${av.validade ? `<span class="text-xs text-slate-500">Até ${escapeHtml(formatarDataSegura(av.validade))}</span>` : ''}
                </div>
                <div class="aviso-item-actions">
                    <button type="button" onclick="editarAviso('${escapeHtml(av.id)}')" class="oya-btn oya-btn-secondary oya-btn-sm" title="Editar comunicado">
                        <i class="fa-regular fa-pen-to-square" aria-hidden="true"></i>
                        <span>Editar</span>
                    </button>
                    <button type="button" onclick="excluirAviso('${escapeHtml(av.id)}')" class="oya-btn oya-btn-secondary oya-btn-sm oya-btn-danger-outline" title="Excluir comunicado">
                        <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
                        <span>Excluir</span>
                    </button>
                </div>
            </div>
            <div>
                <p class="aviso-item-title">${escapeHtml(av.titulo)}</p>
                <p class="aviso-item-msg">${escapeHtml(av.mensagem)}</p>
            </div>
        </div>
    `).join('');
}

export async function carregarAvisosAdmin() {
    const lista = document.getElementById('admin-lista-avisos');
    if (!lista) return;

    const hoje = obterDataLocalISO();
    try {
        let resposta;
        if (colunaValidadeAvisosSuportada) {
            resposta = await supabase
                .from('avisos')
                .select('*')
                .gte('validade', hoje)
                .order('validade', { ascending: true });

            if (resposta.error && extrairColunaAusente(resposta.error) === 'validade') {
                colunaValidadeAvisosSuportada = false;
                resposta = await supabase.from('avisos').select('*').order('id', { ascending: false });
            }
        } else {
            resposta = await supabase.from('avisos').select('*').order('id', { ascending: false });
        }

        if (resposta.error) throw resposta.error;
        avisosCacheLocal = resposta.data || [];
        renderizarAvisosAdmin();
    } catch (err) {
        console.error('Erro ao carregar avisos:', err);
        avisosCacheLocal = [];
        lista.innerHTML = '<p class="text-xs gira-erro py-2 px-3 rounded-lg">Não foi possível carregar os avisos.</p>';
    }
}

function atualizarOpcoesMesGiras() {
    const select = document.getElementById('filtro-giras-mes');
    if (!select) return;

    const mesesEncontrados = new Set();
    girasCacheLocal.forEach((g) => {
        const iso = String(g.data || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
            mesesEncontrados.add(iso.slice(0, 7));
        }
    });

    const ordenados = [...mesesEncontrados].sort();
    const valorAtual = ordenados.includes(filtroMesGiras) ? filtroMesGiras : 'TODOS';
    filtroMesGiras = valorAtual;

    select.innerHTML = '<option value="TODOS">Todos os Meses</option>' + ordenados.map((ym) => {
        const [ano, mesNum] = ym.split('-');
        const nomeMes = mesesNomesCompletos[Number(mesNum) - 1] || mesNum;
        return `<option value="${escapeHtml(ym)}">${escapeHtml(nomeMes)} / ${escapeHtml(ano)}</option>`;
    }).join('');

    select.value = valorAtual;
}

function renderizarResumoProximaGira() {
    const alvo = document.getElementById('resumo-proxima-gira-corpo');
    if (!alvo) return;

    const gira = girasCacheLocal[0];
    if (!gira) {
        alvo.innerHTML = '<span class="text-xs text-slate-500">Nenhuma gira publicada a partir de hoje.</span>';
        return;
    }

    const presencasGira = presencasCacheLocal.filter((p) => String(p.gira_id) === String(gira.id));
    const confirmados = presencasGira.filter((p) => p.status === 'presente').length;
    const ausentes = presencasGira.filter((p) => p.status === 'ausente').length;
    const inicio = String(gira.horario_abertura || gira.horario_inicio || '19:00').slice(0, 5);
    const fim = String(gira.horario_fechamento || gira.horario_fim || '22:00').slice(0, 5);

    alvo.innerHTML = `
        <div class="oya-next-meta">
            <span class="oya-next-title">${escapeHtml(gira.linha_trabalho || 'Gira da Casa')}</span>
            <span class="oya-next-sub">${escapeHtml(formatarDataSegura(gira.data))} &bull; ${escapeHtml(inicio)} – ${escapeHtml(fim)} &bull; Farda: ${escapeHtml(gira.roupa || 'Branca')}</span>
        </div>
        <div class="gira-presencas-barra">
            <span class="pres-stat"><span class="pres-dot pres-dot-ok"></span><strong>${confirmados}</strong> conf.</span>
            <span class="pres-stat"><span class="pres-dot pres-dot-aus"></span><strong>${ausentes}</strong> aus.</span>
        </div>
    `;
}

function renderizarGirasCacheAdmin() {
    const container = document.getElementById('container-giras-admin');
    const resumo = document.getElementById('resumo-filtro-giras');
    const btnLimpar = document.getElementById('btn-limpar-filtro-giras');
    if (!container) return;

    renderizarResumoProximaGira();

    const termo = normalizar(filtroTextoGiras);
    const temFiltro = Boolean(termo) || filtroMesGiras !== 'TODOS';
    if (btnLimpar) btnLimpar.classList.toggle('hidden', !temFiltro);

    const filtradas = girasCacheLocal.filter((gira) => {
        const iso = String(gira.data || '').slice(0, 10);
        if (filtroMesGiras !== 'TODOS' && !iso.startsWith(filtroMesGiras)) {
            return false;
        }
        if (!termo) return true;

        const dataBR = formatarDataSegura(iso);
        const mesIdx = Number(iso.slice(5, 7)) - 1;
        const nomeMes = mesesNomesCompletos[mesIdx] || '';
        const inicio = gira.horario_abertura || gira.horario_inicio || '';
        const fim = gira.horario_fechamento || gira.horario_fim || '';
        const alvo = normalizar([
            gira.linha_trabalho,
            gira.roupa,
            gira.banho_preceito,
            inicio,
            fim,
            iso,
            dataBR,
            nomeMes
        ].join(' '));

        return alvo.includes(termo);
    });

    if (resumo) {
        if (temFiltro) {
            resumo.textContent = `A exibir ${filtradas.length} de ${girasCacheLocal.length} gira(s) agendada(s).`;
            resumo.classList.remove('hidden');
        } else {
            resumo.textContent = '';
            resumo.classList.add('hidden');
        }
    }

    if (!filtradas.length) {
        container.innerHTML = `
            <div class="giras-vazio">
                <p class="text-sm font-bold text-slate-900">
                    ${temFiltro ? 'Nenhuma gira encontrada para o filtro aplicado.' : 'Nenhuma gira agendada a partir de hoje.'}
                </p>
                <p class="text-xs text-slate-500 mt-1">Use o formulário acima para publicar um novo trabalho no calendário.</p>
            </div>`;
        return;
    }

    const cardsHtml = filtradas.map((gira, idx) => {
        const presencasGira = presencasCacheLocal.filter((p) => String(p.gira_id) === String(gira.id));
        const confirmados = presencasGira.filter((p) => p.status === 'presente').length;
        const ausentes = presencasGira.filter((p) => p.status === 'ausente').length;
        const pendentes = Math.max(0, filhosCacheLocal.length - confirmados - ausentes);
        const total = Math.max(1, confirmados + ausentes + pendentes);
        const pctOk = (confirmados / total) * 100;
        const pctAus = (ausentes / total) * 100;

        const inicio = String(gira.horario_abertura || gira.horario_inicio || '19:00').slice(0, 5);
        const fim = String(gira.horario_fechamento || gira.horario_fim || '22:00').slice(0, 5);
        const isProxima = idx === 0 && !temFiltro;

        return `
            <article class="gira-card ${isProxima ? 'gira-card--proxima' : ''}">
                <div>
                    <div class="gira-card-top">
                        <div class="gira-data-grupo">
                            <span class="gira-data-principal">${escapeHtml(formatarDataSegura(gira.data))}</span>
                            <span class="gira-hora-destaque">${escapeHtml(inicio)} – ${escapeHtml(fim)}</span>
                        </div>
                        ${isProxima ? '<span class="gira-tag-proxima">Próxima Gira</span>' : ''}
                    </div>

                    <h4 class="gira-linha-titulo">${escapeHtml(gira.linha_trabalho || 'Gira da Casa')}</h4>

                    <div class="gira-meta-lista">
                        <div class="gira-meta-item"><strong>Farda:</strong> ${escapeHtml(gira.roupa || 'Branca')}</div>
                        ${gira.banho_preceito ? `<div class="gira-meta-item"><strong>Preceito:</strong> ${escapeHtml(gira.banho_preceito)}</div>` : ''}
                    </div>
                </div>

                <div class="gira-presencas-wrap">
                    <div class="gira-presencas-barra">
                        <span class="pres-stat"><span class="pres-dot pres-dot-ok"></span><strong>${confirmados}</strong> confirmados</span>
                        <span class="pres-stat"><span class="pres-dot pres-dot-aus"></span><strong>${ausentes}</strong> ausências</span>
                        <span class="pres-stat"><span class="pres-dot pres-dot-pend"></span><strong>${pendentes}</strong> pendentes</span>
                    </div>
                    <div class="pres-meter" aria-hidden="true">
                        <div class="pres-meter-ok" style="width:${pctOk}%"></div>
                        <div class="pres-meter-aus" style="width:${pctAus}%"></div>
                    </div>
                </div>

                <div class="gira-card-acoes">
                    <button type="button" onclick="abrirModalPresencasAdmin('${escapeHtml(gira.id)}')" class="oya-btn oya-btn-primary oya-btn-sm">
                        <i class="fa-regular fa-list-check" aria-hidden="true"></i>
                        <span>Ver Lista de Presença</span>
                    </button>
                    <div class="gira-acoes-secundarias">
                        <button type="button" onclick="editarGira('${escapeHtml(gira.id)}')" class="oya-btn oya-btn-secondary oya-btn-sm" title="Editar gira">
                            <i class="fa-regular fa-pen-to-square" aria-hidden="true"></i>
                            <span>Editar</span>
                        </button>
                        <button type="button" onclick="excluirGira('${escapeHtml(gira.id)}')" class="oya-btn oya-btn-secondary oya-btn-sm oya-btn-danger-outline" title="Excluir gira">
                            <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
                            <span>Excluir</span>
                        </button>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    const classeSingle = filtradas.length === 1 ? ' is-single' : '';
    container.innerHTML = `<div class="giras-grid-cards${classeSingle}">${cardsHtml}</div>`;
}

export function filtrarGirasAdmin() {
    filtroTextoGiras = document.getElementById('filtro-giras-busca')?.value || '';
    filtroMesGiras = document.getElementById('filtro-giras-mes')?.value || 'TODOS';
    renderizarGirasCacheAdmin();
}

export function limparFiltrosGirasAdmin() {
    const busca = document.getElementById('filtro-giras-busca');
    const mes = document.getElementById('filtro-giras-mes');
    if (busca) busca.value = '';
    if (mes) mes.value = 'TODOS';
    filtroTextoGiras = '';
    filtroMesGiras = 'TODOS';
    renderizarGirasCacheAdmin();
}

export async function carregarGirasAdmin() {
    const containerAdmin = document.getElementById('container-giras-admin');
    if (!containerAdmin) return;

    const hoje = obterDataLocalISO();

    try {
        const [resGiras, resEscalas, resPresencas, resFilhos] = await Promise.all([
            supabase.from('giras').select('*').gte('data', hoje).order('data', { ascending: true }),
            supabase.from('escala_gira').select('*').order('funcao', { ascending: true }),
            supabase.from('presencas_gira').select('*'),
            supabase.from('filhos').select('id, nome').order('nome', { ascending: true })
        ]);

        if (resGiras.error) throw resGiras.error;

        girasCacheLocal = resGiras.data || [];
        escalasCacheLocal = resEscalas.error ? [] : (resEscalas.data || []);
        presencasCacheLocal = resPresencas.error ? [] : (resPresencas.data || []);
        filhosCacheLocal = resFilhos.error ? [] : (resFilhos.data || []);

        atualizarOpcoesMesGiras();
        renderizarGirasCacheAdmin();
    } catch (err) {
        console.error('Erro ao carregar giras:', err);
        containerAdmin.innerHTML = `
            <div class="giras-vazio gira-erro">
                Não foi possível carregar o calendário (${escapeHtml(err?.message || 'erro de rede/RLS')}).
                <div class="mt-3">
                    <button type="button" onclick="carregarGirasAdmin()" class="oya-btn oya-btn-primary oya-btn-sm">
                        <i class="fa-solid fa-rotate-right" aria-hidden="true"></i>
                        <span>Tentar novamente</span>
                    </button>
                </div>
            </div>`;
    }
}

export function abrirModalPresencasAdmin(giraId) {
    const modal = document.getElementById('modal-presencas-admin');
    if (!modal) return;

    const gira = girasCacheLocal.find((g) => String(g.id) === String(giraId));
    const titulo = document.getElementById('modal-pres-admin-titulo');
    if (titulo) {
        titulo.textContent = gira
            ? `${gira.linha_trabalho || 'Gira'} — ${formatarDataSegura(gira.data)}`
            : 'Lista de Presença da Gira';
    }

    const registros = presencasCacheLocal.filter((p) => String(p.gira_id) === String(giraId));
    const presentes = registros.filter((p) => p.status === 'presente');
    const ausentes = registros.filter((p) => p.status === 'ausente');

    const respondidosIds = new Set(registros.map((p) => String(p.filho_id)));
    const pendentes = filhosCacheLocal.filter((f) => !respondidosIds.has(String(f.id)));

    const contPresentes = document.getElementById('cont-admin-presentes');
    const contAusentes = document.getElementById('cont-admin-ausentes');
    const contPendentes = document.getElementById('cont-admin-pendentes');
    if (contPresentes) contPresentes.textContent = String(presentes.length);
    if (contAusentes) contAusentes.textContent = String(ausentes.length);
    if (contPendentes) contPendentes.textContent = String(pendentes.length);

    const elConf = document.getElementById('lista-admin-confirmados');
    const elAus = document.getElementById('lista-admin-ausentes');
    const elPend = document.getElementById('lista-admin-pendentes');

    if (elConf) {
        elConf.innerHTML = presentes.length
            ? presentes.map((p) => `
                <div class="modal-pres-ok">
                    ${escapeHtml(p.filho_nome || 'Médium')}
                </div>`).join('')
            : '<p class="text-xs text-slate-500">Nenhuma confirmação até ao momento.</p>';
    }

    if (elAus) {
        elAus.innerHTML = ausentes.length
            ? ausentes.map((p) => `
                <div class="modal-pres-aus">
                    <p class="font-bold">${escapeHtml(p.filho_nome || 'Médium')}</p>
                    ${p.justificativa ? `<p class="text-slate-500 mt-1">${escapeHtml(p.justificativa)}</p>` : ''}
                </div>`).join('')
            : '<p class="text-xs text-slate-500">Nenhuma ausência registada.</p>';
    }

    if (elPend) {
        elPend.innerHTML = pendentes.length
            ? pendentes.map((f) => `
                <span class="modal-pres-pend">
                    ${escapeHtml(f.nome)}
                </span>`).join('')
            : '<p class="text-xs text-slate-500">Todos os médiuns responderam.</p>';
    }

    modal.classList.remove('hidden');
}

export function fecharModalPresencasAdmin() {
    document.getElementById('modal-presencas-admin')?.classList.add('hidden');
}

export async function gerarResumoSemanalWhatsApp() {
    const linhas = ['*Templo de Umbanda Ventos de Oyá — Resumo da Semana*', ''];

    if (!girasCacheLocal.length) {
        linhas.push('Sem giras agendadas a partir de hoje.');
    } else {
        girasCacheLocal.slice(0, 5).forEach((g) => {
            const regs = presencasCacheLocal.filter((p) => String(p.gira_id) === String(g.id));
            const conf = regs.filter((p) => p.status === 'presente').length;
            const aus = regs.filter((p) => p.status === 'ausente').length;
            linhas.push(`• *${formatarDataSegura(g.data)}* — ${g.linha_trabalho || 'Gira'} (${conf} conf. / ${aus} aus.)`);
        });
    }

    const texto = linhas.join('\n');

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(texto);
            mostrarToast('Resumo copiado', 'Texto pronto para colar no WhatsApp.', 'sucesso');
            return;
        }
    } catch {
        // Fallback abaixo
    }

    window.prompt('Copie o resumo para o WhatsApp:', texto);
}

Object.assign(window, {
    aplicarTemaAdmin,
    alternarTemaAdmin,
    abrirDrawerAdmin,
    fecharDrawerAdmin,
    atualizarResumoGira,
    salvarGira,
    editarGira,
    excluirGira,
    cancelarEdicaoGira,
    salvarAviso,
    editarAviso,
    excluirAviso,
    cancelarEdicaoAviso,
    filtrarGirasAdmin,
    limparFiltrosGirasAdmin,
    abrirModalPresencasAdmin,
    fecharModalPresencasAdmin,
    gerarResumoSemanalWhatsApp,
    carregarGirasAdmin,
    carregarAvisosAdmin,
    realizarLogout: realizarLogoutGlobal
});

sincronizarControleTema(obterTemaAtual());
sincronizarBadgesDrawer();

window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') fecharDrawerAdmin();
});

if (window.matchMedia && window.matchMedia('(min-width: 1024px) and (prefers-reduced-motion: no-preference)').matches) {
    window.addEventListener('pointermove', (ev) => {
        const px = (ev.clientX / window.innerWidth - 0.5) * 18;
        const py = (ev.clientY / window.innerHeight - 0.5) * 12;
        const wind = document.querySelector('.oya-bg-wind');
        const leaves = document.querySelector('.oya-bg-leaves');
        if (wind) wind.style.marginLeft = `${px * 0.4}px`;
        if (leaves) leaves.style.marginTop = `${-py * 0.45}px`;
    }, { passive: true });
}

function agendarRecarga() {
    if (timerRealtime) clearTimeout(timerRealtime);
    timerRealtime = setTimeout(() => {
        timerRealtime = null;
        carregarGirasAdmin();
        carregarAvisosAdmin();
        sincronizarBadgesDrawer();
    }, 250);
}

if (adminAtivo) {
    carregarGirasAdmin();
    carregarAvisosAdmin();

    supabase.channel('agendar-gira-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'giras' }, agendarRecarga)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'avisos' }, agendarRecarga)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'presencas_gira' }, agendarRecarga)
        .subscribe();
}