#!/usr/bin/env node
'use strict';

// Sincroniza historico e novas publicacoes da Receita Federal para PR, SC e RS.
// Executa uma checagem imediata e repete a cada intervalo configurado, sem
// depender de reiniciar o Docker ou de alterar tabelas existentes.
const { spawn } = require('node:child_process');
const path = require('node:path');
const { setTimeout: aguardar } = require('node:timers/promises');
const { UFS, ufsConfiguradas } = require('./ufs');

function numeroInteiro(valor, nome, minimo, maximo) {
    if (!/^\d+$/.test(String(valor ?? '')) || Number(valor) < minimo || Number(valor) > maximo) {
        throw new Error(`${nome} deve ser um numero inteiro entre ${minimo} e ${maximo}.`);
    }
    return Number(valor);
}

function anoAtualBrasilia(data = new Date()) {
    return Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(data));
}

function anosParaVerificar({ inicio, atual, revisar, importados }) {
    const recentesDesde = atual - revisar + 1;
    const anos = [];
    // A prioridade e dos anos mais novos: a sincronizacao nao deve gastar
    // todo o ciclo em anos historicos enquanto 2025/2026 seguem faltando.
    for (let ano = atual; ano >= inicio; ano--) {
        if (!importados.has(ano) || ano >= recentesDesde) anos.push(ano);
    }
    return anos;
}

// A chave uf:ano impede tratar RS/2026 como importado só porque PR/2026 existe.
async function lerRelatoriosImportados(criarCliente = () => new (require('pg').Client)({ connectionString: process.env.DATABASE_URL })) {
    const client = criarCliente();
    await client.connect();
    try {
        const r = await client.query(`SELECT e.uf, e.ano, count(em.municipio_id)::int AS municipios
            FROM estatistica_receita_estado_ano e
            JOIN importacao i ON i.id=e.importacao_id
            LEFT JOIN municipio m ON m.uf=e.uf AND NOT m.eh_estadual
            LEFT JOIN estatistica_receita_municipio_ano em ON em.municipio_id=m.id AND em.ano=e.ano
            WHERE i.status='concluida' GROUP BY e.uf, e.ano`);
        return new Set(r.rows.filter((row) => Number(row.municipios) === UFS[row.uf]?.municipios)
            .map((row) => `${row.uf}:${row.ano}`));
    } finally { await client.end(); }
}

function tarefasParaVerificar({ inicio, atual, revisar, importados, ufs }) {
    // Primeiro todos os estados do ano mais recente; depois o historico.
    // Isso impede que um estado fique para o fim de dezenas de downloads lentos.
    const tarefas = [];
    const recentesDesde = atual - revisar + 1;
    for (let ano = atual; ano >= inicio; ano--) {
        for (const uf of ufs) {
            if (!importados.has(`${uf}:${ano}`) || ano >= recentesDesde) {
                tarefas.push({ uf, ano });
            }
        }
    }
    return tarefas;
}

function importarAnoPeloScript(uf, ano, { signal } = {}) {
    return new Promise((resolve, reject) => {
        const filho = spawn(process.execPath,
            ['scripts/importar-receita-html.js', '--uf', uf, '--ano', String(ano)],
            { cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'inherit' });
        const cancelar = () => filho.kill('SIGTERM');
        if (signal?.aborted) cancelar();
        signal?.addEventListener('abort', cancelar, { once: true });
        filho.once('error', (erro) => { signal?.removeEventListener('abort', cancelar); reject(erro); });
        filho.once('exit', (codigo, sinal) => {
            signal?.removeEventListener('abort', cancelar);
            if (codigo === 0) resolve('verificado');
            else if (codigo === 3) resolve('nao-publicado');
            else reject(new Error(`Importacao de ${uf}/${ano} terminou com ${sinal || `codigo ${codigo}`}`));
        });
    });
}

