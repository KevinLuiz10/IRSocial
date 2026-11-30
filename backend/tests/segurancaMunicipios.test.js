'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { carregarRotas, poolSimulado, requisitar } = require('./apoio/rotasSimuladas');

const { handlers, criarRotasRepasses } = carregarRotas();

test('GET /municipios ignora parametros do cliente e expoe apenas id e nome', async () => {
    const pool = poolSimulado(() => ({ rows: [{ id: 1, nome: 'CURITIBA', uf: 'PR' }] }));
    criarRotasRepasses(pool);
    const { resposta } = await requisitar(handlers, '/municipios', {
        query: { nome: "' OR 1=1 --", limite: '999999' },
    });
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.dados, [{ id: 1, nome: 'CURITIBA', uf: 'PR' }]);
    assert.equal(pool.chamadas.length, 1);
    assert.deepEqual(pool.chamadas[0].valores, ['PR']);
    assert.ok(/SELECT DISTINCT m\.id, m\.nome, m\.uf\s/.test(pool.chamadas[0].sql));
});

test('GET /municipios encaminha falha do banco ao tratador de erro', async () => {
    criarRotasRepasses({ query: async () => { throw new Error('connection refused 10.0.0.5:5432'); } });
    const { resposta, erros } = await requisitar(handlers, '/municipios');
    assert.equal(erros.length, 1);
    assert.equal(resposta.dados, null);
});
