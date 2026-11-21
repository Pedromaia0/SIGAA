/**
 * Página intermediária para links do SIGAA abertos em nova guia.
 *
 * O SIGAA guarda o estado da página na sessão do servidor (uma por usuário, não
 * por guia). Se várias guias carregam ao mesmo tempo, uma sobrescreve o estado
 * da outra e todas mostram a mesma página. Aqui cada guia espera sua vez na fila
 * do background antes de carregar o link real.
 */

const SIGAA_ORIGIN = "https://sigaa.ufrn.br";

function getTargetUrl() {
  try {
    const url = new URL(decodeURIComponent(location.hash.slice(1)));
    // Só abre páginas do SIGAA
    if (url.origin !== SIGAA_ORIGIN) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function main() {
  const status = document.getElementById("status");
  const target = getTargetUrl();

  if (!target) {
    status.textContent = "Link inválido.";
    return;
  }

  status.textContent = "Aguardando outras guias do SIGAA carregarem…";

  try {
    await browserAPI.runtime.sendMessage({ type: "sigaaplus-open-turn" });
  } catch {
    // Background indisponível: abre mesmo assim em vez de travar a guia
  }

  status.textContent = "Abrindo página do SIGAA…";
  location.replace(target);
}

main();
