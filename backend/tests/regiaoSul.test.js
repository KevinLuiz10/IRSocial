'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { carregarRotas, poolSimulado, requisitar } = require('./apoio/rotasSimuladas');
const { UFS, validarUF, ufsConfiguradas } = require('../scripts/ufs');
const { tarefasParaVerificar } = require('../scripts/sincronizar-receita');
const { construirMalha } = require('../scripts/mapasIbge');
const { validarRelatorioPublicado } = require('../scripts/receitaParser');
const { handlers, criarRotasRepasses } = carregarRotas();

test('região Sul conserva todas as UFs e respectivas quantidades oficiais', () => {
    assert.deepEqual(Object.keys(UFS), ['PR', 'SC', 'RS']);
    assert.deepEqual(Object.values(UFS).map((e) => e.municipios), [399, 295, 497]);
    assert.equal(validarUF('SUL', { permitirSul: true }), 'SUL');
    assert.throws(() => validarUF('SUL'));
    assert.throws(() => ufsConfiguradas('RS,RS'));
    assert.deepEqual(ufsConfiguradas('PR,SC,RS'), ['PR', 'SC', 'RS']);
});

test('validacao exige o ano E a UF no título da Receita', () => {
    const html = '<h1>Declarações de Imposto de Renda da Pessoa Física 2026 - UF: RS</h1>';
    assert.doesNotThrow(() => validarRelatorioPublicado(html, 'RS', 2026));
    assert.throws(() => validarRelatorioPublicado(html, 'PR', 2026), /UF/);
    assert.throws(() => validarRelatorioPublicado(html, 'RS', 2025), /ano/);
});

test('sincronizador não considera RS 2026 importado por existir PR 2026', () => {
    const tarefas = tarefasParaVerificar({ inicio: 2025, atual: 2026, revisar: 1,
        ufs: ['PR','SC','RS'], importados: new Set(['PR:2025','PR:2026','SC:2025','SC:2026','RS:2025']) });
    assert.deepEqual(tarefas, [ { uf:'PR', ano:2026 }, { uf:'SC', ano:2026 }, { uf:'RS', ano:2026 } ]);
});

test('resumo da Região Sul devolve 3 totais OFICIAIS e explicita dados ausentes', async () => {
    const pool = poolSimulado(() => ({ rows: [
        { uf:'PR', ano:2026, valor_total:'123.45', percentual_fdca:'57.1', municipios:399 },
        { uf:'SC', ano:2026, valor_total:'567.89', percentual_fdca:'48.2', municipios:295 },
    ] }));
    criarRotasRepasses(pool);
    const { resposta } = await requisitar(handlers, '/repasses/estados', { query: { ano: '2026' } });
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.dados.estados.map((e) => e.uf), ['PR','SC','RS']);
    assert.equal(resposta.dados.estados[0].valor_total, '123.45');
    assert.equal(resposta.dados.estados[1].valor_total, '567.89');
    assert.equal(resposta.dados.estados[2].disponivel, false);
    assert.equal(resposta.dados.estados[2].valor_total, undefined);
    assert.equal(resposta.dados.completo, false);
    assert.deepEqual(resposta.dados.faltando, ['RS']);
    assert.deepEqual(pool.chamadas[0].valores, [2026,['PR','SC','RS']]);
    assert.ok(pool.chamadas[0].sql.includes('estatistica_receita_estado_ano'));
    assert.ok(!/SUM\s*\(.*valor_total/i.test(pool.chamadas[0].sql));
});

test('mapa dos municípios exige UF individual; SUL só pela rota de totais estaduais', async () => {
    const pool = poolSimulado(() => ({ rows: [] }));
    criarRotasRepasses(pool);
    const proibido = await requisitar(handlers, '/repasses/mapa', { query: { ano:'2026', uf:'SUL' } });
    assert.equal(proibido.resposta.statusCode, 400);
    assert.equal(pool.chamadas.length, 0);
    const aceito = await requisitar(handlers, '/repasses/mapa', { query: { ano:'2026', uf:'RS' } });
    assert.equal(aceito.resposta.statusCode, 200);
    assert.deepEqual(pool.chamadas[0].valores, [2026, 'RS']);
});

test('cada mapa regional recebe somente 3 geometrias de estados, com projeção única', () => {
    const quadrado = (x,y) => ({ type:'Polygon', coordinates:[[[x,y],[x+2,y],[x+2,y+2],[x,y+2],[x,y]]] });
    const f = ['PR','SC','RS'].map((uf,i) => ({ item:{ codigo:uf, nome:UFS[uf].nome }, geometry:quadrado(-54+i,-30+i) }));
    const mapa = construirMalha(f, 'estados', 'SUL');
    assert.equal(mapa.estados.length, 3);
    assert.equal(mapa.municipios, undefined);
    assert.ok(mapa.estados.every((e) => /^M.+Z$/.test(e.d)));
    assert.equal(mapa.tipo, 'estadual');
    assert.equal(mapa.largura, 1000);
});

test('rejeita UF e ano maliciosos nas rotas novas sem consultar banco', async () => {
    const pool = poolSimulado(); criarRotasRepasses(pool);
    for (const teste of [
        ['/repasses/estados', { ano:'2026 OR 1=1' }],
        ['/repasses/mapa', { ano:'2026', uf:'XX' }],
        ['/repasses/mapa', { ano:'2026', uf:['PR','RS'] }],
    ]) {
        const { resposta } = await requisitar(handlers, teste[0], { query:teste[1] });
        assert.equal(resposta.statusCode, 400);
    }
    assert.equal(pool.chamadas.length, 0);
});
