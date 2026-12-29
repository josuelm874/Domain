// Teste de 3 empresas, RODADA 1: sondagem.
//
// Para cada empresa x orgao (PGM, PGE, SEFAZ-CE), abre a pagina no Chromium,
// escolhe "CNPJ" quando a pagina pede o tipo de documento, procura o campo,
// consulta PGM e PGE, e olha se aparece captcha.
// NAO interpreta o resultado e NAO emite certidao: so grava o que viu para
// eu escrever os leitores na rodada 2.
//
// Regras: nunca resolve captcha; sem disfarce de navegador, sem troca de IP;
// uma consulta por vez com pausa. Sem login e sem certificado.
// CNPJ nunca vai para log nem para arquivo de resumo, JSON, HTML ou texto.

import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { base, digitos, mascara, ocultar, valido } from './lib/cnpj.mjs';
import { detectarCaptcha } from './lib/detectar-captcha.mjs';
import { ORGAOS, PORTAIS_PADRAO } from './lib/portais.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export async function lerEntrada(caminho) {
  let bruto;
  try {
    bruto = JSON.parse(await readFile(caminho, 'utf8'));
  } catch (erro) {
    throw new Error(`Não consegui ler o arquivo de entrada (${path.basename(caminho)}): ${erro.message}`);
  }
  const empresas = bruto?.empresas;
  if (!Array.isArray(empresas) || empresas.length < 1 || empresas.length > 5) {
    throw new Error('O campo "empresas" precisa ter de 1 a 5 itens.');
  }
  const vistos = new Set();
  for (const empresa of empresas) {
    const rotulo = String(empresa?.rotulo ?? '');
    if (!/^[a-z0-9_-]+$/i.test(rotulo)) {
      throw new Error('Cada empresa precisa de um "rotulo" só com letras, números, _ ou - (sem espaço).');
    }
    if (vistos.has(rotulo)) throw new Error(`Rótulo repetido: ${rotulo}`);
    vistos.add(rotulo);
    if (!valido(empresa.cnpj)) {
      throw new Error(`Empresa "${rotulo}": CNPJ inválido ou não preenchido.`);
    }
  }
  return empresas;
}

export async function lerPortais(caminho) {
  const portais = JSON.parse(JSON.stringify(PORTAIS_PADRAO));
  if (!caminho) return portais;
  const extra = JSON.parse(await readFile(caminho, 'utf8'));
  for (const orgao of ORGAOS) {
    if (extra?.[orgao]?.url) portais[orgao].url = String(extra[orgao].url);
  }
  return portais;
}

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function carimbo() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

// --- leitura da pagina ------------------------------------------------------

// Mede, com layout, se ha widget de captcha visivel na tela (checkbox, imagem).
// O selo pequeno do reCAPTCHA invisivel (.grecaptcha-badge) nao conta.
async function medirWidgets(page) {
  return page.evaluate(() => {
    const seletor = [
      '.g-recaptcha', '.h-captcha', '.cf-turnstile',
      'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="challenges.cloudflare.com"]',
    ].join(',');
    return [...document.querySelectorAll(seletor)].map((el) => {
      const r = el.getBoundingClientRect();
      const estilo = getComputedStyle(el);
      const oculto = estilo.visibility === 'hidden' || estilo.display === 'none' || Number(estilo.opacity) === 0;
      return {
        tag: el.tagName.toLowerCase(),
        classe: String(el.className || '').slice(0, 60),
        largura: Math.round(r.width),
        altura: Math.round(r.height),
        selo: Boolean(el.closest('.grecaptcha-badge')),
        visivel: !oculto && r.width >= 200 && r.height >= 50,
      };
    });
  }).catch(() => []);
}

async function lerPagina(page) {
  const html = await page.content().catch(() => '');
  const texto = await page.innerText('body').catch(() => '');
  const widgets = await medirWidgets(page);
  const widgetVisivel = widgets.some((w) => w.visivel && !w.selo);
  return { html, texto, widgets, widgetVisivel };
}

