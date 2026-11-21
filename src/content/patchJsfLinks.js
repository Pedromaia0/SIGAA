/**
 * Esse arquivo é responsável por fazer o overloading de todos os links que contém o jsfcljs.
 * Isso permite que seja tratado como um link "normal" podendo abri-lo em uma nova guia
 * Por incrível que pareça se você tentar abrir um link do SIGAA como nova guia não funcionará, esse arquivo resolve isso.
 */

// Faz o parsing da função do jsf original
function parseJsfOnclick(onclickStr) {
  if (!onclickStr) return null;

  const formMatch = onclickStr.match(/getElementById\('([^']+)'\)/);
  const paramsMatch = onclickStr.match(/,\s*({[\s\S]*?})\s*,/);

  if (!formMatch || !paramsMatch) return null;

  const formId = formMatch[1];
  let paramsStr = paramsMatch[1];

  // Converte para JSON válido
  paramsStr = paramsStr
    .replace(/([{,]\s*)([a-zA-Z0-9_:]+)\s*:/g, '$1"$2":') // quote keys
    .replace(/'/g, '"'); // single → double quotes

  let params;
  try {
    params = JSON.parse(paramsStr);
  } catch {
    return null;
  }

  return { formId, params };
}

// Cria o link único para cada página
function buildFullHref(actionUrl, originalForm, params) {
  const url = new URL(actionUrl, window.location.origin);

  const formData = new FormData(originalForm);

  // Copia TODOS os campos corretamente
  formData.forEach((value, key) => {
    url.searchParams.append(key, value);
  });

  // Sobrescreve com params do jsfcljs
  for (const key in params) {
    url.searchParams.set(key, params[key]);
  }

  return url.toString();
}

/**
 * Links abertos em nova guia passam pela página src/open/open.html da extensão.
 * Ela espera sua vez (fila no background) antes de carregar a página do SIGAA,
 * pois o SIGAA guarda o estado na sessão do servidor: várias guias carregando
 * ao mesmo tempo sobrescrevem umas às outras e todas acabam na mesma página.
 */
function buildOpenerHref(fullHref) {
  return (
    browserAPI.runtime.getURL("src/open/open.html") +
    "#" +
    encodeURIComponent(fullHref)
  );
}

// Adiciona o eventListener para overloading
function patchJsfLink(element) {
  const onclick = element.getAttribute("onclick");
  const parsed = parseJsfOnclick(onclick);

  if (!parsed) return;

  const { formId, params } = parsed;
  const originalForm = document.getElementById(formId);

  if (!originalForm) return;

  const actionUrl = originalForm.action;

  // Para que funcione também com 'Abrir em nova guia', clique do meio e Ctrl+clique
  const fullHref = buildFullHref(actionUrl, originalForm, params);
  const openerHref = buildOpenerHref(fullHref);
  element.setAttribute("href", openerHref);
  element.style.cursor = "pointer";

  element.removeAttribute("onclick");

  element.addEventListener(
    "click",
    function (event) {
      const isNewTabIntent =
        event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0;

      // Bloqueia completamente o JSF
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (isNewTabIntent) {
        // Em links <a> o navegador abre o href (openerHref) normalmente
        if (element.tagName !== "A") {
          event.preventDefault();
          window.open(openerHref, "_blank");
        }
        return;
      }

      event.preventDefault();

      const form = document.createElement("form");
      form.method = "POST";
      form.action = actionUrl;

      const inputs = originalForm.querySelectorAll("input, select, textarea");

      inputs.forEach((el) => {
        if (!el.name) return;

        const clone = el.cloneNode(true);
        if (el.value !== undefined) {
          clone.value = el.value;
        }

        form.appendChild(clone);
      });

      for (const key in params) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = key;
        input.value = params[key];
        form.appendChild(input);
      }

      document.body.appendChild(form);
      form.submit();
      document.body.removeChild(form);
    },
    true,
  );
}

// Aplica para todos os links da página menos para baixáveis
function patchAllJsfLinks() {
  const elements = document.querySelectorAll("[onclick*='jsfcljs']");

  const filtered = Array.from(elements).filter((el) => {
    const onclick = el.getAttribute("onclick") || "";
    return !onclick.includes("formAva");
  });

  filtered.forEach((el) => patchJsfLink(el));
}

patchAllJsfLinks();
