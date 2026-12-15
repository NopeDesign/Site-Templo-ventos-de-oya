import { 
    supabase, dataHoje, mesesNomesCompletos,
    exigirSessao, realizarLogoutGlobal, mostrarToast 
} from '../shared/config.js';

const adminAtivo = exigirSessao(true);

let caixaCacheLocal = [];
let mensalidadesCacheLocal = [];
let filhosCaixaCacheLocal = [];
let doacoesPixCacheLocal = [];
let linhasTabelaCacheLocal = [];
let linhasFiltradasAtualCacheLocal = [];

let filtroTipoCaixaAtual = 'TODOS';

let timerFluxoRealtime = null;
const fontesPendentesFluxo = new Set();
const timersBadgesRealtime = {};

function sincronizarEstadoVisibilidadeAnimacoes() {
    if (!document.body) return;
    document.body.classList.toggle('aba-oculta', Boolean(document.hidden));
}

function inicializarControleAnimacoesVisibilidade() {
    sincronizarEstadoVisibilidadeAnimacoes();
    document.addEventListener('visibilitychange', sincronizarEstadoVisibilidadeAnimacoes);
}

function formatarMoeda(valor) {
    const num = Number.isFinite(Number(valor)) ? Number(valor) : 0;
    return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

function normalizarTextoBusca(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function escaparCampoCSV(valor) {
    const str = String(valor ?? '').replace(/"/g, '""');
    return `"${str}"`;
}

function parseDataSegura(valor) {
    if (!valor) return null;
    if (valor instanceof Date) {
        return isNaN(valor.getTime()) ? null : valor;
    }

    const txt = String(valor).trim();
    if (!txt) return null;

    // Evita deslocamento de fuso em datas YYYY-MM-DD
    const matchIsoDia = txt.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (matchIsoDia) {
        const d = new Date(Number(matchIsoDia[1]), Number(matchIsoDia[2]) - 1, Number(matchIsoDia[3]));
        return isNaN(d.getTime()) ? null : d;
    }

    const matchAnoMes = txt.match(/^(\d{4})-(\d{2})$/);
    if (matchAnoMes) {
        const d = new Date(Number(matchAnoMes[1]), Number(matchAnoMes[2]) - 1, 1);
        return isNaN(d.getTime()) ? null : d;
    }

    const matchMesAno = txt.match(/^(\d{2})\/(\d{4})$/);
    if (matchMesAno) {
        const d = new Date(Number(matchMesAno[2]), Number(matchMesAno[1]) - 1, 1);
        return isNaN(d.getTime()) ? null : d;
    }

    const d = new Date(txt);
    return isNaN(d.getTime()) ? null : d;
}

function obterChaveMesAno(dataObj) {
    if (!dataObj || isNaN(dataObj.getTime())) return '';
    const ano = dataObj.getFullYear();
    const mes = String(dataObj.getMonth() + 1).padStart(2, '0');
    return `${ano}-${mes}`;
}

function obterDataEntradaSegura(filho) {
    const dataEntrada = parseDataSegura(filho && filho.data_entrada);
    if (dataEntrada) return dataEntrada;

    const dataCriacao = parseDataSegura(filho && filho.created_at);
    if (dataCriacao) return dataCriacao;

    return parseDataSegura(dataHoje) || new Date();
}

function calcularMesesDesdeEntrada(filho, dataReferencia = dataHoje) {
    const inicio = obterDataEntradaSegura(filho);
    const ref = parseDataSegura(dataReferencia) || new Date();

    const totalMeses =
        (ref.getFullYear() - inicio.getFullYear()) * 12 +
        (ref.getMonth() - inicio.getMonth()) +
        1;

    return Math.max(0, totalMeses);
}

async function buscarFonteFluxo(fonte) {
    if (fonte === 'caixa') {
        const { data, error } = await supabase
            .from('caixa')
            .select('*')
            .order('created_at', { ascending: false });
        if (!error) caixaCacheLocal = data || [];
    } else if (fonte === 'mensalidades') {
        const { data, error } = await supabase
            .from('mensalidades')
            .select('*')
            .order('data_pagamento', { ascending: false });
        if (!error) mensalidadesCacheLocal = data || [];
    } else if (fonte === 'filhos') {
        const { data, error } = await supabase
            .from('filhos')
            .select('*');
        if (!error) filhosCaixaCacheLocal = data || [];
    } else if (fonte === 'doacoes') {
        const { data, error } = await supabase
            .from('doacoes')
            .select('*')
            .eq('status', 'confirmada')
            .eq('tipo_doacao', 'pix')
            .order('created_at', { ascending: false });
        if (!error) doacoesPixCacheLocal = data || [];
    }
}

function atualizarOpcoesMesCaixa(linhas) {
    const selectMes = document.getElementById('filtro-caixa-mes');
    if (!selectMes) return;

    const valorAtual = selectMes.value || 'TODOS';
    const contagemPorMes = {};

    linhas.forEach(item => {
        if (!item.chaveMes) return;
        contagemPorMes[item.chaveMes] = (contagemPorMes[item.chaveMes] || 0) + 1;
    });

    const mesesOrdenados = Object.keys(contagemPorMes).sort().reverse();
    let opcoesHtml = `<option value="TODOS">Todos os Meses (${linhas.length})</option>`;

    mesesOrdenados.forEach(chaveMes => {
        const [ano, mes] = chaveMes.split('-');
        const nomeMes = (mesesNomesCompletos && mesesNomesCompletos[parseInt(mes, 10) - 1]) || mes;
        opcoesHtml += `<option value="${chaveMes}">${nomeMes} ${ano} (${contagemPorMes[chaveMes]})</option>`;
    });

    selectMes.innerHTML = opcoesHtml;
    selectMes.value = mesesOrdenados.includes(valorAtual) ? valorAtual : 'TODOS';
}

function atualizarBotoesTipoCaixa() {
    const mapaBotoes = {
        TODOS: document.getElementById('btn-filtro-tipo-todos'),
        entrada: document.getElementById('btn-filtro-tipo-entrada'),
        saida: document.getElementById('btn-filtro-tipo-saida')
    };

    Object.entries(mapaBotoes).forEach(([chave, btn]) => {
        if (!btn) return;
        btn.classList.toggle('ativo', filtroTipoCaixaAtual === chave);
    });
}

function obterLinhasFiltradasCaixa() {
    const inputBusca = document.getElementById('filtro-caixa-busca');
    const selectMes = document.getElementById('filtro-caixa-mes');
    const termoBusca = normalizarTextoBusca(inputBusca ? inputBusca.value : '');
    const mesSelecionado = selectMes ? selectMes.value : 'TODOS';

    return linhasTabelaCacheLocal.filter(item => {
        if (filtroTipoCaixaAtual !== 'TODOS' && item.tipo !== filtroTipoCaixaAtual) {
            return false;
        }

        if (mesSelecionado !== 'TODOS' && item.chaveMes !== mesSelecionado) {
            return false;
        }

        if (!termoBusca) return true;

        return item.textoBusca.includes(termoBusca);
    });
}

function renderizarTabelaMovimentacoes() {
    const tbody = document.getElementById('lista-caixa-limpa');
    const inputBusca = document.getElementById('filtro-caixa-busca');
    const selectMes = document.getElementById('filtro-caixa-mes');
    const btnLimpar = document.getElementById('btn-limpar-filtro-caixa');
    const resumoFiltro = document.getElementById('resumo-filtro-caixa');

    if (!tbody) return;

    const termoBusca = normalizarTextoBusca(inputBusca ? inputBusca.value : '');
    const mesSelecionado = selectMes ? selectMes.value : 'TODOS';
    const temFiltroAtivo =
        filtroTipoCaixaAtual !== 'TODOS' ||
        termoBusca !== '' ||
        mesSelecionado !== 'TODOS';

    if (btnLimpar) {
        btnLimpar.classList.toggle('hidden', !temFiltroAtivo);
    }

    if (linhasTabelaCacheLocal.length === 0) {
        linhasFiltradasAtualCacheLocal = [];
        if (resumoFiltro) resumoFiltro.classList.add('hidden');
        tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-10 text-center text-slate-400 text-xs italic">Nenhuma movimentação registada no caixa até ao momento.</td></tr>`;
        return;
    }

    const linhasFiltradas = obterLinhasFiltradasCaixa();
    linhasFiltradasAtualCacheLocal = linhasFiltradas;

    if (resumoFiltro) {
        if (temFiltroAtivo) {
            let entradasFiltradas = 0;
            let saidasFiltradas = 0;

            linhasFiltradas.forEach(item => {
                if (item.tipo === 'entrada') entradasFiltradas += item.valor;
                else saidasFiltradas += item.valor;
            });

            const partesResumo = [
                `<span>Exibindo <strong class="text-[#8E2638]">${linhasFiltradas.length}</strong> de ${linhasTabelaCacheLocal.length} lançamentos</span>`
            ];

            if (filtroTipoCaixaAtual === 'entrada') {
                partesResumo.push(`<span class="text-emerald-700 font-extrabold">Total filtrado: + ${formatarMoeda(entradasFiltradas)}</span>`);
            } else if (filtroTipoCaixaAtual === 'saida') {
                partesResumo.push(`<span class="text-[#8E2638] font-extrabold">Total filtrado: - ${formatarMoeda(saidasFiltradas)}</span>`);
            } else {
                const saldoFiltrado = entradasFiltradas - saidasFiltradas;
                const sinal = saldoFiltrado >= 0 ? '+' : '-';
                partesResumo.push(`<span class="font-extrabold text-slate-700">Entradas: <span class="text-emerald-700">${formatarMoeda(entradasFiltradas)}</span> &bull; Saídas: <span class="text-[#8E2638]">${formatarMoeda(saidasFiltradas)}</span> &bull; Saldo: <span class="text-slate-900">${sinal} ${formatarMoeda(Math.abs(saldoFiltrado))}</span></span>`);
            }

            resumoFiltro.innerHTML = partesResumo.join('');
            resumoFiltro.classList.remove('hidden');
        } else {
            resumoFiltro.classList.add('hidden');
        }
    }

    if (linhasFiltradas.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="px-6 py-10 text-center space-y-2">
                    <p class="text-slate-600 text-xs font-bold">Nenhuma movimentação encontrada para o filtro selecionado.</p>
                    <button type="button" onclick="limparFiltrosCaixa()" class="btn-limpar-filtro-caixa">
                        <i class="fa-solid fa-rotate-left"></i>
                        <span>Limpar filtros</span>
                    </button>
                </td>
            </tr>`;
        return;
    }

    tbody.innerHTML = linhasFiltradas.map(item => {
        const isEntrada = item.tipo === 'entrada';
        return `
            <tr class="hover:bg-[#F5F0E8]/40 transition">
                <td class="px-6 py-4 text-xs font-bold text-slate-500 whitespace-nowrap">${item.dataFmt}</td>
                <td class="px-6 py-4 text-xs font-extrabold text-slate-900">${item.descricao}</td>
                <td class="px-6 py-4 whitespace-nowrap">
                    <span class="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-full ${isEntrada ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-[#8E2638]/10 text-[#8E2638] border border-[#8E2638]/25'}">
                        <i class="fa-solid ${isEntrada ? 'fa-arrow-down' : 'fa-arrow-up'}"></i>
                        ${isEntrada ? 'Entrada' : 'Saída'}
                    </span>
                </td>
                <td class="px-6 py-4 text-xs font-black text-right whitespace-nowrap ${isEntrada ? 'text-emerald-700' : 'text-[#8E2638]'}">
                    ${isEntrada ? '+' : '-'} ${formatarMoeda(item.valor)}
                </td>
                <td class="px-6 py-4 text-center whitespace-nowrap">
                    ${item.podeApagar ? `
                        <button onclick="apagarMovimentacaoCaixa('${item.id}')" type="button" title="Apagar lançamento manual" class="text-slate-400 hover:text-[#8E2638] px-2.5 py-1.5 rounded-lg hover:bg-[#8E2638]/10 transition">
                            <i class="fa-solid fa-trash-can text-xs"></i>
                        </button>
                    ` : `
                        <span class="text-[10px] font-bold text-slate-400 italic">Automático</span>
                    `}
                </td>
            </tr>
        `;
    }).join('');
}

export function exportarExtratoCaixaCSV() {
    const linhasParaExportar = linhasFiltradasAtualCacheLocal.length > 0
        ? linhasFiltradasAtualCacheLocal
        : obterLinhasFiltradasCaixa();

    if (!linhasParaExportar || linhasParaExportar.length === 0) {
        mostrarToast("Sem Dados para Exportar", "Não há movimentações no extrato atual para gerar o CSV.");
        return;
    }

    const cabecalho = ['Data', 'Descrição', 'Tipo', 'Origem', 'Valor Assinado (R$)', 'Valor Numérico'];
    const linhasCsv = linhasParaExportar.map(item => {
        const isEntrada = item.tipo === 'entrada';
        const valorAssinadoNum = isEntrada ? item.valor : -item.valor;
        const valorAssinadoFmt = `${isEntrada ? '+' : '-'} ${item.valor.toFixed(2).replace('.', ',')}`;
        const valorNumeroPlanilha = valorAssinadoNum.toFixed(2).replace('.', ',');

        return [
            escaparCampoCSV(item.dataFmt),
            escaparCampoCSV(item.descricao),
            escaparCampoCSV(isEntrada ? 'Entrada' : 'Saída'),
            escaparCampoCSV(item.origem || (item.podeApagar ? 'Lançamento Manual' : 'Automático')),
            escaparCampoCSV(valorAssinadoFmt),
            escaparCampoCSV(valorNumeroPlanilha)
        ].join(';');
    });

    const selectMes = document.getElementById('filtro-caixa-mes');
    const mesSel = selectMes && selectMes.value && selectMes.value !== 'TODOS' ? `_${selectMes.value}` : '';
    const tipoSel = filtroTipoCaixaAtual !== 'TODOS' ? `_${filtroTipoCaixaAtual}` : '';
    const nomeArquivo = `extrato-caixa-ventos-de-oya${mesSel}${tipoSel}_${dataHoje}.csv`;

    const conteudoCsv = `\uFEFF${[cabecalho.map(escaparCampoCSV).join(';'), ...linhasCsv].join('\r\n')}`;
    const blob = new Blob([conteudoCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setTimeout(() => URL.revokeObjectURL(url), 1000);
    mostrarToast("CSV Exportado!", `${linhasParaExportar.length} lançamento(s) baixado(s) em ${nomeArquivo}.`);
}

export function definirFiltroTipoCaixa(tipo) {
    filtroTipoCaixaAtual = tipo || 'TODOS';
    atualizarBotoesTipoCaixa();
    renderizarTabelaMovimentacoes();
}

export function filtrarFluxoCaixa() {
    renderizarTabelaMovimentacoes();
}

export function limparFiltrosCaixa() {
    filtroTipoCaixaAtual = 'TODOS';
    const inputBusca = document.getElementById('filtro-caixa-busca');
    const selectMes = document.getElementById('filtro-caixa-mes');
    if (inputBusca) inputBusca.value = '';
    if (selectMes) selectMes.value = 'TODOS';
    atualizarBotoesTipoCaixa();
    renderizarTabelaMovimentacoes();
}

function renderizarFluxoCaixa() {
    const elEntradas = document.getElementById('caixa-total-entradas');
    const elSaidas = document.getElementById('caixa-total-saidas');
    const elSaldo = document.getElementById('caixa-saldo-atual');

    const elOrigemManuais = document.getElementById('caixa-origem-manuais');
    const elOrigemMensalidades = document.getElementById('caixa-origem-mensalidades');
    const elOrigemDoacoesPix = document.getElementById('caixa-origem-doacoes-pix');

    const mapaFilhos = {};
    filhosCaixaCacheLocal.forEach(f => { mapaFilhos[f.id] = f; });

    let totalEntradas = 0;
    let totalSaidas = 0;
    let saldoManuais = 0;
    let totalMensalidades = 0;
    let totalDoacoesPix = 0;
    const linhasTabela = [];

    caixaCacheLocal.forEach(m => {
        const val = Number(m.valor || 0);
        if (m.tipo === 'entrada') {
            totalEntradas += val;
            saldoManuais += val;
        } else {
            totalSaidas += val;
            saldoManuais -= val;
        }

        const dataMov = parseDataSegura(m.created_at);
        const dataFmt = dataMov ? dataMov.toLocaleDateString('pt-PT') : '-';
        const chaveMes = obterChaveMesAno(dataMov);
        const nomeMes = dataMov && mesesNomesCompletos ? (mesesNomesCompletos[dataMov.getMonth()] || '') : '';

        linhasTabela.push({
            timestamp: dataMov ? dataMov.getTime() : 0,
            chaveMes,
            dataFmt,
            descricao: m.descricao,
            tipo: m.tipo,
            origem: 'Lançamento Manual',
            valor: val,
            podeApagar: true,
            id: m.id,
            textoBusca: normalizarTextoBusca([
                m.descricao,
                dataFmt,
                nomeMes,
                val.toFixed(2).replace('.', ','),
                m.tipo === 'entrada' ? 'entrada' : 'saida',
                'manual lancamento'
            ].join(' '))
        });
    });

    mensalidadesCacheLocal.forEach(pg => {
        const filho = mapaFilhos[pg.filho_id] || null;
        const temValorDefinido =
            filho &&
            filho.valor_mensalidade !== null &&
            filho.valor_mensalidade !== undefined &&
            filho.valor_mensalidade !== '';
        const valorNumerico = temValorDefinido ? Number(filho.valor_mensalidade) : 100;
        const val = Number.isFinite(valorNumerico) ? valorNumerico : 100;

        totalEntradas += val;
        totalMensalidades += val;
        const nomeFilho = filho && filho.nome ? filho.nome : 'Integrante';

        const dataEntradaFilho = obterDataEntradaSegura(filho);
        const dataPagamento = parseDataSegura(pg.data_pagamento);
        const dataRefMes = parseDataSegura(pg.mes_ano);
        const dataFinal = dataPagamento || dataRefMes || dataEntradaFilho;
        const dataFmt = dataPagamento
            ? dataPagamento.toLocaleDateString('pt-PT')
            : (pg.mes_ano || dataFinal.toLocaleDateString('pt-PT'));
        const chaveMes = obterChaveMesAno(dataFinal);
        const nomeMes = dataFinal && mesesNomesCompletos ? (mesesNomesCompletos[dataFinal.getMonth()] || '') : '';
        const descricao = `Mensalidade (${pg.mes_ano || '-'}) — ${nomeFilho}`;

        linhasTabela.push({
            timestamp: dataFinal ? dataFinal.getTime() : 0,
            chaveMes,
            dataFmt,
            descricao,
            tipo: 'entrada',
            origem: 'Mensalidade',
            valor: val,
            podeApagar: false,
            id: null,
            textoBusca: normalizarTextoBusca([
                descricao,
                dataFmt,
                pg.mes_ano,
                nomeMes,
                val.toFixed(2).replace('.', ','),
                'entrada mensalidade'
            ].join(' '))
        });
    });

    doacoesPixCacheLocal.forEach(d => {
        const val = Number(d.valor || 0);
        totalEntradas += val;
        totalDoacoesPix += val;
        const dataDoacao = parseDataSegura(d.created_at);
        const dataFmt = dataDoacao ? dataDoacao.toLocaleDateString('pt-PT') : '-';
        const chaveMes = obterChaveMesAno(dataDoacao);
        const nomeMes = dataDoacao && mesesNomesCompletos ? (mesesNomesCompletos[dataDoacao.getMonth()] || '') : '';
        const descricao = `Doação PIX: ${d.descricao_item || d.campanha_titulo || 'Doação'} — ${d.doador_nome}`;

        linhasTabela.push({
            timestamp: dataDoacao ? dataDoacao.getTime() : 0,
            chaveMes,
            dataFmt,
            descricao,
            tipo: 'entrada',
            origem: 'Doação PIX Confirmada',
            valor: val,
            podeApagar: false,
            id: null,
            textoBusca: normalizarTextoBusca([
                descricao,
                dataFmt,
                nomeMes,
                val.toFixed(2).replace('.', ','),
                'entrada doacao pix'
            ].join(' '))
        });
    });

    const saldoAtual = totalEntradas - totalSaidas;

    if (elEntradas) elEntradas.innerText = formatarMoeda(totalEntradas);
    if (elSaidas) elSaidas.innerText = formatarMoeda(totalSaidas);
    if (elSaldo) {
        elSaldo.innerText = formatarMoeda(saldoAtual);
        elSaldo.className = `text-3xl sm:text-4xl font-black tracking-tight ${saldoAtual >= 0 ? 'text-[#A9D8E8]' : 'text-rose-200'}`;
    }

    if (elOrigemManuais) {
        const sinalManual = saldoManuais < 0 ? '- ' : '';
        elOrigemManuais.innerText = `${sinalManual}${formatarMoeda(Math.abs(saldoManuais))}`;
        elOrigemManuais.className = `text-base sm:text-lg font-black mt-0.5 ${saldoManuais < 0 ? 'text-[#8E2638]' : 'text-slate-900'}`;
    }
    if (elOrigemMensalidades) elOrigemMensalidades.innerText = formatarMoeda(totalMensalidades);
    if (elOrigemDoacoesPix) elOrigemDoacoesPix.innerText = formatarMoeda(totalDoacoesPix);

    linhasTabela.sort((a, b) => b.timestamp - a.timestamp);
    linhasTabelaCacheLocal = linhasTabela;

    atualizarOpcoesMesCaixa(linhasTabelaCacheLocal);
    atualizarBotoesTipoCaixa();
    renderizarTabelaMovimentacoes();
}

async function atualizarFontesFluxo(fontes) {
    const listaUnica = Array.from(new Set(fontes));
    if (listaUnica.length === 0) return;

    await Promise.all(listaUnica.map(buscarFonteFluxo));
    renderizarFluxoCaixa();
}

function agendarAtualizacaoFluxo(fonte, esperaMs = 200) {
    fontesPendentesFluxo.add(fonte);

    if (timerFluxoRealtime) {
        clearTimeout(timerFluxoRealtime);
    }

    timerFluxoRealtime = setTimeout(() => {
        const fontesParaBuscar = Array.from(fontesPendentesFluxo);
        fontesPendentesFluxo.clear();
        timerFluxoRealtime = null;
        atualizarFontesFluxo(fontesParaBuscar);
    }, esperaMs);
}

export async function carregarFluxoCaixa() {
    await atualizarFontesFluxo(['caixa', 'mensalidades', 'filhos', 'doacoes']);
}

export async function adicionarMovimentacaoCaixa(event) {
    event.preventDefault();
    const tipo = document.getElementById('nova-mov-tipo').value;
    const desc = document.getElementById('nova-mov-desc').value.trim();
    const valor = parseFloat(document.getElementById('nova-mov-valor').value) || 0;
    const btn = document.getElementById('btn-registrar-mov');

    if (!desc || valor <= 0) {
        mostrarToast("Dados Incompletos", "Informe a descrição e um valor maior que zero.");
        return;
    }

    if (btn) btn.disabled = true;

    const { error } = await supabase.from('caixa').insert([{
        tipo,
        descricao: desc,
        valor
    }]);

    if (btn) btn.disabled = false;

    if (!error) {
        mostrarToast("Lançamento Registado!", `${tipo === 'entrada' ? 'Entrada' : 'Saída'} de ${formatarMoeda(valor)} adicionada ao caixa.`);
        document.getElementById('nova-mov-desc').value = '';
        document.getElementById('nova-mov-valor').value = '';
        await atualizarFontesFluxo(['caixa']);
    } else {
        console.error('Erro ao registar movimentação no caixa:', error);
        mostrarToast("Erro ao Registar", error.message || "Não foi possível registar a movimentação no caixa.");
    }
}

export async function apagarMovimentacaoCaixa(id) {
    if (confirm("Deseja remover este lançamento manual do fluxo de caixa?")) {
        const { error } = await supabase.from('caixa').delete().eq('id', id);
        if (!error) {
            mostrarToast("Lançamento Removido", "O registo foi apagado do caixa.");
            await atualizarFontesFluxo(['caixa']);
        } else {
            console.error('Erro ao remover movimentação do caixa:', error);
            mostrarToast("Erro ao Remover", error.message || "Não foi possível remover o lançamento do caixa.");
        }
    }
}

export async function carregarBaseDadosGeral() {
    const divGiras = document.getElementById('admin-lista-giras');
    const divAvisos = document.getElementById('admin-lista-avisos');
    const divFilhos = document.getElementById('admin-lista-filhos');

    const [resGiras, resAvisos, resFilhos] = await Promise.all([
        supabase.from('giras').select('*').gte('data', dataHoje).order('data', { ascending: true }),
        supabase.from('avisos').select('*').gte('data_expiracao', dataHoje).order('data_publicacao', { ascending: false }),
        supabase.from('filhos').select('*').order('nome', { ascending: true })
    ]);

    const giras = resGiras.data || [];
    const avisos = resAvisos.data || [];
    const filhos = resFilhos.data || [];

    if (divGiras) {
        divGiras.innerHTML = giras.length === 0
            ? `<p class="text-xs text-slate-400 italic py-2">Nenhuma gira futura agendada.</p>`
            : giras.map(g => {
                const dataBr = g.data.split('-').reverse().join('/');
                return `
                    <div class="flex items-center justify-between p-3 bg-[#F5F0E8]/70 border border-[#8E2638]/15 rounded-xl text-xs">
                        <div>
                            <span class="font-extrabold text-slate-900">${g.linha_trabalho}</span>
                            <span class="text-slate-500 font-semibold ml-2">&bull; ${dataBr}</span>
                        </div>
                        <button onclick="removerGiraBase('${g.id}')" type="button" class="text-slate-400 hover:text-[#8E2638] px-2.5 py-1 rounded-lg hover:bg-[#8E2638]/10 transition">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                `;
            }).join('');
    }

    if (divAvisos) {
        divAvisos.innerHTML = avisos.length === 0
            ? `<p class="text-xs text-slate-400 italic py-2">Nenhum aviso ativo.</p>`
            : avisos.map(a => `
                <div class="flex items-center justify-between p-3 bg-[#F5F0E8]/70 border border-[#8E2638]/15 rounded-xl text-xs">
                    <div>
                        <span class="font-extrabold text-slate-900">${a.titulo}</span>
                        <span class="text-slate-500 font-semibold ml-2">&bull; Válido até ${a.data_expiracao.split('-').reverse().join('/')}</span>
                    </div>
                    <button onclick="removerAvisoBase('${a.id}')" type="button" class="text-slate-400 hover:text-[#8E2638] px-2.5 py-1 rounded-lg hover:bg-[#8E2638]/10 transition">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            `).join('');
    }

    if (divFilhos) {
        divFilhos.innerHTML = filhos.length === 0
            ? `<p class="text-xs text-slate-400 italic py-2">Nenhum integrante registado.</p>`
            : filhos.map(f => {
                const dataEntradaObj = parseDataSegura(f.data_entrada);
                const mesesAtivos = calcularMesesDesdeEntrada(f);
                const sufixoMes = mesesAtivos === 1 ? 'mês' : 'meses';
                const infoEntrada = dataEntradaObj
                    ? `Entrada: ${dataEntradaObj.toLocaleDateString('pt-PT')} &bull; ${mesesAtivos} ${sufixoMes}`
                    : `Sem data de entrada &bull; ${mesesAtivos} ${sufixoMes}`;

                return `
                    <div class="flex items-center justify-between p-3 bg-[#F5F0E8]/70 border border-[#8E2638]/15 rounded-xl text-xs">
                        <div>
                            <span class="font-extrabold text-slate-900 capitalize">${f.nome}</span>
                            <span class="text-[10px] font-bold uppercase ml-2 px-2 py-0.5 rounded-full ${f.is_admin ? 'bg-[#8E2638] text-white' : 'bg-[#A9D8E8]/40 text-[#1e4e5f]'}">
                                ${f.is_admin ? 'Admin' : 'Filho'}
                            </span>
                            <span class="block text-[10px] font-semibold text-slate-500 mt-0.5">${infoEntrada}</span>
                        </div>
                        <button onclick="removerFilhoBase('${f.id}', '${f.nome.replace(/'/g, "\\'")}')" type="button" class="text-slate-400 hover:text-[#8E2638] px-2.5 py-1 rounded-lg hover:bg-[#8E2638]/10 transition">
                            <i class="fa-solid fa-user-minus"></i>
                        </button>
                    </div>
                `;
            }).join('');
    }
}

export async function removerGiraBase(id) {
    if (confirm("Deseja remover esta gira da base de dados?")) {
        const { error } = await supabase.from('giras').delete().eq('id', id);
        if (!error) {
            mostrarToast("Gira Removida", "O agendamento foi retirado.");
            carregarBaseDadosGeral();
        } else {
            console.error('Erro ao remover gira:', error);
            mostrarToast("Erro ao Remover", error.message || "Não foi possível remover a gira.");
        }
    }
}

export async function removerAvisoBase(id) {
    if (confirm("Deseja remover este aviso da base de dados?")) {
        const { error } = await supabase.from('avisos').delete().eq('id', id);
        if (!error) {
            mostrarToast("Aviso Removido", "O comunicado foi retirado.");
            carregarBaseDadosGeral();
        } else {
            console.error('Erro ao remover aviso:', error);
            mostrarToast("Erro ao Remover", error.message || "Não foi possível remover o aviso.");
        }
    }
}

export async function removerFilhoBase(id, nome) {
    if (confirm(`Deseja desligar ${nome} da corrente?`)) {
        const resMens = await supabase.from('mensalidades').delete().eq('filho_id', id);
        const resDeb = await supabase.from('debitos_extras').delete().eq('filho_id', id);
        const resFilho = await supabase.from('filhos').delete().eq('id', id);

        const erroOp = resMens.error || resDeb.error || resFilho.error;
        if (!erroOp) {
            mostrarToast("Integrante Removido", `${nome} foi retirado da corrente.`);
            carregarBaseDadosGeral();
            agendarAtualizacaoFluxo('filhos');
            agendarAtualizacaoFluxo('mensalidades');
        } else {
            console.error('Erro ao desligar integrante:', erroOp);
            mostrarToast("Erro ao Desligar", erroOp.message || `Não foi possível desligar ${nome} da corrente.`);
        }
    }
}

// =========================================================================
// BADGES DO MENU ADMINISTRATIVO (ATUALIZAÇÃO INDIVIDUAL COM DEBOUNCE)
// =========================================================================
function aplicarBadgeMenu(idElemento, total) {
    const el = document.getElementById(idElemento);
    if (!el) return;
    el.innerText = total || 0;
    el.classList.toggle('hidden', !(total > 0));
}

async function consultarEAtualizarBadgeTabela(tabela) {
    if (tabela === 'pedidos_oracao') {
        const { count, error } = await supabase
            .from('pedidos_oracao')
            .select('id', { count: 'exact', head: true });
        if (!error) aplicarBadgeMenu('badge-oracao-admin', count);
    } else if (tabela === 'doacoes') {
        const { count, error } = await supabase
            .from('doacoes')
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
    ['pedidos_oracao', 'doacoes', 'comprovantes'].forEach((tabela) => {
        consultarEAtualizarBadgeTabela(tabela);
    });
}

supabase.channel('admin-caixa-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'caixa' }, () => agendarAtualizacaoFluxo('caixa'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mensalidades' }, () => agendarAtualizacaoFluxo('mensalidades'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'filhos' }, () => agendarAtualizacaoFluxo('filhos'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'doacoes' }, () => {
        agendarAtualizacaoFluxo('doacoes');
        atualizarBadgeMenuAdmin('doacoes');
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos_oracao' }, () => atualizarBadgeMenuAdmin('pedidos_oracao'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comprovantes' }, () => atualizarBadgeMenuAdmin('comprovantes'))
    .subscribe();

Object.assign(window, {
    realizarLogout: realizarLogoutGlobal,
    adicionarMovimentacaoCaixa,
    apagarMovimentacaoCaixa,
    definirFiltroTipoCaixa,
    filtrarFluxoCaixa,
    limparFiltrosCaixa,
    exportarExtratoCaixaCSV,
    removerGiraBase,
    removerAvisoBase,
    removerFilhoBase
});

inicializarControleAnimacoesVisibilidade();

if (adminAtivo) {
    carregarFluxoCaixa();
    carregarBaseDadosGeral();
    inicializarBadgesMenuAdmin();
}