async function assentar(page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await dormir(1000);
}

// Tudo o que ajuda a ajustar o roteiro sem outra ida e volta: campos (visiveis
// ou nao), rotulos, rodas de escolha, selects e hosts de iframe. Nao grava
// valores digitados.
async function diagnosticar(page) {
  const quadros = [];
  for (const [n, frame] of page.frames().entries()) {
    const d = await frame.evaluate(() => {
      const visivel = (el) => {
        const r = el.getBoundingClientRect();
        const e = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && e.visibility !== 'hidden' && e.display !== 'none';
      };
      const rotuloDe = (el) => {
        const porFor = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
        const pai = el.closest('label');
        return ((porFor || pai)?.innerText || '').trim().slice(0, 80);
      };
      const inputs = [...document.querySelectorAll('input, textarea')].map((el) => ({
        tipo: (el.getAttribute('type') || el.tagName).toLowerCase(),
        name: el.name || '',
        id: el.id || '',
        placeholder: el.placeholder || '',
        maxlength: el.getAttribute('maxlength') || '',
        aria: el.getAttribute('aria-label') || '',
        rotulo: rotuloDe(el),
        visivel: visivel(el),
        desabilitado: Boolean(el.disabled),
        somente_leitura: Boolean(el.readOnly),
        marcado: ['radio', 'checkbox'].includes((el.getAttribute('type') || '').toLowerCase()) ? Boolean(el.checked) : null,
        valor_atributo: ['radio', 'checkbox'].includes((el.getAttribute('type') || '').toLowerCase()) ? (el.value || '').slice(0, 40) : '',
      }));
      const selects = [...document.querySelectorAll('select')].map((el) => ({
        name: el.name || '',
        id: el.id || '',
        rotulo: rotuloDe(el),
        visivel: visivel(el),
        desabilitado: Boolean(el.disabled),
        opcoes: [...el.options].map((o) => o.text.trim().slice(0, 40)).slice(0, 15),
      }));
      return { inputs, selects };
    }).catch(() => ({ inputs: [], selects: [] }));
    let host = '';
    try { host = new URL(frame.url()).host; } catch { host = ''; }
    quadros.push({ quadro: n, principal: frame === page.mainFrame(), host, ...d });
  }
  return quadros;
}

// --- escolha do tipo de documento (CPF x CNPJ) ------------------------------

// Procura, em cada quadro, um controle cujo texto seja exatamente "CNPJ":
// radio/checkbox, opcao de select, aba ou botao. Marca com data-reg-tipo.
async function localizarTipoCnpj(frame) {
  return frame.evaluate(() => {
    const ehCnpj = (t) => /^\s*cnpj\s*$/i.test(t || '');
    const visivel = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const e = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && e.visibility !== 'hidden' && e.display !== 'none';
    };
    const rotuloEl = (el) => (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null) || el.closest('label');
    const textoPerto = (el) => {
      const r = rotuloEl(el);
      if (r) return r.innerText;
      const irmao = el.nextSibling && el.nextSibling.nodeType === 3 ? el.nextSibling.textContent : (el.nextElementSibling?.innerText || '');
      return irmao;
    };

    let n = 0;
    // 1) radio / checkbox
    for (const el of document.querySelectorAll('input[type=radio], input[type=checkbox]')) {
      const rot = rotuloEl(el);
      const rotulos = [textoPerto(el), el.getAttribute('aria-label'), el.value];
      if (!rotulos.some(ehCnpj)) continue;
      if (!(visivel(el) || visivel(rot))) continue;
      el.setAttribute('data-reg-tipo', String(n));
      rot?.setAttribute('data-reg-tipo-rotulo', String(n));
      return { como: el.type, i: n, marcado: Boolean(el.checked), desabilitado: Boolean(el.disabled) };
    }
    // 2) select com opcao CNPJ
    for (const el of document.querySelectorAll('select')) {
      const idx = [...el.options].findIndex((o) => ehCnpj(o.text) || ehCnpj(o.value));
      if (idx < 0 || !visivel(el)) continue;
      el.setAttribute('data-reg-tipo', String(n));
      return { como: 'select', i: n, marcado: el.selectedIndex === idx, desabilitado: Boolean(el.disabled), opcao: idx };
    }
    // 3) aba, botao, link ou opcao personalizada com o texto exato CNPJ.
    // Rotulo (label) fica de fora: o de um campo de texto so diz o nome do campo.
    for (const el of document.querySelectorAll('[role=tab], [role=radio], [role=option], button, a')) {
      if (!ehCnpj(el.innerText) || !visivel(el)) continue;
      el.setAttribute('data-reg-tipo', String(n));
      const papel = el.getAttribute('role');
      const marcado = el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true';
      return { como: papel === 'tab' ? 'aba' : (papel || el.tagName.toLowerCase()), i: n, marcado, desabilitado: Boolean(el.disabled) };
    }
    return null;
  }).catch(() => null);
}

