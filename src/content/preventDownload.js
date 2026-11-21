// Overloading da função jsfcljs para links baixáveis

// Tipos que o navegador consegue mostrar em vez de baixar
const VIEWABLE_TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  txt: "text/plain",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
};

function getFileName(contentDisposition) {
  if (!contentDisposition) return null;

  const utf8 = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1].trim());
    } catch {
      // Cai no filename simples abaixo
    }
  }

  const plain = contentDisposition.match(/filename\s*=\s*"?([^";]+)"?/i);
  return plain ? plain[1].trim() : null;
}

// O SIGAA costuma mandar application/octet-stream, que faria o navegador baixar
function getViewableType(response) {
  const fileName = getFileName(response.headers.get("Content-Disposition"));
  const extension = fileName?.split(".").pop().toLowerCase();
  return VIEWABLE_TYPES[extension] || null;
}

// Envia todos os campos do formAva, como o jsfcljs original faz
function buildFormData(form, params) {
  const data = new URLSearchParams(new FormData(form));

  for (const key in params) {
    data.set(key, params[key]);
  }

  return data;
}

// Comportamento original do SIGAA (download na mesma guia)
function submitNatively(form, params) {
  const nativeForm = document.createElement("form");
  nativeForm.method = "POST";
  nativeForm.action = form.action;

  for (const [key, value] of buildFormData(form, params)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = key;
    input.value = value;
    nativeForm.appendChild(input);
  }

  document.body.appendChild(nativeForm);
  nativeForm.submit();
  document.body.removeChild(nativeForm);
}

function patchDownloadLinks() {
  const links = document.querySelectorAll("a[onclick*='jsfcljs']");

  const regex = /formAva/;

  const filteredLinks = Array.from(links).filter((link) =>
    regex.test(link.getAttribute("onclick")),
  );

  for (const link of filteredLinks) {
    const onclick = link.getAttribute("onclick");
    if (!onclick) continue;

    const params = {};

    const pairRegex = /'([^']+)':'([^']+)'/g;
    let match;

    while ((match = pairRegex.exec(onclick)) !== null) {
      params[match[1]] = match[2];
    }

    link.removeAttribute("onclick");

    link.addEventListener(
      "click",
      async (event) => {
        // Bloqueia completamente o JSF
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        const form = document.getElementById("formAva");
        if (!form) {
          console.error("formAva não encontrado");
          return;
        }

        // Abre a guia ainda durante o clique, senão o bloqueador de pop-ups
        // pode barrar quando o arquivo demora a chegar
        const fileTab = window.open("about:blank", "_blank");
        try {
          fileTab.document.title = "Carregando arquivo…";
          fileTab.document.body.textContent = "Carregando arquivo…";
        } catch {
          // Guia bloqueada ou inacessível
        }

        let response;
        try {
          response = await fetch(form.action, {
            method: "POST",
            body: buildFormData(form, params),
            credentials: "include",
          });
        } catch (error) {
          console.error("SIGAA+: falha ao baixar o arquivo", error);
          fileTab?.close();
          submitNatively(form, params);
          return;
        }

        const contentType = response.headers.get("Content-Type") || "";
        const isFile =
          response.ok &&
          (response.headers.has("Content-Disposition") ||
            !contentType.includes("text/html"));

        if (!isFile) {
          // O SIGAA devolveu uma página em vez do arquivo: deixa o SIGAA tratar
          console.warn(
            "SIGAA+: resposta não é um arquivo, usando o comportamento original",
            { status: response.status, contentType, url: response.url },
          );
          fileTab?.close();
          submitNatively(form, params);
          return;
        }

        let blob = await response.blob();
        const viewableType = getViewableType(response);
        if (viewableType) {
          blob = new Blob([blob], { type: viewableType });
        }

        const url = URL.createObjectURL(blob);

        if (fileTab && !fileTab.closed) {
          fileTab.location.href = url;
        } else {
          window.open(url, "_blank");
        }
      },
      true,
    );
  }
}

// Listener para modificações das preferências
browserAPI.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;

  if (changes.preventDownloads) {
    window.location.reload(); // Exige reload para funcionar
  }
});

// Checa as preferências
browserAPI.storage.local.get(["preventDownloads"], (result) => {
  if (result.preventDownloads) {
    patchDownloadLinks();
  }
});
