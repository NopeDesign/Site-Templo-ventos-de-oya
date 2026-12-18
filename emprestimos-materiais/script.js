import { supabase, mostrarToast, formatarDataBR } from '../shared/config.js';

const ROTULOS_CATEGORIA = {
    livros: 'Livros & Apostilas',
    instrumentos: 'Instrumentos portáteis',
    toalhas: 'Toalhas & Panos',
    manutencao: 'Manutenção',
    outros: 'Outros'
};

let usuarioSessao = null;
let emprestimos = [];
let filtroAtual = 'todos';
let termoBusca = '';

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

function estaAtrasado(item) {
    if (item.status === 'devolvido' || !item.data_prevista_devolucao) return false;
    return item.data_prevista_devolucao < hojeIso();
}

function atualizarKpis() {
    const emprestados = emprestimos.filter((i) => i.status !== 'devolvido');
    const atrasados = emprestados.filter(estaAtrasado);
    const devolvidos = emprestimos.filter((i) => i.status === 'devolvido');

    document.getElementById('kpi-emprestados').textContent = String(emprestados.length);
    document.getElementById('kpi-atrasados').textContent = String(atrasados.length);
    document.getElementById('kpi-devolvidos').textContent = String(devolvidos.length);
    document.getElementById('kpi-total').textContent = String(emprestimos.length);
}

function renderizarLista() {
    const container = document.getElementById('lista-emprestimos');
    const buscaLower = termoBusca.trim().toLowerCase();

    const filtrados = emprestimos.filter((item) => {
        if (filtroAtual === 'emprestado' && item.status === 'devolvido') return false;
        if (filtroAtual === 'atrasado' && !estaAtrasado(item)) return false;
        if (filtroAtual === 'devolvido' && item.status !== 'devolvido') return false;

        if (!buscaLower) return true;
        const alvo = `${item.material_nome || ''} ${item.responsavel_nome || ''}`.toLowerCase();
        return alvo.includes(buscaLower);
    });

    if (!filtrados.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhum empréstimo encontrado com esse filtro.</p>';
        return;
    }

    container.innerHTML = filtrados.map((item) => {
        const atrasado = estaAtrasado(item);
        const devolvido = item.status === 'devolvido';
        const statusClasse = devolvido ? 'devolvido' : (atrasado ? 'atrasado' : 'emprestado');
        const statusTexto = devolvido ? 'Devolvido' : (atrasado ? 'Atrasado' : 'Emprestado');

        const prazoTexto = item.data_prevista_devolucao
            ? ` · Previsão: ${formatarDataBR(item.data_prevista_devolucao)}`
            : '';
        const devolucaoTexto = devolvido && item.data_devolucao
            ? ` · Devolvido em: ${formatarDataBR(item.data_devolucao)}`
            : '';

        return `
            <article class="emp-item ${statusClasse}">
                <div class="emp-topo">
                    <div>
                        <span class="badge-cat">${escapeHtml(ROTULOS_CATEGORIA[item.categoria] || 'Material')}</span>
                        <h3 class="emp-titulo">${escapeHtml(item.material_nome)} (${Number(item.quantidade) || 1})</h3>
                    </div>
                    <span class="badge-status ${devolvido ? 'devolvido' : ''}">${statusTexto}</span>
                </div>

                <p class="emp-meta">
                    Com: <strong>${escapeHtml(item.responsavel_nome)}</strong> · Retirada: ${escapeHtml(formatarDataBR(item.data_retirada))}${escapeHtml(prazoTexto)}${escapeHtml(devolucaoTexto)}
                </p>

                ${item.observacoes ? `<p class="emp-obs">${escapeHtml(item.observacoes)}</p>` : ''}

                <div class="emp-acoes">
                    <button type="button" class="btn-acao-sm" data-acao="toggle-devolucao" data-id="${escapeHtml(item.id)}">
                        ${devolvido ? 'Marcar como emprestado' : 'Registrar devolução'}
                    </button>
                    <button type="button" class="btn-acao-sm" data-acao="excluir" data-id="${escapeHtml(item.id)}">
                        Excluir
                    </button>
                </div>
            </article>
        `;
    }).join('');
}

