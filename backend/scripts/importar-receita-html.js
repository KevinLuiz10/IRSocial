#!/usr/bin/env node
'use strict';

// Fonte publica oficial: tabela dos municipios de PR, SC e RS por endereco do fundo.
// Uso: node scripts/importar-receita-html.js [--arquivo pagina.html]
// Para atualizar outro ano: --ano 2026 (apos conferir o mesmo formato da tabela).
// Valida todos os registros antes de iniciar a transacao no PostgreSQL.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { extrairReceitaHTML, htmlDeBuffer, nomeNormalizado, validarRelatorioPublicado, extrairLinhaConsolidadaUF, validarTotalContraConsolidado } = require('./receitaParser');
const { UFS, validarUF } = require('./ufs');

const ufPos = process.argv.indexOf('--uf');
const uf = validarUF(ufPos >= 0 ? process.argv[ufPos + 1] : 'PR');
const anoPos = process.argv.indexOf('--ano');
const ano = anoPos >= 0 ? Number(process.argv[anoPos + 1]) : Number(process.env.RECEITA_ANO || 2026);
if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    console.error('Ano invalido. Exemplo: --ano 2025');
    process.exit(1);
}
const arquivoPos = process.argv.indexOf('--arquivo');
const arquivo = arquivoPos >= 0 ? process.argv[arquivoPos + 1] : null;
if (arquivoPos >= 0 && !arquivo) {
    console.error('Informe o caminho apos --arquivo');
    process.exit(1);
}
// Dois dominios oficiais da mesma tabela. O secundario cobre bloqueios ou
// indisponibilidade temporaria do dominio principal, sem usar fontes de terceiros.
const caminhoReceita = `/publico/EstatisticaIRPF/doacoesDIRPF_${uf}_${ano}.HTML`;
const fontesReceita = [
    `https://servicos.receita.fazenda.gov.br${caminhoReceita}`,
    `https://solucoes.receita.fazenda.gov.br${caminhoReceita}`,
];
const fonteUrl = fontesReceita[0];
class AnoAindaNaoPublicado extends Error {
    constructor(ano) {
        super(`Relatorio oficial de ${ano} ainda nao publicado (HTTP 404/410).`);
        this.name = 'AnoAindaNaoPublicado';
    }
}
const CAMPOS = ['potencial', 'contribuintes', 'destinacao_pf', 'qtde_pf', 'valor_total',
    'doacoes_total', 'percentual_fdca', 'percentual_fdi', 'valor_darf', 'qtde_darf'];

async function obterHTML({ requisitar = fetch, timeoutMs = 25000 } = {}) {
    if (arquivo) return { buffer: fs.readFileSync(arquivo), fonte: fonteUrl };
    const erros = [];
    let apenasNaoPublicados = true;
    for (const endereco of fontesReceita) {
        const controlador = new AbortController();
        const timeout = setTimeout(() => controlador.abort(), timeoutMs);
        try {
            console.log(`[Receita] Consultando ${endereco}`);
            const resposta = await requisitar(endereco, {
                signal: controlador.signal,
                headers: { 'User-Agent': 'IRSocial/1.0 (projeto academico; consulta a dados publicos)' },
            });
            if (resposta.status === 404 || resposta.status === 410) {
                erros.push(`${new URL(endereco).hostname}: HTTP ${resposta.status}`);
                continue;
            }
            apenasNaoPublicados = false;
            if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
            const tipo = resposta.headers.get('content-type') || '';
            if (tipo && !/html|text\/plain|octet-stream/i.test(tipo)) {
                throw new Error(`tipo de conteudo inesperado (${tipo})`);
            }
            const buffer = Buffer.from(await resposta.arrayBuffer());
            // O titulo e a UF ainda sao conferidos antes da transacao no banco.
            return { buffer, fonte: endereco };
        } catch (erro) {
            apenasNaoPublicados = false;
            erros.push(`${new URL(endereco).hostname}: ${erro.message}${erro.cause?.message ? ` (${erro.cause.message})` : ''}`);
            console.warn(`[Receita] Falha na origem ${endereco}: ${erro.message}`);
        } finally {
            clearTimeout(timeout);
        }
    }
    if (apenasNaoPublicados) throw new AnoAindaNaoPublicado(ano);
    throw new Error(`Nao foi possivel baixar o relatorio ${uf}/${ano}: ${erros.join(' | ')}`);
}

