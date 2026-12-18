import { supabase, mostrarToast } from '../shared/config.js';

const ITENS_PADRAO = [
    { fase: 'abertura', item: 'Acender firmezas da casa' },
    { fase: 'abertura', item: 'Preparar defumação e braseiro' },
    { fase: 'abertura', item: 'Repor água fresca nos potes e congá' },
    { fase: 'abertura', item: 'Conferir curimba (atabaques e instrumentos)' },
    { fase: 'abertura', item: 'Organizar cadeiras e espaço da assistência' },
    { fase: 'fechamento', item: 'Limpeza final do salão e congá' },
    { fase: 'fechamento', item: 'Conferir e apagar velas com segurança' },
    { fase: 'fechamento', item: 'Guardar instrumentos e materiais da casa' },
    { fase: 'fechamento', item: 'Desligamento geral (luzes, som e ventilação)' },
    { fase: 'fechamento', item: 'Fechar portas e conferir janelas' }
];

let usuarioSessao = null;
let dataSelecionada = hojeIso();
let itens = [];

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
    return String(texto ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function atualizarProgresso() {
    const total = itens.length;
    const concluidos = itens.filter((i) => i.concluido).length;
    const pct = total > 0 ? Math.round((concluidos / total) * 100) : 0;

    document.getElementById('texto-progresso').textContent = `${concluidos} / ${total} concluídos`;
    document.getElementById('barra-progresso-fill').style.width = `${pct}%`;
    document.getElementById('barra-progresso-wrap').setAttribute('aria-valuenow', String(pct));

    const abertura = itens.filter((i) => i.fase === 'abertura');
    const fechamento = itens.filter((i) => i.fase === 'fechamento');
    document.getElementById('badge-abertura').textContent =
        `${abertura.filter((i) => i.concluido).length}/${abertura.length}`;
    document.getElementById('badge-fechamento').textContent =
        `${fechamento.filter((i) => i.concluido).length}/${fechamento.length}`;
}

function renderizarFase(fase, containerId) {
    const container = document.getElementById(containerId);
    const lista = itens.filter((i) => i.fase === fase);

    if (!lista.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhum item nesta etapa. Use "Carregar Itens Padrão" ou adicione acima.</p>';
        return;
    }

    container.innerHTML = lista.map((item) => `
        <article class="check-item ${item.concluido ? 'concluido' : ''}">
            <label class="check-label">
                <input type="checkbox" class="check-input" data-id="${escapeHtml(item.id)}" ${item.concluido ? 'checked' : ''}>
                <span>
                    <span class="check-texto">${escapeHtml(item.item)}</span>
                    ${item.concluido && item.concluido_por
                        ? `<span class="check-meta">Feito por ${escapeHtml(item.concluido_por)}</span>`
                        : ''}
                </span>
            </label>
            <button type="button" class="btn-remover-item" data-remover="${escapeHtml(item.id)}" aria-label="Remover item">
                <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
            </button>
        </article>
    `).join('');
}

function renderizarTudo() {
    atualizarProgresso();
    renderizarFase('abertura', 'lista-abertura');
    renderizarFase('fechamento', 'lista-fechamento');
}

async function carregarChecklist() {
    const { data, error } = await supabase
        .from('checklist_gira')
        .select('*')
        .eq('data_gira', dataSelecionada)
        .order('atualizado_em', { ascending: true });

    if (error) {
        mostrarToast('Erro ao carregar', 'Não foi possível buscar o checklist do dia.', 'erro');
        return;
    }

    itens = Array.isArray(data) ? data : [];
    renderizarTudo();
}

async function carregarItensPadrao() {
    const btn = document.getElementById('btn-inserir-padrao');
    btn.disabled = true;

    const existentes = new Set(itens.map((i) => `${i.fase}::${i.item.toLowerCase()}`));
    const novos = ITENS_PADRAO
        .filter((p) => !existentes.has(`${p.fase}::${p.item.toLowerCase()}`))
        .map((p) => ({
            data_gira: dataSelecionada,
            fase: p.fase,
            item: p.item,
            concluido: false
        }));

    if (!novos.length) {
        btn.disabled = false;
        mostrarToast('Tudo pronto', 'Os itens padrão já estão neste dia.');
        return;
    }

    const { error } = await supabase.from('checklist_gira').insert(novos);
    btn.disabled = false;

    if (error) {
        mostrarToast('Erro ao inserir', 'Não foi possível carregar os itens padrão.', 'erro');
        return;
    }

    mostrarToast('Checklist preenchido', `${novos.length} itens adicionados.`);
    await carregarChecklist();
}

async function adicionarItem(event) {
    event.preventDefault();
    const fase = document.getElementById('novo-fase').value;
    const inputItem = document.getElementById('novo-item');
    const texto = inputItem.value.trim();
    if (!texto) return;

    const btn = document.getElementById('btn-add-item');
    btn.disabled = true;

    const { error } = await supabase.from('checklist_gira').insert({
        data_gira: dataSelecionada,
        fase,
        item: texto,
        concluido: false
    });

    btn.disabled = false;

    if (error) {
        mostrarToast('Falha ao adicionar', 'Não foi possível salvar o item.', 'erro');
        return;
    }

    inputItem.value = '';
    mostrarToast('Item adicionado', texto);
    await carregarChecklist();
}

async function tratarInteracaoLista(event) {
    const checkbox = event.target.closest('input.check-input[data-id]');
    if (checkbox) {
        const id = checkbox.dataset.id;
        const concluido = checkbox.checked;
        const nomeUsuario = usuarioSessao?.nome || 'Equipe';

        const { error } = await supabase
            .from('checklist_gira')
            .update({
                concluido,
                concluido_por: concluido ? nomeUsuario : '',
                atualizado_em: new Date().toISOString()
            })
            .eq('id', id);

        if (error) {
            checkbox.checked = !concluido;
            mostrarToast('Erro ao atualizar', 'Não foi possível marcar este item.', 'erro');
            return;
        }

        await carregarChecklist();
        return;
    }

    const btnRemover = event.target.closest('button[data-remover]');
    if (btnRemover) {
        const id = btnRemover.dataset.remover;
        const { error } = await supabase.from('checklist_gira').delete().eq('id', id);
        if (error) {
            mostrarToast('Erro ao remover', 'Não foi possível excluir o item.', 'erro');
            return;
        }
        await carregarChecklist();
    }
}

function inicializarEventos() {
    document.getElementById('form-novo-item').addEventListener('submit', adicionarItem);
    document.getElementById('btn-inserir-padrao').addEventListener('click', carregarItensPadrao);
    document.getElementById('lista-abertura').addEventListener('change', tratarInteracaoLista);
    document.getElementById('lista-abertura').addEventListener('click', tratarInteracaoLista);
    document.getElementById('lista-fechamento').addEventListener('change', tratarInteracaoLista);
    document.getElementById('lista-fechamento').addEventListener('click', tratarInteracaoLista);

    document.getElementById('checklist-data').addEventListener('change', async (e) => {
        dataSelecionada = e.target.value || hojeIso();
        await carregarChecklist();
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

    document.getElementById('checklist-data').value = dataSelecionada;
    inicializarEventos();
    carregarChecklist();

    supabase.channel('checklist-gira-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'checklist_gira' }, () => {
            carregarChecklist();
        })
        .subscribe();
}

iniciar();