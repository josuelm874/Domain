/* ---------------------------------- Regularidade fiscal — página ----------------------------------
 *
 * Quadro mensal: empresa x 3 esferas (Município, Estado, União), cada uma com DOIS órgãos
 * (ISS+PGM, SIGA+PGE, Receita+PGFN). O resultado é registrado por órgão; a esfera é calculada.
 * CND do ISS emitida com dívida ativa na PGM não vale, por isso a esfera só fica Emitida se os
 * dois órgãos estiverem emitidos.
 * Fase 1: quem registra é uma pessoa (origem = "manual"). Não há robô nem credencial de portal aqui.
 *
 * Regras de status vêm de RegularidadeCore (regularidade-core.js); gravação e leitura passam por
 * window.supabaseSync.regularidade. Esta página só desenha e coleta o que a pessoa digitou.
 *
 * Princípio que a tela precisa respeitar: um quadro "limpo" falso é o pior erro possível. Por isso
 * nada aqui transforma "ainda não consultado" ou "não consegui consultar" em "sem débito".
 * ------------------------------------------------------------------------------------------------ */
(function () {
    'use strict';

    const ROTULO = {
        PENDENTE: 'Pendente',
        EMITIDA: 'Emitida',
        EMITIDA_COM_RESSALVA: 'Com ressalva',
        IMPEDIDA: 'Impedida',
        PULADA: 'Pulada (sem IE)',
        INDETERMINADO: 'Indeterminado',
    };
    const ICONE = {
        PENDENTE: 'schedule',
        EMITIDA: 'check_circle',
        EMITIDA_COM_RESSALVA: 'rule',
        IMPEDIDA: 'block',
        PULADA: 'skip_next',
        INDETERMINADO: 'help',
    };
    const ESFERA_ROTULO = { municipal: 'Município', estadual: 'Estado', federal: 'União' };
    // Quais órgãos existem e a que esfera pertencem vem de RegularidadeCore.ORGAOS (fonte única).
    const ORGAO_ROTULO = { iss: 'ISS/SEFIN', pgm: 'PGM', siga: 'SIGA', pge: 'PGE', receita: 'Receita Federal', pgfn: 'PGFN' };

    const estado = {
        competencia: '',
        contribuintes: [],     // só com CNPJ de 14 dígitos
        ignorados: 0,          // cadastros sem CNPJ válido (não dá para registrar resultado)
        linhas: [],
        indice: new Map(),     // cnpj|órgão -> linha
        podeEditar: false,
        carregando: false,
        erroCarga: '',
        token: 0,              // descarta resposta de um mês que já não é o da tela
    };

    // Escapa também aspas: o escapeHtml do app.js só serve para texto, não para atributo.
    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function core() { return window.RegularidadeCore; }

    function fmtCnpj(c) {
        const d = core().cnpjDigitos(c);
        return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(c || '');
    }

    function fmtData(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
    }

    function fmtDataHora(iso) {
        const d = new Date(iso);
        return isNaN(d) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    }

    function fmtMoeda(n) {
        return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    // "1.234,56" -> 1234.56. Vazio -> null. Inválido -> NaN (quem chama recusa).
    function lerValor(texto) {
        const t = String(texto == null ? '' : texto).trim();
        if (!t) return null;
        if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$|^\d+\.\d{1,2}$/.test(t)) return NaN;
        const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
        return isFinite(n) && n >= 0 ? n : NaN;
    }

    function reindexar() {
        estado.indice = new Map();
        for (const l of estado.linhas) estado.indice.set(core().cnpjDigitos(l.cnpj) + '|' + l.orgao, l);
    }

    function linhaDe(c, orgao) {
        return estado.indice.get(core().cnpjDigitos(c.cnpj) + '|' + orgao);
    }

    function statusOrgao(c, orgao) {
        return core().statusDoOrgao(c, orgao, linhaDe(c, orgao));
    }

    // Status da esfera = pior status entre os dois órgãos (regra no núcleo).
    function statusEsfera(c, esfera) {
        return core().statusDaEsfera(c, esfera, estado.indice);
    }

    function hojeISO() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    // ------------------------------------------------------------------ carga de dados
    async function carregarContribuintes() {
        const lista = typeof loadDataSync === 'function' ? await loadDataSync('contributors', []) : [];
        const todos = (Array.isArray(lista) ? lista : []).filter((c) => c && (c.razaoSocial || c.cnpj));
        const validos = todos.filter((c) => core().cnpjDigitos(c.cnpj).length === 14);
        estado.ignorados = todos.length - validos.length;
        estado.contribuintes = validos
            .map((c) => Object.assign({}, c, { cnpj: core().cnpjDigitos(c.cnpj) }))
            .sort((a, b) => String(a.razaoSocial || '').localeCompare(String(b.razaoSocial || ''), 'pt-BR'));
    }

    async function carregarCompetencia() {
        const meu = ++estado.token;
        estado.carregando = true;
        estado.erroCarga = '';
        estado.linhas = [];
        reindexar();
        pintar();

        const api = window.supabaseSync && window.supabaseSync.regularidade;
        if (!api) {
            estado.erroCarga = 'O módulo de sincronização com o Supabase não está carregado.';
        } else {
            const r = await api.listar(estado.competencia);
            if (meu !== estado.token) return; // o mês mudou enquanto carregava
            if (r.error) estado.erroCarga = r.error;
            else estado.linhas = r.linhas;
        }
        if (meu !== estado.token) return;
        estado.carregando = false;
        // Sem leitura confiável não há edição: gravar por cima de um quadro que não carregou
        // criaria a impressão de que o mês está vazio.
        estado.podeEditar = !estado.erroCarga;
        reindexar();
        pintar();
    }

    // ------------------------------------------------------------------ desenho
    function badge(status) {
        return '<span class="reg-badge reg-' + status.toLowerCase() + '">' +
            '<span class="material-icons-sharp" aria-hidden="true">' + ICONE[status] + '</span>' +
            '<span>' + ROTULO[status] + '</span></span>';
    }

    function extraOrgao(status, linha) {
        if (linha && linha.certidao_validade && (status === 'EMITIDA' || status === 'EMITIDA_COM_RESSALVA')) {
            const vencida = linha.certidao_validade < hojeISO();
            return '<span class="reg-extra' + (vencida ? ' reg-extra-alerta' : '') + '">' +
                (vencida ? 'vencida em ' : 'válida até ') + esc(fmtData(linha.certidao_validade)) + '</span>';
        }
        if (linha && linha.motivo && (status === 'IMPEDIDA' || status === 'INDETERMINADO')) {
            return '<span class="reg-extra" title="' + esc(linha.motivo) + '">' + esc(linha.motivo) + '</span>';
        }
        return '';
    }

    // Uma célula por esfera, com um botão por órgão. A borda da célula mostra a esfera já combinada.
    function celula(c, esfera) {
        const statusE = statusEsfera(c, esfera);
        if (statusE === 'PULADA') {
            return '<td class="reg-cel reg-esf-pulada">' + badge(statusE) + '</td>';
        }
        const botoes = core().ORGAOS[esfera].map((orgao) => {
            const status = statusOrgao(c, orgao);
            const rotulo = (c.razaoSocial || fmtCnpj(c.cnpj)) + ' — ' + ORGAO_ROTULO[orgao] + ': ' + ROTULO[status];
            return '<button type="button" class="reg-cel-btn" data-cnpj="' + esc(c.cnpj) +
                '" data-orgao="' + orgao + '" aria-label="' + esc(rotulo) + '"' + (estado.podeEditar ? '' : ' disabled') + '>' +
                '<span class="reg-org-nome">' + esc(ORGAO_ROTULO[orgao]) + '</span>' + badge(status) +
                extraOrgao(status, linhaDe(c, orgao)) + '</button>';
        }).join('');
        return '<td class="reg-cel reg-esf reg-esf-' + statusE.toLowerCase() + '" title="' +
            esc(ESFERA_ROTULO[esfera] + ': ' + ROTULO[statusE]) + '">' + botoes + '</td>';
    }

    function visiveis() {
        const busca = typeof chaveBusca === 'function'
            ? chaveBusca((document.getElementById('reg-busca') || {}).value || '').trim()
            : String((document.getElementById('reg-busca') || {}).value || '').toLowerCase().trim();
        const filtro = (document.getElementById('reg-filtro') || {}).value || 'todos';
        const soFoco = !!(document.getElementById('reg-foco-only') || {}).checked;
        const foco = typeof getEmpresaAtiva === 'function' ? getEmpresaAtiva() : null;
        // Só trata como CNPJ se o que se digitou é número/pontuação. Com letras junto
        // ("Empresa 007") os dígitos fazem parte do nome e não podem casar com CNPJ alheio.
        const buscaDigitos = /^[\d.\-\/\s]+$/.test(busca) ? busca.replace(/\D/g, '') : '';

        return estado.contribuintes.filter((c) => {
            if (soFoco && foco && core().cnpjDigitos(foco.cnpj) !== c.cnpj) return false;
            if (busca) {
                const nome = typeof chaveBusca === 'function' ? chaveBusca(c.razaoSocial) : String(c.razaoSocial || '').toLowerCase();
                const porNome = nome.includes(busca);
                const porCnpj = buscaDigitos.length >= 3 && c.cnpj.includes(buscaDigitos);
                if (!porNome && !porCnpj) return false;
            }
            if (filtro === 'todos') return true;
            if (filtro === 'prontas') return core().podeEnviarAoCliente(c, estado.linhas);
            if (filtro === 'bloqueadas') return !core().podeEnviarAoCliente(c, estado.linhas);
            return core().ESFERAS.some((e) => statusEsfera(c, e) === filtro);
        });
    }

    function pintarResumo() {
        const alvo = document.getElementById('reg-resumo');
        if (!alvo) return;
        const r = core().resumoCompetencia(estado.contribuintes, estado.linhas);
        const tile = (rot, n, dica) =>
            '<div class="reg-tile" title="' + esc(dica || '') + '"><strong>' + n + '</strong><span>' + esc(rot) + '</span></div>';
        alvo.innerHTML =
            tile('Empresas', r.empresas, 'Cadastros com CNPJ válido') +
            tile('Prontas p/ envio', r.prontasParaEnvio,
                'Todo órgão aplicável já tem resultado conclusivo. Impedida e com ressalva não bloqueiam: vão para o relatório de pendências.') +
            ['EMITIDA', 'EMITIDA_COM_RESSALVA', 'IMPEDIDA', 'INDETERMINADO', 'PENDENTE', 'PULADA'].map((s) =>
                tile(ROTULO[s], r.porStatus[s], 'Esferas (empresa x Município/Estado/União) neste status. A esfera assume o pior status entre os seus dois órgãos.')).join('');
    }

    function pintarTabela() {
        const corpo = document.getElementById('reg-corpo');
        const aviso = document.getElementById('reg-vazio');
        if (!corpo || !aviso) return;
        if (estado.carregando) {
            corpo.innerHTML = '';
            aviso.textContent = 'Carregando…';
            aviso.style.display = 'block';
            return;
        }
        const lista = visiveis();
        corpo.innerHTML = lista.map((c) => {
            const pronta = core().podeEnviarAoCliente(c, estado.linhas);
            return '<tr><th scope="row" class="reg-empresa"><span class="reg-nome">' + esc(c.razaoSocial || '(sem nome)') +
                '</span><span class="reg-cnpj">' + esc(fmtCnpj(c.cnpj)) + '</span></th>' +
                celula(c, 'municipal') + celula(c, 'estadual') + celula(c, 'federal') +
                '<td class="reg-cel reg-envio">' + (pronta
                    ? '<span class="reg-pronta"><span class="material-icons-sharp" aria-hidden="true">mark_email_read</span> Pronta</span>'
                    : '<span class="reg-bloq">Falta resultado</span>') + '</td></tr>';
        }).join('');

        if (!estado.contribuintes.length) {
            aviso.textContent = 'Nenhuma empresa cadastrada com CNPJ válido. Cadastre em Configurações → Contribuintes.';
        } else if (!lista.length) {
            aviso.textContent = 'Nenhuma empresa corresponde ao filtro.';
        } else {
            aviso.textContent = '';
        }
        aviso.style.display = aviso.textContent ? 'block' : 'none';
    }

    function pintarMensagem() {
        const alvo = document.getElementById('reg-status');
        if (!alvo) return;
        const partes = [];
        if (estado.erroCarga) {
            alvo.className = 'reg-msg reg-msg-erro';
            alvo.textContent = 'Não consegui carregar o mês: ' + estado.erroCarga + ' O quadro está bloqueado para edição.';
            return;
        }
        alvo.className = 'reg-msg';
        if (estado.ignorados) partes.push(estado.ignorados + ' cadastro(s) sem CNPJ válido ficaram de fora.');
        const semIE = estado.contribuintes.filter((c) => !core().temIE(c)).length;
        if (semIE) partes.push(semIE + ' empresa(s) sem Inscrição Estadual: Estado pulado.');
        alvo.textContent = partes.join(' ');
    }

    function pintarFoco() {
        const wrap = document.getElementById('reg-foco-wrap');
        const rotulo = document.getElementById('reg-foco-label');
        const caixa = document.getElementById('reg-foco-only');
        if (!wrap || !rotulo) return;
        const e = typeof getEmpresaAtiva === 'function' ? getEmpresaAtiva() : null;
        if (!e) { wrap.style.display = 'none'; if (caixa) caixa.checked = false; return; }
        wrap.style.display = 'flex';
        rotulo.textContent = 'Mostrar só ' + e.razaoSocial;
    }

    function pintar() {
        pintarMensagem();
        pintarResumo();
        pintarTabela();
    }

    // ------------------------------------------------------------------ modal de registro
    function linhaDebito(d) {
        const valor = d && typeof d.valor === 'number' ? d.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
        return '<div class="reg-debito">' +
            '<label class="reg-debito-desc">Descrição<input type="text" data-f="descricao" maxlength="300" value="' + esc(d && d.descricao) + '" placeholder="Ex.: ISS 09/2026"></label>' +
            '<label>Valor (R$)<input type="text" inputmode="decimal" data-f="valor" value="' + esc(valor) + '" placeholder="0,00"></label>' +
            '<label>Vencimento<input type="date" data-f="vencimento" value="' + esc(d && d.vencimento) + '"></label>' +
            '<button type="button" class="reg-debito-rm" aria-label="Remover débito" title="Remover débito"><span class="material-icons-sharp" aria-hidden="true">delete</span></button>' +
            '</div>';
    }

    function abrirModal(cnpj, orgao) {
        const c = estado.contribuintes.find((x) => x.cnpj === cnpj);
        if (!c || !estado.podeEditar) return;
        const esfera = core().esferaDoOrgao(orgao);
        if (!core().aplicavel(c, esfera)) return;
        const linha = linhaDe(c, orgao);
        const statusAtual = statusOrgao(c, orgao);
        // Estados que se escolhem à mão. PULADA não entra: é derivada do cadastro.
        const escolhas = ['PENDENTE', 'EMITIDA', 'EMITIDA_COM_RESSALVA', 'IMPEDIDA', 'INDETERMINADO'];
        const detalhes = linha && Array.isArray(linha.detalhes) ? linha.detalhes : [];

        const modal = document.createElement('div');
        modal.className = 'user-registration-modal reg-modal';
        if (document.body.classList.contains('dark-mode-variables')) modal.classList.add('dark-mode-variables');
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'reg-modal-titulo');
        modal.innerHTML =
            '<div class="user-registration-modal-content reg-modal-content">' +
            '<div class="reg-modal-topo"><div><h2 id="reg-modal-titulo">' + esc(ORGAO_ROTULO[orgao]) + ' · ' + esc(ESFERA_ROTULO[esfera]) + ' — ' + esc(estado.competencia) + '</h2>' +
            '<p>' + esc(c.razaoSocial || '') + ' · ' + esc(fmtCnpj(c.cnpj)) + '</p></div>' +
            '<button type="button" class="reg-fechar" aria-label="Fechar"><span class="material-icons-sharp" aria-hidden="true">close</span></button></div>' +
            (orgao === 'iss'
                ? '<p class="reg-aviso">Atenção: CND do ISS emitida <strong>não basta</strong>. Se a PGM tiver dívida ativa, a certidão não vale. Registre também a PGM.</p>'
                : '') +
            '<form class="reg-form" novalidate>' +
            '<label>Resultado<select name="status">' + escolhas.map((s) =>
                '<option value="' + s + '"' + (s === statusAtual ? ' selected' : '') + '>' + ROTULO[s] + '</option>').join('') + '</select></label>' +
            '<label>Motivo <span class="reg-dica" id="reg-motivo-dica"></span><textarea name="motivo" rows="3" maxlength="1000" placeholder="Ex.: há débito de ISS em aberto; portal fora do ar; captcha não resolvido">' + esc(linha && linha.motivo) + '</textarea></label>' +
            '<div class="reg-linha2">' +
            '<label>Validade da certidão<input type="date" name="validade" value="' + esc(linha && linha.certidao_validade) + '"></label>' +
            '<label>Código / nº da certidão<input type="text" name="ref" maxlength="120" value="' + esc(linha && linha.certidao_ref) + '"></label></div>' +
            '<fieldset class="reg-debitos"><legend>Débitos encontrados</legend><div id="reg-debitos-lista">' +
            detalhes.map((d) => linhaDebito(d)).join('') +
            '</div><button type="button" class="reg-add" id="reg-add-debito"><span class="material-icons-sharp" aria-hidden="true">add</span> Adicionar débito</button></fieldset>' +
            '<div id="reg-modal-erro" class="reg-msg reg-msg-erro" role="alert" style="display:none"></div>' +
            (linha && linha.atualizado_em
                ? '<p class="reg-hist">Última gravação: ' + esc(fmtDataHora(linha.atualizado_em)) +
                  (linha.atualizado_por ? ' por ' + esc(linha.atualizado_por) : '') +
                  ' · origem ' + esc(linha.origem || 'manual') + ' · ' + esc(linha.tentativas || 1) + ' gravação(ões)</p>'
                : '') +
            '<div class="reg-acoes"><button type="button" class="reg-btn reg-btn-sec" id="reg-cancelar">Cancelar</button>' +
            '<button type="submit" class="reg-btn reg-btn-pri" id="reg-salvar">Salvar</button></div>' +
            '</form></div>';
        document.body.appendChild(modal);

        const form = modal.querySelector('form');
        const erro = modal.querySelector('#reg-modal-erro');
        const motivoDica = modal.querySelector('#reg-motivo-dica');
        const botao = modal.querySelector('#reg-salvar');
        const foco = document.activeElement;

        function fechar() {
            document.removeEventListener('keydown', aoTeclar, true);
            modal.remove();
            if (foco && typeof foco.focus === 'function' && document.contains(foco)) foco.focus();
        }
        function aoTeclar(e) {
            if (e.key === 'Escape') { e.stopPropagation(); fechar(); }
        }
        document.addEventListener('keydown', aoTeclar, true);

        function mostrarErro(msg) {
            erro.textContent = msg;
            erro.style.display = msg ? 'block' : 'none';
        }
        function atualizarDica() {
            const obrigatorio = core().STATUS_QUE_EXIGEM_MOTIVO.includes(form.status.value);
            motivoDica.textContent = obrigatorio ? '(obrigatório)' : '(opcional)';
        }
        form.status.addEventListener('change', atualizarDica);
        atualizarDica();

        modal.querySelector('.reg-fechar').addEventListener('click', fechar);
        modal.querySelector('#reg-cancelar').addEventListener('click', fechar);
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) fechar(); });
        modal.querySelector('#reg-add-debito').addEventListener('click', () => {
            const lista = modal.querySelector('#reg-debitos-lista');
            lista.insertAdjacentHTML('beforeend', linhaDebito(null));
            const ult = lista.lastElementChild.querySelector('[data-f="descricao"]');
            if (ult) ult.focus();
        });
        modal.querySelector('#reg-debitos-lista').addEventListener('click', (e) => {
            const rm = e.target.closest('.reg-debito-rm');
            if (rm) rm.closest('.reg-debito').remove();
        });

        form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            mostrarErro('');
            const detalhesNovos = [];
            for (const el of modal.querySelectorAll('.reg-debito')) {
                const descricao = el.querySelector('[data-f="descricao"]').value.trim();
                const valorTxt = el.querySelector('[data-f="valor"]').value;
                const vencimento = el.querySelector('[data-f="vencimento"]').value;
                if (!descricao && !String(valorTxt).trim() && !vencimento) continue; // linha em branco
                const valor = lerValor(valorTxt);
                if (Number.isNaN(valor)) { mostrarErro('Valor inválido num débito: use o formato 1.234,56.'); return; }
                if (!descricao) { mostrarErro('Todo débito precisa de uma descrição.'); return; }
                const item = { descricao };
                if (valor !== null) item.valor = valor;
                if (vencimento) item.vencimento = vencimento;
                detalhesNovos.push(item);
            }
            const dados = {
                cnpj: c.cnpj,
                competencia: estado.competencia,
                orgao,
                status: form.status.value,
                motivo: form.motivo.value,
                certidaoValidade: form.validade.value,
                certidaoRef: form.ref.value,
                detalhes: detalhesNovos,
            };
            const v = core().validarResultado(dados);
            if (!v.ok) { mostrarErro(v.erros.join(' ')); return; }
            // EMITIDA com débito listado é contraditório: quem revisa não saberia qual dos dois vale.
            if (dados.status === 'EMITIDA' && detalhesNovos.length) {
                mostrarErro('Uma certidão emitida não deve ter débitos listados. Use "Com ressalva" ou "Impedida", ou remova os débitos.');
                return;
            }

            botao.disabled = true;
            botao.textContent = 'Salvando…';
            const mesAoSalvar = estado.competencia;
            const r = await window.supabaseSync.regularidade.salvar(dados);
            if (r.error) {
                botao.disabled = false;
                botao.textContent = 'Salvar';
                mostrarErro('Não salvou: ' + r.error);
                return;
            }
            // Só reflete no quadro se a tela ainda está no mesmo mês em que se gravou.
            if (mesAoSalvar === estado.competencia) {
                const chave = core().cnpjDigitos(r.linha.cnpj) + '|' + r.linha.orgao;
                estado.linhas = estado.linhas.filter((l) => core().cnpjDigitos(l.cnpj) + '|' + l.orgao !== chave).concat([r.linha]);
                reindexar();
                pintar();
            }
            fechar();
        });

        const primeiro = form.status;
        if (primeiro) primeiro.focus();
    }

    // ------------------------------------------------------------------ página
    window.createRegularidadePage = function (mainContent) {
        if (!window.RegularidadeCore) {
            mainContent.innerHTML = '<div class="page-header"><div><h1>Regularidade fiscal</h1></div></div>' +
                '<p class="reg-msg reg-msg-erro">O módulo regularidade-core.js não foi carregado.</p>';
            return;
        }
        const c = core();
        estado.competencia = c.competenciaDe(new Date());
        estado.podeEditar = false;
        estado.erroCarga = '';
        estado.linhas = [];
        estado.indice = new Map();

        mainContent.innerHTML =
            '<div class="page-header"><div><h1>Regularidade fiscal</h1>' +
            '<p>Situação das CND por empresa e esfera no mês. Cada esfera exige os dois órgãos. Pendente e indeterminado nunca contam como regular.</p></div></div>' +
            '<div class="reg-pagina">' +
            '<div class="reg-barra">' +
            '<label class="reg-campo">Competência<input type="month" id="reg-mes" value="' + esc(estado.competencia) + '"></label>' +
            '<label class="reg-campo reg-campo-grande">Buscar<input type="search" id="reg-busca" placeholder="Razão social ou CNPJ" autocomplete="off"></label>' +
            '<label class="reg-campo">Situação<select id="reg-filtro">' +
            '<option value="todos">Todas</option>' +
            '<option value="bloqueadas">Faltam resultados</option><option value="prontas">Prontas para envio</option>' +
            ['PENDENTE', 'INDETERMINADO', 'IMPEDIDA', 'EMITIDA_COM_RESSALVA', 'EMITIDA', 'PULADA'].map((s) =>
                '<option value="' + s + '">Com ' + ROTULO[s].toLowerCase() + '</option>').join('') +
            '</select></label>' +
            '<button type="button" class="reg-btn reg-btn-sec" id="reg-recarregar"><span class="material-icons-sharp" aria-hidden="true">refresh</span> Recarregar</button>' +
            '</div>' +
            '<label id="reg-foco-wrap" class="foco-opcao" style="display:none;"><input type="checkbox" id="reg-foco-only"><span id="reg-foco-label"></span></label>' +
            '<div id="reg-status" class="reg-msg" role="status"></div>' +
            '<div id="reg-resumo" class="reg-resumo"></div>' +
            '<div class="reg-tabela-wrap"><table class="reg-tabela"><thead><tr><th scope="col">Empresa</th>' +
            c.ESFERAS.map((e) => '<th scope="col">' + ESFERA_ROTULO[e] + '</th>').join('') +
            '<th scope="col">Envio</th></tr></thead><tbody id="reg-corpo"></tbody></table>' +
            '<p id="reg-vazio" class="reg-vazio" style="display:none"></p></div></div>';

        const mes = document.getElementById('reg-mes');
        mes.addEventListener('change', () => {
            if (!c.competenciaValida(mes.value)) { mes.value = estado.competencia; return; }
            estado.competencia = mes.value;
            estado.podeEditar = false;
            carregarCompetencia();
        });
        document.getElementById('reg-recarregar').addEventListener('click', carregarCompetencia);
        for (const id of ['reg-busca', 'reg-filtro', 'reg-foco-only']) {
            document.getElementById(id).addEventListener(id === 'reg-busca' ? 'input' : 'change', pintarTabela);
        }
        document.getElementById('reg-corpo').addEventListener('click', (e) => {
            const b = e.target.closest('.reg-cel-btn');
            if (b && !b.disabled) abrirModal(b.dataset.cnpj, b.dataset.orgao);
        });

        pintarFoco();
        if (typeof aoMudarEmpresa === 'function') {
            aoMudarEmpresa('reg-foco-wrap', () => { pintarFoco(); pintarTabela(); });
        }

        carregarContribuintes()
            .catch((e) => { estado.contribuintes = []; estado.erroCarga = 'Contribuintes indisponíveis (' + (e && e.message || e) + ').'; })
            .then(() => (estado.erroCarga ? (pintar(), null) : carregarCompetencia()));
    };
})();
