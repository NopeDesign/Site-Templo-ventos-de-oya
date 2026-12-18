import { supabase, mostrarToast, formatarDataBR } from '../shared/config.js';

const ROTULOS_OCASIAO = {
    gira: 'Gira específica',
    batismo: 'Antes de batismo',
    feitura: 'Feitura / Camarinha',
    'troca-guia': 'Troca de guia',
    outro: 'Outro preceito'
};

let usuarioSessao = null;
let preceitos = [];
let filtroAtual = 'todos';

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

function calcularProgressoDias(inicioIso, fimIso) {
    const msDia = 86400000;
    const hoje = new Date(`${hojeIso()}T00:00:00`);
    const inicio = new Date(`${inicioIso}T00:00:00`);
    const fim = new Date(`${fimIso}T00:00:00`);

    const totalDias = Math.max(1, Math.round((fim - inicio) / msDia) + 1);
    if (hoje < inicio) {
        const falta = Math.round((inicio - hoje) / msDia);
        return `Inicia em ${falta} ${falta === 1 ? 'dia' : 'dias'} (${totalDias}d)`;
    }
    if (hoje > fim) {
        return `Prazo encerrado (${totalDias}d)`;
    }
    const decorridos = Math.min(totalDias, Math.round((hoje - inicio) / msDia) + 1);
    const restantes = Math.max(0, Math.round((fim - hoje) / msDia));
    return `Dia ${decorridos} de ${totalDias} · ${restantes}d restantes`;
}

function atualizarKpis() {
    const ativos = preceitos.filter((p) => !p.concluido);
    document.getElementById('kpi-ativos').textContent = String(ativos.length);
    document.getElementById('kpi-alcool').textContent = String(ativos.filter((p) => p.sem_alcool).length);
    document.getElementById('kpi-carne').textContent = String(ativos.filter((p) => p.sem_carne_vermelha).length);
    document.getElementById('kpi-resguardo').textContent = String(ativos.filter((p) => p.resguardo_ativo).length);
}

