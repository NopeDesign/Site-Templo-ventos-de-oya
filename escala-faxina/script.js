import { 
    supabase, mesesNomesCompletos, dataHoje, state, 
    exigirSessao, realizarLogoutGlobal, mostrarToast 
} from '../shared/config.js';

let girasCacheLocal = [];
let escalasCacheLocal = [];
let presencasCacheLocal = [];
let avisosCacheLocal = [];
let timerPresencasRealtime = null;
const timersBadgesRealtime = {};

const PRECEITO_PADRAO = "Proibido carne vermelha, bebida alcoólica e relação sexual 24h antes.";

const TEMPLATES_GIRA = {
    "Pretos Velhos": { roupa: "Branca", banho: PRECEITO_PADRAO },
    "Caboclos": { roupa: "Branca", banho: PRECEITO_PADRAO },
    "Boiadeiros": { roupa: "Branca", banho: PRECEITO_PADRAO },
    "Baianos": { roupa: "Branca", banho: PRECEITO_PADRAO },
    "Malandros": { roupa: "Branca e Vermelha", banho: `Alecrim, Levante e Peregum Roxo | ${PRECEITO_PADRAO}` },
    "Exu e Pombagira": { roupa: "Preta e Vermelha", banho: PRECEITO_PADRAO },
    "Exu Mirim": { roupa: "Branca (Outra cor apenas se a mãe liberar)", banho: `Palha de alho, Hortelã e Alecrim | ${PRECEITO_PADRAO}` },
    "Marinheiros": { roupa: "Branca", banho: PRECEITO_PADRAO },
    "Erês": { roupa: "Branca", banho: PRECEITO_PADRAO },
    "Desenvolvimento": { roupa: "Branca", banho: PRECEITO_PADRAO }
};

let roupaEditadaManualmente = false;
let banhoEditadoManualmente = false;

// Pausa animações contínuas quando a aba estiver oculta
function sincronizarVisibilidadeAnimacoes() {
    document.body.classList.toggle('aba-oculta', document.hidden);
}
document.addEventListener('visibilitychange', sincronizarVisibilidadeAnimacoes);
sincronizarVisibilidadeAnimacoes();

// Garante que apenas administradores acedam a esta pasta
const adminAtivo = exigirSessao(true);

// Preenche as datas padrão nos formulários ao abrir a página
const inputGiraData = document.getElementById('gira-data');
if (inputGiraData) inputGiraData.value = dataHoje;

const inputAvisoValidade = document.getElementById('aviso-validade');
if (inputAvisoValidade) inputAvisoValidade.value = dataHoje;

// Monitora alterações manuais nos campos de roupa e banho
const inputGiraRoupa = document.getElementById('gira-roupa');
if (inputGiraRoupa) {
    inputGiraRoupa.addEventListener('input', () => {
        roupaEditadaManualmente = inputGiraRoupa.value.trim() !== '';
    });
}

const inputGiraBanho = document.getElementById('gira-banho');
if (inputGiraBanho) {
    inputGiraBanho.addEventListener('input', () => {
        banhoEditadoManualmente = inputGiraBanho.value.trim() !== '';
    });
}

