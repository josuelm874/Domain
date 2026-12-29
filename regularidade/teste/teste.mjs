// Teste de 3 empresas, RODADA 1: sondagem.
//
// Para cada empresa x orgao (PGM, PGE, SEFAZ-CE), abre a pagina no Chromium,
// procura o campo do CNPJ, consulta PGM e PGE, e olha se aparece captcha.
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

async function lerPagina(page) {
  const html = await page.content().catch(() => '');
  const texto = await page.innerText('body').catch(() => '');
  return { html, texto };
}

async function assentar(page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await dormir(1000);
}

async function acharCampo(page) {
  return page.evaluate(() => {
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
  });
}

async function listarBotoes(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('button, input[type=submit], input[type=button], a[role=button]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.disabled;
      });
    return els.map((el, i) => {
      el.setAttribute('data-reg-botao', String(i));
      return { i, texto: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 60) };
    });
  });
}

// Nunca "emitir" aqui: PGM e PGE so consultam, e a emissao e da rodada 2.
const BOTAO_CONSULTA = /consultar|pesquisar|buscar|verificar/i;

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
    captcha: { detectado: false, marcadores: [] },
    campo: { por: null, total: 0, candidatos: [], todos: [] },
    botoes: [],
    erro: null,
  };
  const page = await context.newPage();
  let ultima = { html: '', texto: '' };

  const capturar = async () => {
    ultima = await lerPagina(page);
    res.url_final = ocultarTexto(page.url());
    await page.screenshot({ path: path.join(pasta, `${nomeBase}.png`), fullPage: true }).catch(() => {});
    await writeFile(path.join(pasta, `${nomeBase}.html`), ocultarTexto(ultima.html), 'utf8');
    await writeFile(path.join(pasta, `${nomeBase}.txt`), ocultarTexto(ultima.texto).slice(0, 20000), 'utf8');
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

    let leitura = await lerPagina(page);
    let cap = detectarCaptcha(leitura);
    if (cap.detectado) {
      res.captcha = cap;
      res.status = 'CAPTCHA';
      await capturar();
      return res;
    }

    const campo = await acharCampo(page);
    res.campo.total = campo.total;
    res.campo.candidatos = campo.candidatos;
    res.campo.todos = campo.todos;

    if (!portal.consulta) {
      res.status = 'PAGINA_ABERTA';
      await capturar();
      return res;
    }

    let escolhido = null;
    if (campo.candidatos.length === 1) {
      escolhido = campo.candidatos[0];
      res.campo.por = 'rotulo';
    } else if (campo.candidatos.length === 0 && campo.total === 1) {
      escolhido = campo.todos[0];
      res.campo.por = 'unico';
    }
    if (!escolhido) {
      res.status = 'SEM_CAMPO';
      await capturar();
      return res;
    }

    const valor = portal.valor === 'base' ? base(empresa.cnpj) : digitos(empresa.cnpj);
    await page.locator(`[data-reg-campo="${escolhido.i}"]`).fill(valor);

    res.botoes = await listarBotoes(page);
    const botao = res.botoes.find((b) => BOTAO_CONSULTA.test(b.texto));
    if (!botao) {
      res.status = 'SEM_BOTAO';
      await capturar();
      return res;
    }
    await Promise.all([
      page.waitForLoadState('domcontentloaded').catch(() => {}),
      page.locator(`[data-reg-botao="${botao.i}"]`).click(),
    ]);
    await assentar(page);

    leitura = await lerPagina(page);
    cap = detectarCaptcha(leitura);
    res.captcha = cap;
    res.status = cap.detectado ? 'CAPTCHA' : 'CONSULTADO';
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

function montarResumo(resultados, pasta) {
  const linhas = [
    `# Sondagem — rodada 1 (${path.basename(pasta)})`,
    '',
    'Só leitura: nada foi emitido. Empresas aparecem pelo rótulo, sem CNPJ.',
    '',
    '| Empresa | Órgão | Status | Captcha | Campo CNPJ | Tempo (ms) |',
    '|---|---|---|---|---|---|',
  ];
  for (const r of resultados) {
    const captcha = r.captcha.detectado ? r.captcha.marcadores.join(', ') : '-';
    const campo = r.campo.por ? r.campo.por : (r.campo.total ? `${r.campo.total} campos, nenhum claro` : '-');
    linhas.push(`| ${r.rotulo} | ${r.portal} | ${r.status} | ${captcha} | ${campo} | ${r.duracao_ms} |`);
  }
  linhas.push(
    '',
    'Status: CONSULTADO = consultou sem desafio (o resultado ainda não foi interpretado); PAGINA_ABERTA = SEFAZ carregou sem desafio, sem emitir; CAPTCHA = apareceu desafio e o programa parou; ERRO_TLS / ERRO_REDE = a página não abriu; SEM_CAMPO / SEM_BOTAO = não achei o campo do CNPJ ou o botão de consultar.',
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
    console.log(`\nPronto. Resumo em: ${path.join(pasta, 'resumo.md')}`);
    console.log(captchas ? `Atenção: ${captchas} consulta(s) com captcha. O programa não resolve captcha.` : 'Nenhum captcha detectado.');
  } catch (erro) {
    console.error(`Erro: ${erro.message}`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await principal();
}
