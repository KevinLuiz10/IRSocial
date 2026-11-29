#!/usr/bin/env node
'use strict';
// Gera mapas ESTÁTICOS no build; a API é o fallback quando não foram gerados.
const fs = require('node:fs/promises');
const path = require('node:path');
const { gerarMalha } = require('./mapasIbge');
const pasta = process.argv.includes('--saida')
    ? path.resolve(process.argv[process.argv.indexOf('--saida') + 1])
    : path.resolve(__dirname, '../../frontend/public/mapas');
(async () => {
    await fs.mkdir(pasta, { recursive: true });
    let falhas = 0;
    for (const uf of ['SC','RS','SUL']) {
        try {
            const mapa = await gerarMalha(uf);
            await fs.writeFile(path.join(pasta, `${uf}.json`), JSON.stringify(mapa));
            console.log(`[IBGE] Malha ${uf} pronta: ${(mapa.estados || mapa.municipios).length} contornos`);
        } catch (erro) { falhas++; console.warn(`[IBGE] ${uf}: ${erro.message}`); }
    }
    if (falhas) process.exitCode = 2; // runtime recupera /api/mapas/:uf
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
