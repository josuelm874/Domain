// Roda o roteiro de sondagem contra portais FALSOS servidos em 127.0.0.1.
// Prova a logica (acha campo, consulta, para no captcha, trata erro de rede,
// nao vaza CNPJ). NAO prova nada sobre PGM, PGE ou SEFAZ reais.

import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { executar, lerEntrada } from '../teste.mjs';
import { PORTAIS_PADRAO } from '../lib/portais.mjs';

const CNPJ = '11222333000181';
const CNPJ_FMT = '11.222.333/0001-81';

const FORM = (destino) => `<!doctype html><html><body>
<h1>Consulta</h1>
<label for="c">CNPJ</label><input id="c" name="cnpj" type="text">
<button onclick="location.href='${destino}?doc='+encodeURIComponent(document.getElementById('c').value)">Consultar</button>
</body></html>`;

const DESAFIO = `<html><body><form method="post">
<div>Esta verificação protege o site contra acessos automatizados.</div>
<div>Digite o novo código exibido na imagem:</div>
<input type = "text" id="ans" name = "answer" value = "" />
<button type="submit">submit</button></form></body></html>`;

const acessos = [];
const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  acessos.push({ caminho: url.pathname, doc: url.searchParams.get('doc') });
  if (url.pathname === '/quebrado') return req.socket.destroy();
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (url.pathname === '/form') return res.end(FORM('/resultado'));
  if (url.pathname === '/form-desafio') return res.end(FORM('/desafio'));
  if (url.pathname === '/desafio') return res.end(DESAFIO);
  if (url.pathname === '/resultado') {
    return res.end(`<html><body><p>Nenhum débito encontrado para o documento ${url.searchParams.get('doc')}.</p></body></html>`);
  }
  res.statusCode = 404;
  return res.end('nao existe');
});
await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
const origem = `http://127.0.0.1:${servidor.address().port}`;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'reg-teste-'));
const entrada = path.join(tmp, 'entrada.local.json');
await writeFile(entrada, JSON.stringify({ empresas: [{ rotulo: 'limpa', cnpj: CNPJ_FMT, esperado: {} }] }), 'utf8');

const portais = (pgm, pge, sefaz) => {
  const p = JSON.parse(JSON.stringify(PORTAIS_PADRAO));
  p.pgm.url = `${origem}${pgm}`;
  p.pge.url = `${origem}${pge}`;
  p.sefaz.url = `${origem}${sefaz}`;
  return p;
};

const logs = [];
const log = (linha) => logs.push(linha);

async function rodar(p) {
  acessos.length = 0;
  const saida = path.join(tmp, 'saida');
  return executar({ entrada, saida, portais: p, pausaS: 0, oculto: true, log });
}

const status = (r) => Object.fromEntries(r.resultados.map((x) => [x.orgao, x.status]));

try {
  // Rodada A: consulta ok, erro de rede, desafio ja ao carregar.
  const a = await rodar(portais('/form', '/quebrado', '/desafio'));
  assert.deepEqual(status(a), { pgm: 'CONSULTADO', pge: 'ERRO_REDE', sefaz: 'CAPTCHA' });
  const docPgm = acessos.find((x) => x.caminho === '/resultado');
  assert.equal(docPgm?.doc, CNPJ, 'PGM recebe o CNPJ de 14 digitos');
  const sefaz = a.resultados.find((x) => x.orgao === 'sefaz');
  assert.ok(sefaz.captcha.marcadores.includes('campo_answer'));

  // Rodada B: PGE recebe so a base; SEFAZ so abre a pagina, sem consultar.
  const b = await rodar(portais('/form', '/form', '/form'));
  assert.deepEqual(status(b), { pgm: 'CONSULTADO', pge: 'CONSULTADO', sefaz: 'PAGINA_ABERTA' });
  const docs = acessos.filter((x) => x.caminho === '/resultado').map((x) => x.doc);
  assert.deepEqual(docs, [CNPJ, '11222333'], 'PGM 14 digitos, PGE base de 8; SEFAZ nao consulta');

  // Rodada C: desafio so depois do clique, e desafio ao carregar.
  const c = await rodar(portais('/desafio', '/form-desafio', '/form'));
  assert.deepEqual(status(c), { pgm: 'CAPTCHA', pge: 'CAPTCHA', sefaz: 'PAGINA_ABERTA' });

  // Arquivos esperados e nenhum CNPJ em texto.
  const pasta = c.pasta;
  const arquivos = await readdir(pasta);
  for (const nome of ['resumo.md', 'limpa-pgm.json', 'limpa-pge.png', 'limpa-pge.html', 'limpa-pge.txt']) {
    assert.ok(arquivos.includes(nome), `faltou ${nome}`);
  }
  const resumo = await readFile(path.join(pasta, 'resumo.md'), 'utf8');
  assert.match(resumo, /\| limpa \| PGE \| CAPTCHA \|/);

  const textos = [];
  for (const rodada of [a, b, c]) {
    for (const nome of await readdir(rodada.pasta)) {
      if (/\.(md|json|html|txt)$/.test(nome)) textos.push([nome, await readFile(path.join(rodada.pasta, nome), 'utf8')]);
    }
  }
  for (const [nome, texto] of textos) {
    assert.ok(!texto.includes(CNPJ), `CNPJ em ${nome}`);
    assert.ok(!texto.includes(CNPJ_FMT), `CNPJ formatado em ${nome}`);
    assert.ok(!texto.includes('11222333'), `base do CNPJ em ${nome}`);
  }
  const eco = textos.find(([nome]) => nome === 'limpa-pgm.html')?.[1] ?? '';
  assert.ok(eco.includes('[CNPJ]') || eco.includes('[BASE-CNPJ]'), 'eco do CNPJ deve sair mascarado');
  assert.ok(logs.every((linha) => !linha.includes('11222333')), 'log nao pode ter CNPJ');
  assert.ok(logs.some((linha) => linha.includes('**.***.***/****-81')));

  // Entrada com CNPJ nao preenchido: erro claro, sem CNPJ na mensagem.
  const ruim = path.join(tmp, 'ruim.json');
  await writeFile(ruim, JSON.stringify({ empresas: [{ rotulo: 'limpa', cnpj: 'PREENCHER_14_DIGITOS' }] }), 'utf8');
  await assert.rejects(() => lerEntrada(ruim), /limpa.*CNPJ inválido ou não preenchido/);
  await writeFile(ruim, JSON.stringify({ empresas: [{ rotulo: 'a b', cnpj: CNPJ }] }), 'utf8');
  await assert.rejects(() => lerEntrada(ruim), /rotulo/);
  await writeFile(ruim, JSON.stringify({ empresas: [] }), 'utf8');
  await assert.rejects(() => lerEntrada(ruim), /1 a 5/);

  console.log('roteiro-falso: ok');
} finally {
  servidor.close();
  await rm(tmp, { recursive: true, force: true });
}
