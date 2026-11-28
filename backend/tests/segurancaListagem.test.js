'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { carregarRotas, poolSimulado, requisitar } = require('./apoio/rotasSimuladas');

const { handlers, criarRotasRepasses } = carregarRotas();

function poolListagem(total = 5) {
    return poolSimulado((sql) => {
        if (sql.includes('count(*)::int AS total')) return { rows: [{ total }] };
        if (sql.includes('LIMIT $3 OFFSET $4')) return { rows: [] };
        return { rows: [{ ultima_atualizacao: '2026-04-01' }] };
    });
}

test('GET /repasses rejeita paginacao abusiva sem consultar o banco', async () => {
    const pool = poolListagem();
    criarRotasRepasses(pool);
    const casos = [
        { pagina: '0' }, { pagina: '-1' }, { pagina: '1.5' }, { pagina: 'abc' }, { pagina: '100001' },
        { pagina: '9007199254740993' }, { limite: '0' }, { limite: '101' }, { limite: '1000000' },
        { limite: '10; DROP TABLE municipio' },
    ];
    for (const extra of casos) {
        const { resposta } = await requisitar(handlers, '/repasses', { query: { ano: '2025', ...extra } });
        assert.equal(resposta.statusCode, 400, `${JSON.stringify(extra)} deveria ser rejeitado`);
        assert.deepEqual(resposta.dados, { erro: 'Paginacao invalida.' });
    }
    assert.equal(pool.chamadas.length, 0);
});

test('GET /repasses exige ano valido antes de qualquer consulta', async () => {
    const pool = poolListagem();
    criarRotasRepasses(pool);
    const { resposta } = await requisitar(handlers, '/repasses', { query: { ano: '2025 OR 1=1' } });
    assert.equal(resposta.statusCode, 400);
    assert.equal(pool.chamadas.length, 0);
});

test('GET /repasses remove curingas e caracteres de SQL da busca', async () => {
    const pool = poolListagem();
    criarRotasRepasses(pool);
    const { resposta } = await requisitar(handlers, '/repasses', {
        query: { ano: '2025', busca: "%' OR 1=1; DROP TABLE municipio; --_" },
    });
    assert.equal(resposta.statusCode, 200);
    const [contagem] = pool.chamadas;
    assert.equal(contagem.valores[1], 'OR 11 DROP TABLE MUNICIPIO');
    assert.ok(!/[%_';-]/.test(contagem.valores[1]));
    for (const { sql } of pool.chamadas) assert.ok(!sql.includes('DROP TABLE'));
});

test('GET /repasses limita o tamanho da busca a 100 caracteres', async () => {
    const pool = poolListagem();
    criarRotasRepasses(pool);
    await requisitar(handlers, '/repasses', { query: { ano: '2025', busca: 'A'.repeat(10000) } });
    assert.equal(pool.chamadas[0].valores[1].length, 100);
});

test('GET /repasses aceita apenas as ordenacoes previstas', async () => {
    for (const ordem of ['municipio', 'm.nome; DROP TABLE municipio', 'valor_total DESC', undefined]) {
        const pool = poolListagem();
        criarRotasRepasses(pool);
        await requisitar(handlers, '/repasses', { query: { ano: '2025', ordem } });
        const sqlDados = pool.chamadas.find((c) => c.sql.includes('LIMIT $3')).sql;
        const esperado = ordem === 'municipio' ? 'ORDER BY m.nome ASC' : 'ORDER BY e.valor_total DESC, m.nome ASC';
        assert.ok(sqlDados.includes(esperado), `ordem ${ordem}`);
        assert.ok(!sqlDados.includes('DROP'));
    }
});

test('GET /repasses nao quebra com parametros repetidos na query string', async () => {
    const pool = poolListagem(0);
    criarRotasRepasses(pool);
    const { resposta, erros } = await requisitar(handlers, '/repasses', {
        query: { ano: '2025', busca: ['CURITIBA', 'LONDRINA'], ordem: ['municipio', 'x'] },
    });
    assert.deepEqual(erros, []);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.dados.pagina, 1);
    assert.deepEqual(pool.chamadas[1].valores.slice(2), [20, 0]);
});
