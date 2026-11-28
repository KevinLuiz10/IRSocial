'use strict';
const Module = require('node:module');

// Carrega as rotas com Express simulado e um pool falso: nenhum teste de
// seguranca abre conexao com o PostgreSQL nem sobe servidor HTTP.
function carregarRotas() {
    const handlers = new Map();
    const carregarOriginal = Module._load;
    Module._load = function (request, parent, isMain) {
        if (request === 'express') {
            return { Router: () => ({ get: (caminho, handler) => handlers.set(caminho, handler) }) };
        }
        return carregarOriginal.call(this, request, parent, isMain);
    };
    try {
        delete require.cache[require.resolve('../../routes-repasses')];
        const { criarRotasRepasses } = require('../../routes-repasses');
        return { handlers, criarRotasRepasses };
    } finally {
        Module._load = carregarOriginal;
    }
}

// Pool que registra cada consulta; `responder` decide o retorno de cada SQL.
function poolSimulado(responder = () => ({ rowCount: 0, rows: [] })) {
    const chamadas = [];
    return {
        chamadas,
        query: async (sql, valores = []) => {
            chamadas.push({ sql, valores });
            return responder(sql, valores);
        },
    };
}

function respostaFake() {
    return {
        statusCode: 200, dados: null,
        status(codigo) { this.statusCode = codigo; return this; },
        json(dados) { this.dados = dados; return this; },
    };
}

async function requisitar(handlers, caminho, { query = {}, params = {} } = {}) {
    const resposta = respostaFake();
    const erros = [];
    await handlers.get(caminho)({ query, params }, resposta, (err) => erros.push(err));
    return { resposta, erros };
}

module.exports = { carregarRotas, poolSimulado, requisitar };
