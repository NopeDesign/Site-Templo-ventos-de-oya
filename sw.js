const CACHE_NAME = 'ventos-de-oya-v9';
const ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './style.css',
    './script.js',
    './shared/global.css',
    './shared/config.js',
    './shared/logo.png',
    './shared/logo-maskable.png',
    './painel-filho/index.html',
    './painel-filho/style.css',
    './painel-filho/script.js',
    './agendar-gira/index.html',
    './agendar-gira/style.css',
    './agendar-gira/script.js',
    './caixa-financeiro/index.html',
    './caixa-financeiro/style.css',
    './caixa-financeiro/script.js',
    './checklist-gira/index.html',
    './checklist-gira/style.css',
    './checklist-gira/script.js',
    './central-faq/index.html',
    './central-faq/style.css',
    './central-faq/script.js',
    './historico-presencas/index.html',
    './historico-presencas/style.css',
    './historico-presencas/script.js'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            await Promise.allSettled(
                ASSETS.map(async (asset) => {
                    const response = await fetch(asset, { cache: 'no-store' });
                    if (response && response.ok) {
                        await cache.put(asset, response);
                    }
                })
            );
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.map((key) => {
                if (key !== CACHE_NAME) return caches.delete(key);
            }))
        ).then(() => self.clients.claim())
    );
});

function isHtmlNavigation(request, url) {
    return (
        request.mode === 'navigate' ||
        request.destination === 'document' ||
        url.pathname.endsWith('.html')
    );
}

function isStylesOrManifest(url) {
    const ext = url.pathname.toLowerCase();
    return ext.endsWith('.css') || ext.endsWith('.json');
}

function isStaticAsset(request, url) {
    const ext = url.pathname.toLowerCase();
    return (
        request.destination === 'style' ||
        request.destination === 'script' ||
        request.destination === 'image' ||
        request.destination === 'font' ||
        ext.endsWith('.css') ||
        ext.endsWith('.js') ||
        ext.endsWith('.png') ||
        ext.endsWith('.jpg') ||
        ext.endsWith('.jpeg') ||
        ext.endsWith('.svg') ||
        ext.endsWith('.webp') ||
        ext.endsWith('.woff2') ||
        ext.endsWith('.json')
    );
}

function resolveOfflineFallback(url) {
    const path = url.pathname.toLowerCase();
    if (path.includes('/painel-filho/')) {
        return caches.match('./painel-filho/index.html', { ignoreSearch: true });
    }
    if (path.includes('/agendar-gira/')) {
        return caches.match('./agendar-gira/index.html', { ignoreSearch: true });
    }
    if (path.includes('/caixa-financeiro/')) {
        return caches.match('./caixa-financeiro/index.html', { ignoreSearch: true });
    }
    if (path.includes('/checklist-gira/')) {
        return caches.match('./checklist-gira/index.html', { ignoreSearch: true });
    }
    if (path.includes('/central-faq/')) {
        return caches.match('./central-faq/index.html', { ignoreSearch: true });
    }
    if (path.includes('/historico-presencas/')) {
        return caches.match('./historico-presencas/index.html', { ignoreSearch: true });
    }
    return caches.match('./index.html', { ignoreSearch: true });
}

async function networkFirst(request, fallbackUrl = null) {
    try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(request, response.clone());
        }
        return response;
    } catch {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        return fallbackUrl ? resolveOfflineFallback(fallbackUrl) : Response.error();
    }
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: true });

    const networkPromise = fetch(request)
        .then((response) => {
            if (response && response.ok) {
                cache.put(request, response.clone());
            }
            return response;
        })
        .catch(() => cached || Response.error());

    return cached || networkPromise;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.hostname.includes('supabase.co')) return;

    if (url.origin === self.location.origin && (isHtmlNavigation(request, url) || isStylesOrManifest(url))) {
        event.respondWith(networkFirst(request, url));
        return;
    }

    if (url.origin === self.location.origin && isStaticAsset(request, url)) {
        event.respondWith(staleWhileRevalidate(request));
        return;
    }

    event.respondWith(
        fetch(request).catch(async () => {
            const cached = await caches.match(request, { ignoreSearch: true });
            return cached || Response.error();
        })
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            if (clientList.length > 0) {
                let client = clientList[0];
                for (let i = 0; i < clientList.length; i++) {
                    if (clientList[i].focused) client = clientList[i];
                }
                return client.focus();
            }
            return clients.openWindow('./');
        })
    );
});