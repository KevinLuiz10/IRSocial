#!/usr/bin/env node
'use strict';

// Aplica migracoes ANTES de iniciar o Express, sem depender da rede externa.
// A consulta a Receita pertence ao processo independente receita-sync.
// Nao apaga o banco nem bloqueia o site por indisponibilidade da Receita.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { ufsConfiguradas } = require('./ufs');

const PASTA_MIGRACOES = path.resolve(__dirname, '../../db/migrations');

function validarAno(valor) {
    if (!/^\d{4}$/.test(String(valor)) || Number(valor) < 2000 || Number(valor) > 2100) {
        throw new Error('RECEITA_ANO invalido. Informe um ano com quatro digitos, ex.: 2025.');
    }
    return Number(valor);
}

async function aplicarMigracoes(client, pasta = PASTA_MIGRACOES) {
    const arquivos = fs.readdirSync(pasta).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
    if (!arquivos.length) throw new Error(`Nenhuma migracao encontrada em ${pasta}`);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
        nome text PRIMARY KEY,
        hash_sha256 char(64) NOT NULL,
        aplicada_em timestamptz NOT NULL DEFAULT now()
    )`);
    for (const nome of arquivos) {
        const sql = fs.readFileSync(path.join(pasta, nome), 'utf8');
        const hash = crypto.createHash('sha256').update(sql).digest('hex');
        const registro = await client.query('SELECT hash_sha256 FROM schema_migrations WHERE nome = $1', [nome]);
        if (registro.rowCount) {
            // trim(): colunas char(n) podem voltar com espaços de preenchimento.
            if (registro.rows[0].hash_sha256.trim() !== hash) {
                throw new Error(`Migracao ${nome} foi alterada apos aplicada. Crie nova migracao em vez de editar a antiga.`);
            }
            console.log(`[Banco] Migracao ja aplicada: ${nome}`);
            continue;
        }
        await client.query('BEGIN');
        try {
            await client.query(sql);
            await client.query('INSERT INTO schema_migrations (nome, hash_sha256) VALUES ($1, $2)', [nome, hash]);
            await client.query('COMMIT');
            console.log(`[Banco] Migracao aplicada: ${nome}`);
        } catch (erro) {
            await client.query('ROLLBACK');
            throw new Error(`Erro na migracao ${nome}: ${erro.message}`);
        }
    }
}

function executarImportador(uf, ano) {
    return new Promise((resolve, reject) => {
        const filho = spawn(process.execPath, ['scripts/importar-receita-html.js', '--uf', uf, '--ano', String(ano)],
            { cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'inherit' });
        filho.on('error', reject);
        filho.on('exit', (codigo, sinal) => {
            if (codigo === 0) resolve();
            else reject(new Error(`Importador terminou com ${sinal ? `sinal ${sinal}` : `codigo ${codigo}`}`));
        });
    });
}

async function prepararAmbiente({
    criarCliente = () => new (require('pg').Client)({ connectionString: process.env.DATABASE_URL }),
    importar = executarImportador,
    pastaMigracoes = PASTA_MIGRACOES,
    ano = process.env.RECEITA_ANO || '2026',
    ufs = ufsConfiguradas(),
    // Importacoes no startup sao opcionais; por padrao o receita-sync cuida delas.
    importarAutomaticamente = process.env.RECEITA_IMPORTAR_NO_START === 'true',
} = {}) {
    const anoValidado = validarAno(ano);
    const client = criarCliente();
    await client.connect();
    try {
        console.log('[Banco] Verificando migracoes...');
        await aplicarMigracoes(client, pastaMigracoes);
        if (!importarAutomaticamente) {
            console.log('[Inicializacao] Migracoes verificadas. Dados da Receita serao buscados pelo servico receita-sync.');
            return;
        }
        // Cada UF é uma carga independente; uma fonte indisponível não bloqueia as outras.
        let disponiveis = 0;
        const falhas = [];
        for (const uf of ufs) {
            try {
                await importar(uf, anoValidado);
                disponiveis++;
                console.log(`[Receita] ${uf}/${anoValidado}: importação verificada.`);
            } catch (erro) {
                const existe = await client.query(
                    'SELECT 1 FROM estatistica_receita_estado_ano WHERE ano=$1 AND uf=$2 LIMIT 1',
                    [anoValidado, uf]);
                if (existe.rowCount) {
                    disponiveis++;
                    console.warn(`[Receita] ${uf}/${anoValidado}: fonte indisponível; mantendo dados antigos. ${erro.message}`);
                } else {
                    falhas.push(`${uf}: ${erro.message}`);
                    console.warn(`[Receita] ${uf}/${anoValidado}: sem dados. ${erro.message}`);
                }
            }
        }
        // Falhas externas nao sao fatais para a inicializacao do site.
        if (!disponiveis) console.warn(`[Receita] Nenhum relatorio disponivel no momento para ${anoValidado}; o site iniciara sem estes dados.`);
        if (falhas.length) console.warn(`[Receita] Relatórios pendentes (o sincronizador tentará novamente): ${falhas.join(' | ')}`);
    } finally {
        await client.end();
    }
}

if (require.main === module) {
    prepararAmbiente().catch((erro) => {
        console.error('[Inicializacao] Falha:', erro.message);
        process.exitCode = 1;
    });
}

module.exports = { aplicarMigracoes, prepararAmbiente, validarAno };
