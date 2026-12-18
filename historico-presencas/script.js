import {
    supabase,
    exigirSessao,
    realizarLogoutGlobal,
    mostrarToast,
    formatarDataBR
} from '../shared/config.js';

const adminAtivo = exigirSessao(true);

let filhosCache = [];
let girasCache = [];
let presencasCache = [];
let filtroBusca = '';
let janelaGiras = 10;
let apenasApoio = false;
let mediumSelecionadoId = null;
let timerRealtime = null;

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

function formatarData(dataIso) {
    if (!dataIso) return 'Sem data';
    if (typeof formatarDataBR === 'function') {
        return formatarDataBR(String(dataIso).slice(0, 10));
    }
    const partes = String(dataIso).slice(0, 10).split('-');
    return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : dataIso;
}

function calcularResumoMedium(filho, girasRecentes, mapaPresencasPorFilho) {
    const mapaGira = mapaPresencasPorFilho.get(String(filho.id)) || new Map();

    let confirmados = 0;
    let ausentes = 0;
    let semResposta = 0;
    let ausenciasSeguidas = 0;
    let contagemSequencia = 0;

    const historicoGiras = girasRecentes.map((gira) => {
        const registro = mapaGira.get(String(gira.id)) || null;
        const status = registro?.status || 'sem_resposta';

        if (status === 'presente') {
            confirmados += 1;
            contagemSequencia = 0;
        } else if (status === 'ausente') {
            ausentes += 1;
            contagemSequencia += 1;
            if (contagemSequencia > ausenciasSeguidas) ausenciasSeguidas = contagemSequencia;
        } else {
            semResposta += 1;
            contagemSequencia = 0;
        }

        return {
            giraId: gira.id,
            data: gira.data,
            linha: gira.linha_trabalho || 'Gira da Casa',
            status,
            justificativa: registro?.justificativa || ''
        };
    });

    const totalBase = girasRecentes.length;
    const percentual = totalBase > 0 ? Math.round((confirmados / totalBase) * 100) : 0;
    const precisaApoio =
        totalBase >= 2 && (ausenciasSeguidas >= 2 || (confirmados + ausentes > 0 && percentual < 60));

    return {
        filho,
        confirmados,
        ausentes,
        semResposta,
        totalBase,
        percentual,
        ausenciasSeguidas,
        precisaApoio,
        historicoGiras
    };
}

function obterGirasRecentes() {
    const ordenadas = [...girasCache].sort((a, b) =>
        String(b.data || '').localeCompare(String(a.data || ''))
    );
    if (janelaGiras === 0) return ordenadas;
    return ordenadas.slice(0, janelaGiras);
}

function renderizarMetricas(resumos) {
    const totalMediuns = resumos.length;
    const comApoio = resumos.filter((r) => r.precisaApoio).length;
    const somaPct = resumos.reduce((acc, r) => acc + r.percentual, 0);
    const mediaAssiduidade = totalMediuns > 0 ? Math.round(somaPct / totalMediuns) : 0;

    const elTotal = document.getElementById('metrica-total-mediuns');
    const elMedia = document.getElementById('metrica-assiduidade');
    const elApoio = document.getElementById('metrica-apoio');

    if (elTotal) elTotal.textContent = String(totalMediuns);
    if (elMedia) elMedia.textContent = `${mediaAssiduidade}%`;
    if (elApoio) elApoio.textContent = String(comApoio);
}

