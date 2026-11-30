'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { opcoes, atualizar } = require('../scripts/atualizar-receita');

test('comando de recuperação valida UF e anos sem apagar o banco', () => {
    assert.deepEqual(opcoes(['--uf','RS','--de','2024','--ate','2026']), { uf:'RS', de:2024, ate:2026 });
    assert.throws(() => opcoes(['--uf','XX']), /UF invalida/);
    assert.throws(() => opcoes(['--de','2026','--ate','2024']), /Intervalo invalido/);
});
test('recuperacao verifica os mais novos primeiro, independente do historico', async () => {
    const vistos = [];
    const falhas = await atualizar({ uf:'RS', de:2024, ate:2026 }, async (_uf, ano) => {
        vistos.push(ano);
        return { codigo:0, sinal:null };
    });
    assert.deepEqual(vistos, [2026,2025,2024]);
    assert.deepEqual(falhas, []);
});
