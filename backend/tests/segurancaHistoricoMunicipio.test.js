'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { carregarRotas, poolSimulado, requisitar } = require('./apoio/rotasSimuladas');

const { handlers, criarRotasRepasses } = carregarRotas();
const ROTA = '/municipios/:id/repasses';

test('GET /municipios/:id/repasses rejeita identificadores maliciosos sem consultar o banco', async () => {
    const pool = poolSimulado();
    criarRotasRepasses(pool);
    const invalidos = ['0', '-1', '1.5', 'abc', '1 OR 1=1', "1'; DROP TABLE municipio; --",
        '../../etc/passwd', '9007199254740993', 'Infinity', 'NaN'];
    for (const id of invalidos) {
        const { resposta } = await requisitar(handlers, ROTA, { params: { id } });
        assert.equal(resposta.statusCode, 400, `id ${id} deveria ser rejeitado`);
        assert.deepEqual(resposta.dados, { erro: 'Identificador do municipio invalido.' });
    }
    assert.equal(pool.chamadas.length, 0);
});

test('GET /municipios/:id/repasses envia o id ao banco apenas como parametro numerico', async () => {
    const pool = poolSimulado(() => ({ rowCount: 1, rows: [
        { municipio: 'CURITIBA', uf: 'PR', ano: 2025, ultima_atualizacao: '2026-04-01' },
    ] }));
    criarRotasRepasses(pool);
    const { resposta } = await requisitar(handlers, ROTA, { params: { id: '42' } });
    assert.equal(resposta.statusCode, 200);
    assert.deepEqual(pool.chamadas[0].valores, [42]);
    assert.ok(pool.chamadas[0].sql.includes('e.municipio_id = $1'));
    assert.deepEqual(resposta.dados.municipio, { id: 42, nome: 'CURITIBA', uf: 'PR' });
});

test('GET /municipios/:id/repasses nao reflete a entrada do usuario na mensagem de erro', async () => {
    criarRotasRepasses(poolSimulado());
    const ataque = '<script>alert(1)</script>';
    const invalido = await requisitar(handlers, ROTA, { params: { id: ataque } });
    assert.ok(!JSON.stringify(invalido.resposta.dados).includes('script'));
    const inexistente = await requisitar(handlers, ROTA, { params: { id: '999999' } });
    assert.equal(inexistente.resposta.statusCode, 404);
    assert.deepEqual(inexistente.resposta.dados, { erro: 'Municipio nao encontrado.' });
});
