#!/usr/bin/env node
'use strict';
// Leitura apenas: mostra anos oficiais ja importados, contagem municipal e
// eventuais falhas registradas. Nao altera, limpa nem recria o banco.
const { Client } = require('pg');
const { UFS } = require('./ufs');

function argumentos(argv) {
    const indice = argv.indexOf('--uf');
    const uf = indice < 0 ? null : String(argv[indice + 1] || '').toUpperCase();
    if (uf && !Object.hasOwn(UFS, uf)) throw new Error('Informe --uf PR, SC ou RS.');
    return { ufs: uf ? [uf] : Object.keys(UFS) };
}

async function diagnosticar({ ufs = argumentos(process.argv.slice(2)).ufs,
    criarCliente = () => new Client({ connectionString: process.env.DATABASE_URL }) } = {}) {
    const cliente = criarCliente();
    await cliente.connect();
    try {
        // O status do ano e validado com a contagem, nao so com uma linha TOTAL.
        const historico = await cliente.query(`
            SELECT e.uf, e.ano, i.status, i.importado_em,
                   COUNT(em.municipio_id)::int AS municipios,
                   e.valor_total, e.fonte_url, e.conciliacao
              FROM estatistica_receita_estado_ano e
              JOIN importacao i ON i.id=e.importacao_id
              LEFT JOIN municipio m ON m.uf=e.uf AND NOT m.eh_estadual
              LEFT JOIN estatistica_receita_municipio_ano em
                    ON em.municipio_id=m.id AND em.ano=e.ano
             WHERE e.uf = ANY($1::char(2)[])
             GROUP BY e.uf, e.ano, e.valor_total, e.fonte_url, e.conciliacao,
                      i.status, i.importado_em
             ORDER BY e.uf, e.ano DESC`, [ufs]);
        const importacoes = await cliente.query(`
            SELECT arquivo_nome, status, erro, importado_em
              FROM importacao
             WHERE arquivo_nome LIKE 'Receita Federal - %'
             ORDER BY importado_em DESC
             LIMIT 200`);
        for (const uf of ufs) {
            console.log(`\n=== ${UFS[uf].nome} (${uf}) ===`);
            const existentes = historico.rows.filter((linha) => linha.uf.trim() === uf);
            if (!existentes.length) console.log('Nenhum total estadual no banco.');
            for (const linha of existentes) {
                const ok = linha.status === 'concluida' && Number(linha.municipios) === UFS[uf].municipios;
                console.log(`${linha.ano}: ${ok ? 'OK' : 'INCOMPLETO'} | ${linha.municipios}/${UFS[uf].municipios} municipios | status=${linha.status} | importado=${linha.importado_em}`);
                if (linha.conciliacao?.divergente) console.warn(`  CONCILIACAO: TOTAL oficial confirmado ` +
                    `no consolidado por UF; soma de municipios difere em ` +
                    `${linha.conciliacao.diferencaValorCentavos} centavos e ` +
                    `${linha.conciliacao.diferencaDoacoes} doacoes. ` +
                    `Fonte: ${linha.conciliacao.fonteConsolidadoUF}`);
            }
            const falhas = importacoes.rows.filter((linha) =>
                linha.arquivo_nome.startsWith(`Receita Federal - ${uf} `) && linha.status !== 'concluida');
            for (const linha of falhas.slice(0, 8)) {
                console.log(`Falha em ${linha.importado_em} | ${linha.arquivo_nome}\n  ${linha.erro || 'Sem mensagem registrada.'}`);
            }
        }
        return historico.rows;
    } finally {
        await cliente.end();
    }
}

if (require.main === module) {
    diagnosticar().catch((erro) => { console.error('[Diagnostico] Falha:', erro.message); process.exitCode=1; });
}
module.exports = { diagnosticar, argumentos };
