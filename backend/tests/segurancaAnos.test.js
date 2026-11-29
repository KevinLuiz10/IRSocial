'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { carregarRotas, poolSimulado, requisitar } = require('./apoio/rotasSimuladas');

const { handlers, criarRotasRepasses } = carregarRotas();

test('GET /repasses/anos ignora parametros enviados pelo cliente', async () => {
    const pool = poolSimulado(() => ({ rows: [{ anos: [2025, 2024], ultima_atualizacao: '2026-04-01' }] }));
    criarRotasRepasses(pool);
    const { resposta, erros } = await requisitar(handlers, '/repasses/anos', {
        query: { ano: "2025' OR '1'='1", ordem: 'DROP TABLE municipio' },
    });
    assert.deepEqual(erros, []);
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(resposta.dados, { anos: [2025, 2024], ultima_atualizacao: '2026-04-01' });
    assert.equal(pool.chamadas.length, 1);
    assert.deepEqual(pool.chamadas[0].valores, ['PR']);
    assert.ok(!pool.chamadas[0].sql.includes('DROP'));
});

test('GET /repasses/anos responde lista vazia quando nao ha importacao', async () => {
    criarRotasRepasses(poolSimulado(() => ({ rows: [{ anos: null, ultima_atualizacao: null }] })));
    const { resposta } = await requisitar(handlers, '/repasses/anos');
    assert.deepEqual(resposta.dados, { anos: [], ultima_atualizacao: null });
});

test('GET /repasses/anos repassa falha do banco ao tratador de erro sem expor detalhes', async () => {
    criarRotasRepasses({ query: async () => { throw new Error('senha=segredo host=db'); } });
    const { resposta, erros } = await requisitar(handlers, '/repasses/anos');
    assert.equal(erros.length, 1);
    assert.equal(resposta.dados, null);
});