function renderizarDetalheMedium(resumo) {
    const painel = document.getElementById('painel-detalhe-medium');
    if (!painel) return;

    if (!resumo) {
        painel.classList.add('hidden');
        painel.innerHTML = '';
        return;
    }

    const { filho, confirmados, ausentes, semResposta, percentual, precisaApoio, historicoGiras } = resumo;

    painel.classList.remove('hidden');
    painel.innerHTML = `
        <div class="detalhe-topo">
            <div>
                <span class="eyebrow">Histórico Individual</span>
                <h3 class="detalhe-nome">${escapeHtml(filho.nome)}</h3>
            </div>
            <button type="button" class="btn-fechar-detalhe" data-fechar-detalhe="true" aria-label="Fechar detalhe">
                <i class="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
        </div>

        <div class="detalhe-kpis">
            <div class="kpi-mini">
                <span>Assiduidade</span>
                <strong>${percentual}%</strong>
            </div>
            <div class="kpi-mini ok">
                <span>Confirmados</span>
                <strong>${confirmados}</strong>
            </div>
            <div class="kpi-mini alerta">
                <span>Ausências</span>
                <strong>${ausentes}</strong>
            </div>
            <div class="kpi-mini neutro">
                <span>Sem resposta</span>
                <strong>${semResposta}</strong>
            </div>
        </div>

        ${precisaApoio ? `
            <div class="aviso-apoio-box">
                <i class="fa-solid fa-hand-holding-heart" aria-hidden="true"></i>
                <span>Este médium apresenta ausências seguidas ou assiduidade abaixo de 60% na janela selecionada. Vale um acolhimento da direção.</span>
            </div>
        ` : ''}

        <div class="timeline-presencas">
            ${historicoGiras.length === 0
                ? '<p class="estado-vazio">Nenhuma gira registrada nesta janela.</p>'
                : historicoGiras.map((h) => {
                    const classeStatus =
                        h.status === 'presente'
                            ? 'status-presente'
                            : h.status === 'ausente'
                                ? 'status-ausente'
                                : 'status-pendente';
                    const rotulo =
                        h.status === 'presente'
                            ? 'Confirmado'
                            : h.status === 'ausente'
                                ? 'Ausente'
                                : 'Sem resposta';

                    return `
                        <div class="timeline-linha ${classeStatus}">
                            <div class="timeline-info">
                                <strong>${escapeHtml(h.linha)}</strong>
                                <span>${escapeHtml(formatarData(h.data))}</span>
                                ${h.justificativa
                                    ? `<p class="timeline-motivo">Motivo: ${escapeHtml(h.justificativa)}</p>`
                                    : ''}
                            </div>
                            <span class="pill-status ${classeStatus}">${rotulo}</span>
                        </div>
                    `;
                }).join('')}
        </div>
    `;
}

function renderizarListaMediuns() {
    const container = document.getElementById('lista-historico-mediuns');
    if (!container) return;

    const girasRecentes = obterGirasRecentes();
    const mapaPresencasPorFilho = new Map();

    presencasCache.forEach((pr) => {
        const chaveFilho = String(pr.filho_id || '');
        if (!chaveFilho) return;
        if (!mapaPresencasPorFilho.has(chaveFilho)) {
            mapaPresencasPorFilho.set(chaveFilho, new Map());
        }
        mapaPresencasPorFilho.get(chaveFilho).set(String(pr.gira_id), pr);
    });

    const resumosTodos = filhosCache.map((filho) =>
        calcularResumoMedium(filho, girasRecentes, mapaPresencasPorFilho)
    );

    renderizarMetricas(resumosTodos);

    const buscaNorm = normalizar(filtroBusca);
    const filtrados = resumosTodos
        .filter((r) => {
            if (apenasApoio && !r.precisaApoio) return false;
            if (!buscaNorm) return true;
            return normalizar(r.filho.nome).includes(buscaNorm);
        })
        .sort((a, b) => {
            if (a.precisaApoio !== b.precisaApoio) return a.precisaApoio ? -1 : 1;
            return a.percentual - b.percentual;
        });

    if (mediumSelecionadoId) {
        const selecionado = resumosTodos.find((r) => String(r.filho.id) === String(mediumSelecionadoId));
        renderizarDetalheMedium(selecionado || null);
    } else {
        renderizarDetalheMedium(null);
    }

    if (!filtrados.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhum médium encontrado com os filtros atuais.</p>';
        return;
    }

    container.innerHTML = filtrados.map((r) => {
        const ativo = String(r.filho.id) === String(mediumSelecionadoId);
        return `
            <article class="card-medium ${ativo ? 'selecionado' : ''} ${r.precisaApoio ? 'alerta-apoio' : ''}">
                <div class="card-medium-topo">
                    <div>
                        <h3 class="card-medium-nome">${escapeHtml(r.filho.nome)}</h3>
                        <span class="card-medium-sub">${r.confirmados} presenças &bull; ${r.ausentes} ausências &bull; ${r.semResposta} sem resposta</span>
                    </div>
                    <span class="badge-pct ${r.precisaApoio ? 'baixo' : 'ok'}">${r.percentual}%</span>
                </div>

                <div class="barra-assiduidade">
                    <div class="barra-assiduidade-fill ${r.precisaApoio ? 'baixo' : 'ok'}" style="width: ${r.percentual}%"></div>
                </div>

                <div class="card-medium-rodape">
                    ${r.precisaApoio
                        ? `<span class="tag-apoio"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Precisa de apoio</span>`
                        : `<span class="tag-regular">Assiduidade regular</span>`}
                    <button type="button" class="btn-ver-historico" data-medium-id="${escapeHtml(r.filho.id)}">
                        Ver histórico
                    </button>
                </div>
            </article>
        `;
    }).join('');
}

