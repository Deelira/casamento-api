// Cliente da Casamento API — o site do casal consome a API por aqui.
// Uso: const api = CasamentoAPI('https://casamento-api.onrender.com');
//      const casal = await api.casal('ana-e-pedro');
(function (global) {
  function CasamentoAPI(base, token) {
    base = String(base || '').replace(/\/$/, '');
    async function chamar(metodo, rota, corpo) {
      const r = await fetch(base + rota, { method: metodo,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined });
      const dados = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(dados.erro || ('HTTP ' + r.status));
      return dados;
    }
    return {
      saude: () => chamar('GET', '/saude'),
      casais: () => chamar('GET', '/casais'),
      cadastrarCasal: (dados) => chamar('POST', '/casais', dados),
      casal: (slug) => chamar('GET', '/casais/' + slug),
      painel: (slug) => chamar('GET', '/casais/' + slug + '/painel'),
      atualizarCasal: (slug, dados) => chamar('PATCH', '/casais/' + slug, dados),
      presentes: (slug) => chamar('GET', '/casais/' + slug + '/presentes'),
      novoPresente: (slug, dados) => chamar('POST', '/casais/' + slug + '/presentes', dados),
      buscarConvite: (slug, nome) => chamar('GET', '/casais/' + slug + '/convidados/buscar?nome=' + encodeURIComponent(nome)),
      confirmarPresenca: (slug, dados) => chamar('POST', '/casais/' + slug + '/presencas', dados),
      presentear: (slug, dados) => chamar('POST', '/casais/' + slug + '/pedidos', dados),
      pagamentoSite: (slug, dados) => chamar('POST', '/casais/' + slug + '/pagamento-site', dados)
    };
  }
  global.CasamentoAPI = CasamentoAPI;
  if (typeof module !== 'undefined') module.exports = CasamentoAPI;
})(typeof window !== 'undefined' ? window : globalThis);