function normalizarTextoBusca(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function formatarDataBrSimples(dataIso) {
    if (!dataIso) return 'A confirmar';
    const [ano, mes, dia] = String(dataIso).split('-');
    return (dia && mes && ano) ? `${dia}/${mes}/${ano}` : dataIso;
}

// =========================================================================
// 1. PREENCHIMENTO INTELIGENTE DE ROUPA E PRECEITO POR LINHA DE TRABALHO
// =========================================================================
export function atualizarResumoGira() {
    const inputTemplate = document.getElementById('gira-template');
    const inputRoupa = document.getElementById('gira-roupa');
    const inputBanho = document.getElementById('gira-banho');
    if (!inputTemplate || !inputRoupa || !inputBanho) return;

    const linha = inputTemplate.value.trim();
    if (!linha) return;

    const templateSelecionado = TEMPLATES_GIRA[linha];

    if (templateSelecionado) {
        if (!roupaEditadaManualmente || inputRoupa.value.trim() === '') {
            inputRoupa.value = templateSelecionado.roupa;
            roupaEditadaManualmente = false;
        }
        if (!banhoEditadoManualmente || inputBanho.value.trim() === '') {
            inputBanho.value = templateSelecionado.banho;
            banhoEditadoManualmente = false;
        }
        return;
    }

    if (inputRoupa.value.trim() === '') {
        inputRoupa.value = "Branca";
        roupaEditadaManualmente = false;
    }
    if (inputBanho.value.trim() === '') {
        inputBanho.value = PRECEITO_PADRAO;
        banhoEditadoManualmente = false;
    }
}

// =========================================================================
// 2. AGENDAR, EDITAR, FILTRAR E LISTAR GIRAS COM CHECK-IN DA CORRENTE
// =========================================================================
export function editarGiraAdmin(id) {
    const gira = girasCacheLocal.find(g => String(g.id) === String(id));
    if (!gira) return;

    document.getElementById('gira-edit-id').value = gira.id;
    document.getElementById('gira-data').value = gira.data || dataHoje;
    document.getElementById('gira-template').value = gira.linha_trabalho || '';
    document.getElementById('gira-abertura').value = gira.horario_abertura ? gira.horario_abertura.substring(0, 5) : '19:00';
    document.getElementById('gira-fechamento').value = gira.horario_fechamento ? gira.horario_fechamento.substring(0, 5) : '22:00';
    document.getElementById('gira-roupa').value = gira.roupa || 'Branca';
    document.getElementById('gira-banho').value = gira.banho_ervas || '';

    roupaEditadaManualmente = true;
    banhoEditadoManualmente = true;

    const titulo = document.getElementById('titulo-form-gira');
    if (titulo) titulo.innerText = 'Editar Gira Agendada';

    const labelBtn = document.getElementById('label-btn-salvar-gira');
    if (labelBtn) labelBtn.innerText = 'Salvar Alterações da Gira';

    const btnCancelar = document.getElementById('btn-cancelar-edicao-gira');
    if (btnCancelar) btnCancelar.classList.remove('hidden');

    const secaoForm = document.getElementById('form-gira');
    if (secaoForm) secaoForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function cancelarEdicaoGira() {
    const formGira = document.getElementById('form-agendar-gira');
    if (formGira) formGira.reset();

    const inputEditId = document.getElementById('gira-edit-id');
    if (inputEditId) inputEditId.value = '';

    roupaEditadaManualmente = false;
    banhoEditadoManualmente = false;

    if (inputGiraData) inputGiraData.value = dataHoje;
    document.getElementById('gira-abertura').value = '19:00';
    document.getElementById('gira-fechamento').value = '22:00';
    document.getElementById('gira-roupa').value = 'Branca';

    const titulo = document.getElementById('titulo-form-gira');
    if (titulo) titulo.innerText = 'Agendar Nova Gira';

    const labelBtn = document.getElementById('label-btn-salvar-gira');
    if (labelBtn) labelBtn.innerText = 'Publicar Agendamento no Calendário';

    const btnCancelar = document.getElementById('btn-cancelar-edicao-gira');
    if (btnCancelar) btnCancelar.classList.add('hidden');
}

export async function salvarGira(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-salvar-gira');
    if (btn) btn.disabled = true;

    const editId = document.getElementById('gira-edit-id').value.trim();
    const dadosGira = {
        data: document.getElementById('gira-data').value, 
        linha_trabalho: document.getElementById('gira-template').value.trim(), 
        horario_abertura: document.getElementById('gira-abertura').value, 
        horario_fechamento: document.getElementById('gira-fechamento').value, 
        roupa: document.getElementById('gira-roupa').value.trim() || 'Branca', 
        banho_ervas: document.getElementById('gira-banho').value.trim() 
    };

    let erroOperacao = null;

    if (editId) {
        const { data, error } = await supabase
            .from('giras')
            .update(dadosGira)
            .eq('id', editId)
            .select('id');

        if (error) {
            erroOperacao = error;
        } else if (!data || data.length === 0) {
            erroOperacao = { message: 'Permissão de atualização (UPDATE) bloqueada no Supabase para a tabela giras.' };
        }
    } else {
        const { error } = await supabase.from('giras').insert([dadosGira]);
        erroOperacao = error;
    }

    if (btn) btn.disabled = false;

    if (!erroOperacao) { 
        mostrarToast(
            editId ? 'Gira Atualizada!' : 'Gira Agendada!',
            editId ? 'As alterações da gira foram salvas no calendário.' : 'O calendário oficial da corrente foi atualizado.'
        );
        cancelarEdicaoGira();
        carregarGirasAdmin(); 
    } else {
        console.error('Erro ao salvar gira:', erroOperacao);
        mostrarToast('Erro ao Salvar Gira', erroOperacao.message || 'Não foi possível salvar o agendamento da gira.', 'erro');
    }
}

function atualizarOpcoesMesGiras() {
    const selectMes = document.getElementById('filtro-giras-mes');
    if (!selectMes) return;

    const valorAtual = selectMes.value || 'TODOS';
    const contagemPorMes = {};

    girasCacheLocal.forEach((gira) => {
        if (!gira.data) return;
        const chaveMes = gira.data.substring(0, 7);
        contagemPorMes[chaveMes] = (contagemPorMes[chaveMes] || 0) + 1;
    });

    const mesesOrdenados = Object.keys(contagemPorMes).sort();
    let opcoesHtml = `<option value="TODOS">Todos os Meses (${girasCacheLocal.length})</option>`;

    mesesOrdenados.forEach((chaveMes) => {
        const [ano, mes] = chaveMes.split('-');
        const nomeMes = mesesNomesCompletos[parseInt(mes, 10) - 1] || mes;
        opcoesHtml += `<option value="${chaveMes}">${nomeMes} ${ano} (${contagemPorMes[chaveMes]})</option>`;
    });

    selectMes.innerHTML = opcoesHtml;
    selectMes.value = mesesOrdenados.includes(valorAtual) ? valorAtual : 'TODOS';
}

export function filtrarGirasAdmin() {
    renderizarGirasCacheAdmin();
}

export function limparFiltrosGirasAdmin() {
    const inputBusca = document.getElementById('filtro-giras-busca');
    const selectMes = document.getElementById('filtro-giras-mes');
    if (inputBusca) inputBusca.value = '';
    if (selectMes) selectMes.value = 'TODOS';
    renderizarGirasCacheAdmin();
}

function renderizarGirasCacheAdmin() {
    const containerAdmin = document.getElementById('container-giras-admin');
    if (!containerAdmin) return;

    const inputBusca = document.getElementById('filtro-giras-busca');
    const selectMes = document.getElementById('filtro-giras-mes');
    const btnLimpar = document.getElementById('btn-limpar-filtro-giras');
    const resumoFiltro = document.getElementById('resumo-filtro-giras');

    const termoBusca = normalizarTextoBusca(inputBusca ? inputBusca.value : '');
    const mesSelecionado = selectMes ? selectMes.value : 'TODOS';
    const temFiltroAtivo = termoBusca !== '' || mesSelecionado !== 'TODOS';

    if (btnLimpar) {
        btnLimpar.classList.toggle('hidden', !temFiltroAtivo);
    }

    if (girasCacheLocal.length === 0) { 
        if (resumoFiltro) resumoFiltro.classList.add('hidden');
        containerAdmin.innerHTML = `
            <div class="text-center py-10 bg-[#F5F0E8]/60 rounded-2xl border border-dashed border-[#8E2638]/20">
                <i class="fa-regular fa-calendar-xmark text-2xl text-[#8E2638]/40 mb-2"></i>
                <p class="text-slate-500 text-sm font-medium">Nenhuma gira agendada para os próximos dias.</p>
            </div>`;
        return; 
    }

    const idProximaGira = girasCacheLocal[0].id;

    const girasFiltradas = girasCacheLocal.filter((gira) => {
        if (mesSelecionado !== 'TODOS' && (!gira.data || !gira.data.startsWith(mesSelecionado))) {
            return false;
        }

        if (!termoBusca) return true;

        const [ano, mes, dia] = (gira.data || '').split('-');
        const nomeMes = mes ? (mesesNomesCompletos[parseInt(mes, 10) - 1] || '') : '';
        const mesCurto = nomeMes.substring(0, 3);
        const dataBr = dia && mes && ano ? `${dia}/${mes}/${ano} ${dia}/${mes}` : '';

        const textoAlvo = normalizarTextoBusca([
            gira.linha_trabalho,
            gira.roupa || 'Branca',
            gira.banho_ervas,
            gira.data,
            dataBr,
            nomeMes,
            mesCurto
        ].join(' '));

        return textoAlvo.includes(termoBusca);
    });

    if (resumoFiltro) {
        if (temFiltroAtivo) {
            resumoFiltro.innerHTML = `<span>Exibindo <strong class="text-[#8E2638]">${girasFiltradas.length}</strong> de ${girasCacheLocal.length} giras agendadas</span>`;
            resumoFiltro.classList.remove('hidden');
        } else {
            resumoFiltro.classList.add('hidden');
        }
    }

    if (girasFiltradas.length === 0) {
        containerAdmin.innerHTML = `
            <div class="text-center py-10 bg-[#F5F0E8]/60 rounded-2xl border border-dashed border-[#8E2638]/20 space-y-2.5">
                <i class="fa-solid fa-magnifying-glass text-2xl text-[#8E2638]/40"></i>
                <p class="text-slate-700 text-sm font-bold">Nenhuma gira encontrada para este filtro.</p>
                <p class="text-slate-500 text-xs">Tente buscar por outra linha, vestimenta, preceito ou selecione "Todos os Meses".</p>
                <div class="pt-2">
                    <button type="button" onclick="limparFiltrosGirasAdmin()" class="btn-limpar-filtro">
                        <i class="fa-solid fa-rotate-left"></i>
                        <span>Limpar filtros</span>
                    </button>
                </div>
            </div>`;
        return;
    }
    
    let html = '<div class="space-y-4">';
    girasFiltradas.forEach((gira) => {
        const [, mes, dia] = gira.data.split('-');
        const isProx = gira.id === idProximaGira;
        const horaAb = gira.horario_abertura ? gira.horario_abertura.substring(0, 5) : '19:00';
        const infoRoupa = gira.roupa || 'Branca';
        
        const postosDaGira = escalasCacheLocal.filter(e => e.gira_id === gira.id || e.gira_id === null);

        const htmlPostos = postosDaGira.length === 0 ? '' : `
            <div class="pt-2.5 border-t border-[#8E2638]/10">
                <p class="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider mb-1.5">
                    <i class="fa-solid fa-clipboard-user mr-1 text-[#8E2638]"></i>Cargos &amp; Postos Escalados (${postosDaGira.length}):
                </p>
                <div class="flex flex-wrap gap-1.5">
                    ${postosDaGira.map(p => `
                        <span class="inline-flex items-center gap-1 ${p.gira_id === null ? 'bg-[#F5F0E8] text-[#8E2638] border-[#8E2638]/25' : 'bg-[#A9D8E8]/30 text-[#1e4e5f] border-[#A9D8E8]'} border text-[11px] font-bold px-2.5 py-0.5 rounded-lg capitalize">
                            <strong>${p.funcao}:</strong> ${p.filho_nome.split(' ')[0]} 
                            ${p.detalhe ? `<span class="text-slate-500 font-normal">(${p.detalhe})</span>` : ''}
                        </span>
                    `).join('')}
                </div>
            </div>`;

        const presencasDestaGira = presencasCacheLocal.filter(pr => pr.gira_id === gira.id);
        const qtdPresentes = presencasDestaGira.filter(pr => pr.status === 'presente').length;
        const qtdAusentes = presencasDestaGira.filter(pr => pr.status === 'ausente').length;

        const htmlCheckin = `
            <div class="pt-3 mt-1 border-t border-[#8E2638]/10 flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                    <span class="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-extrabold px-3 py-1 rounded-xl">
                        <i class="fa-solid fa-circle-check text-emerald-600"></i> ${qtdPresentes} Confirmados
                    </span>
                    <span class="inline-flex items-center gap-1.5 bg-[#8E2638]/10 text-[#8E2638] border border-[#8E2638]/25 text-xs font-extrabold px-3 py-1 rounded-xl">
                        <i class="fa-solid fa-circle-xmark"></i> ${qtdAusentes} Ausentes
                    </span>
                </div>
                <div class="flex items-center gap-2">
                    <button onclick="abrirModalPresencasAdmin('${gira.id}')" type="button" class="bg-[#8E2638] hover:bg-[#681927] text-white text-xs font-extrabold px-4 py-2 rounded-xl transition flex items-center gap-1.5 shadow-sm">
                        <i class="fa-solid fa-users-viewfinder"></i> Ver Lista de Presença
                    </button>
                    <button onclick="editarGiraAdmin('${gira.id}')" type="button" title="Editar Gira" class="bg-[#F5F0E8] hover:bg-[#A9D8E8]/30 text-[#1e4e5f] border border-[#8E2638]/15 text-xs font-bold px-3 py-2 rounded-xl transition">
                        <i class="fa-solid fa-pen-to-square"></i>
                    </button>
                    <button onclick="apagarGiraAdmin('${gira.id}')" type="button" title="Cancelar/Apagar Gira" class="bg-[#F5F0E8] hover:bg-red-100 text-slate-500 hover:text-red-700 border border-[#8E2638]/15 text-xs font-bold px-3 py-2 rounded-xl transition">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </div>`;

        html += `
        <div class="pro-card pro-card-hover p-5 flex flex-col sm:flex-row items-start sm:items-center gap-5 ${isProx ? "ring-2 ring-[#8E2638]/25 bg-gradient-to-r from-[#F5F0E8]/60 to-white" : ""}">
            <div class="flex flex-col items-center justify-center ${isProx ? "bg-[#8E2638] text-white shadow-md" : "bg-[#F5F0E8] text-[#8E2638] border border-[#8E2638]/20"} rounded-2xl p-3.5 min-w-[76px] text-center shrink-0">
                <span class="text-[10px] font-extrabold uppercase tracking-widest ${isProx ? "text-[#A9D8E8]" : "text-slate-500"}">${mesesNomesCompletos[parseInt(mes, 10) - 1].substring(0, 3)}</span>
                <span class="text-2xl font-black leading-none mt-1">${dia}</span>
            </div>

            <div class="flex-grow space-y-2.5 w-full">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h4 class="font-extrabold text-lg text-slate-900 tracking-tight">${gira.linha_trabalho}</h4>
                    ${isProx ? `<span class="bg-[#A9D8E8]/45 text-[#1e4e5f] border border-[#A9D8E8] text-[10px] px-2.5 py-0.5 rounded-full font-extrabold uppercase tracking-wider flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-[#8E2638] indicador-proxima-gira"></span> Próxima Gira</span>` : ''}
                </div>

                <div class="flex flex-wrap items-center gap-2 pt-0.5">
                    <span class="inline-flex items-center gap-1.5 text-xs font-bold bg-[#F5F0E8] text-slate-700 px-3 py-1 rounded-lg border border-[#8E2638]/15">
                        <i class="fa-regular fa-clock text-[#8E2638]"></i> ${horaAb}h
                    </span>
                    <span class="inline-flex items-center gap-1.5 text-xs font-bold bg-[#F5F0E8] text-slate-700 px-3 py-1 rounded-lg border border-[#8E2638]/15">
                        <i class="fa-solid fa-shirt text-[#8E2638]"></i> Roupa: ${infoRoupa}
                    </span>
                </div>

                ${gira.banho_ervas ? `
                <div class="bg-[#A9D8E8]/20 border border-[#A9D8E8]/60 rounded-xl p-3 text-xs text-slate-700 flex items-start gap-2.5">
                    <i class="fa-solid fa-leaf text-[#2b677a] mt-0.5"></i>
                    <p class="leading-relaxed"><strong class="text-slate-900 font-bold">Preceito &amp; Ervas:</strong> ${gira.banho_ervas}</p>
                </div>` : ''}

                ${htmlPostos}
                ${htmlCheckin}
            </div>
        </div>`;
    });
    html += '</div>';
    containerAdmin.innerHTML = html;
}

export async function carregarGirasAdmin() {
    const containerAdmin = document.getElementById('container-giras-admin');
    if (!containerAdmin) return;

    const [resGiras, resEscalas, resPresencas] = await Promise.all([
        supabase.from('giras').select('*').gte('data', dataHoje).order('data', { ascending: true }),
        supabase.from('escala_gira').select('*').order('funcao', { ascending: true }),
        supabase.from('presencas_gira').select('*')
    ]);
    
    girasCacheLocal = resGiras.data || [];
    escalasCacheLocal = resEscalas.data || [];
    presencasCacheLocal = resPresencas.data || [];

    atualizarOpcoesMesGiras();
    renderizarGirasCacheAdmin();
}

export async function atualizarPresencasGiraAdmin(giraIdAfetada = null) {
    const { data, error } = await supabase.from('presencas_gira').select('*');
    if (error) return;

    presencasCacheLocal = data || [];
    renderizarGirasCacheAdmin();

    const modalPres = document.getElementById('modal-presencas-admin');
    if (modalPres && !modalPres.classList.contains('hidden')) {
        const idAberto = modalPres.dataset.giraId;
        if (idAberto && (!giraIdAfetada || String(idAberto) === String(giraIdAfetada))) {
            await abrirModalPresencasAdmin(idAberto);
        }
    }
}

function agendarAtualizacaoPresencas(giraIdAfetada = null) {
    if (timerPresencasRealtime) clearTimeout(timerPresencasRealtime);
    timerPresencasRealtime = setTimeout(() => {
        atualizarPresencasGiraAdmin(giraIdAfetada);
    }, 200);
}

export async function apagarGiraAdmin(id) {
    if (confirm("Deseja realmente apagar esta gira do calendário?")) {
        const { error } = await supabase.from('giras').delete().eq('id', id);
        if (!error) {
            const editIdAtual = document.getElementById('gira-edit-id').value;
            if (String(editIdAtual) === String(id)) {
                cancelarEdicaoGira();
            }
            mostrarToast("Gira Removida", "O agendamento foi apagado do calendário.");
            carregarGirasAdmin();
        } else {
            console.error('Erro ao apagar gira:', error);
            mostrarToast("Erro ao Remover", error.message || "Não foi possível apagar a gira do calendário.", "erro");
        }
    }
}

// =========================================================================
// 3. MODAL DE LISTA DE PRESENÇA E JUSTIFICATIVAS DA GIRA
// =========================================================================
export async function abrirModalPresencasAdmin(giraId) {
    const modalEl = document.getElementById('modal-presencas-admin');
    if (modalEl) modalEl.dataset.giraId = giraId;

    const gira = girasCacheLocal.find(g => g.id === giraId);
    const tituloEl = document.getElementById('modal-pres-admin-titulo');
    if (gira && tituloEl) {
        const dataBr = gira.data.split('-').reverse().join('/');
        tituloEl.innerText = `${gira.linha_trabalho} (${dataBr})`;
    }

    const [resFilhos, resPres] = await Promise.all([
        supabase.from('filhos').select('id, nome').order('nome'),
        supabase.from('presencas_gira').select('*').eq('gira_id', giraId).order('filho_nome')
    ]);

    const todosFilhos = resFilhos.data || [];
    const respostas = resPres.data || [];

    const confirmados = respostas.filter(r => r.status === 'presente');
    const ausentes = respostas.filter(r => r.status === 'ausente');
    const idsQueResponderam = respostas.map(r => r.filho_id);
    const pendentes = todosFilhos.filter(f => !idsQueResponderam.includes(f.id));

    document.getElementById('cont-admin-presentes').innerText = confirmados.length;
    document.getElementById('cont-admin-ausentes').innerText = ausentes.length;
    document.getElementById('cont-admin-pendentes').innerText = pendentes.length;

    const divConfirmados = document.getElementById('lista-admin-confirmados');
    divConfirmados.innerHTML = confirmados.length === 0
        ? `<p class="text-xs text-slate-400 italic py-2">Nenhum médium confirmou presença ainda.</p>`
        : confirmados.map(c => `
            <div class="flex items-center justify-between p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs">
                <span class="font-bold text-slate-800 capitalize"><i class="fa-solid fa-check text-emerald-700 mr-2"></i>${c.filho_nome}</span>
                <span class="text-[10px] font-extrabold uppercase text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">Confirmado</span>
            </div>
        `).join('');

    const divAusentes = document.getElementById('lista-admin-ausentes');
    divAusentes.innerHTML = ausentes.length === 0
        ? `<p class="text-xs text-slate-400 italic py-2">Nenhuma ausência registada.</p>`
        : ausentes.map(a => `
            <div class="p-3 bg-[#8E2638]/5 border border-[#8E2638]/25 rounded-xl text-xs space-y-1.5">
                <div class="flex items-center justify-between">
                    <span class="font-extrabold text-slate-900 capitalize"><i class="fa-solid fa-user-xmark text-[#8E2638] mr-1.5"></i>${a.filho_nome}</span>
                    <span class="text-[10px] font-extrabold uppercase text-[#8E2638] bg-[#8E2638]/10 px-2 py-0.5 rounded-md">Ausente</span>
                </div>
                <p class="text-slate-700 font-medium bg-white p-2.5 rounded-lg border border-[#8E2638]/15">
                    <strong class="text-[#8E2638]">Motivo:</strong> ${a.justificativa || 'Sem motivo detalhado.'}
                </p>
            </div>
        `).join('');

    const divPendentes = document.getElementById('lista-admin-pendentes');
    divPendentes.innerHTML = pendentes.length === 0
        ? `<p class="text-xs text-emerald-700 font-bold">Todos os filhos da corrente já responderam!</p>`
        : pendentes.map(p => `
            <span class="inline-flex items-center gap-1 bg-[#F5F0E8] text-slate-700 border border-[#8E2638]/15 text-[11px] font-semibold px-2.5 py-1 rounded-full capitalize">
                ${p.nome}
            </span>
        `).join('');

    document.getElementById('modal-presencas-admin').classList.remove('hidden');
}

export function fecharModalPresencasAdmin() {
    const modalEl = document.getElementById('modal-presencas-admin');
    if (modalEl) delete modalEl.dataset.giraId;
    document.getElementById('modal-presencas-admin').classList.add('hidden');
}

// =========================================================================
// 4. PUBLICAR, EDITAR E GERIR COMUNICADOS OFICIAIS DO MURAL
// =========================================================================
export function editarAvisoAdmin(id) {
    const aviso = avisosCacheLocal.find(a => String(a.id) === String(id));
    if (!aviso) return;

    document.getElementById('aviso-edit-id').value = aviso.id;
    document.getElementById('aviso-validade').value = aviso.data_expiracao || dataHoje;
    document.getElementById('aviso-tipo').value = aviso.tipo || 'normal';
    document.getElementById('aviso-titulo').value = aviso.titulo || '';
    document.getElementById('aviso-mensagem').value = aviso.mensagem || '';

    const titulo = document.getElementById('titulo-form-aviso');
    if (titulo) titulo.innerText = 'Editar Comunicado';

    const labelBtn = document.getElementById('label-btn-salvar-aviso');
    if (labelBtn) labelBtn.innerText = 'Salvar Alterações';

    const btnCancelar = document.getElementById('btn-cancelar-edicao-aviso');
    if (btnCancelar) btnCancelar.classList.remove('hidden');

    const secaoForm = document.getElementById('form-aviso');
    if (secaoForm) secaoForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function cancelarEdicaoAviso() {
    const formAviso = document.getElementById('form-criar-aviso');
    if (formAviso) formAviso.reset();

    const inputEditId = document.getElementById('aviso-edit-id');
    if (inputEditId) inputEditId.value = '';

    if (inputAvisoValidade) inputAvisoValidade.value = dataHoje;

    const titulo = document.getElementById('titulo-form-aviso');
    if (titulo) titulo.innerText = 'Publicar Comunicado';

    const labelBtn = document.getElementById('label-btn-salvar-aviso');
    if (labelBtn) labelBtn.innerText = 'Distribuir Comunicado';

    const btnCancelar = document.getElementById('btn-cancelar-edicao-aviso');
    if (btnCancelar) btnCancelar.classList.add('hidden');
}

export async function salvarAviso(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-salvar-aviso');
    if (btn) btn.disabled = true;

    const editId = document.getElementById('aviso-edit-id').value.trim();
    const dadosAviso = {
        data_expiracao: document.getElementById('aviso-validade').value, 
        tipo: document.getElementById('aviso-tipo').value, 
        titulo: document.getElementById('aviso-titulo').value.trim(), 
        mensagem: document.getElementById('aviso-mensagem').value.trim()
    };

    let erroOperacao = null;

    if (editId) {
        const { data, error } = await supabase
            .from('avisos')
            .update(dadosAviso)
            .eq('id', editId)
            .select('id');

        if (error) {
            erroOperacao = error;
        } else if (!data || data.length === 0) {
            erroOperacao = { message: 'Permissão de atualização (UPDATE) bloqueada no Supabase para a tabela avisos.' };
        }
    } else {
        const { error } = await supabase.from('avisos').insert([{
            data_publicacao: dataHoje,
            data_expiracao: dadosAviso.data_expiracao,
            tipo: dadosAviso.tipo,
            titulo: dadosAviso.titulo,
            mensagem: dadosAviso.mensagem
        }]);
        erroOperacao = error;
    }

    if (btn) btn.disabled = false;

    if (!erroOperacao) { 
        mostrarToast(
            editId ? 'Comunicado Atualizado!' : 'Comunicado Publicado!',
            editId ? 'O aviso atualizado já aparece no mural dos filhos.' : 'O aviso já está disponível no mural dos filhos.'
        );
        cancelarEdicaoAviso();
        carregarAvisosAdmin();
    } else {
        console.error('Erro ao salvar aviso:', erroOperacao);
        mostrarToast('Erro ao Salvar Aviso', erroOperacao.message || 'Não foi possível salvar o comunicado.', 'erro');
    }
}

export async function carregarAvisosAdmin() {
    const container = document.getElementById('admin-lista-avisos');
    if (!container) return;

    const { data } = await supabase
        .from('avisos')
        .select('*')
        .gte('data_expiracao', dataHoje)
        .order('data_publicacao', { ascending: false });

    const avisos = data || [];
    avisosCacheLocal = avisos;

    if (avisos.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-400 italic py-2 text-center">Nenhum comunicado ativo no mural.</p>`;
        return;
    }

    container.innerHTML = avisos.map(a => {
        const expBr = a.data_expiracao.split('-').reverse().join('/');
        return `
            <div class="flex items-center justify-between p-3 bg-[#F5F0E8]/70 border border-[#8E2638]/15 rounded-xl text-xs gap-2">
                <div class="min-w-0">
                    <p class="font-extrabold text-slate-900 truncate">${a.titulo}</p>
                    <p class="text-[10px] font-semibold text-slate-500">Visível até ${expBr}</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button onclick="editarAvisoAdmin('${a.id}')" type="button" title="Editar aviso" class="text-[#1e4e5f] hover:bg-[#A9D8E8]/30 px-2 py-1 rounded-lg transition shrink-0">
                        <i class="fa-solid fa-pen-to-square"></i>
                    </button>
                    <button onclick="apagarAvisoAdmin('${a.id}')" type="button" title="Remover aviso" class="text-slate-400 hover:text-red-700 px-2 py-1 rounded-lg hover:bg-red-100 transition shrink-0">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

export async function apagarAvisoAdmin(id) {
    if (confirm("Deseja remover este comunicado do mural?")) {
        const { error } = await supabase.from('avisos').delete().eq('id', id);
        if (!error) {
            const editIdAtual = document.getElementById('aviso-edit-id').value;
            if (String(editIdAtual) === String(id)) {
                cancelarEdicaoAviso();
            }
            mostrarToast("Aviso Removido", "O comunicado foi retirado do mural.");
            carregarAvisosAdmin();
        } else {
            console.error('Erro ao apagar aviso:', error);
            mostrarToast("Erro ao Remover", error.message || "Não foi possível remover o comunicado.", "erro");
        }
    }
}

// =========================================================================
// 5. BADGES DE NOTIFICAÇÃO DO MENU SUPERIOR E TEMPO REAL
// =========================================================================
function aplicarBadgeMenu(idElemento, total) {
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
        if (!error) aplicarBadgeMenu('badge-oracao-admin', count);
    } else if (tabela === 'doacoes_registros') {
        const { count, error } = await supabase
            .from('doacoes_registros')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'pendente');
        if (!error) aplicarBadgeMenu('badge-doacoes-admin', count);
    } else if (tabela === 'comprovantes') {
        const { count, error } = await supabase
            .from('comprovantes')
            .select('id', { count: 'exact', head: true });
        if (!error) aplicarBadgeMenu('badge-comprovantes-menu', count);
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
    ['pedidos_oracao', 'doacoes_registros', 'comprovantes'].forEach((tabela) => {
        consultarEAtualizarBadgeTabela(tabela);
    });
}

// =========================================================================
// 6. RESUMO SEMANAL AUTOMÁTICO PARA WHATSAPP (1 CLIQUE)
// =========================================================================
async function copiarTextoComFallback(texto) {
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        return true;
    }

    const temp = document.createElement('textarea');
    temp.value = texto;
    temp.setAttribute('readonly', '');
    temp.style.position = 'fixed';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(temp);
    if (!ok) {
        throw new Error('Falha ao copiar para a área de transferência.');
    }
    return true;
}

export async function gerarResumoSemanalWhatsApp() {
    const btn = document.getElementById('btn-resumo-whatsapp');
    if (btn) btn.disabled = true;

    try {
        const gira = girasCacheLocal[0] || null;
        const avisos = avisosCacheLocal || [];

        let textoFaxina = 'Consultar aba Escala de Faxina.';
        try {
            const { data: grupos, error: erroFaxina } = await supabase
                .from('grupos_faxina')
                .select('id, nome, proxima_data, observacao')
                .gte('proxima_data', dataHoje)
                .order('proxima_data', { ascending: true })
                .limit(1);

            if (!erroFaxina && grupos?.[0]) {
                const proxGrupo = grupos[0];
                const obs = proxGrupo.observacao ? ` — ${proxGrupo.observacao}` : '';
                const baseFaxina = proxGrupo.proxima_data
                    ? `${proxGrupo.nome} (${formatarDataBrSimples(proxGrupo.proxima_data)})${obs}`
                    : `${proxGrupo.nome}${obs}`;

                const { data: integrantes } = await supabase
                    .from('filhos')
                    .select('nome')
                    .eq('grupo_faxina_id', proxGrupo.id)
                    .order('nome', { ascending: true });

                const nomes = (integrantes || []).map(f => f.nome).filter(Boolean);
                textoFaxina = nomes.length > 0
                    ? `${baseFaxina}\nEquipe: ${nomes.join(', ')}`
                    : baseFaxina;
            }
        } catch {
            // Mantém o texto padrão se a consulta falhar
        }

        const linhas = [
            '*TEMPLO DE UMBANDA VENTOS DE OYÁ*',
            '_Resumo Semanal da Corrente_',
            ''
        ];

        if (gira) {
            const horaAb = gira.horario_abertura ? gira.horario_abertura.substring(0, 5) : '19:00';
            const horaFe = gira.horario_fechamento ? gira.horario_fechamento.substring(0, 5) : '22:00';
            linhas.push(
                `*Próxima gira:* ${gira.linha_trabalho || 'Gira da Casa'}`,
                `*Data:* ${formatarDataBrSimples(gira.data)}`,
                `*Horário:* ${horaAb}h às ${horaFe}h`,
                `*Vestimenta:* ${gira.roupa || 'Branca'}`,
                `*Banho / preceito:* ${gira.banho_ervas || 'Conforme orientação da direção'}`
            );
        } else {
            linhas.push('*Próxima gira:* A confirmar pela direção.');
        }

        linhas.push('', '*Avisos ativos:*');
        if (avisos.length > 0) {
            avisos.forEach((a) => {
                const titulo = a.titulo ? `*${a.titulo}*` : '';
                const msg = a.mensagem ? `: ${a.mensagem}` : '';
                linhas.push(`• ${titulo}${msg}`);
            });
        } else {
            linhas.push('• Nenhum comunicado ativo no momento.');
        }

        linhas.push('', `*Escala de faxina:* ${textoFaxina}`);

        const resumo = linhas.join('\n').trim();
        await copiarTextoComFallback(resumo);
        mostrarToast('Resumo copiado!', 'Texto semanal pronto para colar no grupo do WhatsApp.');
        return resumo;
    } catch (err) {
        console.error('Erro ao gerar resumo WhatsApp:', err);
        mostrarToast('Atenção', 'Não foi possível copiar o resumo automaticamente.', 'erro');
        return null;
    } finally {
        if (btn) btn.disabled = false;
    }
}

supabase.channel('admin-giras-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'presencas_gira' }, (payload) => {
        const pres = payload.new || payload.old;
        if (payload.new) {
            if (payload.new.status === 'ausente') {
                mostrarToast(`⚠️ Ausência Justificada`, `${payload.new.filho_nome}: "${payload.new.justificativa || 'Sem motivo'}"`);
            } else {
                mostrarToast(`✅ Presença Confirmada`, `${payload.new.filho_nome} confirmou presença na gira.`);
            }
        }
        agendarAtualizacaoPresencas(pres && pres.gira_id ? pres.gira_id : null);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos_oracao' }, () => atualizarBadgeMenuAdmin('pedidos_oracao'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'doacoes_registros' }, () => atualizarBadgeMenuAdmin('doacoes_registros'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comprovantes' }, () => atualizarBadgeMenuAdmin('comprovantes'))
    .subscribe();

// Expor funções para os eventos do HTML
Object.assign(window, {
    realizarLogout: realizarLogoutGlobal,
    atualizarResumoGira,
    salvarGira,
    editarGiraAdmin,
    cancelarEdicaoGira,
    apagarGiraAdmin,
    filtrarGirasAdmin,
    limparFiltrosGirasAdmin,
    abrirModalPresencasAdmin,
    fecharModalPresencasAdmin,
    salvarAviso,
    editarAvisoAdmin,
    cancelarEdicaoAviso,
    apagarAvisoAdmin,
    gerarResumoSemanalWhatsApp
});

if (adminAtivo) {
    carregarGirasAdmin();
    carregarAvisosAdmin();
    inicializarBadgesMenuAdmin();
}