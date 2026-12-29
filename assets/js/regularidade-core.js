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
 *     duplicaria o dado e ele divergiria do cadastro;
 *   - o resultado é gravado POR ÓRGÃO (ISS, PGM, SIGA, PGE, Receita, PGFN) e a esfera é
 *     CALCULADA a partir dos dois órgãos dela. CND do ISS emitida com dívida ativa na PGM não
 *     vale, então "emitida" numa esfera só existe se os dois órgãos estiverem emitidos.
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

    // Órgãos de cada esfera. Os DOIS são obrigatórios para a esfera ser regular. Se algum dia
    // um órgão deixar de ser exigido, é só tirá-lo daqui: tudo o mais (esfera, envio, resumo,
    // tela) deriva desta tabela. (A migration também tem a lista: manter as duas iguais.)
    const ORGAOS = Object.freeze({
        municipal: Object.freeze(['iss', 'pgm']),
        estadual: Object.freeze(['siga', 'pge']),
        federal: Object.freeze(['receita', 'pgfn']),
    });
    const ORGAOS_LISTA = Object.freeze(ESFERAS.flatMap((e) => ORGAOS[e]));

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

    function esferaDoOrgao(orgao) {
        for (const e of ESFERAS) if (ORGAOS[e].includes(orgao)) return e;
        throw new Error('Órgão desconhecido: ' + orgao);
    }

    // Status efetivo de uma empresa num ÓRGÃO, dada a linha gravada (ou nada).
    function statusDoOrgao(contribuinte, orgao, linha) {
        if (!aplicavel(contribuinte, esferaDoOrgao(orgao))) return STATUS.PULADA;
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

    // Índice cnpj|órgão -> linha, para não varrer o array por empresa (300+ x 6 órgãos).
    function indexarLinhas(linhas) {
        const idx = new Map();
        for (const l of linhas || []) {
            if (!l) continue;
            idx.set(cnpjDigitos(l.cnpj) + '|' + l.orgao, l);
        }
        return idx;
    }

    function comoIndice(linhasOuIndice) {
        return linhasOuIndice instanceof Map ? linhasOuIndice : indexarLinhas(linhasOuIndice);
    }

    function statusDoOrgaoNoIndice(contribuinte, orgao, idx) {
        return statusDoOrgao(contribuinte, orgao, idx.get(cnpjDigitos(contribuinte && contribuinte.cnpj) + '|' + orgao));
    }

    // Do pior para o melhor. A esfera assume o pior status entre os seus órgãos, então só é
    // EMITIDA se todos forem EMITIDA. Dívida conhecida (IMPEDIDA) pesa mais que "não sei".
    const PRECEDENCIA = [
        STATUS.IMPEDIDA, STATUS.INDETERMINADO, STATUS.PENDENTE, STATUS.EMITIDA_COM_RESSALVA, STATUS.EMITIDA,
    ];

    function statusDaEsfera(contribuinte, esfera, linhasOuIndice) {
        checarEsfera(esfera);
        if (!aplicavel(contribuinte, esfera)) return STATUS.PULADA;
        const idx = comoIndice(linhasOuIndice);
        const statuses = ORGAOS[esfera].map((o) => statusDoOrgaoNoIndice(contribuinte, o, idx));
        for (const s of PRECEDENCIA) if (statuses.includes(s)) return s;
        return STATUS.INDETERMINADO; // inalcançável: statusDoOrgao só devolve os estados acima
    }

    // Pode ir para o cliente quando todo ÓRGÃO aplicável já foi consultado com resultado
    // conclusivo. IMPEDIDA e EMITIDA_COM_RESSALVA não bloqueiam: entram no relatório de
    // pendências. Olha o órgão, não a esfera: ISS impedida + PGM nunca consultada não envia.
    function podeEnviarAoCliente(contribuinte, linhasOuIndice) {
        const idx = comoIndice(linhasOuIndice);
        return ORGAOS_LISTA.every((orgao) => {
            const s = statusDoOrgaoNoIndice(contribuinte, orgao, idx);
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
        const porOrgao = {};
        for (const o of ORGAOS_LISTA) porOrgao[o] = contadorVazio();
        let prontasParaEnvio = 0;

        for (const c of contribuintes || []) {
            for (const esfera of ESFERAS) {
                const s = statusDaEsfera(c, esfera, idx);
                porStatus[s]++;
                porEsfera[esfera][s]++;
            }
            for (const o of ORGAOS_LISTA) porOrgao[o][statusDoOrgaoNoIndice(c, o, idx)]++;
            if (podeEnviarAoCliente(c, idx)) prontasParaEnvio++;
        }
        return { empresas: (contribuintes || []).length, porStatus, porEsfera, porOrgao, prontasParaEnvio };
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
        if (!ORGAOS_LISTA.includes(x.orgao)) {
            erros.push('Órgão inválido.');
        } else if (x.esfera != null && x.esfera !== esferaDoOrgao(x.orgao)) {
            erros.push('A esfera não corresponde ao órgão.');
        }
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
        STATUS, ESFERAS, ORGAOS, ORGAOS_LISTA,
        cnpjDigitos, temIE, aplicavel, esferaDoOrgao, indexarLinhas,
        statusDoOrgao, statusDaEsfera, contaRegular, podeEnviarAoCliente, resumoCompetencia,
        normalizarEmails, mesclarCadastroFiscal, validarResultado, STATUS_QUE_EXIGEM_MOTIVO,
        competenciaValida, competenciaDe,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = core;
    }
    global.RegularidadeCore = core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
