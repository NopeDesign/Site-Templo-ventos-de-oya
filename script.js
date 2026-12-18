import { supabase, mostrarToast } from './shared/config.js';

const STORAGE_LOCK_KEY = 'umbanda_login_throttle';
const LIMITE_TENTATIVAS = 5;
const PAUSA_BASE_SEGUNDOS = 15;
const PAUSA_MAXIMA_SEGUNDOS = 300;
const TIMEOUT_LOGIN_MS = 12000;

let timerBloqueio = null;

function lerEstadoThrottle() {
    try {
        const raw = localStorage.getItem(STORAGE_LOCK_KEY);
        if (!raw) return { tentativas: 0, nivelBloqueio: 0, bloqueadoAte: 0 };
        const parsed = JSON.parse(raw);
        return {
            tentativas: Number(parsed?.tentativas) || 0,
            nivelBloqueio: Number(parsed?.nivelBloqueio) || 0,
            bloqueadoAte: Number(parsed?.bloqueadoAte) || 0
        };
    } catch {
        return { tentativas: 0, nivelBloqueio: 0, bloqueadoAte: 0 };
    }
}

function salvarEstadoThrottle(estado) {
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(estado));
}

function limparEstadoThrottle() {
    localStorage.removeItem(STORAGE_LOCK_KEY);
    if (timerBloqueio) {
        clearInterval(timerBloqueio);
        timerBloqueio = null;
    }
}

function obterHtmlPadraoBotao() {
    return `
        <span>Aceder ao Portal da Corrente</span>
        <span class="w-8 h-8 rounded-lg bg-white-15 flex items-center justify-center seta-avancar transition-transform">
            <i class="fa-solid fa-arrow-right text-xs"></i>
        </span>
    `;
}

function aplicarContagemBloqueio() {
    const btn = document.getElementById('btn-submit-login');
    if (!btn) return false;

    const estado = lerEstadoThrottle();
    const restanteMs = estado.bloqueadoAte - Date.now();

    if (restanteMs <= 0) {
        if (timerBloqueio) {
            clearInterval(timerBloqueio);
            timerBloqueio = null;
        }
        btn.disabled = false;
        btn.innerHTML = obterHtmlPadraoBotao();
        return false;
    }

    const atualizarTexto = () => {
        const agoraRestante = Math.ceil((lerEstadoThrottle().bloqueadoAte - Date.now()) / 1000);
        if (agoraRestante <= 0) {
            clearInterval(timerBloqueio);
            timerBloqueio = null;
            btn.disabled = false;
            btn.innerHTML = obterHtmlPadraoBotao();
            return;
        }
        btn.disabled = true;
        btn.innerHTML = `<span>Aguarde ${agoraRestante}s para tentar novamente</span> <i class="fa-solid fa-clock text-xs"></i>`;
    };

    atualizarTexto();
    if (!timerBloqueio) {
        timerBloqueio = setInterval(atualizarTexto, 1000);
    }
    return true;
}

function registrarTentativaFalha() {
    const estado = lerEstadoThrottle();
    estado.tentativas += 1;

    if (estado.tentativas >= LIMITE_TENTATIVAS) {
        const pausaSegundos = Math.min(
            PAUSA_BASE_SEGUNDOS * Math.pow(2, estado.nivelBloqueio),
            PAUSA_MAXIMA_SEGUNDOS
        );
        estado.bloqueadoAte = Date.now() + pausaSegundos * 1000;
        estado.tentativas = 0;
        estado.nivelBloqueio += 1;
        salvarEstadoThrottle(estado);

        mostrarToast(
            'Muitas tentativas',
            `Por segurança, aguarde ${pausaSegundos} segundos antes de tentar entrar novamente.`,
            'aviso'
        );
        aplicarContagemBloqueio();
        return;
    }

    salvarEstadoThrottle(estado);
}

function normalizarNomeBusca(valor) {
    return String(valor || '').replace(/\s+/g, ' ').trim();
}

function sincronizarVisibilidadeAnimacoes() {
    if (!document.body) return;
    document.body.classList.toggle('aba-oculta', Boolean(document.hidden));
}

function inicializarControleAnimacoesVisibilidade() {
    sincronizarVisibilidadeAnimacoes();
    document.addEventListener('visibilitychange', sincronizarVisibilidadeAnimacoes);
}

function inicializarLimpezaErroAoDigitar() {
    const erroDiv = document.getElementById('login-error');
    if (!erroDiv) return;

    const esconderErro = () => {
        if (!erroDiv.classList.contains('hidden')) {
            erroDiv.classList.add('hidden');
        }
    };

    ['login-nome', 'login-senha'].forEach((id) => {
        const campo = document.getElementById(id);
        campo?.addEventListener('input', esconderErro);
    });
}

