import { supabase, mostrarToast } from '../shared/config.js';

const ROTULOS_CATEGORIA = {
    guias: 'Guias & Brajas',
    velas: 'Velas',
    pemba: 'Pemba & Defumação',
    pontos: 'Pontos riscados',
    roupas: 'Roupas & Torso',
    outros: 'Outros itens'
};

let usuarioSessao = null;
let itens = [];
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

function escapeHtml(texto) {
    return String(texto || '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function atualizarKpis() {
    const naMochila = itens.filter((i) => i.localizacao === 'mochila').length;
    const noTerreiro = itens.filter((i) => i.localizacao === 'terreiro').length;
    const paraGira = itens.filter((i) => i.levar_proxima_gira);
    const separados = paraGira.filter((i) => i.separado_para_gira).length;

    document.getElementById('kpi-total').textContent = String(itens.length);
    document.getElementById('kpi-mochila').textContent = String(naMochila);
    document.getElementById('kpi-terreiro').textContent = String(noTerreiro);
    document.getElementById('kpi-checklist').textContent = `${separados}/${paraGira.length}`;
}

function renderizarLista() {
    const container = document.getElementById('lista-itens');
    const filtrados = itens.filter((item) => {
        if (filtroAtual === 'gira') return Boolean(item.levar_proxima_gira);
        if (filtroAtual === 'terreiro') return item.localizacao === 'terreiro';
        return true;
    });

    if (!filtrados.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhum item encontrado neste filtro.</p>';
        return;
    }

    container.innerHTML = filtrados.map((item) => {
        const localTexto = item.localizacao === 'terreiro' ? 'No terreiro' : 'Na mochila';
        const giroTexto = item.levar_proxima_gira
            ? (item.separado_para_gira ? 'Separado p/ gira' : 'Falta separar')
            : 'Fora da gira';

        return `
            <article class="item-card">
                <div class="item-topo">
                    <div>
                        <span class="badge-cat">${escapeHtml(ROTULOS_CATEGORIA[item.categoria] || 'Item')}</span>
                        <h3 class="item-titulo">${escapeHtml(item.nome_item)}</h3>
                    </div>
                    <span class="badge-local">${escapeHtml(localTexto)}</span>
                </div>

                <p class="item-meta">Qtd: ${Number(item.quantidade) || 0} · ${escapeHtml(giroTexto)}</p>
                ${item.notas ? `<p class="item-notas">${escapeHtml(item.notas)}</p>` : ''}

                <div class="item-acoes">
                    <button type="button" class="btn-acao-sm" data-acao="qtd-menos" data-id="${escapeHtml(item.id)}">-1</button>
                    <button type="button" class="btn-acao-sm" data-acao="qtd-mais" data-id="${escapeHtml(item.id)}">+1</button>
                    <button type="button" class="btn-acao-sm" data-acao="trocar-local" data-id="${escapeHtml(item.id)}">
                        Mover p/ ${item.localizacao === 'terreiro' ? 'mochila' : 'terreiro'}
                    </button>
                    ${item.levar_proxima_gira ? `
                        <button type="button" class="btn-acao-sm ${item.separado_para_gira ? 'separado' : ''}" data-acao="separado" data-id="${escapeHtml(item.id)}">
                            ${item.separado_para_gira ? 'Desmarcar separado' : 'Marcar separado'}
                        </button>
                    ` : ''}
                    <button type="button" class="btn-acao-sm" data-acao="excluir" data-id="${escapeHtml(item.id)}">Excluir</button>
                </div>
            </article>
        `;
    }).join('');
}

async function carregarItens() {
    const { data, error } = await supabase
        .from('mochila_ferramentas')
        .select('*')
        .eq('filho_id', usuarioSessao.id)
        .order('categoria', { ascending: true })
        .order('nome_item', { ascending: true });

    if (error) {
        mostrarToast('Erro ao carregar', 'Não foi possível buscar o seu inventário.', 'erro');
        document.getElementById('lista-itens').innerHTML =
            '<p class="estado-vazio">Erro ao carregar inventário.</p>';
        return;
    }

    itens = Array.isArray(data) ? data : [];
    atualizarKpis();
    renderizarLista();
}

async function salvarItem(event) {
    event.preventDefault();

    const nomeItem = document.getElementById('item-nome').value.trim();
    const categoria = document.getElementById('item-categoria').value;
    const localizacao = document.getElementById('item-local').value;
    const quantidade = Math.max(0, Number(document.getElementById('item-qtd').value) || 0);
    const levarProximaGira = document.getElementById('item-levar-gira').checked;
    const notas = document.getElementById('item-notas').value.trim();

    if (!nomeItem) return;

    const btn = document.getElementById('btn-salvar-item');
    btn.disabled = true;

    const { error } = await supabase
        .from('mochila_ferramentas')
        .insert({
            filho_id: usuarioSessao.id,
            nome_item: nomeItem,
            categoria,
            localizacao,
            quantidade,
            levar_proxima_gira: levarProximaGira,
            separado_para_gira: false,
            notas
        });

    btn.disabled = false;

    if (error) {
        mostrarToast('Falha ao salvar', 'Verifique a ligação ou a tabela no Supabase.', 'erro');
        return;
    }

    document.getElementById('form-item').reset();
    document.getElementById('item-qtd').value = '1';
    document.getElementById('item-levar-gira').checked = true;

    mostrarToast('Item salvo', 'Adicionado à sua mochila.', 'sucesso');
    await carregarItens();
}

async function atualizarRegistro(id, patch) {
    const { error } = await supabase
        .from('mochila_ferramentas')
        .update({ ...patch, atualizado_em: new Date().toISOString() })
        .eq('id', id)
        .eq('filho_id', usuarioSessao.id);

    if (error) {
        mostrarToast('Erro ao atualizar', 'Não foi possível salvar a alteração.', 'erro');
        return;
    }
    await carregarItens();
}

async function tratarAcaoLista(event) {
    const botao = event.target.closest('button[data-acao]');
    if (!botao) return;

    const { acao, id } = botao.dataset;
    const item = itens.find((i) => String(i.id) === String(id));
    if (!item) return;

    if (acao === 'qtd-menos') {
        await atualizarRegistro(item.id, { quantidade: Math.max(0, (Number(item.quantidade) || 0) - 1) });
        return;
    }
    if (acao === 'qtd-mais') {
        await atualizarRegistro(item.id, { quantidade: (Number(item.quantidade) || 0) + 1 });
        return;
    }
    if (acao === 'trocar-local') {
        const proximoLocal = item.localizacao === 'terreiro' ? 'mochila' : 'terreiro';
        await atualizarRegistro(item.id, { localizacao: proximoLocal });
        return;
    }
    if (acao === 'separado') {
        await atualizarRegistro(item.id, { separado_para_gira: !item.separado_para_gira });
        return;
    }
    if (acao === 'excluir') {
        const { error } = await supabase
            .from('mochila_ferramentas')
            .delete()
            .eq('id', item.id)
            .eq('filho_id', usuarioSessao.id);

        if (error) {
            mostrarToast('Erro ao excluir', 'Não foi possível remover o item.', 'erro');
            return;
        }
        mostrarToast('Removido', 'Item excluído do inventário.', 'sucesso');
        await carregarItens();
    }
}

function inicializarEventos() {
    document.getElementById('form-item').addEventListener('submit', salvarItem);
    document.getElementById('lista-itens').addEventListener('click', tratarAcaoLista);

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

    inicializarEventos();
    carregarItens();
}

iniciar();