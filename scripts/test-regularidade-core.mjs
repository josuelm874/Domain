/* Self-check do núcleo da Regularidade:  node scripts/test-regularidade-core.mjs
 *
 * O que este teste protege é a regra de maior custo da rotina: um relatório "limpo" falso.
 * Estado desconhecido, não consultado ou indeterminado NUNCA conta como regular e NUNCA
 * libera o envio ao cliente. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../assets/js/regularidade-core.js');
const { STATUS } = core;

const empresaComIE = { cnpj: '11.222.333/0001-81', razaoSocial: 'COM IE', inscricaoEstadual: '06.123456-7' };
const empresaSemIE = { cnpj: '44555666000199', razaoSocial: 'SEM IE', inscricaoEstadual: '' };
const empresaIsenta = { cnpj: '77888999000100', razaoSocial: 'ISENTA', inscricaoEstadual: 'ISENTO' };
const empresaAntiga = { cnpj: '12345678000195', razaoSocial: 'REGISTRO ANTIGO' }; // sem campo algum

// --- temIE: derivado, nunca gravado ---
assert.equal(core.temIE(empresaComIE), true);
assert.equal(core.temIE(empresaSemIE), false);
assert.equal(core.temIE(empresaIsenta), false, 'ISENTO não é inscrição');
assert.equal(core.temIE(empresaAntiga), false, 'registro antigo sem o campo = sem IE');
assert.equal(core.temIE({ inscricaoEstadual: '0000000' }), false, 'só zeros não é inscrição');
assert.equal(core.temIE(null), false);

// --- cnpj ---
assert.equal(core.cnpjDigitos('11.222.333/0001-81'), '11222333000181');
assert.equal(core.cnpjDigitos(null), '');

// --- ESFERAS ---
assert.deepEqual(core.ESFERAS, ['municipal', 'estadual', 'federal']);

// --- aplicável: só o Estado depende da IE ---
assert.equal(core.aplicavel(empresaSemIE, 'estadual'), false);
assert.equal(core.aplicavel(empresaSemIE, 'municipal'), true);
assert.equal(core.aplicavel(empresaSemIE, 'federal'), true);
assert.equal(core.aplicavel(empresaComIE, 'estadual'), true);

// --- statusDaEsfera ---
// estadual sem IE é derivada, mesmo que exista uma linha gravada dizendo outra coisa
assert.equal(core.statusDaEsfera(empresaSemIE, 'estadual', null), STATUS.PULADA);
assert.equal(core.statusDaEsfera(empresaSemIE, 'estadual', { status: STATUS.EMITIDA }), STATUS.PULADA);
// sem linha = ainda não consultada
assert.equal(core.statusDaEsfera(empresaComIE, 'federal', null), STATUS.PENDENTE);
assert.equal(core.statusDaEsfera(empresaComIE, 'federal', undefined), STATUS.PENDENTE);
// linha válida passa como está
for (const s of [STATUS.EMITIDA, STATUS.EMITIDA_COM_RESSALVA, STATUS.IMPEDIDA, STATUS.INDETERMINADO, STATUS.PENDENTE]) {
    assert.equal(core.statusDaEsfera(empresaComIE, 'municipal', { status: s }), s);
}
// PULADA gravada, mas a empresa agora TEM IE: a linha está velha, volta a ser pendência
assert.equal(core.statusDaEsfera(empresaComIE, 'estadual', { status: STATUS.PULADA }), STATUS.PENDENTE);
// status desconhecido (dado corrompido ou versão futura) NUNCA vira limpo
assert.equal(core.statusDaEsfera(empresaComIE, 'municipal', { status: 'SEM_DEBITO' }), STATUS.INDETERMINADO);
assert.equal(core.statusDaEsfera(empresaComIE, 'municipal', { status: '' }), STATUS.INDETERMINADO);
assert.equal(core.statusDaEsfera(empresaComIE, 'municipal', { status: 'emitida' }), STATUS.INDETERMINADO, 'caixa importa');
// esfera inexistente é erro de programação, não um estado
assert.throws(() => core.statusDaEsfera(empresaComIE, 'distrital', null));

// --- contaRegular: só EMITIDA e PULADA ---
assert.equal(core.contaRegular(STATUS.EMITIDA), true);
assert.equal(core.contaRegular(STATUS.PULADA), true);
for (const s of [STATUS.PENDENTE, STATUS.INDETERMINADO, STATUS.IMPEDIDA, STATUS.EMITIDA_COM_RESSALVA, 'qualquer coisa', undefined, null]) {
    assert.equal(core.contaRegular(s), false, `não pode contar como regular: ${s}`);
}

// --- podeEnviarAoCliente ---
const linha = (cnpj, esfera, status) => ({ cnpj: core.cnpjDigitos(cnpj), esfera, status });
const tudoEmitido = [
    linha(empresaComIE.cnpj, 'municipal', STATUS.EMITIDA),
    linha(empresaComIE.cnpj, 'estadual', STATUS.EMITIDA),
    linha(empresaComIE.cnpj, 'federal', STATUS.EMITIDA),
];
assert.equal(core.podeEnviarAoCliente(empresaComIE, tudoEmitido), true);
// falta uma esfera aplicável: não envia
assert.equal(core.podeEnviarAoCliente(empresaComIE, tudoEmitido.slice(0, 2)), false);
// uma esfera indeterminada bloqueia o envio inteiro
assert.equal(core.podeEnviarAoCliente(empresaComIE, [
    tudoEmitido[0], tudoEmitido[1], linha(empresaComIE.cnpj, 'federal', STATUS.INDETERMINADO),
]), false);
// débito e ressalva NÃO bloqueiam: vão no relatório de pendências para o cliente
assert.equal(core.podeEnviarAoCliente(empresaComIE, [
    linha(empresaComIE.cnpj, 'municipal', STATUS.IMPEDIDA),
    linha(empresaComIE.cnpj, 'estadual', STATUS.EMITIDA_COM_RESSALVA),
    linha(empresaComIE.cnpj, 'federal', STATUS.EMITIDA),
]), true);
// sem IE: o Estado não conta, as outras duas bastam
assert.equal(core.podeEnviarAoCliente(empresaSemIE, [
    linha(empresaSemIE.cnpj, 'municipal', STATUS.EMITIDA),
    linha(empresaSemIE.cnpj, 'federal', STATUS.IMPEDIDA),
]), true);
// linha de OUTRO cnpj não vale para esta empresa
assert.equal(core.podeEnviarAoCliente(empresaSemIE, [
    linha(empresaComIE.cnpj, 'municipal', STATUS.EMITIDA),
    linha(empresaComIE.cnpj, 'federal', STATUS.EMITIDA),
]), false);
assert.equal(core.podeEnviarAoCliente(empresaComIE, []), false, 'nada consultado = não envia');

// --- resumoCompetencia ---
const resumo = core.resumoCompetencia(
    [empresaComIE, empresaSemIE, empresaAntiga],
    [
        ...tudoEmitido,
        linha(empresaSemIE.cnpj, 'municipal', STATUS.IMPEDIDA),
        linha(empresaSemIE.cnpj, 'federal', STATUS.EMITIDA),
    ],
);
assert.equal(resumo.empresas, 3);
assert.equal(resumo.porEsfera.estadual[STATUS.PULADA], 2, 'sem IE: empresaSemIE e empresaAntiga');
assert.equal(resumo.porEsfera.estadual[STATUS.EMITIDA], 1);
assert.equal(resumo.porEsfera.municipal[STATUS.IMPEDIDA], 1);
assert.equal(resumo.porEsfera.municipal[STATUS.PENDENTE], 1, 'empresaAntiga ainda não consultada');
// total por status = 3 empresas x 3 esferas
const somaTotal = Object.values(resumo.porStatus).reduce((a, b) => a + b, 0);
assert.equal(somaTotal, 9);
assert.equal(resumo.prontasParaEnvio, 2, 'com IE tudo emitido; sem IE municipal+federal consultados');

// --- e-mails do cliente ---
assert.deepEqual(core.normalizarEmails('A@x.com; b@y.com, A@X.com\n c@z.com.br').validos,
    ['a@x.com', 'b@y.com', 'c@z.com.br']);
assert.deepEqual(core.normalizarEmails('sem-arroba; ok@x.com').invalidos, ['sem-arroba']);
assert.deepEqual(core.normalizarEmails('').validos, []);
assert.deepEqual(core.normalizarEmails(null).validos, []);
assert.deepEqual(core.normalizarEmails(['a@x.com', 'b@y.com']).validos, ['a@x.com', 'b@y.com'], 'aceita lista já pronta');

// --- mesclarCadastroFiscal: preencher IE/IM/e-mails de empresa já cadastrada ---
{
    const base = { cnpj: '11222333000181', razaoSocial: 'X', inscricaoEstadual: '061234567', inscricaoMunicipal: null, emailsCliente: ['velho@x.com'] };

    // célula vazia NÃO apaga o que já está cadastrado
    let r = core.mesclarCadastroFiscal(base, { ie: '', im: '', emails: '' });
    assert.equal(r.alterado, false);
    assert.equal(r.contribuinte.inscricaoEstadual, '061234567');
    assert.deepEqual(r.contribuinte.emailsCliente, ['velho@x.com']);

    // preenche o que faltava, em maiúsculas para IE
    r = core.mesclarCadastroFiscal(base, { ie: '', im: ' 123456 ', emails: '' });
    assert.equal(r.alterado, true);
    assert.equal(r.contribuinte.inscricaoMunicipal, '123456');

    // "ISENTO" é um valor legítimo e é gravado como texto
    r = core.mesclarCadastroFiscal({ cnpj: '1' }, { ie: 'isento', im: '', emails: '' });
    assert.equal(r.contribuinte.inscricaoEstadual, 'ISENTO');
    assert.equal(core.temIE(r.contribuinte), false);

    // e-mails: célula preenchida substitui a lista; repetir o mesmo valor não conta como mudança
    r = core.mesclarCadastroFiscal(base, { ie: '', im: '', emails: 'novo@x.com; outro@x.com' });
    assert.deepEqual(r.contribuinte.emailsCliente, ['novo@x.com', 'outro@x.com']);
    assert.equal(r.alterado, true);
    r = core.mesclarCadastroFiscal(base, { ie: '061234567', im: '', emails: 'VELHO@x.com' });
    assert.equal(r.alterado, false, 'mesmo conteúdo, só caixa diferente');

    // e-mail inválido é devolvido e NÃO é gravado; os válidos da mesma célula passam
    r = core.mesclarCadastroFiscal(base, { ie: '', im: '', emails: 'ok@x.com; sem-arroba' });
    assert.deepEqual(r.contribuinte.emailsCliente, ['ok@x.com']);
    assert.deepEqual(r.emailsInvalidos, ['sem-arroba']);

    // célula só com lixo: nada válido, mantém a lista antiga em vez de apagar
    r = core.mesclarCadastroFiscal(base, { ie: '', im: '', emails: 'sem-arroba' });
    assert.deepEqual(r.contribuinte.emailsCliente, ['velho@x.com']);
    assert.deepEqual(r.emailsInvalidos, ['sem-arroba']);

    // não muta o objeto original
    assert.equal(base.inscricaoMunicipal, null);
    assert.deepEqual(base.emailsCliente, ['velho@x.com']);
}

// --- validarResultado: espelha as constraints da migration ---
{
    const ok = { cnpj: '11.222.333/0001-81', competencia: '2026-11', esfera: 'federal', status: 'EMITIDA' };
    assert.deepEqual(core.validarResultado(ok), { ok: true, erros: [] });

    assert.equal(core.validarResultado({ ...ok, status: 'PULADA' }).ok, false, 'PULADA é derivada, não se grava');
    assert.equal(core.validarResultado({ ...ok, status: 'SEM_DEBITO' }).ok, false);
    assert.equal(core.validarResultado({ ...ok, cnpj: '123' }).ok, false);
    assert.equal(core.validarResultado({ ...ok, competencia: '2026-13' }).ok, false);
    assert.equal(core.validarResultado({ ...ok, esfera: 'distrital' }).ok, false);

    // motivo obrigatório nos três estados que precisam de explicação
    for (const s of ['IMPEDIDA', 'INDETERMINADO', 'EMITIDA_COM_RESSALVA']) {
        assert.equal(core.validarResultado({ ...ok, status: s }).ok, false, `${s} sem motivo`);
        assert.equal(core.validarResultado({ ...ok, status: s, motivo: '   ' }).ok, false, `${s} com motivo em branco`);
        assert.equal(core.validarResultado({ ...ok, status: s, motivo: 'ISS em aberto' }).ok, true, `${s} com motivo`);
    }
    // EMITIDA e PENDENTE não exigem motivo
    assert.equal(core.validarResultado({ ...ok, status: 'PENDENTE' }).ok, true);

    // vários erros de uma vez, para a tela mostrar tudo
    const r = core.validarResultado({ cnpj: '1', competencia: 'x', esfera: 'y', status: 'z' });
    assert.equal(r.ok, false);
    assert.equal(r.erros.length, 4);

    // validade de certidão: data real no formato AAAA-MM-DD, ou vazio
    assert.equal(core.validarResultado({ ...ok, certidaoValidade: '2027-02-28' }).ok, true);
    assert.equal(core.validarResultado({ ...ok, certidaoValidade: '' }).ok, true);
    assert.equal(core.validarResultado({ ...ok, certidaoValidade: '2027-02-30' }).ok, false, 'dia inexistente');
    assert.equal(core.validarResultado({ ...ok, certidaoValidade: '28/02/2027' }).ok, false);
}

// --- competência ---
assert.equal(core.competenciaValida('2026-11'), true);
assert.equal(core.competenciaValida('2026-13'), false);
assert.equal(core.competenciaValida('2026-00'), false);
assert.equal(core.competenciaValida('11/2026'), false);
assert.equal(core.competenciaValida(null), false);
assert.equal(core.competenciaDe(new Date(2026, 10, 30)), '2026-11');
assert.equal(core.competenciaDe(new Date(2026, 0, 5)), '2026-01');

console.log('regularidade-core: ok');