async function carregarEmprestimos() {
    const { data, error } = await supabase
        .from('emprestimos_materiais')
        .select('*')
        .order('data_retirada', { ascending: false });

    if (error) {
        mostrarToast('Erro ao carregar', 'Não foi possível buscar os empréstimos.', 'erro');
        document.getElementById('lista-emprestimos').innerHTML =
            '<p class="estado-vazio">Erro ao carregar empréstimos.</p>';
        return;
    }

    emprestimos = Array.isArray(data) ? data : [];
    atualizarKpis();
    renderizarLista();
}

async function salvarEmprestimo(event) {
    event.preventDefault();

    const materialNome = document.getElementById('emp-material').value.trim();
    const categoria = document.getElementById('emp-categoria').value;
    const quantidade = Math.max(1, Number(document.getElementById('emp-qtd').value) || 1);
    const responsavelNome = document.getElementById('emp-responsavel').value.trim();
    const dataRetirada = document.getElementById('emp-data-retirada').value || hojeIso();
    const dataPrevista = document.getElementById('emp-data-prevista').value || null;
    const observacoes = document.getElementById('emp-obs').value.trim();

    if (!materialNome || !responsavelNome) return;

    const btn = document.getElementById('btn-salvar-emprestimo');
    btn.disabled = true;

    const { error } = await supabase
        .from('emprestimos_materiais')
        .insert({
            material_nome: materialNome,
            categoria,
            quantidade,
            responsavel_nome: responsavelNome,
            data_retirada: dataRetirada,
            data_prevista_devolucao: dataPrevista,
            status: 'emprestado',
            observacoes,
            registrado_por: usuarioSessao.id
        });

    btn.disabled = false;

    if (error) {
        mostrarToast('Falha ao registrar', 'Verifique a ligação ou a tabela no Supabase.', 'erro');
        return;
    }

    document.getElementById('form-emprestimo').reset();
    document.getElementById('emp-qtd').value = '1';
    document.getElementById('emp-data-retirada').value = hojeIso();

    mostrarToast('Empréstimo registrado', `${materialNome} atribuído a ${responsavelNome}.`, 'sucesso');
    await carregarEmprestimos();
}

async function tratarAcaoLista(event) {
    const botao = event.target.closest('button[data-acao]');
    if (!botao) return;

    const { acao, id } = botao.dataset;
    const item = emprestimos.find((e) => String(e.id) === String(id));
    if (!item) return;

    if (acao === 'toggle-devolucao') {
        const vaiDevolver = item.status !== 'devolvido';
        const { error } = await supabase
            .from('emprestimos_materiais')
            .update({
                status: vaiDevolver ? 'devolvido' : 'emprestado',
                data_devolucao: vaiDevolver ? hojeIso() : null,
                atualizado_em: new Date().toISOString()
            })
            .eq('id', item.id);

        if (error) {
            mostrarToast('Erro ao atualizar', 'Não foi possível alterar o status de devolução.', 'erro');
            return;
        }

        mostrarToast(
            vaiDevolver ? 'Devolução registrada' : 'Reaberto',
            vaiDevolver ? `${item.material_nome} devolvido ao acervo.` : `${item.material_nome} marcado como emprestado.`,
            'sucesso'
        );
        await carregarEmprestimos();
        return;
    }

    if (acao === 'excluir') {
        const { error } = await supabase
            .from('emprestimos_materiais')
            .delete()
            .eq('id', item.id);

        if (error) {
            mostrarToast('Erro ao excluir', 'Não foi possível remover o registro.', 'erro');
            return;
        }

        mostrarToast('Removido', 'Registro excluído.', 'sucesso');
        await carregarEmprestimos();
    }
}

function inicializarEventos() {
    document.getElementById('form-emprestimo').addEventListener('submit', salvarEmprestimo);
    document.getElementById('lista-emprestimos').addEventListener('click', tratarAcaoLista);

    document.getElementById('busca-emprestimo').addEventListener('input', (event) => {
        termoBusca = event.target.value;
        renderizarLista();
    });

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

    document.getElementById('emp-data-retirada').value = hojeIso();
    inicializarEventos();
    carregarEmprestimos();
}

iniciar();