// Fonte oficial complementar: relatorio agregado por UF, que repete o TOTAL
// publicado nos relatorios municipais. Serve de controle independente quando
// municipios + ESTADUAL nao fecham com o TOTAL da propria tabela.
async function confirmarTotalNaReceita(uf, ano, total, {
    requisitar = fetch, timeoutMs = 25000,
} = {}) {
    const caminho = `/publico/EstatisticaIRPF/doacoesDIRPF_UF_${ano}.HTML`;
    const erros = [];
    for (const dominio of ['servicos.receita.fazenda.gov.br', 'solucoes.receita.fazenda.gov.br']) {
        const url = `https://${dominio}${caminho}`;
        const controlador = new AbortController();
        const timeout = setTimeout(() => controlador.abort(), timeoutMs);
        try {
            const resposta = await requisitar(url, { signal: controlador.signal,
                headers: { 'User-Agent': 'IRSocial/1.0 (projeto academico; consulta a dados publicos)' } });
            if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
            const buffer = Buffer.from(await resposta.arrayBuffer());
            const consolidado = extrairLinhaConsolidadaUF(htmlDeBuffer(buffer), uf, ano);
            validarTotalContraConsolidado(total, consolidado);
            console.log(`[Receita] ${uf}/${ano}: TOTAL confirmado pelo consolidado nacional ${url}.`);
            return { fonte: url };
        } catch (erro) {
            erros.push(`${dominio}: ${erro.message}`);
        } finally { clearTimeout(timeout); }
    }
    throw new Error(`Nao foi possivel confirmar ${uf}/${ano} no consolidado oficial por UF. ` +
        `Nenhum dado foi gravado. ${erros.join(' | ')}`);
}

