'use strict';
// Reutiliza a projeção e os caminhos SVG do gerador original do Paraná.
// Na visão SUL só solicita malhas ESTADUAIS (3 polígonos), nunca municípios.
const { UFS, validarUF } = require('./ufs');
const cache = new Map();
const LARGURA = 1000;
const base = 'https://servicodados.ibge.gov.br/api';

async function buscarJson(url) {
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 30000);
    try {
        const r = await fetch(url, { signal: controle.signal,
            headers: { 'Accept': 'application/vnd.geo+json, application/json',
                'User-Agent': 'IRSocial/1.0 (dados publicos IBGE)' } });
        if (!r.ok) throw new Error(`IBGE respondeu HTTP ${r.status}`);
        return r.json();
    } finally { clearTimeout(relogio); }
}
function aneis(g) {
    if (g?.type === 'Polygon') return g.coordinates;
    if (g?.type === 'MultiPolygon') return g.coordinates.flat();
    throw new Error(`Geometria IBGE invalida: ${g?.type}`);
}
function construirMalha(feicoes, campo, uf) {
    let minLon=Infinity, maxLon=-Infinity, minLat=Infinity, maxLat=-Infinity;
    for (const f of feicoes) for (const anel of aneis(f.geometry)) for (const [lon,lat] of anel) {
        minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    }
    if (![minLon,maxLon,minLat,maxLat].every(Number.isFinite) || minLon === maxLon || minLat === maxLat)
        throw new Error('Limites geograficos invalidos do IBGE');
    const fatorLon = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
    const escala = LARGURA / ((maxLon - minLon) * fatorLon);
    const altura = Math.ceil((maxLat - minLat) * escala);
    const projetar = ([lon,lat]) => [
        Math.round((lon-minLon)*fatorLon*escala*10)/10,
        Math.round((maxLat-lat)*escala*10)/10,
    ];
    function caminho(g) {
        return aneis(g).map((anel) => {
            const pontos=[];
            for (const ponto of anel.map(projetar)) {
                if (!pontos.length || pontos.at(-1)[0]!==ponto[0] || pontos.at(-1)[1]!==ponto[1]) pontos.push(ponto);
            }
            return pontos.length < 3 ? '' : `M${pontos.map((p)=>p.join(',')).join('L')}Z`;
        }).join('');
    }
    const itens = feicoes.map((f) => ({ ...f.item, d: caminho(f.geometry) }));
    if (itens.some((i) => !i.d)) throw new Error('Contorno vazio retornado pelo IBGE');
    return { uf, tipo: campo === 'estados' ? 'estadual' : 'municipal',
        fonte: 'IBGE - Malhas e Localidades (servicodados.ibge.gov.br)',
        largura: LARGURA, altura, [campo]: itens };
}

async function gerarMalha(uf) {
    validarUF(uf, { permitirSul: true });
    if (uf === 'SUL') {
        const feicoes = await Promise.all(Object.keys(UFS).map(async (estado) => {
            const cod = UFS[estado].codigoIbge;
            const dados = await buscarJson(`${base}/v3/malhas/estados/${cod}?formato=application/vnd.geo%2Bjson&qualidade=minima`);
            if (!Array.isArray(dados.features) || dados.features.length !== 1) throw new Error(`Malha estadual incompleta: ${estado}`);
            return { item: { codigo: estado, nome: UFS[estado].nome }, geometry: dados.features[0].geometry };
        }));
        return construirMalha(feicoes, 'estados', uf);
    }
    const codigoUf = UFS[uf].codigoIbge;
    const [malha, nomes] = await Promise.all([
        buscarJson(`${base}/v3/malhas/estados/${codigoUf}?formato=application/vnd.geo%2Bjson&intrarregiao=municipio&qualidade=minima`),
        buscarJson(`${base}/v1/localidades/estados/${codigoUf}/municipios`),
    ]);
    if (malha?.features?.length !== UFS[uf].municipios) {
        throw new Error(`IBGE: ${uf} retornou ${malha?.features?.length} municípios; esperado ${UFS[uf].municipios}`);
    }
    const nomesPorCodigo = new Map(nomes.map((m) => [String(m.id), m.nome]));
    const feicoes = malha.features.map((f) => {
        const codigo = String(f.properties?.codarea ?? '');
        const nome = nomesPorCodigo.get(codigo);
        if (!nome) throw new Error(`Municipio IBGE desconhecido: ${uf}/${codigo}`);
        return { item: { codigo, nome }, geometry: f.geometry };
    }).sort((a,b) => a.item.nome.localeCompare(b.item.nome,'pt-BR'));
    return construirMalha(feicoes, 'municipios', uf);
}

function obterMalha(uf) {
    validarUF(uf, { permitirSul: true });
    if (!cache.has(uf)) {
        const promessa = gerarMalha(uf).catch((erro) => { cache.delete(uf); throw erro; });
        cache.set(uf, promessa);
    }
    return cache.get(uf);
}
module.exports = { gerarMalha, obterMalha, aneis, construirMalha };
