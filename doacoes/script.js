import { 
    supabase, state, dataHoje, FINANCEIRO_CONFIG, 
    exigirSessao, realizarLogoutGlobal, mostrarToast 
} from '../shared/config.js';

const usuarioAtivo = exigirSessao(false);
let modoVisaoAtual = (usuarioAtivo && usuarioAtivo.is_admin) ? 'admin' : 'filho';

let campanhasCacheLocal = [];
let doacoesCacheLocal = [];
let idCampanhaEmEdicao = null;
let filtroStatusDoacoesAdmin = 'todas';
let timerAtualizacaoDoacoes = null;
let atualizacaoEmAndamento = false;
let precisaNovaAtualizacao = false;

const timersBadgesComplementares = {};

function sincronizarEstadoVisibilidadeAnimacoes() {
    if (!document.body) return;
    document.body.classList.toggle('aba-oculta', Boolean(document.hidden));
}

function inicializarControleAnimacoesVisibilidade() {
    sincronizarEstadoVisibilidadeAnimacoes();
    document.addEventListener('visibilitychange', sincronizarEstadoVisibilidadeAnimacoes);
}

function normalizarDoacaoBanco(row) {
    return {
        ...row,
        doador_nome: row.doador_nome || 'Integrante',
        campanha_titulo: row.campanha_titulo || 'Manutenção Geral do Templo',
        tipo_doacao: row.tipo_doacao === 'material' ? 'material' : 'pix',
        valor: Number(row.valor || 0),
        quantidade_itens: Number(row.quantidade_itens || 0),
        descricao_item: row.descricao_item || '',
        comprovante_base64: row.comprovante_base64 || null,
        comprovante_tipo: row.comprovante_tipo || null,
        status: row.status === 'confirmada' ? 'confirmada' : 'pendente'
    };
}

function normalizarCampanhaBanco(row) {
    const ativaValor = row.ativa === undefined || row.ativa === null ? true : Boolean(row.ativa);
    return {
        ...row,
        titulo: row.titulo || '',
        tipo_meta: row.tipo_meta === 'itens' ? 'itens' : 'valor',
        meta_total: Number(row.meta_total || 1),
        arrecadado_atual: Number(row.arrecadado_atual || 0),
        descricao: row.descricao || null,
        ativa: ativaValor
    };
}

function atualizarEstadoFormularioCampanha() {
    const subtituloEl = document.getElementById('subtitulo-form-campanha');
    const tituloEl = document.getElementById('titulo-form-campanha');
    const textoBtnEl = document.getElementById('texto-btn-campanha');
    const btnSubmitEl = document.getElementById('btn-criar-campanha');
    const btnCancelarEl = document.getElementById('btn-cancelar-edicao-campanha');
    const estaEditando = Boolean(idCampanhaEmEdicao);

    if (subtituloEl) {
        subtituloEl.innerText = estaEditando ? 'Editar Campanha Existente' : 'Nova Mobilização';
    }
    if (tituloEl) {
        tituloEl.innerText = estaEditando
            ? 'Editar Campanha / Meta de Arrecadação'
            : 'Criar Nova Campanha / Meta de Arrecadação';
    }
    if (textoBtnEl) {
        textoBtnEl.innerText = estaEditando ? 'Salvar Alterações' : 'Publicar Campanha';
    }
    if (btnSubmitEl) {
        const icone = btnSubmitEl.querySelector('i');
        if (icone) {
            icone.className = estaEditando ? 'fa-solid fa-floppy-disk' : 'fa-solid fa-plus';
        }
    }
    if (btnCancelarEl) {
        btnCancelarEl.classList.toggle('hidden', !estaEditando);
    }
}

export function cancelarEdicaoCampanhaAdmin() {
    idCampanhaEmEdicao = null;
    const formEl = document.getElementById('form-campanha-admin');
    if (formEl) formEl.reset();
    const selectAtiva = document.getElementById('campanha-ativa');
    if (selectAtiva) selectAtiva.value = 'true';
    atualizarEstadoFormularioCampanha();
    renderizarCampanhasAdmin(campanhasCacheLocal);
}

