import { 
    supabase, state, dataHoje, 
    exigirSessao, realizarLogoutGlobal, mostrarToast 
} from '../shared/config.js';

const usuarioAtivo = exigirSessao(false);

let filhosCacheLocal = [];
let fichasCacheLocal = [];
let filhoIdFichaAtual = null;
let filtroStatusFichasAdmin = 'todas';
const estadosCanvasAssinatura = {};

function sincronizarEstadoVisibilidadeAnimacoes() {
    if (!document.body) return;
    document.body.classList.toggle('aba-oculta', Boolean(document.hidden));
}

function inicializarControleAnimacoesVisibilidade() {
    sincronizarEstadoVisibilidadeAnimacoes();
    document.addEventListener('visibilitychange', sincronizarEstadoVisibilidadeAnimacoes);
}

function boolParaSimNao(valor) {
    return Boolean(valor) ? 'sim' : 'nao';
}

function simNaoParaBool(valor) {
    return String(valor ?? '').toLowerCase() === 'sim';
}

function escaparHtml(texto) {
    return String(texto ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function sincronizarBotoesFiltroFichasAdmin() {
    const mapa = {
        todas: 'btn-filtro-fichas-todas',
        assinadas: 'btn-filtro-fichas-assinadas',
        liberadas: 'btn-filtro-fichas-liberadas',
        pendentes: 'btn-filtro-fichas-pendentes'
    };

    Object.entries(mapa).forEach(([chave, idBotao]) => {
        const btn = document.getElementById(idBotao);
        if (!btn) return;
        btn.classList.toggle('ativo', filtroStatusFichasAdmin === chave);
    });
}

// =========================================================================
// 1. INICIALIZAÇÃO POR CARGO (ADMIN VS FILHO)
// =========================================================================
function inicializarInterface() {
    if (!state.usuarioLogado) return;
    const isAdmin = state.usuarioLogado.is_admin === true;

    const navFilho = document.getElementById('nav-barra-filho');
    const navAdmin = document.getElementById('nav-barra-admin');
    const secAdmin = document.getElementById('form-fichas');
    const secStatusFilho = document.getElementById('filho-status-ficha');
    const linkVoltar = document.getElementById('link-voltar-portal');
    const subtituloCargo = document.getElementById('header-subtitulo-cargo');

    if (isAdmin) {
        navAdmin?.classList.remove('hidden');
        navFilho?.classList.add('hidden');
        secAdmin?.classList.remove('hidden');
        secStatusFilho?.classList.add('hidden');
        if (linkVoltar) linkVoltar.href = '../agendar-gira/index.html';
        if (subtituloCargo) subtituloCargo.innerText = 'Direção Espiritual';
        sincronizarBotoesFiltroFichasAdmin();
        configurarPermissoesAssinaturaCanvas(true);
        carregarFichasAdmin();
    } else {
        navFilho?.classList.remove('hidden');
        navAdmin?.classList.add('hidden');
        secAdmin?.classList.add('hidden');
        secStatusFilho?.classList.remove('hidden');
        if (linkVoltar) linkVoltar.href = '../painel-filho/index.html';
        if (subtituloCargo) subtituloCargo.innerText = 'Portal da Corrente';
        configurarPermissoesAssinaturaCanvas(false);
        carregarEstadoFichaFilho();
    }

    inicializarCanvasAssinatura('canvas-assinatura-medium');
    inicializarCanvasAssinatura('canvas-assinatura-direcao');
}

function configurarPermissoesAssinaturaCanvas(isAdmin) {
    const canvasDirecao = document.getElementById('canvas-assinatura-direcao');
    const btnLimparDirecao = document.getElementById('btn-limpar-ass-direcao');
    const legendaDirecao = document.getElementById('legenda-ass-direcao');

    if (canvasDirecao) {
        canvasDirecao.style.pointerEvents = isAdmin ? 'auto' : 'none';
        canvasDirecao.style.opacity = isAdmin ? '1' : '0.75';
    }
    if (btnLimparDirecao) {
        btnLimparDirecao.classList.toggle('hidden', !isAdmin);
    }
    if (legendaDirecao) {
        legendaDirecao.innerText = isAdmin
            ? 'Assine no quadro acima como Direção Espiritual'
            : 'Assinatura reservada à Direção Espiritual';
    }
}

// =========================================================================
// 2. VISÃO DO FILHO: VERIFICAR LIBERAÇÃO E ABRIR FICHA
// =========================================================================
async function carregarEstadoFichaFilho() {
    if (!state.usuarioLogado) return;

    const { data: ficha } = await supabase
        .from('fichas_cadastrais')
        .select('*')
        .eq('filho_id', state.usuarioLogado.id)
        .maybeSingle();

    const tituloEl = document.getElementById('filho-ficha-titulo');
    const descEl = document.getElementById('filho-ficha-descricao');
    const btnAbrir = document.getElementById('btn-filho-abrir-ficha');
    const boxFicha = document.getElementById('box-ficha-oficial');

    if (ficha && ficha.liberada_para_preencher === true) {
        if (tituloEl) tituloEl.innerText = 'Sua Ficha Cadastral está Liberada';
        if (descEl) descEl.innerText = 'A direção espiritual liberou o preenchimento e a assinatura digital da sua ficha. Clique abaixo para abrir o documento.';
        if (btnAbrir) btnAbrir.classList.remove('hidden');
        await abrirFichaCadastral(state.usuarioLogado.id);
    } else if (ficha && ficha.assinatura_medium_base64) {
        if (tituloEl) tituloEl.innerText = 'Ficha Assinada e Arquivada com a Direção';
        if (descEl) descEl.innerText = 'A sua ficha cadastral já foi preenchida e assinada. Para alterar qualquer dado de Ori, saúde ou assinatura, solicite a liberação à direção.';
        if (btnAbrir) btnAbrir.classList.add('hidden');
        if (boxFicha) boxFicha.classList.add('hidden');
    } else {
        if (tituloEl) tituloEl.innerText = 'Ficha Reservada à Direção Espiritual';
        if (descEl) descEl.innerText = 'Assim que a direção liberar o seu acesso para preencher ou atualizar a sua ficha cadastral, o formulário ficará disponível aqui.';
        if (btnAbrir) btnAbrir.classList.add('hidden');
        if (boxFicha) boxFicha.classList.add('hidden');
    }
}

// =========================================================================
// 3. VISÃO DO ADMIN: LISTAR, FILTRAR E LIBERAR FICHAS
// =========================================================================
export async function carregarFichasAdmin() {
    const [resFilhos, resFichas] = await Promise.all([
        supabase.from('filhos').select('*').order('nome', { ascending: true }),
        supabase.from('fichas_cadastrais').select('*')
    ]);

    filhosCacheLocal = resFilhos.data || [];
    fichasCacheLocal = resFichas.data || [];

    filtrarFichasAdmin();
}

function obterStatusFicha(ficha) {
    const estaLiberada = Boolean(ficha && ficha.liberada_para_preencher === true);
    const jaAssinou = Boolean(ficha && ficha.assinatura_medium_base64);

    if (estaLiberada) return 'liberadas';
    if (jaAssinou) return 'assinadas';
    return 'pendentes';
}

export function filtroFichasAdmin(status) {
    if (!['todas', 'assinadas', 'liberadas', 'pendentes'].includes(status)) return;
    filtroStatusFichasAdmin = status;
    sincronizarBotoesFiltroFichasAdmin();
    filtrarFichasAdmin();
}

function renderizarResumoSaudeAdmin(ficha) {
    if (!ficha) return '';

    const usaMedicacao = Boolean(ficha.usa_medicacao);
    const detalheMedicacao = (ficha.quais_medicacoes || '').trim();
    const detalheLimitacao = (ficha.limitacao_fisica || '').trim();
    const temLimitacao = Boolean(detalheLimitacao);

    if (!usaMedicacao && !temLimitacao) return '';

    const alertas = [];

    if (usaMedicacao) {
        alertas.push(`
            <div class="flex items-start gap-2 text-xs text-amber-900">
                <i class="fa-solid fa-pills text-amber-700 mt-0.5 shrink-0"></i>
                <div>
                    <span class="font-extrabold">Medicação contínua:</span>
                    <span>${detalheMedicacao ? escaparHtml(detalheMedicacao) : 'Sim (sem detalhe informado)'}</span>
                </div>
            </div>
        `);
    }

    if (temLimitacao) {
        alertas.push(`
            <div class="flex items-start gap-2 text-xs text-rose-900">
                <i class="fa-solid fa-heart-pulse text-[#8E2638] mt-0.5 shrink-0"></i>
                <div>
                    <span class="font-extrabold">Limitação / Saúde:</span>
                    <span>${escaparHtml(detalheLimitacao)}</span>
                </div>
            </div>
        `);
    }

    return `
        <div class="bg-[#F5F0E8]/80 border border-[#8E2638]/15 rounded-xl p-3 space-y-1.5">
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-[#8E2638] block">
                Alerta de Saúde para Giras
            </span>
            ${alertas.join('')}
        </div>
    `;
}

export function filtrarFichasAdmin() {
    const container = document.getElementById('lista-fichas-admin');
    if (!container) return;

    const termo = (document.getElementById('filtro-fichas-busca')?.value || '').toLowerCase().trim();

    const listaFiltrada = filhosCacheLocal.filter(f => {
        const ficha = fichasCacheLocal.find(fc => String(fc.filho_id) === String(f.id));
        const statusFicha = obterStatusFicha(ficha);

        if (filtroStatusFichasAdmin !== 'todas' && statusFicha !== filtroStatusFichasAdmin) {
            return false;
        }

        const texto = `${f.nome || ''} ${ficha?.santo_ori || ''} ${ficha?.guias_mochila || ''} ${ficha?.quais_medicacoes || ''} ${ficha?.limitacao_fisica || ''}`.toLowerCase();
        return !termo || texto.includes(termo);
    });

    if (listaFiltrada.length === 0) {
        const mensagemVazia = filtroStatusFichasAdmin === 'todas'
            ? 'Nenhum integrante encontrado.'
            : `Nenhuma ficha na categoria "${filtroStatusFichasAdmin}" com os filtros atuais.`;
        container.innerHTML = `<p class="text-xs text-slate-400 italic py-6 text-center col-span-2">${escaparHtml(mensagemVazia)}</p>`;
        return;
    }

    container.innerHTML = listaFiltrada.map(f => {
        const ficha = fichasCacheLocal.find(fc => String(fc.filho_id) === String(f.id));
        const statusFicha = obterStatusFicha(ficha);
        const estaLiberada = statusFicha === 'liberadas';

        let statusBadge = `<span class="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">Pendente</span>`;
        if (statusFicha === 'liberadas') {
            statusBadge = `<span class="bg-[#A9D8E8]/45 text-[#1e4e5f] border border-[#A9D8E8] text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">Liberada para o Filho</span>`;
        } else if (statusFicha === 'assinadas') {
            statusBadge = `<span class="bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full"><i class="fa-solid fa-check mr-1"></i>Assinada</span>`;
        }

        const resumoSaudeHtml = renderizarResumoSaudeAdmin(ficha);

        return `
            <article class="card-ficha-item space-y-4">
                <div class="flex items-start justify-between gap-3">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-2 mb-1">
                            ${statusBadge}
                        </div>
                        <h4 class="text-lg font-extrabold text-slate-900 capitalize">${escaparHtml(f.nome)}</h4>
                        ${ficha?.santo_ori ? `<p class="text-xs font-bold text-[#8E2638]"><i class="fa-solid fa-crown mr-1"></i>Ori: ${escaparHtml(ficha.santo_ori)}</p>` : ''}
                    </div>
                </div>

                ${resumoSaudeHtml}

                <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <button onclick="toggleLiberarFichaFilho('${f.id}', ${!estaLiberada})" type="button" class="${estaLiberada ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200' : 'bg-[#F5F0E8] hover:bg-[#8E2638] text-[#8E2638] hover:text-white border border-[#8E2638]/25'} text-xs font-extrabold px-3.5 py-2 rounded-xl transition flex items-center gap-1.5">
                        <i class="fa-solid ${estaLiberada ? 'fa-lock' : 'fa-unlock'}"></i>
                        <span>${estaLiberada ? 'Bloquear Preenchimento' : 'Liberar ao Filho'}</span>
                    </button>

                    <button onclick="abrirFichaCadastral('${f.id}')" type="button" class="bg-[#8E2638] hover:bg-[#681927] text-white text-xs font-extrabold px-4 py-2 rounded-xl transition shadow-sm flex items-center gap-1.5">
                        <i class="fa-solid fa-file-pen"></i>
                        <span>Abrir Ficha</span>
                    </button>
                </div>
            </article>
        `;
    }).join('');
}

export async function toggleLiberarFichaFilho(filhoId, liberar) {
    const { error } = await supabase
        .from('fichas_cadastrais')
        .upsert({
            filho_id: filhoId,
            liberada_para_preencher: liberar,
            updated_at: new Date().toISOString()
        }, { onConflict: 'filho_id' });

    if (!error) {
        mostrarToast(
            liberar ? "Ficha Liberada!" : "Acesso Bloqueado",
            liberar ? "O filho já pode preencher e assinar a ficha no portal." : "O preenchimento pelo filho foi encerrado."
        );
        carregarFichasAdmin();
    } else {
        mostrarToast("Erro ao atualizar permissão", error.message || "Não foi possível alterar a liberação da ficha.", "erro");
    }
}

// =========================================================================
// 4. PREENCHIMENTO, CÁLCULO DE IDADE E SALVAMENTO DA FICHA OFICIAL
// =========================================================================
function renderizarAssinaturasAposLayout(ficha, tentativasRestantes = 8) {
    const canvasMedium = document.getElementById('canvas-assinatura-medium');
    const canvasDirecao = document.getElementById('canvas-assinatura-direcao');
    const rectMedium = canvasMedium?.getBoundingClientRect();
    const rectDirecao = canvasDirecao?.getBoundingClientRect();

    const dimensoesProntas = Boolean(
        rectMedium && rectDirecao &&
        rectMedium.width > 0 && rectMedium.height > 0 &&
        rectDirecao.width > 0 && rectDirecao.height > 0
    );

    if (!dimensoesProntas && tentativasRestantes > 0) {
        requestAnimationFrame(() => renderizarAssinaturasAposLayout(ficha, tentativasRestantes - 1));
        return;
    }

    inicializarCanvasAssinatura('canvas-assinatura-medium');
    inicializarCanvasAssinatura('canvas-assinatura-direcao');
    limparCanvasAssinatura('canvas-assinatura-medium');
    limparCanvasAssinatura('canvas-assinatura-direcao');

    if (ficha?.assinatura_medium_base64) {
        desenharImagemNoCanvas('canvas-assinatura-medium', ficha.assinatura_medium_base64);
    }
    if (ficha?.assinatura_direcao_base64) {
        desenharImagemNoCanvas('canvas-assinatura-direcao', ficha.assinatura_direcao_base64);
    }
}

export async function abrirFichaCadastral(filhoId) {
    filhoIdFichaAtual = filhoId;
    const filho = filhosCacheLocal.find(f => String(f.id) === String(filhoId)) || state.usuarioLogado;

    const { data: ficha } = await supabase
        .from('fichas_cadastrais')
        .select('*')
        .eq('filho_id', filhoId)
        .maybeSingle();

    const form = document.getElementById('form-ficha-cadastral-completa');
    if (form) form.reset();

    document.getElementById('fc-nome').value = ficha?.nome_completo || filho?.nome || '';
    document.getElementById('fc-nascimento').value = ficha?.data_nascimento || filho?.data_nascimento || '';
    calcularIdadeFicha();

    document.getElementById('fc-cpf').value = ficha?.cpf || '';
    document.getElementById('fc-rg').value = ficha?.rg || '';
    document.getElementById('fc-telefone').value = ficha?.telefone || '';
    document.getElementById('fc-endereco').value = ficha?.endereco || '';
    document.getElementById('fc-bairro').value = ficha?.bairro || '';
    document.getElementById('fc-cidade').value = ficha?.cidade || '';
    document.getElementById('fc-email').value = ficha?.email || '';

    document.getElementById('fc-frequentou-outro').value = boolParaSimNao(ficha?.frequentou_outro);
    document.getElementById('fc-qual-terreiro').value = ficha?.qual_terreiro || '';
    document.getElementById('fc-tempo-umbanda').value = ficha?.tempo_umbanda || '';
    document.getElementById('fc-santo-ori').value = ficha?.santo_ori || '';
    document.getElementById('fc-possui-obrigacoes').value = boolParaSimNao(ficha?.possui_obrigacoes);
    document.getElementById('fc-quais-obrigacoes').value = ficha?.quais_obrigacoes || '';
    document.getElementById('fc-ja-incorporou').value = boolParaSimNao(ficha?.ja_incorporou);
    document.getElementById('fc-experiencia-incorporacao').value = ficha?.experiencia_incorporacao || '';
    document.getElementById('fc-ja-batizado').value = boolParaSimNao(ficha?.ja_batizado);
    document.getElementById('fc-guias-mochila').value = ficha?.guias_mochila || '';

    document.getElementById('fc-usa-medicacao').value = boolParaSimNao(ficha?.usa_medicacao);
    document.getElementById('fc-quais-medicacoes').value = ficha?.quais_medicacoes || '';
    document.getElementById('fc-limitacao-fisica').value = ficha?.limitacao_fisica || '';

    document.getElementById('fc-aceitou-compromisso').checked = ficha?.aceitou_compromisso === true;
    document.getElementById('fc-data-assinatura').value = ficha?.data_assinatura || dataHoje;

    const badgeStatus = document.getElementById('badge-status-ficha-aberta');
    if (badgeStatus) {
        badgeStatus.innerText = `Ficha de ${filho?.nome || 'Membro'}`;
    }

    const btnFechar = document.getElementById('btn-fechar-ficha-oficial');
    if (btnFechar && state.usuarioLogado?.is_admin) {
        btnFechar.classList.remove('hidden');
    }

    const boxFicha = document.getElementById('box-ficha-oficial');
    boxFicha.classList.remove('hidden');

    requestAnimationFrame(() => renderizarAssinaturasAposLayout(ficha));

    boxFicha.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function fecharFichaOficial() {
    document.getElementById('box-ficha-oficial').classList.add('hidden');
    filhoIdFichaAtual = null;
}

export function calcularIdadeFicha() {
    const nascVal = document.getElementById('fc-nascimento')?.value;
    const idadeInput = document.getElementById('fc-idade');
    if (!nascVal || !idadeInput) return;

    const [ano, mes, dia] = nascVal.split('-').map(Number);
    const hoje = new Date();
    let idade = hoje.getFullYear() - ano;
    const mesDiff = (hoje.getMonth() + 1) - mes;
    if (mesDiff < 0 || (mesDiff === 0 && hoje.getDate() < dia)) {
        idade--;
    }
    if (idade >= 0 && idade < 130) {
        idadeInput.value = idade;
    }
}

function canvasPossuiAssinatura(canvasId) {
    const estado = estadosCanvasAssinatura[canvasId];
    if (estado?.temAssinatura) return true;

    const canvas = document.getElementById(canvasId);
    if (!canvas || canvas.width === 0 || canvas.height === 0) return false;

    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    const dados = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < dados.length; i += 4) {
        if (dados[i] > 0) return true;
    }
    return false;
}

export async function salvarFichaCadastralCompleta(event) {
    event.preventDefault();
    if (!filhoIdFichaAtual) return;

    const canvasMedium = document.getElementById('canvas-assinatura-medium');
    const canvasDirecao = document.getElementById('canvas-assinatura-direcao');

    if (!canvasPossuiAssinatura('canvas-assinatura-medium')) {
        mostrarToast(
            "Assinatura obrigatória",
            "Assine no quadro de Assinatura do Médium / Frequentador antes de salvar a ficha.",
            "erro"
        );
        canvasMedium?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
    }

    const btn = document.getElementById('btn-salvar-ficha-cadastral');
    if (btn) btn.disabled = true;

    const payload = {
        filho_id: filhoIdFichaAtual,
        nome_completo: document.getElementById('fc-nome').value.trim(),
        data_nascimento: document.getElementById('fc-nascimento').value || null,
        cpf: document.getElementById('fc-cpf').value.trim(),
        rg: document.getElementById('fc-rg').value.trim() || null,
        telefone: document.getElementById('fc-telefone').value.trim(),
        endereco: document.getElementById('fc-endereco').value.trim(),
        bairro: document.getElementById('fc-bairro').value.trim(),
        cidade: document.getElementById('fc-cidade').value.trim(),
        email: document.getElementById('fc-email').value.trim() || null,
        frequentou_outro: simNaoParaBool(document.getElementById('fc-frequentou-outro').value),
        qual_terreiro: document.getElementById('fc-qual-terreiro').value.trim() || null,
        tempo_umbanda: document.getElementById('fc-tempo-umbanda').value.trim() || null,
        santo_ori: document.getElementById('fc-santo-ori').value.trim() || null,
        possui_obrigacoes: simNaoParaBool(document.getElementById('fc-possui-obrigacoes').value),
        quais_obrigacoes: document.getElementById('fc-quais-obrigacoes').value.trim() || null,
        ja_incorporou: simNaoParaBool(document.getElementById('fc-ja-incorporou').value),
        experiencia_incorporacao: document.getElementById('fc-experiencia-incorporacao').value.trim() || null,
        ja_batizado: simNaoParaBool(document.getElementById('fc-ja-batizado').value),
        guias_mochila: document.getElementById('fc-guias-mochila').value.trim() || null,
        usa_medicacao: simNaoParaBool(document.getElementById('fc-usa-medicacao').value),
        quais_medicacoes: document.getElementById('fc-quais-medicacoes').value.trim() || null,
        limitacao_fisica: document.getElementById('fc-limitacao-fisica').value.trim() || null,
        aceitou_compromisso: document.getElementById('fc-aceitou-compromisso').checked,
        data_assinatura: document.getElementById('fc-data-assinatura').value || dataHoje,
        assinatura_medium_base64: canvasMedium ? canvasMedium.toDataURL('image/png') : null,
        assinatura_direcao_base64: (canvasDirecao && canvasPossuiAssinatura('canvas-assinatura-direcao'))
            ? canvasDirecao.toDataURL('image/png')
            : null,
        liberada_para_preencher: state.usuarioLogado?.is_admin ? true : false,
        updated_at: new Date().toISOString()
    };

    const { error } = await supabase
        .from('fichas_cadastrais')
        .upsert(payload, { onConflict: 'filho_id' });

    if (btn) btn.disabled = false;

    if (!error) {
        mostrarToast("Ficha Salva!", "Os dados cadastrais, espirituais e assinaturas foram guardados com segurança.");
        if (state.usuarioLogado?.is_admin) {
            carregarFichasAdmin();
        } else {
            carregarEstadoFichaFilho();
        }
    } else {
        mostrarToast("Erro ao guardar ficha", error.message || "Não foi possível salvar a ficha cadastral.", "erro");
    }
}

// =========================================================================
// 5. ASSINATURA DIGITAL NO CANVAS (TOQUE, RATO E ESCALA RETINA)
// =========================================================================
function configurarEstiloPincelCanvas(ctx, dpr) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = '#18181B';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
}

function sincronizarResolucaoCanvas(canvasId, preservarConteudo = true) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    const larguraCss = Math.max(1, Math.round(rect.width || canvas.clientWidth || 380));
    const alturaCss = Math.max(1, Math.round(rect.height || canvas.clientHeight || 130));
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);

    const novaLargura = Math.round(larguraCss * dpr);
    const novaAltura = Math.round(alturaCss * dpr);

    let snapshotAnterior = null;
    const estado = estadosCanvasAssinatura[canvasId];
    if (preservarConteudo && estado?.temAssinatura && canvas.width > 0 && canvas.height > 0) {
        snapshotAnterior = canvas.toDataURL('image/png');
    }

    if (canvas.width !== novaLargura || canvas.height !== novaAltura) {
        canvas.width = novaLargura;
        canvas.height = novaAltura;
    }

    const ctx = canvas.getContext('2d');
    configurarEstiloPincelCanvas(ctx, dpr);

    if (estado) {
        estado.larguraCss = larguraCss;
        estado.alturaCss = alturaCss;
        estado.dpr = dpr;
    }

    if (snapshotAnterior) {
        const img = new Image();
        img.onload = () => {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            ctx.restore();
            configurarEstiloPincelCanvas(ctx, dpr);
        };
        img.src = snapshotAnterior;
    }

    return { canvas, ctx, larguraCss, alturaCss, dpr };
}

