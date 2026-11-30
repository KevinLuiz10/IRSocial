'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { obterHTML, AnoAindaNaoPublicado, fontesReceita } = require('../scripts/importar-receita-html');

const respostaHTML = (txt) => ({ status: 200, ok: true,
    headers: { get: () => 'text/html; charset=windows-1252' },
    arrayBuffer: async () => Buffer.from(txt),
});

test('oferece somente duas fontes da Receita Federal, com URL de RS 2026', () => {
    assert.equal(fontesReceita.length, 2);
    assert.ok(fontesReceita.every((url) => /^https:\/\/(servicos|solucoes)\.receita\.fazenda\.gov\.br\//.test(url)));
});

test('tenta segunda origem oficial se servicos estiver indisponivel', async () => {
    const urls = [];
    const resposta = await obterHTML({ timeoutMs: 3000, requisitar: async (url) => {
        urls.push(url);
        if (urls.length === 1) throw new Error('falha temporaria DNS');
        return respostaHTML('<html>Fonte publica</html>');
    }});
    assert.equal(urls.length, 2);
    assert.equal(resposta.fonte, urls[1]);
    assert.match(resposta.buffer.toString(), /Fonte publica/);
});

test('HTTP 404 nas duas origens indica relatorio nao publicado', async () => {
    await assert.rejects(obterHTML({ requisitar: async () => ({status:404,ok:false,headers:{ get:()=>'' }}) }), AnoAindaNaoPublicado);
});

test('HTTP 500 nas duas origens nao e confundido com ano inexistente', async () => {
    await assert.rejects(obterHTML({ requisitar: async () => ({status:500,ok:false,headers:{ get:()=>'' }}) }), /Nao foi possivel baixar/);
});
