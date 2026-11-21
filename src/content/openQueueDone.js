/**
 * Avisa o background que o HTML desta página do SIGAA chegou por completo
 * (run_at: document_end). Nesse ponto o servidor já terminou de montar a página,
 * então a próxima guia da fila (ver src/open/open.js) já pode carregar, sem
 * esperar imagens e estilos.
 */
try {
  browserAPI.runtime
    .sendMessage({ type: "sigaaplus-open-done" })
    .catch(() => {});
} catch {
  // Background indisponível: o background libera a fila pelo carregamento completo ou pelo tempo limite
}