async function escolherTipoCnpj(page) {
  const registro = { achou: false, como: null, ja_marcado: false, acionado: false, erro: null };
  for (const [n, frame] of page.frames().entries()) {
    const alvo = await localizarTipoCnpj(frame);
    if (!alvo) continue;
    registro.achou = true;
    registro.como = alvo.como;
    registro.quadro = n;
    if (alvo.desabilitado) {
      registro.erro = 'controle desabilitado';
      return registro;
    }
    if (alvo.marcado) {
      registro.ja_marcado = true;
      return registro;
    }
    const controle = frame.locator('[data-reg-tipo="0"]');
    try {
      if (alvo.como === 'select') {
        await controle.selectOption({ index: alvo.opcao }, { timeout: 5000 });
      } else if (alvo.como === 'radio' || alvo.como === 'checkbox') {
        try {
          await controle.check({ timeout: 3000 });
        } catch {
          await frame.locator('[data-reg-tipo-rotulo="0"]').click({ timeout: 3000 });
        }
      } else {
        await controle.click({ timeout: 5000 });
      }
      registro.acionado = true;
      await assentar(page);
    } catch (erro) {
      registro.erro = String(erro?.message || erro).split('\n')[0];
    }
    return registro;
  }
  return registro;
}

// --- campo do CNPJ ----------------------------------------------------------

