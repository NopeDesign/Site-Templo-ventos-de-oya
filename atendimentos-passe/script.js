import { supabase, mostrarToast } from '../shared/config.js';

const ROTULOS_TIPO = {
    assistencia: 'Assistência',
    orientacao: 'Orientação',
    gira_aberta: 'Gira aberta'
};

const ROTULOS_STATUS = {
    aguardando: 'Aguardando',
    em_atendimento: 'Em atendimento',
    concluido: 'Concluído'
};

let usuarioSessao = null;
let fila = [];
let filtroAtual = 'todos';
let dataSelecionada = hojeIso();

function obterSessao() {
    const raw = localStorage.getItem('umbanda_user_session');
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed?.id ? parsed : null;
    } catch {
        return null;
    }
}

function hojeIso() {
    return new Date().toISOString().slice(0, 10);
}

function escapeHtml(texto) {
    return String(texto || '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function atualizarKpis() {
    const aguardando = fila.filter((i) => i.status === 'aguardando').length;
    const emAtendimento = fila.filter((i) => i.status === 'em_atendimento').length;
    const concluidos = fila.filter((i) => i.status === 'concluido').length;

    document.getElementById('kpi-aguardando').textContent = String(aguardando);
    document.getElementById('kpi-em-atendimento').textContent = String(emAtendimento);
    document.getElementById('kpi-concluidos').textContent = String(concluidos);
    document.getElementById('kpi-total').textContent = String(fila.length);
}

function renderizarFila() {
    const container = document.getElementById('lista-fila');
    const filtrados = fila.filter((item) => {
        if (filtroAtual === 'todos') return true;
        return item.status === filtroAtual;
    });

    if (!filtrados.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhum atendimento neste filtro para a data selecionada.</p>';
        return;
    }

    container.innerHTML = filtrados.map((item, idx) => {
        const ordemExibida = Number(item.ordem) || idx + 1;
        const tipoLabel = ROTULOS_TIPO[item.tipo_atendimento] || 'Atendimento';
        const statusLabel = ROTULOS_STATUS[item.status] || 'Aguardando';

        return `
            <article class="fila-item ${escapeHtml(item.status)}">
                <div class="fila-topo">
                    <div>
                        <span class="fila-ordem">Ordem #${ordemExibida} · ${escapeHtml(tipoLabel)}</span>
                        <h3 class="fila-titulo">${escapeHtml(item.identificador_ficha)}</h3>
                    </div>
                    <span class="badge-status">${escapeHtml(statusLabel)}</span>
                </div>

                ${item.linha_espaco ? `<p class="fila-meta">Linha / Espaço: ${escapeHtml(item.linha_espaco)}</p>` : ''}
                ${item.observacoes_gerais ? `<p class="fila-obs">${escapeHtml(item.observacoes_gerais)}</p>` : ''}

                <div class="fila-acoes">
                    <button type="button" class="btn-acao-sm" data-acao="subir" data-id="${escapeHtml(item.id)}">Subir</button>
                    <button type="button" class="btn-acao-sm" data-acao="descer" data-id="${escapeHtml(item.id)}">Descer</button>
                    <button type="button" class="btn-acao-sm" data-acao="chamar" data-id="${escapeHtml(item.id)}">Chamar</button>
                    <button type="button" class="btn-acao-sm" data-acao="concluir" data-id="${escapeHtml(item.id)}">
                        ${item.status === 'concluido' ? 'Reabrir' : 'Concluir'}
                    </button>
                    <button type="button" class="btn-acao-sm" data-acao="excluir" data-id="${escapeHtml(item.id)}">Remover</button>
                </div>
            </article>
        `;
    }).join('');
}

async function carregarFila() {
    const { data, error } = await supabase
        .from('atendimentos_fila')
        .select('*')
        .eq('data_gira', dataSelecionada)
        .order('ordem', { ascending: true });

    if (error) {
        mostrarToast('Erro ao carregar', 'Não foi possível buscar a fila de atendimentos.', 'erro');
        document.getElementById('lista-fila').innerHTML =
            '<p class="estado-vazio">Erro ao carregar fila.</p>';
        return;
    }

    fila = Array.isArray(data) ? data : [];
    atualizarKpis();
    renderizarFila();
}

async function adicionarNaFila(event) {
    event.preventDefault();

    dataSelecionada = document.getElementById('fila-data').value || hojeIso();
    const identificadorFicha = document.getElementById('fila-ficha').value.trim();
    const tipoAtendimento = document.getElementById('fila-tipo').value;
    const linhaEspaco = document.getElementById('fila-linha').value.trim();
    const observacoesGerais = document.getElementById('fila-obs').value.trim();

    if (!identificadorFicha) return;

    const proximaOrdem = fila.reduce((max, item) => Math.max(max, Number(item.ordem) || 0), 0) + 1;
    const btn = document.getElementById('btn-adicionar-fila');
    btn.disabled = true;

    const { error } = await supabase
        .from('atendimentos_fila')
        .insert({
            data_gira: dataSelecionada,
            ordem: proximaOrdem,
            identificador_ficha: identificadorFicha,
            tipo_atendimento: tipoAtendimento,
            linha_espaco: linhaEspaco,
            status: 'aguardando',
            observacoes_gerais: observacoesGerais,
            criado_por: usuarioSessao.id
        });

    btn.disabled = false;

    if (error) {
        mostrarToast('Falha ao incluir', 'Verifique a ligação ou a tabela no Supabase.', 'erro');
        return;
    }

    document.getElementById('fila-ficha').value = '';
    document.getElementById('fila-linha').value = '';
    document.getElementById('fila-obs').value = '';

    mostrarToast('Incluído na fila', `Ficha ${identificadorFicha} adicionada.`, 'sucesso');
    await carregarFila();
}

async function trocarOrdem(id, direcao) {
    const idx = fila.findIndex((i) => String(i.id) === String(id));
    if (idx === -1) return;

    const alvoIdx = direcao === 'subir' ? idx - 1 : idx + 1;
    if (alvoIdx < 0 || alvoIdx >= fila.length) return;

    const atual = fila[idx];
    const vizinho = fila[alvoIdx];
    const ordemAtual = Number(atual.ordem) || idx + 1;
    const ordemVizinho = Number(vizinho.ordem) || alvoIdx + 1;

    const [resA, resB] = await Promise.all([
        supabase
            .from('atendimentos_fila')
            .update({ ordem: ordemVizinho, atualizado_em: new Date().toISOString() })
            .eq('id', atual.id),
        supabase
            .from('atendimentos_fila')
            .update({ ordem: ordemAtual, atualizado_em: new Date().toISOString() })
            .eq('id', vizinho.id)
    ]);

    if (resA.error || resB.error) {
        mostrarToast('Erro na ordem', 'Não foi possível reordenar a fila.', 'erro');
        return;
    }

    await carregarFila();
}

async function tratarAcaoFila(event) {
    const botao = event.target.closest('button[data-acao]');
    if (!botao) return;

    const { acao, id } = botao.dataset;
    const item = fila.find((i) => String(i.id) === String(id));
    if (!item) return;

    if (acao === 'subir' || acao === 'descer') {
        await trocarOrdem(item.id, acao);
        return;
    }

    if (acao === 'chamar') {
        const { error } = await supabase
            .from('atendimentos_fila')
            .update({ status: 'em_atendimento', atualizado_em: new Date().toISOString() })
            .eq('id', item.id);
        if (error) {
            mostrarToast('Erro ao chamar', 'Não foi possível atualizar o status.', 'erro');
            return;
        }
        mostrarToast('Em atendimento', `Ficha ${item.identificador_ficha} chamada.`, 'sucesso');
        await carregarFila();
        return;
    }

    if (acao === 'concluir') {
        const proximoStatus = item.status === 'concluido' ? 'aguardando' : 'concluido';
        const { error } = await supabase
            .from('atendimentos_fila')
            .update({ status: proximoStatus, atualizado_em: new Date().toISOString() })
            .eq('id', item.id);
        if (error) {
            mostrarToast('Erro ao atualizar', 'Não foi possível alterar o status.', 'erro');
            return;
        }
        await carregarFila();
        return;
    }

    if (acao === 'excluir') {
        const { error } = await supabase
            .from('atendimentos_fila')
            .delete()
            .eq('id', item.id);
        if (error) {
            mostrarToast('Erro ao remover', 'Não foi possível excluir o registro.', 'erro');
            return;
        }
        mostrarToast('Removido', 'Registro retirado da fila.', 'sucesso');
        await carregarFila();
    }
}

function inicializarEventos() {
    document.getElementById('form-fila').addEventListener('submit', adicionarNaFila);
    document.getElementById('lista-fila').addEventListener('click', tratarAcaoFila);

    const inputData = document.getElementById('fila-data');
    inputData.addEventListener('change', async () => {
        dataSelecionada = inputData.value || hojeIso();
        await carregarFila();
    });

    document.querySelectorAll('.filtro-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            filtroAtual = btn.dataset.filtro;
            document.querySelectorAll('.filtro-btn').forEach((b) => b.classList.toggle('ativo', b === btn));
            renderizarFila();
        });
    });

    document.getElementById('btn-sair').addEventListener('click', () => {
        localStorage.removeItem('umbanda_user_session');
        window.location.href = '../index.html';
    });
}

function iniciar() {
    usuarioSessao = obterSessao();
    if (!usuarioSessao) {
        window.location.href = '../index.html';
        return;
    }

    document.getElementById('fila-data').value = dataSelecionada;
    inicializarEventos();
    carregarFila();
}

iniciar();