export function alternarVisibilidadeSenha() {
    const inputSenha = document.getElementById('login-senha');
    const botaoToggle = document.getElementById('btn-toggle-senha');
    const iconeToggle = document.getElementById('icone-toggle-senha');
    if (!inputSenha) return;

    const mostrar = inputSenha.type === 'password';
    inputSenha.type = mostrar ? 'text' : 'password';

    if (botaoToggle) {
        const rotulo = mostrar ? 'Ocultar código de acesso' : 'Mostrar código de acesso';
        botaoToggle.setAttribute('aria-pressed', String(mostrar));
        botaoToggle.setAttribute('aria-label', rotulo);
        botaoToggle.setAttribute('title', rotulo);
    }

    if (iconeToggle) {
        iconeToggle.classList.toggle('fa-eye', !mostrar);
        iconeToggle.classList.toggle('fa-eye-slash', mostrar);
    }
}

function ehHomonimoAmbiguo(error) {
    const codigo = String(error?.code || '').toUpperCase();
    const detalhes = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();

    return (
        codigo === 'PGRST116' ||
        codigo === '21000' ||
        detalhes.includes('homonimo_ambiguo') ||
        detalhes.includes('more than one row') ||
        detalhes.includes('multiple rows') ||
        detalhes.includes('p0001')
    );
}

function ehErroRedeOuServidor(error, timedOut = false) {
    if (timedOut || navigator.onLine === false) return true;

    const status = Number(error?.status);
    if (status === 408 || status === 429 || status >= 500) return true;

    const codigo = String(error?.code || '').toUpperCase();
    if (['PGRST000', 'PGRST002', '57014', '08000', '08006', 'ETIMEDOUT', 'ECONNABORTED'].includes(codigo)) {
        return true;
    }

    const texto = `${error?.name || ''} ${error?.message || ''} ${error?.details || ''}`.toLowerCase();
    return (
        texto.includes('timeout') ||
        texto.includes('timed out') ||
        texto.includes('network') ||
        texto.includes('failed to fetch') ||
        texto.includes('fetch failed') ||
        texto.includes('load failed') ||
        texto.includes('abort') ||
        texto.includes('offline') ||
        texto.includes('gateway') ||
        texto.includes('service unavailable')
    );
}

async function chamarAutenticarFilhoComTimeout(nomeInput, senhaInput) {
    let timerId = null;

    const chamadaRpc = supabase.rpc('autenticar_filho', {
        p_nome: nomeInput,
        p_codigo: senhaInput
    });

    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error('Tempo limite esgotado ao comunicar com o servidor.');
            err.code = 'ETIMEDOUT';
            reject(err);
        }, TIMEOUT_LOGIN_MS);
    });

    try {
        return await Promise.race([chamadaRpc, timeoutPromise]);
    } catch (err) {
        return { data: null, error: err, timedOut: err?.code === 'ETIMEDOUT' };
    } finally {
        if (timerId) clearTimeout(timerId);
    }
}

export async function realizarLogin(event) {
    event.preventDefault();

    if (aplicarContagemBloqueio()) {
        mostrarToast(
            'Aguarde um instante',
            'O acesso está temporariamente pausado após várias tentativas sem sucesso.',
            'aviso'
        );
        return;
    }

    const btn = document.getElementById('btn-submit-login');
    btn.innerHTML = '<span>Verificando...</span> <div class="loader w-4 h-4 border-2"></div>';
    btn.disabled = true;

    const nomeInput = normalizarNomeBusca(document.getElementById('login-nome').value);
    const senhaInput = document.getElementById('login-senha').value.trim();
    const erroDiv = document.getElementById('login-error');
    const erroTexto = erroDiv?.querySelector('span');

    let resultado;
    try {
        resultado = await chamarAutenticarFilhoComTimeout(nomeInput, senhaInput);
    } finally {
        btn.innerHTML = obterHtmlPadraoBotao();
        btn.disabled = false;
        aplicarContagemBloqueio();
    }

    const { data, error, timedOut = false } = resultado;

    if (error) {
        if (ehHomonimoAmbiguo(error)) {
            if (erroTexto) {
                erroTexto.textContent = 'Encontramos mais de um cadastro com esse nome e código. Informe o seu nome completo (ou entre em contacto com a direção).';
            }
            erroDiv?.classList.remove('hidden');
            registrarTentativaFalha();
            return;
        }

        if (ehErroRedeOuServidor(error, timedOut)) {
            const msgRede = timedOut
                ? 'A ligação demorou demasiado a responder. Verifique a sua internet e tente novamente.'
                : 'Falha de ligação ao servidor. Verifique a sua internet e tente novamente.';
            if (erroTexto) erroTexto.textContent = msgRede;
            erroDiv?.classList.remove('hidden');
            mostrarToast('Sem ligação', msgRede, 'erro');
            return;
        }

        if (erroTexto) erroTexto.textContent = 'Nome ou código de acesso não encontrados.';
        erroDiv?.classList.remove('hidden');
        registrarTentativaFalha();
        return;
    }

    if (Array.isArray(data) && data.length > 1) {
        if (erroTexto) {
            erroTexto.textContent = 'Encontramos mais de um cadastro com esse nome e código. Informe o seu nome completo (ou entre em contacto com a direção).';
        }
        erroDiv?.classList.remove('hidden');
        registrarTentativaFalha();
        return;
    }

    const usuario = Array.isArray(data) ? data[0] : data;

    if (!usuario || !usuario.id) {
        if (erroTexto) erroTexto.textContent = 'Nome ou código de acesso não encontrados.';
        erroDiv?.classList.remove('hidden');
        registrarTentativaFalha();
        return;
    }

    limparEstadoThrottle();
    erroDiv?.classList.add('hidden');
    const sessaoLimpa = {
        id: usuario.id,
        nome: usuario.nome,
        is_admin: usuario.is_admin === true
    };
    localStorage.setItem('umbanda_user_session', JSON.stringify(sessaoLimpa));
    redirecionarPorCargo(sessaoLimpa);
}

