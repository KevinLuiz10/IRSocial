import { apiFetch } from "./api";

// Consome as rotas de backend/routes-repasses.js. O normalizador aceita tanto
// camelCase quanto as colunas snake_case do banco e converte os NUMERIC, que o
// driver pg devolve como string, para número.

function opcional(valor) {
  return valor === undefined || valor === null ? null : num(valor);
}

function num(valor) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function normalizarRepasse(linha) {
  return {
    municipioId: linha.municipioId ?? linha.municipio_id,
    municipio: linha.municipio ?? linha.nome,
    uf: linha.uf ?? null,
    ano: linha.ano !== undefined ? num(linha.ano) : undefined,
    valorFdca: opcional(linha.valorFdca ?? linha.valor_fdca),
    valorFdi: opcional(linha.valorFdi ?? linha.valor_fdi),
    valorTotal: num(linha.valorTotal ?? linha.valor_total),
    doacoesFdca: opcional(linha.doacoesFdca ?? linha.doacoes_fdca),
    doacoesFdi: opcional(linha.doacoesFdi ?? linha.doacoes_fdi),
    percentualFdca: opcional(linha.percentualFdca ?? linha.percentual_fdca),
    percentualFdi: opcional(linha.percentualFdi ?? linha.percentual_fdi),
    doacoesTotal: opcional(linha.doacoesTotal ?? linha.doacoes_total),
    valorDarf: opcional(linha.valorDarf ?? linha.valor_darf),
    potencial: opcional(linha.potencial),
    destinacaoPf: opcional(linha.destinacaoPf ?? linha.destinacao_pf),
    estadualValor: opcional(linha.estadualValor ?? linha.estadual_valor),
    estadualDoacoes: opcional(linha.estadualDoacoes ?? linha.estadual_doacoes),
    conciliacao: linha.conciliacao ?? null,
  };
}

function ultimaAtualizacao(resposta) {
  return resposta.ultimaAtualizacao ?? resposta.ultima_atualizacao ?? null;
}

export async function listarAnos(uf = "PR") {
  const r = await apiFetch("/repasses/anos", { params: { uf } });
  return {
    anos: r.anos.map(Number).sort((a, b) => b - a),
    ultimaAtualizacao: ultimaAtualizacao(r),
  };
}

export async function obterResumo(ano, uf = "PR") {
  const r = await apiFetch("/repasses/resumo", { params: { ano, uf } });
  return {
    ...normalizarRepasse(r),
    municipios: num(r.municipios),
    ultimaAtualizacao: ultimaAtualizacao(r),
  };
}

export async function listarRepasses({ ano, uf = "PR", busca, pagina = 1, limite = 20, ordem }) {
  const params = { ano, uf, busca: busca?.trim(), pagina, limite, ordem };
  const r = await apiFetch("/repasses", { params });
  return {
    itens: (r.itens ?? r.dados ?? []).map(normalizarRepasse),
    total: num(r.total),
    uf, ano: Number(ano),
    pagina: num(r.pagina) || pagina,
    limite: num(r.limite) || limite,
    ultimaAtualizacao: ultimaAtualizacao(r),
  };
}

// Mantém a mesma normalização financeira. O mapa estadual recebe os municípios
// em uma única resposta; a Região Sul NÃO usa municípios para desenhar o mapa.
export async function listarRepassesDoAno(ano, uf = "PR") {
  const r = await apiFetch("/repasses/mapa", { params: { ano, uf } });
  return { itens: r.dados.map(normalizarRepasse), uf, ano: Number(ano),
    ultimaAtualizacao: ultimaAtualizacao(r) };
}

export async function listarEstados(ano) {
  const r = await apiFetch("/repasses/estados", { params: { ano } });
  return { ano: Number(r.ano), completo: r.completo, faltando: r.faltando,
    estados: r.estados.map((e) => e.disponivel
      ? { ...normalizarRepasse(e), uf: e.uf, nome: e.nome, disponivel: true,
          municipios: num(e.municipios), ultimaAtualizacao: ultimaAtualizacao(e), fonteUrl: e.fonte_url }
      : { uf: e.uf, nome: e.nome, disponivel: false }) };
}

// Paraná mantém o JSON original (sem dependência externa). Para SC, RS e SUL,
// primeiro usa o mapa pré-gerado no build e recorre ao servidor se necessário.
export async function carregarMalha(uf) {
  if (uf === "PR") {
    const r = await import("../data/mapaParana.json");
    return { ...r.default, uf: "PR", tipo: "municipal" };
  }
  try {
    const r = await fetch(`/mapas/${uf}.json`, { headers: { Accept: "application/json" } });
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) {
      const dados = await r.json();
      if (dados.uf === uf && (uf === "SUL" ? dados.estados?.length === 3 : dados.municipios?.length > 0))
        return dados;
    }
  } catch { /* API alternativa abaixo */ }
  return apiFetch(`/mapas/${uf}`);
}

export async function obterHistoricoMunicipio(municipioId) {
  const r = await apiFetch(`/municipios/${encodeURIComponent(municipioId)}/repasses`);
  return {
    municipio: r.municipio,
    historico: r.historico.map(normalizarRepasse).sort((a, b) => a.ano - b.ano),
    ultimaAtualizacao: ultimaAtualizacao(r),
  };
}

export async function listarMunicipios(uf = "PR") {
  const r = await apiFetch("/municipios", { params: { uf } });
  return r.map((m) => ({ id: m.id, nome: m.nome, uf: m.uf }));
}
