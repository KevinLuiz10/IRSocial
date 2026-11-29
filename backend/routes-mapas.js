'use strict';
const express = require('express');
const { obterMalha } = require('./scripts/mapasIbge');
const { validarUF } = require('./scripts/ufs');
function criarRotasMapas() {
    const router = express.Router();
    router.get('/mapas/:uf', async (req, res, next) => {
        let uf;
        try { uf = validarUF(req.params.uf, { permitirSul: true }); }
        catch { return res.status(400).json({ erro: 'Mapa invalido. Use PR, SC, RS ou SUL.' }); }
        try {
            const malha = await obterMalha(uf);
            res.set('Cache-Control', 'public, max-age=86400');
            res.json(malha);
        } catch (erro) {
            console.error(`[IBGE] Falha ao obter mapa ${uf}: ${erro.message}`);
            res.status(503).json({ erro: `Malha de ${uf} indisponivel no IBGE. Tente novamente.` });
        }
    });
    return router;
}
module.exports = { criarRotasMapas };