function redirecionarPorCargo(usuario) {
    if (usuario.is_admin === true) {
        window.location.href = './agendar-gira/index.html';
    } else {
        window.location.href = './painel-filho/index.html';
    }
}

function verificarSessaoExistente() {
    const session = localStorage.getItem('umbanda_user_session');
    if (session) {
        try {
            const usuario = JSON.parse(session);
            if (usuario && usuario.id) {
                redirecionarPorCargo(usuario);
            }
        } catch (e) {
            localStorage.removeItem('umbanda_user_session');
        }
    }
}

// --- LÓGICA DO PWA (INSTALAR APLICATIVO) ---
let deferredPrompt;
const botoesInstalar = [
    document.getElementById('btn-instalar-app'),
    document.getElementById('btn-instalar-app-mobile')
].filter(Boolean);

function definirVisibilidadeBotoesInstalar(visivel, texto = null) {
    botoesInstalar.forEach((btn) => {
        if (texto) {
            const rotulo = btn.querySelector('span');
            if (rotulo) rotulo.textContent = texto;
        }
        btn.classList.toggle('hidden', !visivel);
    });
}

function isStandaloneMode() {
    return (
        window.navigator.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches
    );
}

function isIosSafari() {
    const ua = window.navigator.userAgent || '';
    const isIosDevice = /iPad|iPhone|iPod/.test(ua) ||
        (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const isCriOSOrFxiOS = /CriOS|FxiOS|EdgiOS|OPT\//.test(ua);
    return isIosDevice && !isCriOSOrFxiOS;
}

function configurarBotaoInstalarIos() {
    if (!botoesInstalar.length || isStandaloneMode() || !isIosSafari()) return;
    definirVisibilidadeBotoesInstalar(true, 'Adicionar ao Ecrã Principal');
}

function notificarNovaVersaoServiceWorker() {
    const container = document.getElementById('toast-container');
    mostrarToast(
        'Atualização do PWA',
        'Nova versão disponível — toque para atualizar',
        'aviso'
    );

    const ultimoToast = container?.lastElementChild;
    if (ultimoToast) {
        ultimoToast.style.cursor = 'pointer';
        ultimoToast.addEventListener('click', () => {
            window.location.reload();
        }, { once: true });
    }
}

if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let atualizacaoNotificada = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || atualizacaoNotificada) return;
        atualizacaoNotificada = true;
        notificarNovaVersaoServiceWorker();
    });

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW erro:', err));
    });
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    definirVisibilidadeBotoesInstalar(true);
});

window.instalarApp = async function() {
    if (!deferredPrompt) {
        if (isIosSafari() && !isStandaloneMode()) {
            mostrarToast(
                'Instalar no iPhone / Safari',
                'Toque em Partilhar (↑) e depois em "Adicionar ao Ecrã Principal".',
                'aviso'
            );
        }
        return;
    }

    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
        definirVisibilidadeBotoesInstalar(false);
    }
    deferredPrompt = null;
};

window.realizarLogin = realizarLogin;
window.alternarVisibilidadeSenha = alternarVisibilidadeSenha;
inicializarControleAnimacoesVisibilidade();
inicializarLimpezaErroAoDigitar();
aplicarContagemBloqueio();
configurarBotaoInstalarIos();
verificarSessaoExistente();