'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// Carrega o server.js com Express e pg simulados: listen nao abre porta e o
// pool nunca conecta ao PostgreSQL.
const rotas = { get: new Map(), use: [] };
const banco = { query: async () => ({ rows: [{ time: '2026-01-01T00:00:00Z' }] }) };
const limitador = { opcoes: null };
const cabecalhos = { opcoes: null };
const carregarOriginal = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'express') {
        const app = {
            get: (caminho, handler) => rotas.get.set(caminho, handler),
            use: (...args) => rotas.use.push(args),
            listen: () => {},
        };
        const express = () => app;
        express.static = () => function estatico() {};
        express.Router = () => ({ get: () => {} });
        return express;
    }
    if (request === 'pg') return { Pool: function Pool() { return { query: (...a) => banco.query(...a) }; } };
    if (request === 'helmet') {
        return (opcoes) => { cabecalhos.opcoes = opcoes; return function cabecalhosSeguranca(req, res, next) {}; };
    }
    if (request === 'express-rate-limit') {
        return { rateLimit: (opcoes) => { limitador.opcoes = opcoes; return function limitarRequisicoes(req, res, next) {}; } };
    }
    return carregarOriginal.call(this, request, parent, isMain);
};
const erroConsole = console.error;
const logConsole = console.log;
console.log = () => {};
try {
    require('../server');
} finally {
    Module._load = carregarOriginal;
    console.log = logConsole;
}

function respostaFake() {
    return {
        statusCode: 200, dados: null, arquivo: null,
        status(codigo) { this.statusCode = codigo; return this; },
        json(dados) { this.dados = dados; return this; },
        sendFile(arquivo) { this.arquivo = arquivo; return this; },
    };
}

// Middlewares montados em /api, na ordem de registro: rotas, 404 e erro.
const middlewaresApi = rotas.use.filter(([prefixo]) => prefixo === '/api').map(([, fn]) => fn);
const naoEncontrada = middlewaresApi.find((fn) => fn.length === 2);
const tratadorErro = middlewaresApi.find((fn) => fn.length === 4);

test('GET /api/status responde sem receber parametros do cliente', async () => {
    const resposta = respostaFake();
    await rotas.get.get('/api/status')({ query: { x: "'; DROP TABLE importacao; --" } }, resposta);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.dados.status, 'API e Banco conectados!');
});

test('GET /api/status responde 500 em JSON quando o banco falha', async () => {
    banco.query = async () => { throw new Error('falha simulada'); };
    const resposta = respostaFake();
    await rotas.get.get('/api/status')({ query: {} }, resposta);
    assert.equal(resposta.statusCode, 500);
    assert.equal(resposta.dados.error, 'Erro no banco');
});

test('rotas inexistentes da API respondem 404 em JSON e nao o HTML do React', () => {
    const resposta = respostaFake();
    naoEncontrada({ path: '/../../etc/passwd' }, resposta);
    assert.equal(resposta.statusCode, 404);
    assert.deepEqual(resposta.dados, { erro: 'Rota da API não encontrada.' });
    assert.equal(resposta.arquivo, null);
});

test('tratador de erros da API nao expoe mensagem nem stack do erro interno', () => {
    console.error = () => {};
    try {
        const resposta = respostaFake();
        tratadorErro(new Error('password authentication failed for user "admin"'), {}, resposta, () => {});
        assert.equal(resposta.statusCode, 500);
        const corpo = JSON.stringify(resposta.dados);
        assert.ok(!corpo.includes('password'));
        assert.ok(!corpo.includes('admin'));
        assert.ok(!corpo.includes('at '));
    } finally {
        console.error = erroConsole;
    }
});

test('fallback do React serve sempre o mesmo index.html, independente do caminho pedido', () => {
    const fallback = rotas.use.find((args) => args.length === 1 && args[0].length === 2)[0];
    const resposta = respostaFake();
    fallback({ path: '/../../.env' }, resposta);
    assert.ok(resposta.arquivo.endsWith(require('node:path').join('public', 'index.html')));
});

test('limite de requisicoes e aplicado em /api antes de qualquer rota e responde em JSON', () => {
    const indiceLimite = rotas.use.findIndex(([prefixo, fn]) => prefixo === '/api' && fn?.name === 'limitarRequisicoes');
    const indiceRotas = rotas.use.findIndex(([prefixo, fn]) => prefixo === '/api' && fn?.name !== 'limitarRequisicoes');
    assert.ok(indiceLimite >= 0, 'limitador deveria estar registrado em /api');
    assert.ok(indiceLimite < indiceRotas);
    assert.equal(limitador.opcoes.windowMs, 60 * 1000);
    assert.ok(limitador.opcoes.limit >= 100, 'limite muito baixo prejudicaria a navegacao normal');
    assert.equal(typeof limitador.opcoes.message.erro, 'string');
});

test('cabecalhos de seguranca sao o primeiro middleware e liberam apenas as fontes do Google', () => {
    const [primeiro] = rotas.use[0];
    assert.equal(primeiro.name, 'cabecalhosSeguranca');
    const { directives } = cabecalhos.opcoes.contentSecurityPolicy;
    assert.deepEqual(directives.styleSrc, ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']);
    assert.deepEqual(directives.fontSrc, ["'self'", 'https://fonts.gstatic.com', 'data:']);
    assert.equal(directives.upgradeInsecureRequests, null);
    assert.equal(directives.scriptSrc, undefined, 'scripts devem seguir o padrao restritivo do helmet');
});
