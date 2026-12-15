import { 
    supabase, mesesNomesCompletos, dataHoje, 
    exigirSessao, realizarLogoutGlobal, mostrarToast 
} from '../shared/config.js';

let filhosCache = [];
let girasFuturasCache = [];
let escalasCache = [];
let idPostoEmEdicao = null;

const timersBadgesRealtime = {};

// Garante que apenas administradores acedam a esta pasta
const adminAtivo = exigirSessao(true);

function sincronizarEstadoVisibilidadeAnimacoes() {
    if (!document.body) return;
    document.body.classList.toggle('aba-oculta', Boolean(document.hidden));
}

function inicializarControleAnimacoesVisibilidade() {
    sincronizarEstadoVisibilidadeAnimacoes();
    document.addEventListener('visibilitychange', sincronizarEstadoVisibilidadeAnimacoes);
}

function normalizarBuscaQuadro(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function postoCorrespondeAoFiltro(posto, termoNormalizado) {
    if (!termoNormalizado) return true;
    const alvo = normalizarBuscaQuadro([
        posto.filho_nome,
        posto.funcao,
        posto.detalhe
    ].join(' '));
    return alvo.includes(termoNormalizado);
}

function filhoTemFuncaoNaProximaGira(filho, giraId, escalasDaGira, cargosFixos) {
    const idFilho = filho && filho.id !== undefined && filho.id !== null ? String(filho.id) : '';
    const nomeFilhoNormalizado = normalizarBuscaQuadro(filho && filho.nome);

    const correspondeAoFilho = (registro) => {
        if (!registro) return false;
        if (idFilho && registro.filho_id !== undefined && registro.filho_id !== null && String(registro.filho_id) === idFilho) {
            return true;
        }
        return Boolean(nomeFilhoNormalizado) && normalizarBuscaQuadro(registro.filho_nome) === nomeFilhoNormalizado;
    };

    if (cargosFixos.some(correspondeAoFilho)) return true;
    if (giraId && escalasDaGira.some(correspondeAoFilho)) return true;
    return false;
}

function renderizarResumoSemEscalaProximaGira() {
    const containerResumo = document.getElementById('resumo-sem-escala-proxima-gira');
    if (!containerResumo) return;

    if (filhosCache.length === 0) {
        containerResumo.className = 'hidden';
        containerResumo.innerHTML = '';
        return;
    }

    if (girasFuturasCache.length === 0) {
        containerResumo.className = 'bg-[#F5F0E8]/80 border border-[#8E2638]/15 rounded-2xl px-4 py-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2';
        containerResumo.innerHTML = `
            <div class="flex items-center gap-2">
                <i class="fa-solid fa-users text-[#8E2638]"></i>
                <span><strong class="text-slate-900">${filhosCache.length}</strong> ${filhosCache.length === 1 ? 'filho ativo' : 'filhos ativos'} na corrente &bull; Nenhuma próxima gira agendada para verificar escala.</span>
            </div>
        `;
        return;
    }

    const proximaGira = girasFuturasCache[0];
    const [ano, mes, dia] = String(proximaGira.data || '').split('-');
    const dataFormatada = dia && mes && ano ? `${dia}/${mes}/${ano}` : (proximaGira.data || 'Próxima Gira');
    const cargosFixos = escalasCache.filter(e => e.gira_id === null);
    const escalasProximaGira = escalasCache.filter(e => String(e.gira_id) === String(proximaGira.id));

    const filhosSemFuncao = filhosCache.filter(
        filho => !filhoTemFuncaoNaProximaGira(filho, proximaGira.id, escalasProximaGira, cargosFixos)
    );

    const totalSemFuncao = filhosSemFuncao.length;
    const totalComFuncao = filhosCache.length - totalSemFuncao;
    const nomesExibidos = filhosSemFuncao.slice(0, 6).map(f => `<span class="capitalize font-bold text-slate-800">${f.nome}</span>`);
    const extrasCount = Math.max(0, filhosSemFuncao.length - nomesExibidos.length);

    containerResumo.className = totalSemFuncao > 0
        ? 'bg-white border border-[#8E2638]/20 rounded-2xl p-4 sm:px-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3'
        : 'bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 sm:px-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3';

    containerResumo.innerHTML = `
        <div class="flex items-start sm:items-center gap-3">
            <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${totalSemFuncao > 0 ? 'bg-[#8E2638]/10 text-[#8E2638] border border-[#8E2638]/20' : 'bg-emerald-100 text-emerald-700 border border-emerald-200'}">
                <i class="fa-solid ${totalSemFuncao > 0 ? 'fa-user-clock' : 'fa-user-check'} text-sm"></i>
            </div>
            <div class="text-xs leading-relaxed">
                <p class="font-extrabold text-slate-900">
                    Próxima gira (${dataFormatada} — ${proximaGira.linha_trabalho}):
                    <span class="${totalSemFuncao > 0 ? 'text-[#8E2638]' : 'text-emerald-700'} ml-1">
                        ${totalSemFuncao} ${totalSemFuncao === 1 ? 'filho sem cargo ou escala' : 'filhos sem cargo ou escala'}
                    </span>
                </p>
                <p class="text-slate-600 mt-0.5">
                    ${totalSemFuncao > 0
                        ? `Sem função atribuída: ${nomesExibidos.join(', ')}${extrasCount > 0 ? ` e mais ${extrasCount}` : ''}.`
                        : 'Todos os filhos da corrente possuem cargo fixo ou função escalada para esta gira.'}
                </p>
            </div>
        </div>
        <div class="flex items-center gap-2 text-[11px] font-extrabold shrink-0">
            <span class="px-3 py-1 rounded-full bg-[#F5F0E8] text-slate-700 border border-[#8E2638]/15">
                Escalados: ${totalComFuncao}/${filhosCache.length}
            </span>
        </div>
    `;
}

// =========================================================================
// 1. ÍCONES LITÚRGICOS POR FUNÇÃO / CARGO
// =========================================================================
function iconeFuncao(funcao) {
    const f = (funcao || '').toLowerCase();
    if (f.includes('pai') || f.includes('mãe') || f.includes('mae')) return 'fa-crown text-[#8E2638]';
    if (f.includes('porteira')) return 'fa-door-open text-[#8E2638]';
    if (f.includes('cambono')) return 'fa-hands-holding-circle text-[#8E2638]';
    if (f.includes('cozinha') || f.includes('café') || f.includes('cafe')) return 'fa-mug-hot text-[#8E2638]';
    if (f.includes('recepção') || f.includes('assistência')) return 'fa-people-arrows text-[#8E2638]';
    if (f.includes('defumação') || f.includes('ervas')) return 'fa-smog text-[#8E2638]';
    if (f.includes('curimba') || f.includes('ogã') || f.includes('oga') || f.includes('atabaque')) return 'fa-drum text-[#8E2638]';
    if (f.includes('zeladoria') || f.includes('congá') || f.includes('conga')) return 'fa-wand-sparkles text-[#8E2638]';
    return 'fa-star text-[#8E2638]';
}

function atualizarEstadoFormularioEdicao() {
    const tituloEl = document.getElementById('titulo-form-escala');
    const avisoEl = document.getElementById('aviso-modo-escala');
    const textoBtnEl = document.getElementById('texto-btn-salvar-escala');
    const btnSalvarEl = document.getElementById('btn-salvar-escala');
    const btnCancelarEl = document.getElementById('btn-cancelar-edicao-escala');

    const estaEditando = Boolean(idPostoEmEdicao);

    if (tituloEl) {
        tituloEl.innerText = estaEditando
            ? 'Editar Cargo ou Posto Escalado'
            : 'Atribuir Cargo ou Escalar Função';
    }

    if (avisoEl) {
        avisoEl.innerHTML = estaEditando
            ? '<i class="fa-solid fa-pen-to-square text-[#8E2638] mr-1"></i> Editando atribuição existente — salve para atualizar'
            : '<i class="fa-solid fa-bell text-[#8E2638] mr-1"></i> O médium é notificado automaticamente no painel';
    }

    if (textoBtnEl) {
        textoBtnEl.innerText = estaEditando ? 'Atualizar Cargo / Posto' : 'Salvar Cargo / Posto';
    }

    if (btnSalvarEl) {
        const icone = btnSalvarEl.querySelector('i');
        if (icone) {
            icone.className = estaEditando ? 'fa-solid fa-floppy-disk' : 'fa-solid fa-plus';
        }
    }

    if (btnCancelarEl) {
        btnCancelarEl.classList.toggle('hidden', !estaEditando);
    }
}

export function cancelarEdicaoPostoGira() {
    idPostoEmEdicao = null;
    const selectGira = document.getElementById('escala-gira-id');
    const selectFilho = document.getElementById('escala-filho-id');
    const inputFuncao = document.getElementById('escala-funcao');
    const inputDetalhe = document.getElementById('escala-detalhe');

    if (selectGira) selectGira.value = 'TODAS';
    if (selectFilho) selectFilho.value = '';
    if (inputFuncao) inputFuncao.value = '';
    if (inputDetalhe) inputDetalhe.value = '';

    atualizarEstadoFormularioEdicao();
}

export function editarPostoGira(id) {
    const posto = escalasCache.find(item => String(item.id) === String(id));
    if (!posto) {
        mostrarToast('Registro Não Encontrado', 'Não foi possível localizar o cargo ou posto para edição.', 'erro');
        return;
    }

    idPostoEmEdicao = posto.id;

    const selectGira = document.getElementById('escala-gira-id');
    const selectFilho = document.getElementById('escala-filho-id');
    const inputFuncao = document.getElementById('escala-funcao');
    const inputDetalhe = document.getElementById('escala-detalhe');

    if (selectGira) {
        const alvoGira = posto.gira_id === null ? 'TODAS' : String(posto.gira_id);
        const existeOpcao = Array.from(selectGira.options).some(opt => opt.value === alvoGira);
        if (!existeOpcao && posto.gira_id) {
            const optExtra = document.createElement('option');
            optExtra.value = String(posto.gira_id);
            optExtra.textContent = '📅 Gira Vinculada (Atual)';
            selectGira.appendChild(optExtra);
        }
        selectGira.value = alvoGira;
    }

    if (selectFilho) {
        const alvoFilho = posto.filho_id ? String(posto.filho_id) : '';
        if (alvoFilho && Array.from(selectFilho.options).some(opt => opt.value === alvoFilho)) {
            selectFilho.value = alvoFilho;
        } else if (posto.filho_nome) {
            const matchNome = Array.from(selectFilho.options).find(
                opt => opt.textContent.trim().toLowerCase() === String(posto.filho_nome).trim().toLowerCase()
            );
            selectFilho.value = matchNome ? matchNome.value : '';
        }
    }

    if (inputFuncao) inputFuncao.value = posto.funcao || '';
    if (inputDetalhe) inputDetalhe.value = posto.detalhe || '';

    atualizarEstadoFormularioEdicao();

    const formSecao = document.getElementById('form-escala-gira');
    if (formSecao) {
        formSecao.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (inputFuncao) {
        inputFuncao.focus();
    }
}

export function filtrarQuadroOficial() {
    renderizarQuadroOficial();
}

export function limparFiltroQuadroOficial() {
    const inputFiltro = document.getElementById('filtro-quadro-oficial');
    if (inputFiltro) inputFiltro.value = '';
    renderizarQuadroOficial();
}

// =========================================================================
// 2. CARREGAR SELETORES E QUADRO DE CARGOS & ESCALAS
// =========================================================================
function renderizarQuadroOficial() {
    renderizarResumoSemEscalaProximaGira();

    const containerLista = document.getElementById('lista-escalas-gira-admin');
    const inputFiltro = document.getElementById('filtro-quadro-oficial');
    const btnLimpar = document.getElementById('btn-limpar-filtro-quadro');

    if (!containerLista) return;

    const termoFiltro = normalizarBuscaQuadro(inputFiltro ? inputFiltro.value : '');
    const temFiltro = termoFiltro.length > 0;

    if (btnLimpar) {
        btnLimpar.classList.toggle('hidden', !temFiltro);
    }

    const todosCargosFixos = escalasCache.filter(e => e.gira_id === null);
    const cargosFixosFiltrados = todosCargosFixos.filter(cf => postoCorrespondeAoFiltro(cf, termoFiltro));

    let htmlFinal = '';
    let totalResultadosFiltrados = cargosFixosFiltrados.length;

    // BLOCO A: CARGOS FIXOS E PERMANENTES DA CASA
    const mostrarBlocoFixos = !temFiltro || cargosFixosFiltrados.length > 0;
    if (mostrarBlocoFixos) {
        const labelContagemFixos = temFiltro
            ? `${cargosFixosFiltrados.length} de ${todosCargosFixos.length} ${todosCargosFixos.length === 1 ? 'Cargo' : 'Cargos'}`
            : `${todosCargosFixos.length} ${todosCargosFixos.length === 1 ? 'Cargo Ativo' : 'Cargos Ativos'}`;

        htmlFinal += `
            <div class="pro-card p-6 sm:p-8 relative overflow-hidden">
                <div class="barra-topo-card bg-[#8E2638]"></div>
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 border-b border-[#8E2638]/10 pb-4">
                    <div class="flex items-center gap-3">
                        <div class="icone-editorial-grena">
                            <i class="fa-solid fa-crown text-base"></i>
                        </div>
                        <div>
                            <span class="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#8E2638] block">Validade Permanente</span>
                            <h4 class="text-base sm:text-lg font-extrabold text-slate-900">Cargos Fixos da Casa (Todas as Giras)</h4>
                        </div>
                    </div>
                    <span class="text-xs font-extrabold text-[#8E2638] bg-[#8E2638]/10 border border-[#8E2638]/20 px-3 py-1 rounded-full w-fit">
                        ${labelContagemFixos}
                    </span>
                </div>

                ${cargosFixosFiltrados.length === 0 ? `
                    <div class="bg-[#F5F0E8]/70 p-6 rounded-2xl border border-dashed border-[#8E2638]/20 text-center">
                        <p class="text-xs text-slate-500 font-medium">Nenhum cargo fixo permanente atribuído ainda. Selecione "Todas as Giras" acima para registar.</p>
                    </div>
                ` : `
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        ${cargosFixosFiltrados.map(cf => renderizarCardPosto(cf, true)).join('')}
                    </div>
                `}
            </div>
        `;
    }

    // BLOCO B: ESCALAS ESPECÍFICAS DAS PRÓXIMAS GIRAS AGENDADAS
    if (girasFuturasCache.length === 0) {
        if (!temFiltro) {
            htmlFinal += `
                <div class="pro-card p-8 text-center bg-[#F5F0E8]/50 border border-dashed border-[#8E2638]/20">
                    <i class="fa-regular fa-calendar-plus text-2xl text-[#8E2638]/40 mb-2"></i>
                    <p class="text-sm font-bold text-slate-700">Nenhuma gira futura agendada no momento</p>
                    <p class="text-xs text-slate-500 mt-1">Agende uma gira no módulo "Giras & Avisos" para escalar postos específicos por data.</p>
                </div>
            `;
        }
    } else {
        girasFuturasCache.forEach(gira => {
            const [ano, mes, dia] = gira.data.split('-');
            const postosDestaGira = escalasCache.filter(e => e.gira_id === gira.id);
            const postosFiltrados = postosDestaGira.filter(p => postoCorrespondeAoFiltro(p, termoFiltro));
            totalResultadosFiltrados += postosFiltrados.length;

            if (temFiltro && postosFiltrados.length === 0) {
                return;
            }

            const labelContagemGira = temFiltro
                ? `${postosFiltrados.length} de ${postosDestaGira.length} ${postosDestaGira.length === 1 ? 'Escalado' : 'Escalados'}`
                : `${postosDestaGira.length} ${postosDestaGira.length === 1 ? 'Escalado' : 'Escalados'}`;

            htmlFinal += `
                <div class="pro-card p-6 sm:p-8 relative overflow-hidden">
                    <div class="barra-topo-card bg-[#A9D8E8]"></div>
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 border-b border-[#8E2638]/10 pb-4">
                        <div class="flex items-center gap-3.5">
                            <div class="flex flex-col items-center justify-center bg-[#8E2638] text-white rounded-2xl p-2.5 min-w-[58px] text-center shadow-sm">
                                <span class="text-[9px] font-extrabold uppercase tracking-widest text-[#A9D8E8]">${mesesNomesCompletos[parseInt(mes)-1].substring(0,3)}</span>
                                <span class="text-lg font-black leading-none mt-0.5">${dia}</span>
                            </div>
                            <div>
                                <span class="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#2b677a] block">Escala do Dia &bull; ${dia}/${mes}/${ano}</span>
                                <h4 class="text-base sm:text-lg font-extrabold text-slate-900">${gira.linha_trabalho}</h4>
                            </div>
                        </div>
                        <span class="text-xs font-extrabold text-[#1e4e5f] bg-[#A9D8E8]/35 border border-[#A9D8E8] px-3 py-1 rounded-full w-fit">
                            ${labelContagemGira}
                        </span>
                    </div>

                    ${postosFiltrados.length === 0 ? `
                        <div class="bg-[#F5F0E8]/60 p-5 rounded-2xl border border-dashed border-[#8E2638]/15 text-center">
                            <p class="text-xs text-slate-500 font-medium">Nenhum posto extra escalado especificamente para esta gira (apenas os cargos fixos da casa).</p>
                        </div>
                    ` : `
                        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            ${postosFiltrados.map(p => renderizarCardPosto(p, false)).join('')}
                        </div>
                    `}
                </div>
            `;
        });
    }

    if (temFiltro && totalResultadosFiltrados === 0) {
        htmlFinal = `
            <div class="pro-card p-8 text-center bg-[#F5F0E8]/60 border border-dashed border-[#8E2638]/20 space-y-2">
                <p class="text-sm font-bold text-slate-700">Nenhum cargo ou posto encontrado para "${inputFiltro ? inputFiltro.value.trim() : ''}"</p>
                <p class="text-xs text-slate-500">Tente pesquisar por outro nome de filho, cargo ou função.</p>
                <button type="button" onclick="limparFiltroQuadroOficial()" class="mt-2 inline-flex items-center gap-1.5 bg-[#8E2638] text-white text-xs font-extrabold px-4 py-2 rounded-xl transition">
                    <i class="fa-solid fa-rotate-left"></i>
                    <span>Limpar busca</span>
                </button>
            </div>
        `;
    }

    containerLista.innerHTML = htmlFinal;
}

export async function carregarModuloCargosPostos() {
    const selectGira = document.getElementById('escala-gira-id');
    const selectFilho = document.getElementById('escala-filho-id');

    const [resFilhos, resGiras, resEscalas] = await Promise.all([
        supabase.from('filhos').select('id, nome').order('nome', { ascending: true }),
        supabase.from('giras').select('*').gte('data', dataHoje).order('data', { ascending: true }),
        supabase.from('escala_gira').select('*').order('created_at', { ascending: false })
    ]);

    filhosCache = resFilhos.data || [];
    girasFuturasCache = resGiras.data || [];
    escalasCache = resEscalas.data || [];

    // 1. Preencher Seletor de Destino (Cargo Fixo vs Gira Específica)
    if (selectGira) {
        const valorAtualGira = selectGira.value;
        let opcoesGira = `<option value="TODAS">🌟 Todas as Giras (Cargo / Função Fixa da Casa)</option>`;
        girasFuturasCache.forEach(g => {
            const [ano, mes, dia] = g.data.split('-');
            opcoesGira += `<option value="${g.id}">📅 ${dia}/${mes}/${ano} — ${g.linha_trabalho}</option>`;
        });
        selectGira.innerHTML = opcoesGira;
        if (valorAtualGira && (valorAtualGira === 'TODAS' || girasFuturasCache.some(g => g.id === valorAtualGira))) {
            selectGira.value = valorAtualGira;
        }
    }

    // 2. Preencher Seletor de Filhos da Corrente
    if (selectFilho) {
        const valorAtualFilho = selectFilho.value;
        if (filhosCache.length === 0) {
            selectFilho.innerHTML = `<option value="">Nenhum filho cadastrado</option>`;
        } else {
            selectFilho.innerHTML = `<option value="">Selecione um filho da corrente...</option>` +
                filhosCache.map(f => `<option value="${f.id}">${f.nome}</option>`).join('');
            if (valorAtualFilho) selectFilho.value = valorAtualFilho;
        }
    }

    // 3. Renderizar Quadro de Cargos Fixos e Escalas por Gira
    renderizarQuadroOficial();
}

function renderizarCardPosto(posto, isFixo) {
    const emEdicao = idPostoEmEdicao !== null && String(idPostoEmEdicao) === String(posto.id);
    return `
        <div class="card-posto-item flex flex-col justify-between gap-3 ${isFixo ? 'bg-[#F5F0E8]/40' : 'bg-white'} ${emEdicao ? 'ring-2 ring-[#8E2638]' : ''}">
            <div>
                <div class="flex items-start justify-between gap-2">
                    <span class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider ${isFixo ? 'text-[#8E2638]' : 'text-[#2b677a]'}">
                        <i class="fa-solid ${iconeFuncao(posto.funcao)}"></i>
                        ${posto.funcao}
                    </span>
                    <div class="flex items-center gap-1 shrink-0">
                        <button onclick="editarPostoGira('${posto.id}')" type="button" title="Editar cargo ou orientação" class="text-slate-400 hover:text-[#2b677a] w-7 h-7 rounded-lg hover:bg-[#A9D8E8]/30 flex items-center justify-center transition">
                            <i class="fa-solid fa-pen-to-square text-xs"></i>
                        </button>
                        <button onclick="removerPostoGira('${posto.id}')" type="button" title="Remover atribuição" class="text-slate-400 hover:text-[#8E2638] w-7 h-7 rounded-lg hover:bg-[#8E2638]/10 flex items-center justify-center transition">
                            <i class="fa-solid fa-trash-can text-xs"></i>
                        </button>
                    </div>
                </div>
                <p class="text-base font-black text-slate-900 capitalize mt-1">${posto.filho_nome}</p>
                ${posto.detalhe ? `
                    <p class="text-xs text-slate-600 font-medium mt-2 pt-2 border-t border-[#8E2638]/10 leading-relaxed">
                        <i class="fa-solid fa-circle-info text-[#8E2638]/70 mr-1"></i>${posto.detalhe}
                    </p>
                ` : ''}
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-slate-100 text-[10px] font-bold text-slate-400">
                <span>${isFixo ? '🌟 Permanente' : '📅 Escala da Gira'}</span>
                <span class="text-emerald-700"><i class="fa-solid fa-check mr-0.5"></i>Visível no Painel</span>
            </div>
        </div>
    `;
}

function normalizarFuncaoComparacao(funcao) {
    return String(funcao || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

// =========================================================================
// 3. SALVAR, ATUALIZAR E REMOVER CARGO / POSTO DA GIRA
// =========================================================================
export async function salvarPostoGira(event) {
    event.preventDefault();
    const giraVal = document.getElementById('escala-gira-id').value;
    const filhoId = document.getElementById('escala-filho-id').value;
    const funcao = document.getElementById('escala-funcao').value.trim();
    const detalhe = document.getElementById('escala-detalhe').value.trim();
    const btn = document.getElementById('btn-salvar-escala');

    if (!filhoId || !funcao) return;

    const filhoObj = filhosCache.find(f => String(f.id) === String(filhoId));
    const filhoNome = filhoObj ? filhoObj.nome : 'Integrante';
    const giraIdFinal = giraVal === 'TODAS' ? null : giraVal;
    const estaEditando = Boolean(idPostoEmEdicao);

    if (btn) btn.disabled = true;

    let consultaExistentes = supabase.from('escala_gira').select('id, filho_id, filho_nome, funcao, gira_id');
    consultaExistentes = giraIdFinal === null
        ? consultaExistentes.is('gira_id', null)
        : consultaExistentes.eq('gira_id', giraIdFinal);

    const { data: existentes, error: erroConsulta } = await consultaExistentes;

    if (erroConsulta) {
        if (btn) btn.disabled = false;
        console.error('Erro ao verificar duplicidade na escala:', erroConsulta);
        mostrarToast('Erro ao Validar', erroConsulta.message || 'Não foi possível verificar conflitos de escala.', 'erro');
        return;
    }

    const listaExistentes = (existentes || []).filter(
        item => !estaEditando || String(item.id) !== String(idPostoEmEdicao)
    );
    const funcaoNormalizada = normalizarFuncaoComparacao(funcao);
    const mesmoFilhoNoDestino = listaExistentes.filter(item => String(item.filho_id) === String(filhoId));
    const mesmoCargoNoDestino = listaExistentes.filter(item => normalizarFuncaoComparacao(item.funcao) === funcaoNormalizada);

    if (mesmoFilhoNoDestino.length > 0 || mesmoCargoNoDestino.length > 0) {
        const contextoDestino = giraIdFinal === null ? 'nos Cargos Fixos da Casa' : 'nesta gira específica';
        const avisos = [];

        if (mesmoFilhoNoDestino.length > 0) {
            const funcoesExistentes = mesmoFilhoNoDestino.map(item => `"${item.funcao}"`).join(', ');
            avisos.push(`${filhoNome} já consta ${contextoDestino} como ${funcoesExistentes}.`);
        }

        if (mesmoCargoNoDestino.length > 0) {
            const nomesExistentes = mesmoCargoNoDestino.map(item => item.filho_nome).join(', ');
            avisos.push(`O cargo/posto "${funcao}" já está atribuído a ${nomesExistentes} ${contextoDestino}.`);
        }

        const confirmarDuplicidade = confirm(
            `Atenção — possível duplicidade ou conflito de escala:\n\n${avisos.join('\n')}\n\nDeseja ${estaEditando ? 'atualizar' : 'salvar'} mesmo assim?`
        );

        if (!confirmarDuplicidade) {
            if (btn) btn.disabled = false;
            mostrarToast('Operação Cancelada', 'Verifique a escala antes de confirmar.');
            return;
        }
    }

    const payload = {
        gira_id: giraIdFinal,
        filho_id: filhoId,
        filho_nome: filhoNome,
        funcao: funcao,
        detalhe: detalhe || null
    };

    const operacao = estaEditando
        ? await supabase.from('escala_gira').update(payload).eq('id', idPostoEmEdicao)
        : await supabase.from('escala_gira').insert([payload]);

    if (btn) btn.disabled = false;

    if (!operacao.error) {
        const eraEdicao = estaEditando;
        cancelarEdicaoPostoGira();
        mostrarToast(
            eraEdicao
                ? 'Atribuição Atualizada!'
                : (giraIdFinal === null ? 'Cargo Fixo Atribuído!' : 'Posto Escalado!'),
            `${filhoNome} — ${funcao}.`
        );
        carregarModuloCargosPostos();
    } else {
        console.error('Erro ao salvar/atualizar cargo ou posto na gira:', operacao.error);
        mostrarToast('Erro ao Salvar', operacao.error.message || 'Não foi possível salvar o cargo ou posto na gira.', 'erro');
    }
}

export async function removerPostoGira(id) {
    if (confirm("Deseja remover este cargo/posto da escala?")) {
        const { error } = await supabase.from('escala_gira').delete().eq('id', id);
        if (!error) {
            if (idPostoEmEdicao !== null && String(idPostoEmEdicao) === String(id)) {
                cancelarEdicaoPostoGira();
            }
            mostrarToast("Posto Removido", "A atribuição foi retirada da escala.");
            carregarModuloCargosPostos();
        }
    }
}

// =========================================================================
// 4. BADGES DE NOTIFICAÇÃO DO MENU SUPERIOR E TEMPO REAL
// =========================================================================
function configurarBadgeMenu(idElemento, total) {
    const el = document.getElementById(idElemento);
    if (!el) return;
    if (total && total > 0) {
        el.innerText = total;
        el.classList.remove('hidden');
    } else {
        el.classList.add('hidden');
    }
}

async function consultarEAtualizarBadgeTabela(tabela) {
    if (tabela === 'pedidos_oracao') {
        const { count, error } = await supabase
            .from('pedidos_oracao')
            .select('id', { count: 'exact', head: true });
        if (!error) configurarBadgeMenu('badge-oracao-admin', count);
    } else if (tabela === 'doacoes') {
        const { count, error } = await supabase
            .from('doacoes')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'pendente');
        if (!error) configurarBadgeMenu('badge-doacoes-admin', count);
    } else if (tabela === 'comprovantes') {
        const { count, error } = await supabase
            .from('comprovantes')
            .select('id', { count: 'exact', head: true });
        if (!error) configurarBadgeMenu('badge-comprovantes-menu', count);
    }
}

function atualizarBadgeMenuAdmin(tabela, esperaMs = 200) {
    if (timersBadgesRealtime[tabela]) {
        clearTimeout(timersBadgesRealtime[tabela]);
    }
    timersBadgesRealtime[tabela] = setTimeout(() => {
        delete timersBadgesRealtime[tabela];
        consultarEAtualizarBadgeTabela(tabela);
    }, esperaMs);
}

function inicializarBadgesMenuAdmin() {
    ['pedidos_oracao', 'doacoes', 'comprovantes'].forEach((tabela) => {
        consultarEAtualizarBadgeTabela(tabela);
    });
}

supabase.channel('admin-cargos-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'escala_gira' }, () => carregarModuloCargosPostos())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'filhos' }, () => carregarModuloCargosPostos())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'giras' }, () => carregarModuloCargosPostos())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos_oracao' }, () => atualizarBadgeMenuAdmin('pedidos_oracao'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'doacoes' }, () => atualizarBadgeMenuAdmin('doacoes'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comprovantes' }, () => atualizarBadgeMenuAdmin('comprovantes'))
    .subscribe();

// Expor funções para os botões do HTML
Object.assign(window, {
    realizarLogout: realizarLogoutGlobal,
    salvarPostoGira,
    editarPostoGira,
    cancelarEdicaoPostoGira,
    removerPostoGira,
    filtrarQuadroOficial,
    limparFiltroQuadroOficial
});

inicializarControleAnimacoesVisibilidade();

if (adminAtivo) {
    carregarModuloCargosPostos();
    inicializarBadgesMenuAdmin();
}