export function editarCampanhaAdmin(id) {
    const campanha = campanhasCacheLocal.find(c => String(c.id) === String(id));
    if (!campanha) {
        mostrarToast('Campanha Não Encontrada', 'Não foi possível localizar a campanha para edição.', 'erro');
        return;
    }

    idCampanhaEmEdicao = campanha.id;

    const inputTitulo = document.getElementById('campanha-titulo');
    const selectTipo = document.getElementById('campanha-tipo');
    const inputMeta = document.getElementById('campanha-meta');
    const selectAtiva = document.getElementById('campanha-ativa');
    const inputDesc = document.getElementById('campanha-desc');

    if (inputTitulo) inputTitulo.value = campanha.titulo || '';
    if (selectTipo) selectTipo.value = campanha.tipo_meta === 'itens' ? 'itens' : 'valor';
    if (inputMeta) inputMeta.value = Number(campanha.meta_total || 1);
    if (selectAtiva) selectAtiva.value = campanha.ativa === false ? 'false' : 'true';
    if (inputDesc) inputDesc.value = campanha.descricao || '';

    atualizarEstadoFormularioCampanha();
    renderizarCampanhasAdmin(campanhasCacheLocal);

    const boxForm = document.getElementById('box-form-campanha-admin');
    if (boxForm) {
        boxForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (inputTitulo) {
        inputTitulo.focus();
    }
}

function inicializarInterfacePorCargo() {
    if (!state.usuarioLogado) return;
    const isAdmin = state.usuarioLogado.is_admin === true;

    const navFilho = document.getElementById('nav-barra-filho');
    const navAdmin = document.getElementById('nav-barra-admin');
    const secFilho = document.getElementById('filho-aba-doacoes');
    const secAdmin = document.getElementById('form-doacoes');
    const btnAlternar = document.getElementById('btn-alternar-visao');
    const labelAlternar = document.getElementById('label-alternar-visao');
    const subtituloCargo = document.getElementById('header-subtitulo-cargo');

    const elPix = document.getElementById('pix-chave-doacao');
    if (elPix) elPix.innerText = FINANCEIRO_CONFIG.chavePix;

    if (isAdmin) {
        if (btnAlternar) btnAlternar.classList.remove('hidden');
        if (modoVisaoAtual === 'admin') {
            navAdmin?.classList.remove('hidden');
            navFilho?.classList.add('hidden');
            secAdmin?.classList.remove('hidden');
            secFilho?.classList.add('hidden');
            if (subtituloCargo) subtituloCargo.innerText = 'Direção Espiritual';
            if (labelAlternar) labelAlternar.innerText = 'Visão do Filho';
        } else {
            navFilho?.classList.remove('hidden');
            navAdmin?.classList.add('hidden');
            secFilho?.classList.remove('hidden');
            secAdmin?.classList.add('hidden');
            if (subtituloCargo) subtituloCargo.innerText = 'Portal da Corrente';
            if (labelAlternar) labelAlternar.innerText = 'Gestão Admin';
        }
    } else {
        navFilho?.classList.remove('hidden');
        navAdmin?.classList.add('hidden');
        secFilho?.classList.remove('hidden');
        secAdmin?.classList.add('hidden');
        if (subtituloCargo) subtituloCargo.innerText = 'Portal da Corrente';
    }
}

export function alternarModoVisaoDoacoes() {
    if (!state.usuarioLogado || !state.usuarioLogado.is_admin) return;
    modoVisaoAtual = modoVisaoAtual === 'admin' ? 'filho' : 'admin';
    inicializarInterfacePorCargo();
    renderizarVisaoAtivaDoacoes();
    inicializarBadgesComplementares();
}

export function copiarChavePix() {
    navigator.clipboard.writeText(FINANCEIRO_CONFIG.chavePix).then(() => {
        mostrarToast("Chave PIX Copiada!", `Chave copiada: ${FINANCEIRO_CONFIG.chavePix}`);
    });
}

function atualizarEstiloBotoesFiltroDoacoesAdmin() {
    const mapaBotoes = {
        todas: 'filtro-doacoes-todas',
        pendente: 'filtro-doacoes-pendente',
        confirmada: 'filtro-doacoes-confirmada'
    };

    Object.entries(mapaBotoes).forEach(([status, idBotao]) => {
        const btn = document.getElementById(idBotao);
        if (!btn) return;
        const ativo = filtroStatusDoacoesAdmin === status;
        btn.className = ativo
            ? 'text-xs font-extrabold px-3.5 py-1.5 rounded-xl bg-[#8E2638] text-white transition'
            : 'text-xs font-extrabold px-3.5 py-1.5 rounded-xl bg-[#F5F0E8] text-slate-700 border border-[#8E2638]/20 hover:bg-[#8E2638]/10 transition';
    });
}

export function filtrarDoacoesAdmin(status = 'todas') {
    filtroStatusDoacoesAdmin = ['todas', 'pendente', 'confirmada'].includes(status) ? status : 'todas';
    atualizarEstiloBotoesFiltroDoacoesAdmin();
    renderizarDoacoesRecebidasAdmin(doacoesCacheLocal);
}

function renderizarResumoTotaisDoacoesAdmin(doacoes) {
    const container = document.getElementById('resumo-totais-doacoes-admin');
    if (!container) return;

    const pendentes = doacoes.filter(d => d.status === 'pendente');
    const pixConfirmados = doacoes.filter(d => d.status === 'confirmada' && d.tipo_doacao === 'pix');
    const itensDoados = doacoes.filter(d => d.tipo_doacao === 'material');

    const totalPixConfirmado = pixConfirmados.reduce((acc, d) => acc + Number(d.valor || 0), 0);
    const totalItensQtd = itensDoados.reduce((acc, d) => acc + Number(d.quantidade_itens || 0), 0);
    const pixConfirmadosFormatado = `R$ ${totalPixConfirmado.toFixed(2).replace('.', ',')}`;

    container.innerHTML = `
        <div class="bg-[#F5F0E8]/75 border border-[#8E2638]/15 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div>
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 block">Total Pendente</span>
                <p class="text-base font-black text-slate-900 mt-0.5">${pendentes.length} ${pendentes.length === 1 ? 'doação' : 'doações'}</p>
            </div>
            <div class="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <i class="fa-solid fa-hourglass-half text-sm"></i>
            </div>
        </div>

        <div class="bg-[#F5F0E8]/75 border border-[#8E2638]/15 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div>
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 block">Confirmado em PIX</span>
                <p class="text-base font-black text-slate-900 mt-0.5">${pixConfirmadosFormatado}</p>
            </div>
            <div class="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <i class="fa-brands fa-pix text-sm"></i>
            </div>
        </div>

        <div class="bg-[#F5F0E8]/75 border border-[#8E2638]/15 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div>
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-[#2b677a] block">Itens / Materiais</span>
                <p class="text-base font-black text-slate-900 mt-0.5">${totalItensQtd} un. (${itensDoados.length})</p>
            </div>
            <div class="w-9 h-9 rounded-xl bg-[#A9D8E8]/40 text-[#1e4e5f] flex items-center justify-center shrink-0">
                <i class="fa-solid fa-box-open text-sm"></i>
            </div>
        </div>
    `;
}

function renderizarVisaoAtivaDoacoes() {
    if (!state.usuarioLogado) return;

    const pendentesCount = doacoesCacheLocal.filter(d => d.status === 'pendente').length;
    const badgeDoacoes = document.getElementById('badge-doacoes-admin');
    if (badgeDoacoes) {
        badgeDoacoes.innerText = pendentesCount;
        badgeDoacoes.classList.toggle('hidden', pendentesCount === 0);
    }

    const visaoEfetiva = state.usuarioLogado.is_admin ? modoVisaoAtual : 'filho';

    if (visaoEfetiva === 'admin') {
        atualizarEstadoFormularioCampanha();
        atualizarEstiloBotoesFiltroDoacoesAdmin();
        renderizarResumoTotaisDoacoesAdmin(doacoesCacheLocal);
        renderizarDoacoesRecebidasAdmin(doacoesCacheLocal);
        renderizarCampanhasAdmin(campanhasCacheLocal);
    } else {
        const campanhasDisponiveisFilho = campanhasCacheLocal.filter(c => c.ativa !== false);
        popularSelectCampanhasFilho(campanhasDisponiveisFilho);
        renderizarHistoricoFilho(doacoesCacheLocal);
        renderizarCampanhasFilho(campanhasDisponiveisFilho);
    }
}

export async function carregarModuloDoacoes() {
    if (!state.usuarioLogado) return;

    if (atualizacaoEmAndamento) {
        precisaNovaAtualizacao = true;
        return;
    }

    atualizacaoEmAndamento = true;
    try {
        const [resCampanhas, resDoacoes] = await Promise.all([
            supabase
                .from('campanhas_doacao')
                .select('*')
                .order('created_at', { ascending: false }),
            supabase
                .from('doacoes')
                .select('id, filho_id, doador_nome, campanha_id, campanha_titulo, tipo_doacao, valor, quantidade_itens, descricao_item, comprovante_base64, comprovante_tipo, status, created_at')
                .order('created_at', { ascending: false })
        ]);

        campanhasCacheLocal = (resCampanhas.data || []).map(normalizarCampanhaBanco);
        doacoesCacheLocal = (resDoacoes.data || []).map(normalizarDoacaoBanco);

        renderizarVisaoAtivaDoacoes();
    } finally {
        atualizacaoEmAndamento = false;
        if (precisaNovaAtualizacao) {
            precisaNovaAtualizacao = false;
            agendarAtualizacaoDoacoes(50);
        }
    }
}

function agendarAtualizacaoDoacoes(esperaMs = 200) {
    if (timerAtualizacaoDoacoes) {
        clearTimeout(timerAtualizacaoDoacoes);
    }
    timerAtualizacaoDoacoes = setTimeout(() => {
        timerAtualizacaoDoacoes = null;
        carregarModuloDoacoes();
    }, esperaMs);
}

export function alternarCamposTipoDoacaoFilho() {
    const tipo = document.getElementById('doacao-filho-tipo').value;
    const labelValor = document.getElementById('label-doacao-valor-qtd');
    const inputValor = document.getElementById('doacao-filho-valor');
    const boxComprovante = document.getElementById('box-comprovante-doacao-filho');

    if (tipo === 'material') {
        if (labelValor) labelValor.innerText = 'Quantidade de Itens:';
        if (inputValor) {
            inputValor.step = '1';
            inputValor.placeholder = 'Ex: 2';
        }
        if (boxComprovante) boxComprovante.classList.add('hidden');
    } else {
        if (labelValor) labelValor.innerText = 'Valor Doado (R$):';
        if (inputValor) {
            inputValor.step = '0.01';
            inputValor.placeholder = 'Ex: 50,00';
        }
        if (boxComprovante) boxComprovante.classList.remove('hidden');
    }
}

function popularSelectCampanhasFilho(campanhas) {
    const select = document.getElementById('doacao-filho-campanha');
    if (!select) return;

    const valorAtual = select.value;
    let html = `<option value="">🌟 Doação Livre (Manutenção do Templo)</option>`;
    campanhas.forEach(c => {
        html += `<option value="${c.id}">🎯 ${c.titulo}</option>`;
    });
    select.innerHTML = html;
    if (valorAtual && campanhas.some(c => String(c.id) === String(valorAtual))) {
        select.value = valorAtual;
    } else {
        select.value = '';
    }
}

export async function registrarDoacaoFilho(event) {
    event.preventDefault();
    if (!state.usuarioLogado) return;

    const campanhaId = document.getElementById('doacao-filho-campanha').value || null;
    const tipoDoacao = document.getElementById('doacao-filho-tipo').value === 'material' ? 'material' : 'pix';
    const valorNum = parseFloat(document.getElementById('doacao-filho-valor').value) || 0;
    const descricaoItem = document.getElementById('doacao-filho-desc').value.trim();
    const inputFile = document.getElementById('doacao-filho-arquivo');
    const btn = document.getElementById('btn-enviar-doacao-filho');

    const campanhaObj = campanhasCacheLocal.find(c => String(c.id) === String(campanhaId));
    const campanhaTitulo = campanhaObj ? campanhaObj.titulo : 'Manutenção Geral do Templo';

    const enviarParaBanco = async (base64Data = null, fileType = null) => {
        if (btn) btn.disabled = true;

        const payloadDoacao = {
            filho_id: state.usuarioLogado.id,
            doador_nome: state.usuarioLogado.nome,
            campanha_id: campanhaId,
            campanha_titulo: campanhaTitulo,
            tipo_doacao: tipoDoacao,
            valor: tipoDoacao === 'pix' ? valorNum : 0,
            quantidade_itens: tipoDoacao === 'material' ? Math.round(valorNum) : 0,
            descricao_item: descricaoItem,
            comprovante_base64: tipoDoacao === 'pix' ? base64Data : null,
            comprovante_tipo: tipoDoacao === 'pix' ? fileType : null,
            status: 'pendente'
        };

        const { error } = await supabase.from('doacoes').insert([payloadDoacao]);

        if (btn) btn.disabled = false;

        if (!error) {
            mostrarToast("Doação Registada!", "Que Oyá e os Guias da casa abençoem a sua generosidade!");
            document.getElementById('form-doacao-filho').reset();
            alternarCamposTipoDoacaoFilho();
            carregarModuloDoacoes();
        } else {
            console.error('Erro ao registar doação do filho:', error);
            mostrarToast("Erro ao Registar", error.message || "Não foi possível registar a sua doação.", "erro");
        }
    };

    if (tipoDoacao === 'pix' && inputFile && inputFile.files && inputFile.files.length > 0) {
        const file = inputFile.files[0];
        if (file.size > 6 * 1024 * 1024) {
            mostrarToast("Ficheiro Muito Grande", "Escolha uma imagem ou PDF de até 6 MB.", "erro");
            return;
        }
        const reader = new FileReader();
        reader.onload = (e) => enviarParaBanco(e.target.result, file.type);
        reader.readAsDataURL(file);
    } else {
        await enviarParaBanco(null, null);
    }
}

function renderizarHistoricoFilho(todasDoacoes) {
    const container = document.getElementById('lista-minhas-doacoes-filho');
    if (!container || !state.usuarioLogado) return;

    const minhas = todasDoacoes.filter(d => String(d.filho_id) === String(state.usuarioLogado.id));

    if (minhas.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-400 italic py-4 text-center">Nenhuma doação registada ainda.</p>`;
        return;
    }

    container.innerHTML = minhas.map(d => {
        const isConfirmada = d.status === 'confirmada';
        const valorFormatado = d.tipo_doacao === 'pix'
            ? `R$ ${Number(d.valor || 0).toFixed(2).replace('.', ',')}`
            : `${d.quantidade_itens || 0} un.`;

        return `
            <div class="flex items-center justify-between p-3 rounded-xl border ${isConfirmada ? 'bg-emerald-50/50 border-emerald-200' : 'bg-[#F5F0E8]/70 border-[#8E2638]/15'} text-xs gap-2">
                <div class="min-w-0">
                    <p class="font-extrabold text-slate-900 truncate">${d.descricao_item}</p>
                    <p class="text-[10px] font-semibold text-slate-500 truncate">${d.campanha_titulo || 'Doação Livre'} &bull; <strong>${valorFormatado}</strong></p>
                </div>
                <span class="shrink-0 text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-full ${isConfirmada ? 'bg-emerald-700 text-white' : 'bg-[#A9D8E8]/50 text-[#1e4e5f]'}">
                    ${isConfirmada ? 'Confirmada' : 'Em Análise'}
                </span>
            </div>
        `;
    }).join('');
}

function renderizarCampanhasFilho(campanhas) {
    const container = document.getElementById('container-campanhas-doacao-filho');
    if (!container) return;

    if (campanhas.length === 0) {
        container.innerHTML = `
            <div class="col-span-2 bg-[#F5F0E8]/60 p-8 rounded-2xl border border-dashed border-[#8E2638]/20 text-center">
                <p class="text-xs text-slate-500 font-medium">Nenhuma campanha específica ativa no momento. Você pode realizar doações livres acima.</p>
            </div>`;
        return;
    }

    container.innerHTML = campanhas.map(c => criarCardCampanhaHtml(c, false)).join('');
}

function criarCardCampanhaHtml(c, isAdmin = false) {
    const meta = Number(c.meta_total || 1);
    const atual = Number(c.arrecadado_atual || 0);
    const pct = Math.min(100, Math.round((atual / meta) * 100));
    const isValor = c.tipo_meta === 'valor';
    const estaAtiva = c.ativa !== false;
    const emEdicao = isAdmin && idCampanhaEmEdicao !== null && String(idCampanhaEmEdicao) === String(c.id);

    const labelAtual = isValor ? `R$ ${atual.toFixed(2).replace('.', ',')}` : `${atual} itens`;
    const labelMeta = isValor ? `R$ ${meta.toFixed(2).replace('.', ',')}` : `${meta} itens`;

    return `
        <div class="bg-[#F5F0E8]/70 border ${emEdicao ? 'border-[#8E2638] ring-2 ring-[#8E2638]/30' : 'border-[#8E2638]/15'} rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div>
                <div class="flex items-start justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <span class="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider bg-white text-[#8E2638] border border-[#8E2638]/20 px-2.5 py-0.5 rounded-full">
                            <i class="fa-solid ${isValor ? 'fa-coins' : 'fa-box-open'}"></i> ${isValor ? 'Meta Financeira' : 'Meta de Itens'}
                        </span>
                        ${isAdmin ? `
                            <span class="inline-flex items-center text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${estaAtiva ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">
                                ${estaAtiva ? 'Ativa' : 'Inativa'}
                            </span>
                        ` : ''}
                    </div>
                    ${isAdmin ? `
                        <div class="flex items-center gap-1 shrink-0">
                            <button onclick="editarCampanhaAdmin('${c.id}')" type="button" title="Editar Campanha" class="text-slate-400 hover:text-[#2b677a] w-7 h-7 rounded-lg hover:bg-[#A9D8E8]/30 flex items-center justify-center transition">
                                <i class="fa-solid fa-pen-to-square text-xs"></i>
                            </button>
                            <button onclick="apagarCampanhaAdmin('${c.id}')" type="button" title="Encerrar/Apagar Campanha" class="text-slate-400 hover:text-[#8E2638] w-7 h-7 rounded-lg hover:bg-[#8E2638]/10 flex items-center justify-center transition">
                                <i class="fa-solid fa-trash-can text-xs"></i>
                            </button>
                        </div>
                    ` : ''}
                </div>
                <h4 class="text-base font-extrabold text-slate-900 mt-2">${c.titulo}</h4>
                ${c.descricao ? `<p class="text-xs text-slate-600 font-medium mt-1 leading-relaxed">${c.descricao}</p>` : ''}
            </div>

            <div class="bg-white p-3.5 rounded-xl border border-[#8E2638]/10 space-y-2">
                <div class="flex justify-between items-center text-xs font-extrabold">
                    <span class="text-[#8E2638]">Arrecadado: ${labelAtual}</span>
                    <span class="text-slate-500">Meta: ${labelMeta} (${pct}%)</span>
                </div>
                <div class="barra-progresso-trilho">
                    <div class="barra-progresso-preenchimento" style="width: ${pct}%"></div>
                </div>
            </div>
        </div>
    `;
}

function renderizarDoacoesRecebidasAdmin(doacoes) {
    const container = document.getElementById('lista-doacoes-admin');
    if (!container) return;

    const doacoesFiltradas = filtroStatusDoacoesAdmin === 'todas'
        ? doacoes
        : doacoes.filter(d => d.status === filtroStatusDoacoesAdmin);

    if (doacoesFiltradas.length === 0) {
        const msgVazia = filtroStatusDoacoesAdmin === 'todas'
            ? 'Nenhum registo de doação enviado pelos filhos ainda.'
            : filtroStatusDoacoesAdmin === 'pendente'
                ? 'Nenhuma doação pendente no momento.'
                : 'Nenhuma doação confirmada no momento.';
        container.innerHTML = `<p class="text-xs text-slate-400 italic py-4 text-center">${msgVazia}</p>`;
        return;
    }

    container.innerHTML = doacoesFiltradas.map(d => {
        const isConfirmada = d.status === 'confirmada';
        const valorFmt = d.tipo_doacao === 'pix'
            ? `R$ ${Number(d.valor || 0).toFixed(2).replace('.', ',')}`
            : `${d.quantidade_itens || 0} un.`;

        return `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl border ${isConfirmada ? 'bg-white border-slate-200/80' : 'bg-[#F5F0E8] border-[#8E2638]/30 shadow-sm'} gap-4">
                <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="font-extrabold text-sm text-slate-900 capitalize">${d.doador_nome}</span>
                        <span class="bg-[#8E2638] text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full">${valorFmt}</span>
                        <span class="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md ${isConfirmada ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
                            ${isConfirmada ? 'Confirmada' : 'Pendente'}
                        </span>
                    </div>
                    <p class="text-xs font-bold text-slate-700">${d.descricao_item}</p>
                    <p class="text-[11px] font-semibold text-[#2b677a]">
                        <i class="fa-solid fa-bullseye mr-1"></i>Destino: ${d.campanha_titulo || 'Manutenção Geral do Templo'}
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2 shrink-0">
                    ${d.comprovante_base64 ? `
                        <button onclick="abrirModalComprovanteDoacao('${d.id}')" type="button" class="bg-white hover:bg-[#A9D8E8]/30 text-slate-700 border border-[#8E2638]/20 text-xs font-bold px-3 py-2 rounded-xl transition flex items-center gap-1.5">
                            <i class="fa-regular fa-eye text-[#8E2638]"></i> Ver Comprovante
                        </button>
                    ` : ''}
                    ${!isConfirmada ? `
                        <button onclick="confirmarDoacaoAdmin('${d.id}')" type="button" class="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold px-4 py-2 rounded-xl transition flex items-center gap-1.5 shadow-sm">
                            <i class="fa-solid fa-check"></i> Confirmar Recebimento
                        </button>
                    ` : ''}
                    <button onclick="apagarDoacaoAdmin('${d.id}')" type="button" title="Apagar registo" class="text-slate-400 hover:text-[#8E2638] px-2.5 py-2 rounded-xl hover:bg-[#8E2638]/10 transition">
                        <i class="fa-solid fa-trash-can text-xs"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function renderizarCampanhasAdmin(campanhas) {
    const container = document.getElementById('lista-campanhas-admin');
    if (!container) return;

    if (campanhas.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-400 italic py-4 text-center col-span-2">Nenhuma campanha criada ainda.</p>`;
        return;
    }

    container.innerHTML = campanhas.map(c => criarCardCampanhaHtml(c, true)).join('');
}

export async function confirmarDoacaoAdmin(doacaoId) {
    const doacao = doacoesCacheLocal.find(d => String(d.id) === String(doacaoId));
    if (!doacao) return;

    const { error } = await supabase
        .from('doacoes')
        .update({ status: 'confirmada' })
        .eq('id', doacaoId);

    if (error) {
        alert("Erro ao confirmar doação.");
        return;
    }

    if (doacao.campanha_id) {
        const camp = campanhasCacheLocal.find(c => String(c.id) === String(doacao.campanha_id));
        if (camp) {
            const incremento = camp.tipo_meta === 'valor' ? Number(doacao.valor || 0) : Number(doacao.quantidade_itens || 0);
            const novoArrecadado = Number(camp.arrecadado_atual || 0) + incremento;
            await supabase
                .from('campanhas_doacao')
                .update({ arrecadado_atual: novoArrecadado })
                .eq('id', camp.id);
        }
    }

    mostrarToast("Doação Confirmada!", `A doação de ${doacao.doador_nome} foi validada com sucesso.`);
    carregarModuloDoacoes();
}

export async function apagarDoacaoAdmin(doacaoId) {
    if (confirm("Deseja remover este registo de doação?")) {
        const { error } = await supabase.from('doacoes').delete().eq('id', doacaoId);
        if (!error) {
            mostrarToast("Registo Removido", "A doação foi apagada da lista.");
            carregarModuloDoacoes();
        }
    }
}

export async function criarCampanhaDoacaoAdmin(event) {
    event.preventDefault();
    const titulo = document.getElementById('campanha-titulo').value.trim();
    const tipoMeta = document.getElementById('campanha-tipo').value === 'itens' ? 'itens' : 'valor';
    const metaTotal = parseFloat(document.getElementById('campanha-meta').value) || 1;
    const ativaSelecionada = document.getElementById('campanha-ativa')?.value !== 'false';
    const descricao = document.getElementById('campanha-desc').value.trim();
    const btn = document.getElementById('btn-criar-campanha');
    const estaEditando = Boolean(idCampanhaEmEdicao);

    if (!titulo) return;
    if (btn) btn.disabled = true;

    const payloadBase = {
        titulo,
        tipo_meta: tipoMeta,
        meta_total: metaTotal,
        descricao: descricao || null
    };

    const executarGravacao = async (incluirAtiva = true) => {
        const payload = incluirAtiva ? { ...payloadBase, ativa: ativaSelecionada } : payloadBase;
        if (estaEditando) {
            return await supabase.from('campanhas_doacao').update(payload).eq('id', idCampanhaEmEdicao);
        }
        return await supabase.from('campanhas_doacao').insert([{ ...payload, arrecadado_atual: 0 }]);
    };

    let resultado = await executarGravacao(true);
    if (resultado.error && /ativa/i.test(String(resultado.error.message || ''))) {
        resultado = await executarGravacao(false);
    }

    if (btn) btn.disabled = false;

    if (!resultado.error) {
        const eraEdicao = estaEditando;
        cancelarEdicaoCampanhaAdmin();
        mostrarToast(
            eraEdicao ? "Campanha Atualizada!" : "Campanha Publicada!",
            eraEdicao
                ? `As alterações da campanha "${titulo}" foram salvas.`
                : `A campanha "${titulo}" já está visível para toda a corrente.`
        );
        carregarModuloDoacoes();
    } else {
        console.error('Erro ao salvar/atualizar campanha:', resultado.error);
        mostrarToast("Erro ao Salvar", resultado.error.message || "Não foi possível salvar a campanha.", "erro");
    }
}

export async function apagarCampanhaAdmin(id) {
    if (confirm("Deseja encerrar e remover esta campanha de arrecadação?")) {
        const { error } = await supabase.from('campanhas_doacao').delete().eq('id', id);
        if (!error) {
            if (idCampanhaEmEdicao !== null && String(idCampanhaEmEdicao) === String(id)) {
                cancelarEdicaoCampanhaAdmin();
            }
            mostrarToast("Campanha Encerrada", "A campanha foi removida do mural.");
            carregarModuloDoacoes();
        }
    }
}

export function abrirModalComprovanteDoacao(doacaoId) {
    const doacao = doacoesCacheLocal.find(d => String(d.id) === String(doacaoId));
    if (!doacao || !doacao.comprovante_base64) return;

    document.getElementById('modal-comp-titulo').innerText = `Doação: ${doacao.doador_nome}`;
    document.getElementById('modal-comp-subtitulo').innerText = `${doacao.descricao_item} (R$ ${Number(doacao.valor || 0).toFixed(2).replace('.', ',')})`;

    const corpo = document.getElementById('modal-comp-corpo');
    if ((doacao.comprovante_tipo || '').includes('pdf')) {
        corpo.innerHTML = `<iframe src="${doacao.comprovante_base64}" class="w-full h-[500px] rounded-xl border border-slate-300"></iframe>`;
    } else {
        corpo.innerHTML = `<img src="${doacao.comprovante_base64}" alt="Comprovante" class="max-h-[70vh] w-auto object-contain rounded-2xl shadow-md">`;
    }

    document.getElementById('modal-comprovante').classList.remove('hidden');
}

export function fecharModalComprovante() {
    document.getElementById('modal-comprovante').classList.add('hidden');
}

function configurarBadgeComplementar(idElemento, total) {
    const el = document.getElementById(idElemento);
    if (!el) return;
    const qtd = Number(total) || 0;
    el.innerText = qtd;
    el.classList.toggle('hidden', qtd <= 0);
}

async function atualizarBadgeComplementarPorTabela(tabela) {
    if (!state.usuarioLogado) return;

    const visaoEfetiva = state.usuarioLogado.is_admin ? modoVisaoAtual : 'filho';

    if (visaoEfetiva === 'admin') {
        if (tabela === 'pedidos_oracao') {
            const { count, error } = await supabase
                .from('pedidos_oracao')
                .select('id', { count: 'exact', head: true });
            if (!error) configurarBadgeComplementar('badge-oracao-admin', count);
        } else if (tabela === 'comprovantes') {
            const { count, error } = await supabase
                .from('comprovantes')
                .select('id', { count: 'exact', head: true });
            if (!error) configurarBadgeComplementar('badge-comprovantes-menu', count);
        }
    } else if (tabela === 'festas' || tabela === 'festa_itens') {
        const { data: festasFuturas, error: erroFestas } = await supabase
            .from('festas')
            .select('id')
            .gte('data_festa', dataHoje);

        if (erroFestas) return;

        const idsFestas = (festasFuturas || []).map(f => f.id);
        if (idsFestas.length === 0) {
            configurarBadgeComplementar('badge-festas-filho', 0);
            return;
        }

        const { count, error: erroItens } = await supabase
            .from('festa_itens')
            .select('id', { count: 'exact', head: true })
            .in('festa_id', idsFestas)
            .is('filho_id', null);

        if (!error && !erroItens) {
            configurarBadgeComplementar('badge-festas-filho', count);
        }
    }
}

function agendarBadgeComplementar(tabela, esperaMs = 200) {
    const chave = (tabela === 'festas' || tabela === 'festa_itens') ? 'festas' : tabela;
    if (timersBadgesComplementares[chave]) {
        clearTimeout(timersBadgesComplementares[chave]);
    }
    timersBadgesComplementares[chave] = setTimeout(() => {
        delete timersBadgesComplementares[chave];
        atualizarBadgeComplementarPorTabela(tabela);
    }, esperaMs);
}

function inicializarBadgesComplementares() {
    if (!state.usuarioLogado) return;

    const visaoEfetiva = state.usuarioLogado.is_admin ? modoVisaoAtual : 'filho';
    if (visaoEfetiva === 'admin') {
        atualizarBadgeComplementarPorTabela('pedidos_oracao');
        atualizarBadgeComplementarPorTabela('comprovantes');
    } else {
        atualizarBadgeComplementarPorTabela('festas');
    }
}

supabase.channel('doacoes-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'campanhas_doacao' }, () => agendarAtualizacaoDoacoes(200))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'doacoes' }, () => agendarAtualizacaoDoacoes(200))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos_oracao' }, () => agendarBadgeComplementar('pedidos_oracao'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comprovantes' }, () => agendarBadgeComplementar('comprovantes'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'festas' }, () => agendarBadgeComplementar('festas'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'festa_itens' }, () => agendarBadgeComplementar('festa_itens'))
    .subscribe();

Object.assign(window, {
    realizarLogout: realizarLogoutGlobal,
    alternarModoVisaoDoacoes,
    copiarChavePix,
    alternarCamposTipoDoacaoFilho,
    registrarDoacaoFilho,
    filtrarDoacoesAdmin,
    confirmarDoacaoAdmin,
    apagarDoacaoAdmin,
    criarCampanhaDoacaoAdmin,
    editarCampanhaAdmin,
    cancelarEdicaoCampanhaAdmin,
    apagarCampanhaAdmin,
    abrirModalComprovanteDoacao,
    fecharModalComprovante
});

inicializarControleAnimacoesVisibilidade();

if (usuarioAtivo) {
    inicializarInterfacePorCargo();
    carregarModuloDoacoes();
    inicializarBadgesComplementares();
}