async function sincronizarUmaVez({
    inicio = numeroInteiro(process.env.RECEITA_ANO_INICIAL ?? 2021, 'RECEITA_ANO_INICIAL', 2000, 2100),
    revisar = numeroInteiro(process.env.RECEITA_REVISAR_ANOS ?? 2, 'RECEITA_REVISAR_ANOS', 1, 20),
    atual = anoAtualBrasilia(),
    ufs = ufsConfiguradas(),
    consultarAnos = lerRelatoriosImportados,
    importarAno = importarAnoPeloScript,
    signal,
} = {}) {
    const importados = await consultarAnos();
    const tarefas = tarefasParaVerificar({ inicio, atual, revisar, ufs, importados });
    console.log(`[Receita] Relatorios no banco: ${[...importados].sort().join(', ') || 'nenhum'}. ` +
        `Verificacoes previstas: ${tarefas.map(({uf,ano}) => `${uf}/${ano}`).join(', ') || 'nenhuma'}.`);
    const resultado = { verificados: [], naoPublicados: [], falhas: [] };
    for (const { uf, ano } of tarefas) {
        if (signal?.aborted) break;
        const chave = `${uf}:${ano}`;
        try {
            const status = await importarAno(uf, ano, { signal });
            if (status === 'nao-publicado') resultado.naoPublicados.push(chave);
            else resultado.verificados.push(chave);
        } catch (erro) {
            if (signal?.aborted) break;
            console.warn(`[Receita] Falha ao verificar ${uf}/${ano}: ${erro.message}. Continuando.`);
            resultado.falhas.push(chave);
        }
    }
    return resultado;
}

async function iniciarSincronizacao() {
    if (process.env.RECEITA_AUTO_IMPORTAR === 'false') {
        console.log('[Receita] Sincronizacao desativada: RECEITA_AUTO_IMPORTAR=false. Aguardando encerramento.');
        // Nao sair imediatamente: com restart:unless-stopped o conteiner entraria
        // em loop permanente de reinicializacao.
        await new Promise((resolver) => {
            process.once('SIGTERM', resolver);
            process.once('SIGINT', resolver);
        });
        return;
    }
    const inicio = numeroInteiro(process.env.RECEITA_ANO_INICIAL ?? 2021, 'RECEITA_ANO_INICIAL', 2000, 2100);
    const revisar = numeroInteiro(process.env.RECEITA_REVISAR_ANOS ?? 2, 'RECEITA_REVISAR_ANOS', 1, 20);
    const intervalo = numeroInteiro(process.env.RECEITA_INTERVALO_HORAS ?? 24, 'RECEITA_INTERVALO_HORAS', 1, 720);
    const controlador = new AbortController();
    process.once('SIGTERM', () => controlador.abort());
    process.once('SIGINT', () => controlador.abort());
    console.log(`[Receita] Sincronizador iniciado. Desde ${inicio}, revisao dos ${revisar} anos recentes, a cada ${intervalo}h.`);
    while (!controlador.signal.aborted) {
        try {
            await sincronizarUmaVez({ inicio, revisar, signal: controlador.signal });
        } catch (erro) {
            if (!controlador.signal.aborted) console.error(`[Receita] Falha geral no ciclo: ${erro.message}`);
        }
        if (controlador.signal.aborted) break;
        try {
            await aguardar(intervalo * 60 * 60 * 1000, undefined, { signal: controlador.signal });
        } catch (erro) {
            if (erro.name !== 'AbortError') throw erro;
        }
    }
    console.log('[Receita] Sincronizador encerrado.');
}

if (require.main === module) {
    iniciarSincronizacao().catch((erro) => {
        console.error('[Receita] Erro fatal:', erro.message);
        process.exitCode = 1;
    });
}

module.exports = {
    numeroInteiro, anoAtualBrasilia, anosParaVerificar, lerRelatoriosImportados, tarefasParaVerificar,
    importarAnoPeloScript, sincronizarUmaVez, iniciarSincronizacao,
};