function inicializarCanvasAssinatura(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    if (!estadosCanvasAssinatura[canvasId]) {
        estadosCanvasAssinatura[canvasId] = {
            desenhando: false,
            temAssinatura: false,
            larguraCss: 380,
            alturaCss: 130,
            dpr: 1
        };
    }

    sincronizarResolucaoCanvas(canvasId, true);

    if (canvas.dataset.init === '1') return;
    canvas.dataset.init = '1';

    const estado = estadosCanvasAssinatura[canvasId];

    const obterPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches && e.touches.length ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches && e.touches.length ? e.touches[0].clientY : e.clientY;
        return {
            x: clientX - rect.left,
            y: clientY - rect.top
        };
    };

    const iniciar = (e) => {
        if (canvas.style.pointerEvents === 'none') return;
        e.preventDefault();
        const info = sincronizarResolucaoCanvas(canvasId, true);
        if (!info) return;
        estado.desenhando = true;
        estado.temAssinatura = true;
        const pos = obterPos(e);
        info.ctx.beginPath();
        info.ctx.moveTo(pos.x, pos.y);
    };

    const mover = (e) => {
        if (!estado.desenhando || canvas.style.pointerEvents === 'none') return;
        e.preventDefault();
        const ctx = canvas.getContext('2d');
        configurarEstiloPincelCanvas(ctx, estado.dpr);
        const pos = obterPos(e);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
    };

    const parar = () => {
        if (!estado.desenhando) return;
        estado.desenhando = false;
        const ctx = canvas.getContext('2d');
        ctx.closePath();
    };

    canvas.addEventListener('mousedown', iniciar);
    canvas.addEventListener('mousemove', mover);
    canvas.addEventListener('touchstart', iniciar, { passive: false });
    canvas.addEventListener('touchmove', mover, { passive: false });

    estado.parar = parar;
}

