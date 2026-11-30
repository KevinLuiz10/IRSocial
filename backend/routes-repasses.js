'use strict';
// API da MAIN: consultas oficiais da Receita por município OU por estado.
// Em SUL não se agregam municípios no mapa: três linhas TOTAL oficiais, uma por UF.
const express = require('express');
const { nomeNormalizado } = require('./scripts/receitaParser');
const { UFS, validarUF } = require('./scripts/ufs');
const SIGLAS = Object.keys(UFS);

function criarRotasRepasses(pool) {
    const router = express.Router();
    const tratar = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
    const anoValido = (v) => /^\d{4}$/.test(String(v ?? '')) && Number(v) >= 2000 && Number(v) <= 2100 ? Number(v) : null;
    function ufValida(req, res, { sul = false, padrao = 'PR' } = {}) {
        try { return validarUF(req.query.uf ?? padrao, { permitirSul: sul }); }
        catch { res.status(400).json({ erro: 'UF invalida. Use PR, SC, RS' + (sul ? ' ou SUL.' : '.') }); return null; }
    }
    const atualizado = 'i.importado_em AS ultima_atualizacao';

    router.get('/repasses/anos', tratar(async (req, res) => {
        const uf = ufValida(req, res, { sul: true });
        if (!uf) return;
        const r = await pool.query(`SELECT array_agg(ano ORDER BY ano DESC) AS anos,
            max(importado_em) AS ultima_atualizacao FROM (
                SELECT DISTINCT e.ano, max(i.importado_em) AS importado_em
                FROM estatistica_receita_estado_ano e JOIN importacao i ON i.id=e.importacao_id
                WHERE ($1='SUL' OR e.uf=$1) AND i.status='concluida'
                GROUP BY e.ano
            ) anos_validos`, [uf]);
        res.json({ anos: r.rows[0]?.anos || [], ultima_atualizacao: r.rows[0]?.ultima_atualizacao || null });
    }));

    router.get('/repasses/estados', tratar(async (req, res) => {
        const ano = anoValido(req.query.ano);
        if (!ano) return res.status(400).json({ erro: 'Informe um ano valido.' });
        const r = await pool.query(`SELECT e.*, ${atualizado},
            (SELECT count(*)::int FROM estatistica_receita_municipio_ano em
             JOIN municipio m ON m.id=em.municipio_id
             WHERE em.ano=e.ano AND m.uf=e.uf) AS municipios
            FROM estatistica_receita_estado_ano e
            JOIN importacao i ON i.id=e.importacao_id
            WHERE e.ano=$1 AND e.uf=ANY($2::char(2)[]) AND i.status='concluida'`, [ano, SIGLAS]);
        const porUf = new Map(r.rows.map((linha) => [linha.uf.trim(), linha]));
        const estados = SIGLAS.map((uf) => ({ uf, nome: UFS[uf].nome,
            disponivel: porUf.has(uf), ...(porUf.get(uf) || {}) }));
        res.json({ ano, estados, completo: estados.every((e) => e.disponivel),
            faltando: estados.filter((e) => !e.disponivel).map((e) => e.uf) });
    }));

    router.get('/repasses/resumo', tratar(async (req, res) => {
        const ano = anoValido(req.query.ano);
        if (!ano) return res.status(400).json({ erro: 'Informe um ano valido.' });
        const uf = ufValida(req, res);
        if (!uf) return;
        const r = await pool.query(`SELECT e.*, ${atualizado},
            (SELECT count(*)::int FROM estatistica_receita_municipio_ano em
             JOIN municipio m ON m.id=em.municipio_id
             WHERE em.ano=e.ano AND m.uf=e.uf) AS municipios
            FROM estatistica_receita_estado_ano e JOIN importacao i ON i.id=e.importacao_id
            WHERE e.ano = $1 AND e.uf = $2 AND i.status='concluida'`, [ano, uf]);
        if (!r.rowCount) return res.status(404).json({ erro: 'Dados deste ano nao importados.' });
        res.json(r.rows[0]);
    }));

    // 1 chamada para os 295–497 municípios do mapa estadual, sem paginação da tabela.
    router.get('/repasses/mapa', tratar(async (req, res) => {
        const ano = anoValido(req.query.ano);
        if (!ano) return res.status(400).json({ erro: 'Informe um ano valido.' });
        const uf = ufValida(req, res);
        if (!uf) return;
        const r = await pool.query(`SELECT e.*, m.nome AS municipio, m.uf, ${atualizado}
            FROM estatistica_receita_municipio_ano e
            JOIN municipio m ON m.id=e.municipio_id
            JOIN importacao i ON i.id=e.importacao_id
            WHERE e.ano=$1 AND m.uf=$2 AND NOT m.eh_estadual
            ORDER BY m.nome`, [ano, uf]);
        res.json({ dados: r.rows, uf, ano,
            ultima_atualizacao: r.rows.reduce((v, row) => row.ultima_atualizacao > v ? row.ultima_atualizacao : v, '') || null });
    }));

    router.get('/repasses', tratar(async (req, res) => {
        const ano = anoValido(req.query.ano);
        if (!ano) return res.status(400).json({ erro: 'Informe um ano valido.' });
        const uf = ufValida(req, res);
        if (!uf) return;
        const inteiro = (x, padrao, max) => { const n = Number(x ?? padrao);
            return Number.isSafeInteger(n) && n > 0 && n <= max ? n : null; };
        const pagina = inteiro(req.query.pagina, 1, 100000);
        const limite = inteiro(req.query.limite, 20, 100);
        if (!pagina || !limite) return res.status(400).json({ erro: 'Paginacao invalida.' });
        const busca = nomeNormalizado(req.query.busca || '').slice(0, 100);
        const ordem = req.query.ordem === 'municipio' ? 'm.nome ASC' : 'e.valor_total DESC, m.nome ASC';
        const consulta = `FROM estatistica_receita_municipio_ano e
            JOIN municipio m ON m.id=e.municipio_id
            JOIN importacao i ON i.id=e.importacao_id
            WHERE e.ano=$1 AND m.uf=$3 AND NOT m.eh_estadual AND translate(upper(m.nome),
                'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'AAAAAEEEEIIIIOOOOOUUUUC') LIKE '%' || $2 || '%'`;
        const parametros = [ano, busca, uf];
        const contagem = await pool.query(`SELECT count(*)::int AS total ${consulta}`, parametros);
        const total = contagem.rows[0].total;
        const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(total / limite)));
        const [dados, ultima] = await Promise.all([
            pool.query(`SELECT e.*, m.nome AS municipio, m.uf, ${atualizado} ${consulta}
                ORDER BY ${ordem} LIMIT $4 OFFSET $5`,
            [...parametros, limite, (paginaAtual - 1) * limite]),
            pool.query(`SELECT max(i.importado_em) AS ultima_atualizacao
                FROM estatistica_receita_estado_ano e
                JOIN importacao i ON i.id=e.importacao_id WHERE e.ano=$1 AND e.uf=$2`, [ano, uf]),
        ]);
        res.json({ dados: dados.rows, total, pagina: paginaAtual, limite,
            ultima_atualizacao: ultima.rows[0]?.ultima_atualizacao || null });
    }));

    router.get('/municipios', tratar(async (req, res) => {
        const uf = ufValida(req, res, { sul: true });
        if (!uf) return;
        const dados = await pool.query(`SELECT DISTINCT m.id, m.nome, m.uf
            FROM municipio m JOIN estatistica_receita_municipio_ano e ON e.municipio_id=m.id
            WHERE ($1='SUL' OR m.uf=$1) AND NOT m.eh_estadual
            ORDER BY m.nome, m.uf`, [uf]);
        res.json(dados.rows);
    }));

    router.get('/municipios/:id/repasses', tratar(async (req, res) => {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ erro: 'Identificador do municipio invalido.' });
        }
        const dados = await pool.query(`SELECT e.*, m.nome AS municipio, m.uf, ${atualizado}
            FROM estatistica_receita_municipio_ano e
            JOIN municipio m ON m.id=e.municipio_id
            JOIN importacao i ON i.id=e.importacao_id
            WHERE e.municipio_id = $1 ORDER BY e.ano`, [id]);
        if (!dados.rowCount) return res.status(404).json({ erro: 'Municipio nao encontrado.' });
        const historico = dados.rows;
        res.json({ municipio: { id, nome: historico[0].municipio, uf: historico[0].uf }, historico,
            ultima_atualizacao: historico.at(-1).ultima_atualizacao });
    }));
    return router;
}
module.exports = { criarRotasRepasses };
