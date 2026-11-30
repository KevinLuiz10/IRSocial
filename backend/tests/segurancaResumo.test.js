'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { carregarRotas, poolSimulado, requisitar } = require('./apoio/rotasSimuladas');

const { handlers, criarRotasRepasses } = carregarRotas();

test('GET /repasses/resumo rejeita anos maliciosos ou fora do intervalo sem consultar o banco', async () => {
    const pool = poolSimulado();
    criarRotasRepasses(pool);
    const invalidos = [undefined, '', '2025;DROP TABLE importacao', "2025' OR '1'='1", '1999', '2101',
        '20250', '2025.0', ' 2025', '0x7E9', '-2025', ['2025', '2026'], { $gt: 2000 }];
    for (const ano of invalidos) {
        const { resposta, erros } = await requisitar(handlers, '/repasses/resumo', { query: { ano } });
        assert.deepEqual(erros, []);
        assert.equal(resposta.statusCode, 400, `ano ${JSON.stringify(ano)} deveria ser rejeitado`);
        assert.deepEqual(resposta.dados, { erro: 'Informe um ano valido.' });
    }
    assert.equal(pool.chamadas.length, 0);
});

test('GET /repasses/resumo envia o ano ao banco apenas como parametro numerico', async () => {
    const pool = poolSimulado(() => ({ rowCount: 1, rows: [{ ano: 2025, valor_total: '10.00' }] }));
    criarRotasRepasses(pool);
    const { resposta } = await requisitar(handlers, '/repasses/resumo', { query: { ano: '2025' } });
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(pool.chamadas[0].valores, [2025, 'PR']);
    assert.ok(pool.chamadas[0].sql.includes('e.ano = $1'));
    assert.ok(!pool.chamadas[0].sql.includes('2025'));
});

test('GET /repasses/resumo responde 404 generico para ano nao importado', async () => {
    criarRotasRepasses(poolSimulado());
    const { resposta } = await requisitar(handlers, '/repasses/resumo', { query: { ano: '2030' } });
    assert.equal(resposta.statusCode, 404);
    assert.deepEqual(resposta.dados, { erro: 'Dados deste ano nao importados.' });
});