function escapeHtml(texto) {
    return String(texto || '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function renderizarLista() {
    const container = document.getElementById('lista-preceitos');
    const filtrados = preceitos.filter((item) => {
        if (filtroAtual === 'ativos') return !item.concluido;
        if (filtroAtual === 'concluidos') return Boolean(item.concluido);
        return true;
    });

    if (!filtrados.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhum preceito encontrado neste filtro.</p>';
        return;
    }

    container.innerHTML = filtrados.map((item) => {
        const tags = [];
        if (item.sem_alcool) tags.push('Sem álcool');
        if (item.sem_carne_vermelha) tags.push('Sem carne vermelha');
        if (item.resguardo_ativo) tags.push('Resguardo');

        return `
            <article class="preceito-item ${item.concluido ? 'concluido' : ''}">
                <div class="preceito-topo">
                    <div>
                        <span class="badge-ocasiao">${escapeHtml(ROTULOS_OCASIAO[item.tipo] || 'Preceito')}</span>
                        <h3 class="preceito-titulo">${escapeHtml(item.titulo)}</h3>
                    </div>
                    <span class="preceito-meta">${escapeHtml(calcularProgressoDias(item.data_inicio, item.data_fim))}</span>
                </div>

                <p class="preceito-meta">
                    Período: ${escapeHtml(formatarDataBR(item.data_inicio))} até ${escapeHtml(formatarDataBR(item.data_fim))}
                </p>

                ${tags.length ? `
                    <div class="tags-resguardo">
                        ${tags.map((t) => `<span class="tag-resguardo">${escapeHtml(t)}</span>`).join('')}
                    </div>
                ` : ''}

                ${item.observacoes ? `<p class="preceito-obs">${escapeHtml(item.observacoes)}</p>` : ''}

                <div class="preceito-acoes">
                    <button type="button" class="btn-acao-sm" data-acao="toggle" data-id="${escapeHtml(item.id)}">
                        ${item.concluido ? 'Reabrir' : 'Marcar concluído'}
                    </button>
                    <button type="button" class="btn-acao-sm" data-acao="excluir" data-id="${escapeHtml(item.id)}">
                        Excluir
                    </button>
                </div>
            </article>
        `;
    }).join('');
}

async function carregarPreceitos() {
    const { data, error } = await supabase
        .from('preceitos_obrigacoes')
        .select('*')
        .eq('filho_id', usuarioSessao.id)
        .order('data_inicio', { ascending: false });

    if (error) {
        mostrarToast('Erro ao carregar', 'Não foi possível buscar os seus preceitos.', 'erro');
        document.getElementById('lista-preceitos').innerHTML =
            '<p class="estado-vazio">Erro ao carregar preceitos.</p>';
        return;
    }

    preceitos = Array.isArray(data) ? data : [];
    atualizarKpis();
    renderizarLista();
}

async function salvarPreceito(event) {
    event.preventDefault();

    const titulo = document.getElementById('preceito-titulo').value.trim();
    const tipo = document.getElementById('preceito-tipo').value;
    const dataInicio = document.getElementById('preceito-inicio').value;
    const dataFim = document.getElementById('preceito-fim').value;
    const semAlcool = document.getElementById('check-alcool').checked;
    const semCarneVermelha = document.getElementById('check-carne').checked;
    const resguardoAtivo = document.getElementById('check-resguardo').checked;
    const observacoes = document.getElementById('preceito-obs').value.trim();

    if (!titulo || !dataInicio || !dataFim) return;
    if (dataFim < dataInicio) {
        mostrarToast('Datas inválidas', 'O término do preceito deve ser igual ou posterior ao início.', 'aviso');
        return;
    }

    const btn = document.getElementById('btn-salvar-preceito');
    btn.disabled = true;

    const { error } = await supabase
        .from('preceitos_obrigacoes')
        .insert({
            filho_id: usuarioSessao.id,
            titulo,
            tipo,
            data_inicio: dataInicio,
            data_fim: dataFim,
            sem_alcool: semAlcool,
            sem_carne_vermelha: semCarneVermelha,
            resguardo_ativo: resguardoAtivo,
            observacoes
        });

    btn.disabled = false;

    if (error) {
        mostrarToast('Falha ao salvar', 'Verifique a ligação ou a tabela no Supabase.', 'erro');
        return;
    }

    document.getElementById('form-preceito').reset();
    document.getElementById('preceito-inicio').value = hojeIso();
    document.getElementById('preceito-fim').value = hojeIso();
    document.getElementById('check-alcool').checked = true;
    document.getElementById('check-carne').checked = true;
    document.getElementById('check-resguardo').checked = true;

    mostrarToast('Preceito salvo', 'Adicionado ao seu calendário pessoal.', 'sucesso');
    await carregarPreceitos();
}

async function tratarAcaoLista(event) {
    const botao = event.target.closest('button[data-acao]');
    if (!botao) return;

    const { acao, id } = botao.dataset;
    const item = preceitos.find((p) => String(p.id) === String(id));
    if (!item) return;

    if (acao === 'toggle') {
        const { error } = await supabase
            .from('preceitos_obrigacoes')
            .update({ concluido: !item.concluido })
            .eq('id', item.id)
            .eq('filho_id', usuarioSessao.id);

        if (error) {
            mostrarToast('Erro ao atualizar', 'Não foi possível alterar o estado do preceito.', 'erro');
            return;
        }
        await carregarPreceitos();
        return;
    }

    if (acao === 'excluir') {
        const { error } = await supabase
            .from('preceitos_obrigacoes')
            .delete()
            .eq('id', item.id)
            .eq('filho_id', usuarioSessao.id);

        if (error) {
            mostrarToast('Erro ao excluir', 'Não foi possível remover o preceito.', 'erro');
            return;
        }
        mostrarToast('Removido', 'Preceito excluído do seu calendário.', 'sucesso');
        await carregarPreceitos();
    }
}

function inicializarEventos() {
    document.getElementById('form-preceito').addEventListener('submit', salvarPreceito);
    document.getElementById('lista-preceitos').addEventListener('click', tratarAcaoLista);

    document.querySelectorAll('.filtro-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            filtroAtual = btn.dataset.filtro;
            document.querySelectorAll('.filtro-btn').forEach((b) => b.classList.toggle('ativo', b === btn));
            renderizarLista();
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

    const hoje = hojeIso();
    document.getElementById('preceito-inicio').value = hoje;
    document.getElementById('preceito-fim').value = hoje;

    inicializarEventos();
    carregarPreceitos();
}

iniciar();