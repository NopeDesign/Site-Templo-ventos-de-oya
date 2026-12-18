import { supabase, exigirSessao, realizarLogoutGlobal, mostrarToast } from '../shared/config.js';

const DUVIDAS_BASE = [
    {
        categoria: 'Acesso & App',
        ordem: 1,
        pergunta: 'Como uso o meu código de acesso para entrar no app?',
        resposta: 'Na tela inicial, digite seu nome e o código pessoal fornecido pela direção. Se houver dois filhos com o mesmo nome, selecione o seu nome completo na lista antes de confirmar.'
    },
    {
        categoria: 'Acesso & App',
        ordem: 2,
        pergunta: 'Esqueci ou perdi meu código de acesso. O que faço?',
        resposta: 'Peça a redefinição diretamente à direção da casa pelo WhatsApp ou antes da gira. Por segurança, não compartilhe seu código pessoal com outras pessoas.'
    },
    {
        categoria: 'PIX & Mensalidades',
        ordem: 3,
        pergunta: 'Como envio o comprovante PIX da mensalidade ou doação?',
        resposta: 'Faça o PIX usando a chave exibida na aba Doações ou no Meu Painel. Em seguida, salve o comprovante em imagem ou PDF e envie pelo botão correspondente para conferência da tesouraria.'
    },
    {
        categoria: 'Giras & Ausências',
        ordem: 4,
        pergunta: 'Como justifico ausência na gira?',
        resposta: 'Acesse Meu Painel, localize a próxima gira e clique em "Justificar Ausência". Informe o motivo de forma breve antes do início dos trabalhos para que a direção organize a corrente.'
    },
    {
        categoria: 'Vestimenta & Convivência',
        ordem: 5,
        pergunta: 'Qual é a regra de vestimenta nas giras?',
        resposta: 'O padrão da casa é roupa branca limpa e adequada ao trabalho espiritual. Quando a gira exigir outra cor (como Exu e Pombagira ou Malandros), a orientação aparece no agendamento da gira e no resumo semanal.'
    },
    {
        categoria: 'Vestimenta & Convivência',
        ordem: 6,
        pergunta: 'Quais cuidados de preceito e convivência devo seguir?',
        resposta: 'Respeite o preceito de 24 horas antes da gira, chegue com antecedência para o banho e concentração, mantenha o celular no silencioso e zele pelo silêncio e respeito dentro do espaço sagrado.'
    }
];

const usuarioAtivo = exigirSessao(false);
const isAdmin = Boolean(usuarioAtivo?.is_admin);

let faqLista = [];
let categoriaAtual = 'TODAS';
let termoBusca = '';
let mostrandoAdmin = false;