function registrarListenersGlobaisCanvas() {
    if (window.__fichasCanvasGlobalListenersInit) return;
    window.__fichasCanvasGlobalListenersInit = true;

    const encerrarTodos = () => {
        Object.values(estadosCanvasAssinatura).forEach(estado => {
            if (typeof estado?.parar === 'function') {
                estado.parar();
            }
        });
    };

    let timerResize = null;
    const redimensionarTodos = () => {
        if (timerResize) clearTimeout(timerResize);
        timerResize = setTimeout(() => {
            timerResize = null;
            Object.keys(estadosCanvasAssinatura).forEach(id => {
                sincronizarResolucaoCanvas(id, true);
            });
        }, 120);
    };

    window.addEventListener('mouseup', encerrarTodos);
    window.addEventListener('touchend', encerrarTodos, { passive: true });
    window.addEventListener('resize', redimensionarTodos);
}

export function limparCanvasAssinatura(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const info = sincronizarResolucaoCanvas(canvasId, false);
    if (!info) return;
    info.ctx.save();
    info.ctx.setTransform(1, 0, 0, 1, 0, 0);
    info.ctx.clearRect(0, 0, canvas.width, canvas.height);
    info.ctx.restore();
    configurarEstiloPincelCanvas(info.ctx, info.dpr);
    if (estadosCanvasAssinatura[canvasId]) {
        estadosCanvasAssinatura[canvasId].desenhando = false;
        estadosCanvasAssinatura[canvasId].temAssinatura = false;
    }
}

function desenharImagemNoCanvas(canvasId, base64Src) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !base64Src) return;
    const info = sincronizarResolucaoCanvas(canvasId, false);
    if (!info) return;

    const img = new Image();
    img.onload = () => {
        info.ctx.save();
        info.ctx.setTransform(1, 0, 0, 1, 0, 0);
        info.ctx.clearRect(0, 0, canvas.width, canvas.height);
        info.ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        info.ctx.restore();
        configurarEstiloPincelCanvas(info.ctx, info.dpr);
        if (estadosCanvasAssinatura[canvasId]) {
            estadosCanvasAssinatura[canvasId].temAssinatura = true;
        }
    };
    img.src = base64Src;
}

// Expor funções para o HTML
Object.assign(window, {
    realizarLogout: realizarLogoutGlobal,
    filtroFichasAdmin,
    filtrarFichasAdmin,
    toggleLiberarFichaFilho,
    abrirFichaCadastral,
    fecharFichaOficial,
    calcularIdadeFicha,
    salvarFichaCadastralCompleta,
    limparCanvasAssinatura
});

inicializarControleAnimacoesVisibilidade();
registrarListenersGlobaisCanvas();

if (usuarioAtivo) {
    inicializarInterface();
}