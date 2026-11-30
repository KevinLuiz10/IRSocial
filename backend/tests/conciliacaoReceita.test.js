'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extrairReceitaHTML, extrairLinhaConsolidadaUF, validarTotalContraConsolidado } = require('../scripts/receitaParser');
const { confirmarTotalNaReceita } = require('../scripts/importar-receita-html');

const linha = (nome, valor, doacoes) => [nome, '1.000,00', '10', '50,00', '2', valor,
    String(doacoes), '100,0%', '0,0%', valor, String(doacoes)];
const total = linha('TOTAL', '301,00', 3);
function htmlTabela(linhas, { uf = 'RS', ano = 2026, regional = true } = {}) {
    const titulo = `Declarações de Imposto de Renda da Pessoa Física ${ano}${regional ? ` - UF: ${uf}` : ''}`;
    return `<html><head><meta charset="utf-8"></head><body><h1>${titulo}</h1><table>${linhas.map((row) =>
        '<tr>' + row.map((cell) => `<td>${cell}</td>`).join('') + '</tr>').join('')}</table></body></html>`;
}
const corpoDivergente = htmlTabela([linha('CIDADE A', '100,00', 1),
    linha('CIDADE B', '200,00', 1), total]);
const consolidado = htmlTabela([total.map((v, i) => i === 0 ? 'RS' : v)], { regional: false });
const resposta = (html) => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from(html, 'utf8') });

test('mantem reprovacao rigorosa por padrao e informa a diferenca exata', () => {
    assert.throws(() => extrairReceitaHTML(corpoDivergente, { minimoMunicipios: 2 }),
        /valor -100 centavos; doacoes -1/);
});
test('modo conciliacao preserva o TOTAL oficial, sem alterar linhas individuais', () => {
    const r = extrairReceitaHTML(corpoDivergente, { minimoMunicipios: 2,
        quantidadeExata: 2, permitirDivergencia: true });
    assert.equal(r.total.valor_total, 301);
    assert.equal(r.municipios[0].valor_total, 100);
    assert.equal(r.municipios[1].valor_total, 200);
    assert.equal(r.conciliacao.divergente, true);
    assert.equal(r.conciliacao.diferencaValorCentavos, -100);
    assert.equal(r.conciliacao.diferencaDoacoes, -1);
});
test('mesmo em modo conciliacao exige o numero exato de municipios', () => {
    assert.throws(() => extrairReceitaHTML(corpoDivergente,
        { minimoMunicipios: 2, quantidadeExata: 497, permitirDivergencia: true }), /Tabela HTML incompleta/);
});
test('extrai UF do consolidado nacional e exige titulo com ano correto', () => {
    const uf = extrairLinhaConsolidadaUF(consolidado, 'RS', 2026);
    assert.equal(uf.valor_total, 301);
    assert.equal(uf.doacoes_total, 3);
    assert.throws(() => extrairLinhaConsolidadaUF(consolidado, 'RS', 2025), /nao confirma o ano/);
    assert.throws(() => extrairLinhaConsolidadaUF(consolidado, 'SC', 2026), /ausente/);
});
test('nao aprova TOTAL se ele nao coincide com a segunda fonte oficial', () => {
    const publicado = extrairReceitaHTML(corpoDivergente,
        { minimoMunicipios: 2, permitirDivergencia: true }).total;
    const alterado = { ...extrairLinhaConsolidadaUF(consolidado, 'RS', 2026), valor_total: 302 };
    assert.throws(() => validarTotalContraConsolidado(publicado, alterado), /valor_total/);
});
test('confere em uma segunda fonte oficial antes de aprovar divergencia', async () => {
    const resultado = await confirmarTotalNaReceita('RS', 2026, extrairLinhaConsolidadaUF(consolidado, 'RS', 2026), {
        requisitar: async (url) => {
            assert.match(url, /receita\.fazenda\.gov\.br\/publico\/EstatisticaIRPF\/doacoesDIRPF_UF_2026\.HTML/);
            return resposta(consolidado);
        },
    });
    assert.match(resultado.fonte, /UF_2026/);
});
test('falha fechada se o consolidado divergir e nenhuma fonte oficial validar', async () => {
    const publicado = extrairLinhaConsolidadaUF(consolidado, 'RS', 2026);
    await assert.rejects(confirmarTotalNaReceita('RS', 2026, { ...publicado, valor_total: 999 },
        { requisitar: async () => resposta(consolidado) }), /Nenhum dado foi gravado/);
});
test('falha fechada se o consolidado nao estiver acessivel', async () => {
    await assert.rejects(confirmarTotalNaReceita('RS', 2026, extrairLinhaConsolidadaUF(consolidado, 'RS', 2026),
        { requisitar: async () => { throw new Error('sem internet'); } }), /Nenhum dado foi gravado/);
});