async function carregarDadosHistorico() {
    const [resFilhos, resGiras, resPresencas] = await Promise.all([
        supabase.from('filhos').select('id, nome').order('nome', { ascending: true }),
        supabase.from('giras').select('id, data, linha_trabalho').order('data', { ascending: false }),
        supabase.from('presencas_gira').select('id, gira_id, filho_id, filho_nome, status, justificativa')
    ]);

    if (resFilhos.error || resGiras.error || resPresencas.error) {
        mostrarToast('Erro ao carregar', 'Não foi possível consultar o histórico de presenças.', 'erro');
        return;
    }

    filhosCache = resFilhos.data || [];
    girasCache = resGiras.data || [];
    presencasCache = resPresencas.data || [];

    renderizarListaMediuns();
}

function agendarRecargaRealtime() {
    if (timerRealtime) clearTimeout(timerRealtime);
    timerRealtime = setTimeout(() => {
        timerRealtime = null;
        carregarDadosHistorico();
    }, 220);
}

function inicializarEventos() {
    document.getElementById('busca-medium')?.addEventListener('input', (e) => {
        filtroBusca = e.target.value;
        renderizarListaMediuns();
    });

    document.getElementById('janela-giras')?.addEventListener('change', (e) => {
        janelaGiras = Number(e.target.value) || 0;
        renderizarListaMediuns();
    });

    const btnApoio = document.getElementById('btn-filtro-apoio');
    btnApoio?.addEventListener('click', () => {
        apenasApoio = !apenasApoio;
        btnApoio.classList.toggle('ativo', apenasApoio);
        btnApoio.setAttribute('aria-pressed', String(apenasApoio));
        renderizarListaMediuns();
    });

    document.getElementById('lista-historico-mediuns')?.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-medium-id]');
        if (!btn) return;
        const id = btn.dataset.mediumId;
        mediumSelecionadoId = String(mediumSelecionadoId) === String(id) ? null : id;
        renderizarListaMediuns();
    });

    document.getElementById('painel-detalhe-medium')?.addEventListener('click', (e) => {
        if (e.target.closest('[data-fechar-detalhe]')) {
            mediumSelecionadoId = null;
            renderizarListaMediuns();
        }
    });

    document.getElementById('btn-sair')?.addEventListener('click', realizarLogoutGlobal);
}

if (adminAtivo) {
    inicializarEventos();
    carregarDadosHistorico();

    supabase.channel('historico-presencas-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'presencas_gira' }, agendarRecargaRealtime)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'giras' }, agendarRecargaRealtime)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'filhos' }, agendarRecargaRealtime)
        .subscribe();
}