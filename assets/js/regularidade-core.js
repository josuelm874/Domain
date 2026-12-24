/* ---------------------------------- Regularidade fiscal — núcleo ----------------------------------
 *
 * Regras da rotina mensal de regularidade (CND Municipal, Estadual e Federal), sem DOM e sem
 * rede, para poderem ser testadas fora do navegador:
 *   node scripts/test-regularidade-core.mjs
 *
 * A regra de maior custo é não produzir um relatório "limpo" falso. Por isso:
 *   - só EMITIDA e PULADA contam como regular (`contaRegular`);
 *   - esfera ainda não consultada é PENDENTE e status desconhecido é INDETERMINADO — nenhum
 *     dos dois vira "sem débito" e ambos bloqueiam o envio ao cliente (`podeEnviarAoCliente`);
 *   - "sem Inscrição Estadual" é DERIVADO do cadastro (`temIE`), nunca gravado: gravar
 *     duplicaria o dado e ele divergiria do cadastro.
 * ------------------------------------------------------------------------------------------------ */
(function (global) {
    'use strict';

    const STATUS = Object.freeze({
        PENDENTE: 'PENDENTE',                       // ainda não consultada
        EMITIDA: 'EMITIDA',                         // CND emitida
        EMITIDA_COM_RESSALVA: 'EMITIDA_COM_RESSALVA', // positiva com efeitos de negativa
        IMPEDIDA: 'IMPEDIDA',                       // há débito, pendência cadastral ou omissão
        PULADA: 'PULADA',                           // não se aplica (Estado sem IE)
        INDETERMINADO: 'INDETERMINADO',             // portal fora, captcha, timeout, layout mudou
    });

    const ESFERAS = Object.freeze(['municipal', 'estadual', 'federal']);

    const STATUS_VALIDOS = new Set(Object.values(STATUS));

    function onlyDigits(v) {
        return String(v == null ? '' : v).replace(/\D/g, '');
    }

    function cnpjDigitos(cnpj) {
        return onlyDigits(cnpj);
    }

    // Inscrição Estadual: precisa ter dígitos e não ser só zeros. "ISENTO" não tem dígito algum.
    function temIE(contribuinte) {
        if (!contribuinte) return false;
        const d = onlyDigits(contribuinte.inscricaoEstadual);
        return d.length > 0 && /[1-9]/.test(d);
    }

    function checarEsfera(esfera) {
        if (!ESFERAS.includes(esfera)) {
            throw new Error('Esfera desconhecida: ' + esfera);
        }
    }

    // Só o Estado depende de cadastro: sem IE a esfera não se aplica.
    function aplicavel(contribuinte, esfera) {
        checarEsfera(esfera);
        return esfera === 'estadual' ? temIE(contribuinte) : true;
    }

    // Status efetivo de uma empresa numa esfera, dada a linha gravada (ou nada).
    function statusDaEsfera(contribuinte, esfera, linha) {
        if (!aplicavel(contribuinte, esfera)) return STATUS.PULADA;
        if (!linha) return STATUS.PENDENTE;
        const s = linha.status;
        // PULADA gravada com a esfera aplicável é linha velha (a empresa ganhou IE depois).
        if (s === STATUS.PULADA) return STATUS.PENDENTE;
        // Valor que não conhecemos jamais vira "limpo".
        if (!STATUS_VALIDOS.has(s)) return STATUS.INDETERMINADO;
        return s;
    }

    function contaRegular(status) {
        return status === STATUS.EMITIDA || status === STATUS.PULADA;
    }

    // Índice cnpj|esfera -> linha, para não varrer o array por empresa (300+ x 3 esferas).
    function indexarLinhas(linhas) {
        const idx = new Map();
        for (const l of linhas || []) {
            if (!l) continue;
            idx.set(cnpjDigitos(l.cnpj) + '|' + l.esfera, l);
        }
        return idx;
    }

    function statusDaEmpresa(contribuinte, esfera, idx) {
        return statusDaEsfera(contribuinte, esfera, idx.get(cnpjDigitos(contribuinte && contribuinte.cnpj) + '|' + esfera));
    }

    // Pode ir para o cliente quando toda esfera aplicável já foi consultada com resultado
    // conclusivo. IMPEDIDA e EMITIDA_COM_RESSALVA não bloqueiam: entram no relatório de pendências.
    function podeEnviarAoCliente(contribuinte, linhas) {
        const idx = indexarLinhas(linhas);
        return ESFERAS.every((esfera) => {
            const s = statusDaEmpresa(contribuinte, esfera, idx);
            return s !== STATUS.PENDENTE && s !== STATUS.INDETERMINADO;
        });
    }

    function contadorVazio() {
        const o = {};
        for (const s of Object.values(STATUS)) o[s] = 0;
        return o;
    }

    function resumoCompetencia(contribuintes, linhas) {
        const idx = indexarLinhas(linhas);
        const porStatus = contadorVazio();
        const porEsfera = {};
        for (const e of ESFERAS) porEsfera[e] = contadorVazio();
        let prontasParaEnvio = 0;

        for (const c of contribuintes || []) {
            let pronta = true;
            for (const esfera of ESFERAS) {
                const s = statusDaEmpresa(c, esfera, idx);
                porStatus[s]++;
                porEsfera[esfera][s]++;
                if (s === STATUS.PENDENTE || s === STATUS.INDETERMINADO) pronta = false;
            }
            if (pronta) prontasParaEnvio++;
        }
        return { empresas: (contribuintes || []).length, porStatus, porEsfera, prontasParaEnvio };
    }

    // E-mails do cliente: aceita texto ("a@x.com; b@y.com") ou lista já pronta.
    const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    function normalizarEmails(entrada) {
        const bruto = Array.isArray(entrada)
            ? entrada.map(String)
            : String(entrada == null ? '' : entrada).split(/[;,\s]+/);
        const validos = [];
        const invalidos = [];
        const vistos = new Set();
        for (const parte of bruto) {
            const e = parte.trim().toLowerCase();
            if (!e || vistos.has(e)) continue;
            vistos.add(e);
            (RE_EMAIL.test(e) ? validos : invalidos).push(e);
        }
        return { validos, invalidos };
    }

    // Preenche IE/IM/e-mails de uma empresa JÁ cadastrada a partir de uma linha de planilha.
    // Célula vazia nunca apaga o que já existe. Devolve uma cópia (não muta o original),
    // se algo mudou de fato e os e-mails que não passaram na validação.
    function mesclarCadastroFiscal(existente, entrada) {
        const ent = entrada || {};
        const novo = Object.assign({}, existente);
        let alterado = false;
        let emailsInvalidos = [];

        const ie = String(ent.ie == null ? '' : ent.ie).trim().toUpperCase();
        if (ie && ie !== (existente.inscricaoEstadual || '')) {
            novo.inscricaoEstadual = ie;
            alterado = true;
        }

        const im = String(ent.im == null ? '' : ent.im).trim();
        if (im && im !== (existente.inscricaoMunicipal || '')) {
            novo.inscricaoMunicipal = im;
            alterado = true;
        }

        const { validos, invalidos } = normalizarEmails(ent.emails);
        emailsInvalidos = invalidos;
        if (validos.length) {
            const atuais = (existente.emailsCliente || []).map((e) => String(e).toLowerCase());
            const igual = atuais.length === validos.length && atuais.every((e, i) => e === validos[i]);
            if (!igual) {
                novo.emailsCliente = validos;
                alterado = true;
            }
        }

        return { contribuinte: novo, alterado, emailsInvalidos };
    }

    // Estados que não podem ser gravados sem dizer o porquê (mesma regra da constraint
    // regularidade_resultados_motivo_obrigatorio na migration).
    const STATUS_QUE_EXIGEM_MOTIVO = Object.freeze([
        STATUS.IMPEDIDA, STATUS.INDETERMINADO, STATUS.EMITIDA_COM_RESSALVA,
    ]);

    function dataValida(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
        if (!m) return false;
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
    }

    // Valida um resultado ANTES de gravar. O banco repete as mesmas regras (constraints), mas
    // aqui o erro chega em português e todos de uma vez. PULADA não se grava: é derivada.
    function validarResultado(r) {
        const x = r || {};
        const erros = [];
        if (cnpjDigitos(x.cnpj).length !== 14) erros.push('CNPJ deve ter 14 dígitos.');
        if (!competenciaValida(x.competencia)) erros.push('Competência inválida (use AAAA-MM).');
        if (!ESFERAS.includes(x.esfera)) erros.push('Esfera inválida.');
        if (!STATUS_VALIDOS.has(x.status) || x.status === STATUS.PULADA) {
            erros.push('Status inválido.');
        } else if (STATUS_QUE_EXIGEM_MOTIVO.includes(x.status) && !String(x.motivo == null ? '' : x.motivo).trim()) {
            erros.push('Informe o motivo para o status ' + x.status + '.');
        }
        if (x.certidaoValidade && !dataValida(x.certidaoValidade)) {
            erros.push('Validade da certidão inválida (use AAAA-MM-DD).');
        }
        return { ok: erros.length === 0, erros };
    }

    // Competência = mês de referência, "AAAA-MM".
    function competenciaValida(c) {
        return typeof c === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(c);
    }

    function competenciaDe(data) {
        const d = data instanceof Date ? data : new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }

    const core = {
        STATUS, ESFERAS,
        cnpjDigitos, temIE, aplicavel,
        statusDaEsfera, contaRegular, podeEnviarAoCliente, resumoCompetencia,
        normalizarEmails, mesclarCadastroFiscal, validarResultado, STATUS_QUE_EXIGEM_MOTIVO,
        competenciaValida, competenciaDe,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = core;
    }
    global.RegularidadeCore = core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
