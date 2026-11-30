'use strict';
// Configuração compartilhada. Uma única fonte para importação, validação e sincronização.
const UFS = Object.freeze({
    PR: Object.freeze({ nome: 'Paraná', codigoIbge: 41, municipios: 399 }),
    SC: Object.freeze({ nome: 'Santa Catarina', codigoIbge: 42, municipios: 295 }),
    RS: Object.freeze({ nome: 'Rio Grande do Sul', codigoIbge: 43, municipios: 497 }),
});
function validarUF(valor, { permitirSul = false } = {}) {
    if (typeof valor !== 'string' || (valor !== 'SUL' && !Object.hasOwn(UFS, valor))) {
        throw new Error('UF invalida; use PR, SC, RS' + (permitirSul ? ' ou SUL.' : '.'));
    }
    if (valor === 'SUL' && !permitirSul) throw new Error('UF invalida; use PR, SC ou RS.');
    return valor;
}
function ufsConfiguradas(valor = process.env.RECEITA_UFS ?? 'PR,SC,RS') {
    const selecionadas = String(valor).split(',').map((uf) => uf.trim().toUpperCase());
    if (!selecionadas.length || selecionadas.some((uf) => !Object.hasOwn(UFS, uf)) ||
        new Set(selecionadas).size !== selecionadas.length) {
        throw new Error('RECEITA_UFS deve conter UFs unicas dentre PR,SC,RS.');
    }
    return selecionadas;
}
module.exports = { UFS, validarUF, ufsConfiguradas };
