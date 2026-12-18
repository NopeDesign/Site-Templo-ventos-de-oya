import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';

const supabaseUrl = 'https://rymlelvjpkdyhxaugywq.supabase.co';
const supabaseKey = 'sb_publishable_2bhMn9r5dYyDgLFtC7XMhQ_ij3i_IVl';

export const supabase = createClient(supabaseUrl, supabaseKey);

export const FINANCEIRO_CONFIG = Object.freeze({
    chavePix: "temploventosdeoya@gmail.com",
    favorecido: "Ricardo Ambrosio da Silva - Banco: Picpay",
    whatsappNumero: "55119955304251"
});

export function normalizarWhatsappConfig(numero = FINANCEIRO_CONFIG.whatsappNumero) {
    return String(numero || '').replace(/\D/g, '');
}

export function validarWhatsappConfig(numero = FINANCEIRO_CONFIG.whatsappNumero) {
    const digitos = normalizarWhatsappConfig(numero);
    return digitos.length >= 10 && digitos.length <= 15;
}

export function gerarLinkWhatsappFinanceiro(mensagem = '', numero = FINANCEIRO_CONFIG.whatsappNumero) {
    const digitos = normalizarWhatsappConfig(numero);
    if (!validarWhatsappConfig(digitos)) return null;

    const texto = String(mensagem || '').trim();
    if (!texto) return `https://wa.me/${digitos}`;
    return `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`;
}

export const mesesNomesCompletos = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", 
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

function obterDataHojeLocal() {
    const agora = new Date();
    const ano = agora.getFullYear();
    const mes = String(agora.getMonth() + 1).padStart(2, '0');
    const dia = String(agora.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

export const dataHoje = obterDataHojeLocal();

const FORMATADOR_MOEDA_BR = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
});

export function formatarMoedaBR(valor, fallback = 'R$ 0,00') {
    if (valor === null || valor === undefined || valor === '') return fallback;

    const numero = typeof valor === 'number'
        ? valor
        : Number(String(valor).trim().replace(/\s+/g, '').replace(',', '.'));

    if (!Number.isFinite(numero)) return fallback;
    return FORMATADOR_MOEDA_BR.format(numero);
}

export function formatarDataBR(valor, fallback = '—') {
    if (!valor) return fallback;

    if (valor instanceof Date) {
        if (Number.isNaN(valor.getTime())) return fallback;
        const dia = String(valor.getDate()).padStart(2, '0');
        const mes = String(valor.getMonth() + 1).padStart(2, '0');
        const ano = valor.getFullYear();
        return `${dia}/${mes}/${ano}`;
    }

    const texto = String(valor).trim();
    const matchIsoDia = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (matchIsoDia) {
        const [, ano, mes, dia] = matchIsoDia;
        return `${dia}/${mes}/${ano}`;
    }

    const data = new Date(texto);
    if (Number.isNaN(data.getTime())) return fallback;

    const dia = String(data.getDate()).padStart(2, '0');
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const ano = data.getFullYear();
    return `${dia}/${mes}/${ano}`;
}

function lerSessaoLocal() {
    const sessao = localStorage.getItem('umbanda_user_session');
    if (!sessao) return null;

    try {
        const user = JSON.parse(sessao);
        if (!user || typeof user !== 'object') {
            throw new Error('Sessão inválida');
        }
        return user;
    } catch {
        localStorage.removeItem('umbanda_user_session');
        return null;
    }
}

export const state = {
    usuarioLogado: lerSessaoLocal(),
    filhosDataLocal: [],
    pagamentosDataLocal: [],
    debitosExtrasLocal: [],
    comprovantesLocal: [],
    filhoSendoEditado: null,
    totalDividaUsuarioLogado: 0
};

export function exigirSessao(apenasAdmin = false) {
    const user = lerSessaoLocal();
    if (!user) {
        state.usuarioLogado = null;
        window.location.href = '../index.html';
        return null;
    }

    state.usuarioLogado = user;
    if (apenasAdmin && !user.is_admin) {
        window.location.href = '../painel-filho/index.html';
        return null;
    }
    return user;
}

export function realizarLogoutGlobal() {
    localStorage.removeItem('umbanda_user_session');
    window.location.href = '../index.html';
}

const LIMITE_TOASTS_SIMULTANEOS = 3;

const ESTILOS_TOAST = {
    sucesso: {
        card: 'bg-[#8E2638] text-[#F5F0E8] border-[#A9D8E8]/40',
        badge: 'bg-[#A9D8E8] text-[#8E2638]',
        titulo: 'text-[#A9D8E8]',
        icone: 'fa-check'
    },
    erro: {
        card: 'bg-[#4a101b] text-[#F5F0E8] border-rose-300/50',
        badge: 'bg-rose-200 text-[#4a101b]',
        titulo: 'text-rose-200',
        icone: 'fa-triangle-exclamation'
    },
    aviso: {
        card: 'bg-[#2b221e] text-[#F5F0E8] border-amber-300/50',
        badge: 'bg-amber-300 text-[#2b221e]',
        titulo: 'text-amber-200',
        icone: 'fa-circle-exclamation'
    }
};

