var browserAPI = globalThis.browser ?? globalThis.chrome;

// Inicializa as variáveis de preferência
browserAPI.runtime.onInstalled.addListener(() => {

    browserAPI.storage.local.get(null, (items) => {

        if (Object.keys(items).length === 0) {

            browserAPI.storage.local.set({
                showTimeTable: true,
                hideGrades: true,
                preventDownloads: true,
                darkMode: false
            })

        }

    })

})

/**
 * Fila para links do SIGAA abertos em nova guia (ver src/open/open.js).
 * O SIGAA guarda o estado na sessão do servidor, então as guias são carregadas
 * uma de cada vez: a próxima só começa quando a anterior termina de carregar.
 */
const OPEN_TIMEOUT_MS = 15000;
const openQueue = []; // [{ tabId, sendResponse }]
let openHolder = null; // { tabId, timer }

function grantNextOpen() {
    while (!openHolder && openQueue.length > 0) {
        const { tabId, sendResponse } = openQueue.shift();
        openHolder = {
            tabId,
            timer: setTimeout(() => releaseOpen(tabId), OPEN_TIMEOUT_MS)
        };
        try {
            sendResponse({ ok: true });
        } catch {
            releaseOpen(tabId); // Guia não está mais esperando
        }
    }
}

function releaseOpen(tabId) {
    if (!openHolder || openHolder.tabId !== tabId) return;
    clearTimeout(openHolder.timer);
    openHolder = null;
    grantNextOpen();
}

browserAPI.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !sender.tab) return;

    // HTML da página do SIGAA chegou (src/content/openQueueDone.js)
    if (msg.type === "sigaaplus-open-done") {
        releaseOpen(sender.tab.id);
        return;
    }

    if (msg.type !== "sigaaplus-open-turn") return;

    openQueue.push({ tabId: sender.tab.id, sendResponse });
    grantNextOpen();
    return true; // Resposta assíncrona
});

// Reserva: libera a vez quando a página do SIGAA terminou de carregar na guia
browserAPI.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (!openHolder || openHolder.tabId !== tabId) return;
    if (changeInfo.status !== "complete") return;
    if (!tab.url || !tab.url.startsWith("https://sigaa.ufrn.br/")) return;
    releaseOpen(tabId);
});

browserAPI.tabs.onRemoved.addListener((tabId) => {
    const i = openQueue.findIndex((entry) => entry.tabId === tabId);
    if (i !== -1) openQueue.splice(i, 1);
    releaseOpen(tabId);
});