function escapeHtml(texto) {
    return String(texto ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function configurarInterfaceInicial() {
    const linkVoltar = document.getElementById('link-voltar');
    const subtitulo = document.getElementById('subtitulo-cargo');
    const btnAlternar = document.getElementById('btn-alternar-visao');

    if (isAdmin) {
        if (linkVoltar) linkVoltar.href = '../agendar-gira/index.html';
        if (subtitulo) subtitulo.textContent = 'Direção Espiritual';
        btnAlternar?.classList.remove('hidden');
    } else {
        if (linkVoltar) linkVoltar.href = '../painel-filho/index.html';
        if (subtitulo) subtitulo.textContent = 'Portal da Corrente';
    }
}

function renderizarLista() {
    const container = document.getElementById('lista-faq');
    const busca = termoBusca.trim().toLowerCase();

    const filtrados = faqLista.filter((item) => {
        if (categoriaAtual !== 'TODAS' && item.categoria !== categoriaAtual) return false;
        if (!busca) return true;
        const alvo = `${item.categoria || ''} ${item.pergunta || ''} ${item.resposta || ''}`.toLowerCase();
        return alvo.includes(busca);
    });

    if (!filtrados.length) {
        container.innerHTML = '<p class="estado-vazio">Nenhuma dúvida encontrada para este filtro.</p>';
        return;
    }

    container.innerHTML = filtrados.map((item) => `
        <details class="faq-item">
            <summary class="faq-pergunta">
                <span class="faq-pergunta-texto">
                    <span class="faq-cat-badge">${escapeHtml(item.categoria)}</span>
                    <span>${escapeHtml(item.pergunta)}</span>
                </span>
                <i class="fa-solid fa-chevron-down faq-chevron" aria-hidden="true"></i>
            </summary>
            <div class="faq-corpo">
                <p class="faq-resposta">${escapeHtml(item.resposta)}</p>
                ${isAdmin && mostrandoAdmin ? `
                    <div class="faq-acoes-admin">
                        <button type="button" class="btn-mini" data-acao="editar" data-id="${escapeHtml(item.id)}">Editar</button>
                        <button type="button" class="btn-mini" data-acao="excluir" data-id="${escapeHtml(item.id)}">Excluir</button>
                    </div>
                ` : ''}
            </div>
        </details>
    `).join('');
}

async function carregarFaq() {
    const { data, error } = await supabase
        .from('faq_casa')
        .select('*')
        .order('ordem', { ascending: true })
        .order('atualizado_em', { ascending: false });

    if (error) {
        mostrarToast('Erro ao carregar', 'Não foi possível buscar as dúvidas frequentes.', 'erro');
        document.getElementById('lista-faq').innerHTML = '<p class="estado-vazio">Erro ao carregar dúvidas.</p>';
        return;
    }

    faqLista = Array.isArray(data) ? data : [];
    renderizarLista();
}

function resetarFormulario() {
    document.getElementById('form-faq').reset();
    document.getElementById('faq-edit-id').value = '';
    document.getElementById('faq-ordem').value = '0';
    document.getElementById('titulo-form-faq').textContent = 'Adicionar Nova Dúvida';
    document.getElementById('label-salvar-faq').textContent = 'Publicar Dúvida';
    document.getElementById('btn-cancelar-edicao').classList.add('hidden');
}

async function salvarFaq(event) {
    event.preventDefault();
    if (!isAdmin) return;

    const editId = document.getElementById('faq-edit-id').value.trim();
    const payload = {
        categoria: document.getElementById('faq-categoria').value,
        ordem: Math.max(0, Number(document.getElementById('faq-ordem').value) || 0),
        pergunta: document.getElementById('faq-pergunta').value.trim(),
        resposta: document.getElementById('faq-resposta').value.trim(),
        atualizado_em: new Date().toISOString()
    };

    if (!payload.pergunta || !payload.resposta) return;

    const btn = document.getElementById('btn-salvar-faq');
    btn.disabled = true;

    const { error } = editId
        ? await supabase.from('faq_casa').update(payload).eq('id', editId)
        : await supabase.from('faq_casa').insert([payload]);

    btn.disabled = false;

    if (error) {
        mostrarToast('Erro ao salvar', 'Verifique a tabela faq_casa no Supabase.', 'erro');
        return;
    }

    mostrarToast(editId ? 'Dúvida atualizada!' : 'Dúvida publicada!', payload.pergunta);
    resetarFormulario();
    await carregarFaq();
}

async function inserirDuvidasBase() {
    if (!isAdmin) return;
    const existentes = new Set(faqLista.map((i) => i.pergunta.toLowerCase()));
    const novas = DUVIDAS_BASE.filter((d) => !existentes.has(d.pergunta.toLowerCase()));

    if (!novas.length) {
        mostrarToast('Tudo pronto', 'As dúvidas base já estão cadastradas.');
        return;
    }

    const { error } = await supabase.from('faq_casa').insert(novas);
    if (error) {
        mostrarToast('Erro', 'Não foi possível inserir as dúvidas base.', 'erro');
        return;
    }

    mostrarToast('FAQ preenchida!', `${novas.length} dúvidas base adicionadas.`);
    await carregarFaq();
}

async function tratarAcaoLista(event) {
    const btn = event.target.closest('button[data-acao]');
    if (!btn || !isAdmin) return;

    const { acao, id } = btn.dataset;
    const item = faqLista.find((f) => String(f.id) === String(id));
    if (!item) return;

    if (acao === 'editar') {
        document.getElementById('faq-edit-id').value = item.id;
        document.getElementById('faq-categoria').value = item.categoria || 'Acesso & App';
        document.getElementById('faq-ordem').value = String(item.ordem ?? 0);
        document.getElementById('faq-pergunta').value = item.pergunta || '';
        document.getElementById('faq-resposta').value = item.resposta || '';
        document.getElementById('titulo-form-faq').textContent = 'Editar Dúvida';
        document.getElementById('label-salvar-faq').textContent = 'Salvar Alterações';
        document.getElementById('btn-cancelar-edicao').classList.remove('hidden');
        document.getElementById('secao-admin').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }

    if (acao === 'excluir') {
        if (!confirm('Deseja remover esta dúvida da Central?')) return;
        const { error } = await supabase.from('faq_casa').delete().eq('id', id);
        if (error) {
            mostrarToast('Erro ao excluir', 'Não foi possível remover esta dúvida.', 'erro');
            return;
        }
        mostrarToast('Removida', 'Dúvida excluída da Central.');
        await carregarFaq();
    }
}

function inicializarEventos() {
    document.getElementById('busca-faq').addEventListener('input', (e) => {
        termoBusca = e.target.value;
        renderizarLista();
    });

    document.querySelectorAll('.filtro-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            categoriaAtual = btn.dataset.cat;
            document.querySelectorAll('.filtro-btn').forEach((b) => b.classList.toggle('ativo', b === btn));
            renderizarLista();
        });
    });

    document.getElementById('lista-faq').addEventListener('click', tratarAcaoLista);
    document.getElementById('form-faq').addEventListener('submit', salvarFaq);
    document.getElementById('btn-cancelar-edicao').addEventListener('click', resetarFormulario);
    document.getElementById('btn-popular-base').addEventListener('click', inserirDuvidasBase);

    document.getElementById('btn-alternar-visao').addEventListener('click', () => {
        mostrandoAdmin = !mostrandoAdmin;
        document.getElementById('secao-admin').classList.toggle('hidden', !mostrandoAdmin);
        document.getElementById('label-alternar-visao').textContent = mostrandoAdmin ? 'Só Consulta' : 'Gerir FAQ';
        renderizarLista();
    });

    document.getElementById('btn-sair').addEventListener('click', realizarLogoutGlobal);
}

if (usuarioAtivo) {
    configurarInterfaceInicial();
    inicializarEventos();
    carregarFaq();
}