async function acharCampoNoQuadro(frame) {
  return frame.evaluate(() => {
    const re = /cnpj|cpf|documento|inscri/i;
    const visiveis = [...document.querySelectorAll('input')].filter((el) => {
      const tipo = (el.getAttribute('type') || 'text').toLowerCase();
      if (!['text', 'tel', 'search', 'number'].includes(tipo)) return false;
      if (el.disabled || el.readOnly) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const rotuloDe = (el) => {
      const porFor = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      const pai = el.closest('label');
      return ((porFor || pai)?.innerText || '').trim().slice(0, 80);
    };
    const info = visiveis.map((el, i) => {
      el.setAttribute('data-reg-campo', String(i));
      return {
        i,
        name: el.name || '',
        id: el.id || '',
        placeholder: el.placeholder || '',
        aria: el.getAttribute('aria-label') || '',
        rotulo: rotuloDe(el),
      };
    });
    const candidatos = info.filter((c) => re.test(`${c.name} ${c.id} ${c.placeholder} ${c.aria} ${c.rotulo}`));
    return { total: info.length, candidatos, todos: info };
  }).catch(() => ({ total: 0, candidatos: [], todos: [] }));
}

// Olha o quadro principal e os iframes. Usa o campo cujo rotulo cita CNPJ/CPF/
// documento, ou o unico campo de texto visivel de todos os quadros.
async function acharCampo(page) {
  const quadros = [];
  for (const [n, frame] of page.frames().entries()) {
    quadros.push({ n, frame, ...(await acharCampoNoQuadro(frame)) });
  }
  const total = quadros.reduce((soma, q) => soma + q.total, 0);
  const todos = quadros.flatMap((q) => q.todos.map((c) => ({ ...c, quadro: q.n })));
  const comCandidato = quadros.filter((q) => q.candidatos.length > 0);
  const nCandidatos = comCandidato.reduce((soma, q) => soma + q.candidatos.length, 0);

  let escolhido = null;
  let por = null;
  if (nCandidatos === 1) {
    const q = comCandidato[0];
    escolhido = { frame: q.frame, quadro: q.n, i: q.candidatos[0].i };
    por = 'rotulo';
  } else if (nCandidatos === 0 && total === 1) {
    const q = quadros.find((x) => x.total === 1);
    escolhido = { frame: q.frame, quadro: q.n, i: q.todos[0].i };
    por = 'unico';
  }
  return { total, candidatos: comCandidato.flatMap((q) => q.candidatos.map((c) => ({ ...c, quadro: q.n }))), todos, escolhido, por };
}

async function listarBotoes(frame) {
  return frame.evaluate(() => {
    const els = [...document.querySelectorAll('button, input[type=submit], input[type=button], a[role=button]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.disabled;
      });
    return els.map((el, i) => {
      el.setAttribute('data-reg-botao', String(i));
      return { i, texto: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 60) };
    });
  }).catch(() => []);
}

// Nunca "emitir" aqui: PGM e PGE so consultam, e a emissao e da rodada 2.
const BOTAO_CONSULTA = /consultar|pesquisar|buscar|verificar/i;

// --- uma consulta -----------------------------------------------------------

async function sondarUm({ context, empresa, orgao, portal, pasta, ocultarTexto }) {
  const inicio = Date.now();
  const nomeBase = `${empresa.rotulo}-${orgao}`;
  const res = {
    rotulo: empresa.rotulo,
    orgao,
    portal: portal.nome,
    status: 'ERRO',
    url_inicial: portal.url,
    url_final: '',
    duracao_ms: 0,
    captcha: { detectado: false, desafio: [], presenca: [], marcadores: [] },
    widgets: [],
    tipo_documento: { achou: false, como: null, ja_marcado: false, acionado: false, erro: null },
    campo: { por: null, total: 0, candidatos: [], todos: [] },
    botoes: [],
    diagnostico_inicial: [],
    diagnostico_apos_tipo: null,
    erro: null,
  };
  const page = await context.newPage();

  const capturar = async () => {
    const leitura = await lerPagina(page);
    res.url_final = ocultarTexto(page.url());
    res.widgets = leitura.widgets;
    await page.screenshot({ path: path.join(pasta, `${nomeBase}.png`), fullPage: true }).catch(() => {});
    await writeFile(path.join(pasta, `${nomeBase}.html`), ocultarTexto(leitura.html), 'utf8');
    await writeFile(path.join(pasta, `${nomeBase}.txt`), ocultarTexto(leitura.texto).slice(0, 20000), 'utf8');
  };

  // Desafio: para o orgao. Presenca: so registra e segue.
  // A presenca vista na pagina do formulario conta mesmo que a pagina do
  // resultado nao a tenha mais: por isso a presenca se acumula.
  const olharCaptcha = async () => {
    const leitura = await lerPagina(page);
    const agora = detectarCaptcha(leitura);
    const presenca = [...new Set([...res.captcha.presenca, ...agora.presenca])];
    res.captcha = {
      detectado: agora.detectado,
      desafio: agora.desafio,
      presenca,
      marcadores: [...agora.desafio, ...presenca],
    };
    res.widgets = leitura.widgets;
    return res.captcha.detectado;
  };

  try {
    try {
      await page.goto(portal.url, { timeout: 30000, waitUntil: 'domcontentloaded' });
    } catch (erro) {
      const msg = String(erro?.message || erro).split('\n')[0];
      res.status = /ERR_CERT|SSL|TLS|certificate/i.test(msg) ? 'ERRO_TLS' : 'ERRO_REDE';
      res.erro = ocultarTexto(msg);
      return res;
    }
    await assentar(page);

    if (await olharCaptcha()) {
      res.status = 'CAPTCHA';
      res.diagnostico_inicial = await diagnosticar(page);
      await capturar();
      return res;
    }

    res.diagnostico_inicial = await diagnosticar(page);

    // Primeiro o tipo de documento (CPF x CNPJ), depois o campo.
    res.tipo_documento = await escolherTipoCnpj(page);
    if (res.tipo_documento.acionado) res.diagnostico_apos_tipo = await diagnosticar(page);
    if (await olharCaptcha()) {
      res.status = 'CAPTCHA';
      await capturar();
      return res;
    }

    const campo = await acharCampo(page);
    res.campo = { por: campo.por, total: campo.total, candidatos: campo.candidatos, todos: campo.todos };
    const escolhido = campo.escolhido;
    const valor = portal.valor === 'base' ? base(empresa.cnpj) : digitos(empresa.cnpj);

    // SEFAZ: digita para ver se o campo habilita, mas nunca envia.
    if (!portal.consulta) {
      if (escolhido && portal.digitar) {
        await escolhido.frame.locator(`[data-reg-campo="${escolhido.i}"]`).fill(valor).catch((erro) => {
          res.erro = ocultarTexto(String(erro?.message || erro).split('\n')[0]);
        });
        await dormir(800);
      }
      res.status = (await olharCaptcha()) ? 'CAPTCHA' : 'PAGINA_ABERTA';
      await capturar();
      return res;
    }

    if (!escolhido) {
      res.status = 'SEM_CAMPO';
      await capturar();
      return res;
    }

    await escolhido.frame.locator(`[data-reg-campo="${escolhido.i}"]`).fill(valor);

    res.botoes = await listarBotoes(escolhido.frame);
    const botao = res.botoes.find((b) => BOTAO_CONSULTA.test(b.texto));
    if (!botao) {
      res.status = 'SEM_BOTAO';
      await capturar();
      return res;
    }
    await Promise.all([
      page.waitForLoadState('domcontentloaded').catch(() => {}),
      escolhido.frame.locator(`[data-reg-botao="${botao.i}"]`).click(),
    ]);
    await assentar(page);

    res.status = (await olharCaptcha()) ? 'CAPTCHA' : 'CONSULTADO';
    await capturar();
    return res;
  } catch (erro) {
    res.status = 'ERRO';
    res.erro = ocultarTexto(String(erro?.message || erro).split('\n')[0]);
    return res;
  } finally {
    res.duracao_ms = Date.now() - inicio;
    await page.close().catch(() => {});
  }
}

// --- resumo -----------------------------------------------------------------

function montarResumo(resultados, pasta) {
  const linhas = [
    `# Sondagem — rodada 1 (${path.basename(pasta)})`,
    '',
    'Só leitura: nada foi emitido. Empresas aparecem pelo rótulo, sem CNPJ.',
    '',
    '| Empresa | Órgão | Status | Desafio | Presença | Documento | Campo | Tempo (ms) |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const r of resultados) {
    const desafio = r.captcha.desafio.length ? r.captcha.desafio.join(', ') : '-';
    const presenca = r.captcha.presenca.length ? r.captcha.presenca.join(', ') : '-';
    const t = r.tipo_documento;
    let documento = '-';
    if (t.achou) documento = t.erro ? `${t.como}: ${t.erro}` : (t.ja_marcado ? `${t.como} (já marcado)` : `${t.como} (marcado)`);
    const campo = r.campo.por ? r.campo.por : (r.campo.total ? `${r.campo.total} campos, nenhum claro` : '-');
    linhas.push(`| ${r.rotulo} | ${r.portal} | ${r.status} | ${desafio} | ${presenca} | ${documento} | ${campo} | ${r.duracao_ms} |`);
  }
  linhas.push(
    '',
    'Status: CONSULTADO = consultou sem desafio (o resultado ainda não foi interpretado); PAGINA_ABERTA = SEFAZ carregou sem desafio, sem emitir e sem enviar; CAPTCHA = apareceu desafio e o programa parou; ERRO_TLS / ERRO_REDE = a página não abriu; SEM_CAMPO / SEM_BOTAO = não achei o campo do CNPJ ou o botão de consultar.',
    '',
    'Desafio = algo na tela pedindo prova de que é humano (o programa para). Presença = só há script ou selo de captcha na página; isso NÃO aprova nem reprova: o que vale é o que a consulta devolver. Documento = se a página pedia escolher CNPJ (e não CPF) antes de digitar.',
    '',
    'Os arquivos .png mostram o CNPJ na tela. Não envie prints sem cobrir. Os .html e .txt já saem com o CNPJ trocado por [CNPJ], mas podem trazer a razão social.',
  );
  return `${linhas.join('\n')}\n`;
}

export async function executar({ entrada, saida, portais, pausaS = 8, oculto = false, log = console.log }) {
  const empresas = await lerEntrada(entrada);
  const pasta = path.join(saida, carimbo());
  await mkdir(pasta, { recursive: true });

  let browser;
  try {
    browser = await chromium.launch({ headless: oculto });
  } catch (erro) {
    throw new Error(`Não consegui abrir o Chromium: ${String(erro?.message || erro).split('\n')[0]}. Rode: npx playwright install chromium`);
  }

  const resultados = [];
  try {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 900 } });
    let primeira = true;
    for (const empresa of empresas) {
      for (const orgao of ORGAOS) {
        if (!primeira && pausaS > 0) await dormir(pausaS * 1000);
        primeira = false;
        const ocultarTexto = (texto) => ocultar(texto, empresa.cnpj);
        const r = await sondarUm({ context, empresa, orgao, portal: portais[orgao], pasta, ocultarTexto });
        await writeFile(path.join(pasta, `${empresa.rotulo}-${orgao}.json`), `${ocultarTexto(JSON.stringify(r, null, 2))}\n`, 'utf8');
        resultados.push(r);
        log(`${empresa.rotulo} / ${portais[orgao].nome} (${mascara(empresa.cnpj)}): ${r.status}`);
      }
    }
  } finally {
    await browser.close();
  }

  await writeFile(path.join(pasta, 'resumo.md'), montarResumo(resultados, pasta), 'utf8');
  return { pasta, resultados };
}