export function mostrarToast(titulo, mensagem, tipo = 'sucesso') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const estilo = ESTILOS_TOAST[tipo] || ESTILOS_TOAST.sucesso;

    while (container.children.length >= LIMITE_TOASTS_SIMULTANEOS) {
        container.firstElementChild?.remove();
    }

    const toast = document.createElement('div');
    toast.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    toast.className = `toast-anim ${estilo.card} p-4 rounded-2xl shadow-xl border max-w-sm flex items-start gap-3`;
    toast.innerHTML = `
        <div class="w-8 h-8 rounded-full ${estilo.badge} flex items-center justify-center shrink-0 mt-0.5">
            <i class="fa-solid ${estilo.icone} text-xs"></i>
        </div>
        <div class="min-w-0 flex-1">
            <h4 class="font-extrabold text-xs uppercase tracking-wider ${estilo.titulo}">${titulo}</h4>
            <p class="text-xs text-[#F5F0E8] mt-0.5 font-medium break-words">${mensagem}</p>
        </div>
        <button type="button" data-fechar-toast aria-label="Fechar notificação" class="text-[#F5F0E8]/75 hover:text-white w-6 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center shrink-0 transition">
            <i class="fa-solid fa-xmark text-xs"></i>
        </button>
    `;

    container.appendChild(toast);
    const timer = setTimeout(() => toast.remove(), 6000);

    const fechar = () => {
        clearTimeout(timer);
        toast.remove();
    };

    toast.querySelector('[data-fechar-toast]')?.addEventListener('click', (event) => {
        event.stopPropagation();
        fechar();
    }, { once: true });

    toast.addEventListener('click', fechar, { once: true });
}

window.mostrarToast = mostrarToast;
window.realizarLogout = realizarLogoutGlobal;

let timerReconexaoOffline = null;
let monitorOfflineInicializado = false;

export function estaOnline() {
    return typeof navigator === 'undefined' ? true : Boolean(navigator.onLine);
}

function obterOuCriarBannerOffline() {
    if (typeof document === 'undefined' || !document.body) return null;

    let banner = document.getElementById('banner-offline-oya');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'banner-offline-oya';
        banner.className = 'banner-offline-oya hidden';
        banner.setAttribute('role', 'status');
        banner.setAttribute('aria-live', 'polite');
        banner.innerHTML = `
            <i class="fa-solid fa-wifi-slash" aria-hidden="true"></i>
            <div>
                <strong>Sem internet — Modo offline</strong>
                <span>Novas alterações só serão gravadas quando a conexão voltar.</span>
            </div>
        `;
        document.body.appendChild(banner);
    }
    return banner;
}

function atualizarBannerOffline(online, mostrarAvisoReconexao = false) {
    const banner = obterOuCriarBannerOffline();
    if (!banner) return;

    if (timerReconexaoOffline) {
        clearTimeout(timerReconexaoOffline);
        timerReconexaoOffline = null;
    }

    if (!online) {
        banner.classList.remove('hidden', 'reconectado');
        banner.innerHTML = `
            <i class="fa-solid fa-wifi-slash" aria-hidden="true"></i>
            <div>
                <strong>Sem internet — Modo offline</strong>
                <span>Novas alterações só serão gravadas quando a conexão voltar.</span>
            </div>
        `;
        return;
    }

    if (mostrarAvisoReconexao) {
        banner.classList.remove('hidden');
        banner.classList.add('reconectado');
        banner.innerHTML = `
            <i class="fa-solid fa-wifi" aria-hidden="true"></i>
            <div>
                <strong>Conexão restabelecida</strong>
                <span>Você já pode gravar e sincronizar alterações normalmente.</span>
            </div>
        `;
        timerReconexaoOffline = setTimeout(() => {
            banner.classList.add('hidden');
            banner.classList.remove('reconectado');
        }, 3200);
    } else {
        banner.classList.add('hidden');
        banner.classList.remove('reconectado');
    }
}

async function verificarConexaoReal() {
    if (!estaOnline()) {
        atualizarBannerOffline(false);
        return;
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        await fetch('../manifest.json', {
            cache: 'no-store',
            signal: controller.signal
        });
        clearTimeout(timeout);
        atualizarBannerOffline(true, false);
    } catch {
        atualizarBannerOffline(false);
    }
}

export function inicializarMonitorOffline() {
    if (monitorOfflineInicializado || typeof window === 'undefined') return;
    monitorOfflineInicializado = true;

    const aoFicarOffline = () => atualizarBannerOffline(false);
    const aoVoltarOnline = () => atualizarBannerOffline(true, true);

    window.addEventListener('offline', aoFicarOffline);
    window.addEventListener('online', aoVoltarOnline);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            atualizarBannerOffline(estaOnline(), false);
            if (estaOnline()) verificarConexaoReal();
        }, { once: true });
    } else {
        atualizarBannerOffline(estaOnline(), false);
        if (estaOnline()) verificarConexaoReal();
    }
}

inicializarMonitorOffline();