async function importar() {
    const { buffer, fonte } = await obterHTML();
    const html = htmlDeBuffer(buffer);
    validarRelatorioPublicado(html, uf, ano);
    const hash = crypto.createHash('sha256').update(buffer).digest('hex');
    const { municipios, total, estadual, conciliacao } = extrairReceitaHTML(html, {
        minimoMunicipios: UFS[uf].municipios,
        quantidadeExata: UFS[uf].municipios,
        // Discordancias nao sao automaticamente aprovadas: exigem confirmacao
        // do TOTAL em outra tabela oficial, antes de qualquer escrita no banco.
        permitirDivergencia: true,
    });
    let confirmacao = null;
    if (conciliacao.divergente) {
        console.warn(`[Receita] ALERTA ${uf}/${ano}: soma municipal + ESTADUAL difere do TOTAL ` +
            `em ${conciliacao.diferencaValorCentavos} centavos e ` +
            `${conciliacao.diferencaDoacoes} doacoes. Conferindo o consolidado nacional...`);
        confirmacao = await confirmarTotalNaReceita(uf, ano, total);
    }
    const auditoria = { ...conciliacao, totalConfirmadoNoConsolidadoUF: Boolean(confirmacao),
        fonteConsolidadoUF: confirmacao?.fonte || null };
    console.log(`Receita Federal ${uf}/${ano}: ${municipios.length} municipios validados, linha ESTADUAL: ${estadual ? 'sim' : 'nao'}; total R$ ${total.valor_total.toFixed(2)}.`);

    const client = new (require('pg').Client)({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    let importacaoId;
    try {
        // Evita auditorias e gravacoes repetidas quando o HTML oficial nao mudou.
        // Uma importacao incompleta nao deve ser considerada atualizada.
        const anterior = await client.query(`
            SELECT i.arquivo_hash, i.status,
                (SELECT count(*)::int FROM estatistica_receita_municipio_ano d JOIN municipio m ON m.id=d.municipio_id WHERE d.ano = $1 AND m.uf = $2) AS municipios
            FROM estatistica_receita_estado_ano e
            JOIN importacao i ON i.id = e.importacao_id
            WHERE e.ano = $1 AND e.uf = $2`, [ano, uf]);
        if (anterior.rowCount && anterior.rows[0].status === 'concluida' &&
            anterior.rows[0].arquivo_hash.trim() === hash &&
            Number(anterior.rows[0].municipios) === municipios.length) {
            console.log(`Receita Federal ${uf}/${ano}: arquivo oficial inalterado; importacao dispensada.`);
            return;
        }
        // Usa a trilha de auditoria existente sem modificar as tabelas antigas.
        // O registro é criado FORA da transação (BEGIN abaixo) para que, em caso de
        // ROLLBACK, ainda exista uma linha para ser marcada como "falhou".
        const criada = await client.query(
            'INSERT INTO importacao (arquivo_nome, arquivo_hash) VALUES ($1, $2) RETURNING id',
            [`Receita Federal - ${uf} ${ano} - ${arquivo || fonte}`, hash]);
        importacaoId = criada.rows[0].id;
        await client.query('BEGIN');
        const m = await client.query('SELECT id, nome FROM municipio WHERE uf = $1 AND NOT eh_estadual', [uf]);
        const ids = new Map();
        for (const municipio of m.rows) {
            const chave = nomeNormalizado(municipio.nome);
            if (ids.has(chave)) {
                throw new Error(`Municipios ja duplicados no banco apos normalizacao: ${chave}`);
            }
            ids.set(chave, municipio.id);
        }
        let inseridos = 0;
        let atualizados = 0;
        let ignorados = 0;
        for (const r of municipios) {
            let municipioId = ids.get(r.nome);
            if (!municipioId) {
                const criado = await client.query(
                    'INSERT INTO municipio (nome, uf) VALUES ($1, $2) RETURNING id', [r.nome, uf]);
                municipioId = criado.rows[0].id;
                ids.set(r.nome, municipioId);
            }
            const valores = CAMPOS.map((c) => r[c]);
            const placeholders = CAMPOS.map((_, i) => `$${i + 3}`).join(', ');
            const modificacoes = CAMPOS.map((c) => `${c} = EXCLUDED.${c}`).join(', ');
            const atuais = CAMPOS.map((c) => `alvo.${c}`).join(', ');
            const novos = CAMPOS.map((c) => `EXCLUDED.${c}`).join(', ');
            // Upsert com três desfechos:
            //  - linha nova: INSERT, e "xmax = 0" (coluna de sistema do PostgreSQL) indica inserção;
            //  - linha existente com valores diferentes: UPDATE (xmax <> 0);
            //  - linha idêntica: o WHERE ... IS DISTINCT FROM impede o UPDATE e nada é retornado.
            const resposta = await client.query(`
                INSERT INTO estatistica_receita_municipio_ano AS alvo
                    (municipio_id, ano, ${CAMPOS.join(', ')}, fonte_url, importacao_id)
                VALUES ($1, $2, ${placeholders}, $${CAMPOS.length + 3}, $${CAMPOS.length + 4})
                ON CONFLICT (municipio_id, ano) DO UPDATE
                SET ${modificacoes}, fonte_url = EXCLUDED.fonte_url,
                    importacao_id = EXCLUDED.importacao_id, atualizado_em = now()
                WHERE (${atuais}, alvo.fonte_url)
                    IS DISTINCT FROM (${novos}, EXCLUDED.fonte_url)
                RETURNING (xmax = 0) AS inserido`,
            [municipioId, ano, ...valores, fonte, importacaoId]);
            if (!resposta.rowCount) ignorados++;
            else if (resposta.rows[0].inserido) inseridos++;
            else atualizados++;
        }
        const camposEstado = [...CAMPOS, 'estadual_valor', 'estadual_doacoes', 'conciliacao'];
        const dadosEstado = { ...total, estadual_valor: estadual?.valor_total ?? 0,
            estadual_doacoes: estadual?.doacoes_total ?? 0, conciliacao: JSON.stringify(auditoria) };
        const valoresEstado = camposEstado.map((c) => dadosEstado[c]);
        await client.query(`
            INSERT INTO estatistica_receita_estado_ano AS alvo
                (uf, ano, ${camposEstado.join(', ')}, fonte_url, importacao_id)
            VALUES ($1, $2, ${camposEstado.map((_, i) => `$${i + 3}`).join(', ')}, $${camposEstado.length + 3}, $${camposEstado.length + 4})
            ON CONFLICT (uf, ano) DO UPDATE
            SET ${camposEstado.map((c) => `${c} = EXCLUDED.${c}`).join(', ')},
                fonte_url = EXCLUDED.fonte_url, importacao_id = EXCLUDED.importacao_id,
                atualizado_em = now()`, [uf, ano, ...valoresEstado, fonte, importacaoId]);
        await client.query(`UPDATE importacao
            SET status = 'concluida', linhas_lidas = $1, registros_inseridos = $2,
                registros_atualizados = $3, registros_ignorados = $4 WHERE id = $5`,
        [municipios.length, inseridos, atualizados, ignorados, importacaoId]);
        await client.query('COMMIT');
        console.log(`Importacao #${importacaoId}: ${inseridos} inseridos, ${atualizados} atualizados, ${ignorados} identicos.`);
        if (auditoria.divergente) console.warn(`[Auditoria #${importacaoId}] TOTAL oficial do ${uf}/${ano} ` +
            `preservado, confirmado em outra fonte oficial; a soma municipal nao fecha. ` +
            `Diferenca: ${auditoria.diferencaValorCentavos} centavos e ${auditoria.diferencaDoacoes} doacoes.`);
    } catch (erro) {
        await client.query('ROLLBACK').catch(() => {});
        if (importacaoId) {
            await client.query('UPDATE importacao SET status = $1, erro = $2 WHERE id = $3',
                ['falhou', erro.message, importacaoId]).catch(() => {});
        }
        throw erro;
    } finally {
        await client.end();
    }
}

if (require.main === module) {
    importar().catch((erro) => {
        if (erro instanceof AnoAindaNaoPublicado) {
            console.log(`[Receita] ${erro.message}`);
            process.exitCode = 3; // O sincronizador tentara novamente em outro ciclo.
        } else {
            console.error('Falha na importacao da Receita Federal:', erro.message);
            process.exitCode = 1;
        }
    });
}

module.exports = { importar, obterHTML, confirmarTotalNaReceita, AnoAindaNaoPublicado, fontesReceita };