function lerArgs(argv) {
  const opcoes = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--oculto') opcoes.oculto = true;
    else if (a.startsWith('--')) opcoes[a.slice(2)] = argv[(i += 1)];
  }
  return opcoes;
}

async function principal() {
  const o = lerArgs(process.argv.slice(2));
  try {
    const portais = await lerPortais(o.portais);
    const { pasta, resultados } = await executar({
      entrada: o.entrada || path.join(AQUI, 'entrada.local.json'),
      saida: o.saida || path.join(AQUI, 'saida'),
      portais,
      pausaS: o.pausa === undefined ? 8 : Number(o.pausa),
      oculto: Boolean(o.oculto),
    });
    const captchas = resultados.filter((r) => r.status === 'CAPTCHA').length;
    const presencas = resultados.filter((r) => r.captcha.presenca.length > 0).length;
    console.log(`\nPronto. Resumo em: ${path.join(pasta, 'resumo.md')}`);
    console.log(captchas ? `Atenção: ${captchas} consulta(s) com desafio. O programa não resolve captcha.` : 'Nenhum desafio de captcha detectado.');
    if (presencas) console.log(`${presencas} página(s) trazem script de captcha (presença): isso não é desafio, mas fica registrado no resumo.`);
  } catch (erro) {
    console.error(`Erro: ${erro.message}`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await principal();
}
