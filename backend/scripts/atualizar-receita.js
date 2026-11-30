#!/usr/bin/env node
'use strict';
// Recuperacao manual sem apagar dados. Faz uma nova tentativa para cada ano,
// registra a falha exata e devolve exit code != 0 se restar algum ano pendente.
const { spawn } = require('node:child_process');
const path = require('node:path');
const { UFS } = require('./ufs');

function opcoes(argv) {
    const parametro = (nome, padrao) => {
        const indice = argv.indexOf(nome);
        if (indice < 0) return padrao;
        const valor = argv[indice + 1];
        if (!valor || valor.startsWith('--')) throw new Error(`Informe o valor de ${nome}.`);
        return valor;
    };
    const uf = String(parametro('--uf', 'RS')).toUpperCase();
    const de = Number(parametro('--de', '2024'));
    const ate = Number(parametro('--ate', String(new Date().getUTCFullYear())));
    if (!Object.hasOwn(UFS, uf)) throw new Error('UF invalida: PR, SC ou RS.');
    if (![de, ate].every((n) => Number.isInteger(n) && n >= 2000 && n <= 2100) || de > ate || ate - de > 20) {
        throw new Error('Intervalo invalido. Use --de 2024 --ate 2026, no maximo 21 anos.');
    }
    return { uf, de, ate };
}

function executar(uf, ano) {
    return new Promise((resolve, reject) => {
        const filho = spawn(process.execPath, [path.join(__dirname, 'importar-receita-html.js'),
            '--uf', uf, '--ano', String(ano)], {
            cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'inherit',
        });
        filho.once('error', reject);
        filho.once('exit', (codigo, sinal) => resolve({ codigo, sinal }));
    });
}

async function atualizar(config = opcoes(process.argv.slice(2)), importar = executar) {
    const falhas = [];
    // Os mais novos primeiro: 2026 nunca deve esperar que 2024 termine.
    for (let ano = config.ate; ano >= config.de; ano--) {
        console.log(`\n=== Importando ${config.uf}/${ano} (fonte oficial) ===`);
        try {
            const resultado = await importar(config.uf, ano);
            if (resultado.codigo !== 0) {
                falhas.push({ ano, codigo: resultado.codigo, sinal: resultado.sinal });
                console.error(`[Pendente] ${config.uf}/${ano}: codigo ${resultado.codigo}, sinal ${resultado.sinal || 'nenhum'}.`);
            } else console.log(`[OK] ${config.uf}/${ano}`);
        } catch (erro) {
            falhas.push({ ano, erro: erro.message });
            console.error(`[Falha] ${config.uf}/${ano}: ${erro.message}`);
        }
    }
    console.log(`\nResultado ${config.uf} ${config.de}–${config.ate}: ${config.ate - config.de + 1 - falhas.length} ano(s) verificado(s), ${falhas.length} falha(s).`);
    if (falhas.length) process.exitCode = 1;
    return falhas;
}

if (require.main === module) {
    try { atualizar().catch((erro) => { console.error(erro.message); process.exitCode = 1; }); }
    catch (erro) { console.error(erro.message); process.exitCode = 1; }
}
module.exports = { atualizar, opcoes };
