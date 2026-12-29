import assert from 'node:assert/strict';
import { detectarCaptcha } from '../lib/detectar-captcha.mjs';

// Pagina de desafio vista em 2026-12-29 ao abrir a URL da SEFAZ-CE a partir de
// um servidor (nao de um navegador do escritorio). Reproduzida sem o "Support ID".
const HTML_DESAFIO = `<html><head><title></title></head><body>
<noscript>Please enable JavaScript to view the page content.</noscript>
<form method="post"><div>Resposta incorreta. Por favor, tente novamente.</div>
<div>Esta verificação protege o site contra acessos automatizados.</div>
<div>Digite o novo código exibido na imagem:</div>
<input type = "text" id="ans" name = "answer" value = "" />
<button type="submit">submit</button></form></body></html>`;
const TEXTO_DESAFIO = 'Resposta incorreta. Por favor, tente novamente. Esta verificação protege o site contra acessos automatizados. Digite o novo código exibido na imagem: submit';

const d = detectarCaptcha({ html: HTML_DESAFIO, texto: TEXTO_DESAFIO });
assert.equal(d.detectado, true);
for (const m of ['texto_anti_automacao', 'codigo_na_imagem', 'campo_answer']) {
  assert.ok(d.marcadores.includes(m), `faltou marcador ${m}: ${d.marcadores}`);
}

// So a marcacao, sem texto visivel: o campo "answer" basta para parar.
assert.equal(detectarCaptcha({ html: HTML_DESAFIO, texto: '' }).detectado, true);
// So o texto, sem marcacao.
assert.equal(detectarCaptcha({ html: '', texto: TEXTO_DESAFIO }).detectado, true);

// Provedores conhecidos.
assert.ok(detectarCaptcha({ html: '<div class="g-recaptcha" data-sitekey="x"></div>' }).marcadores.includes('recaptcha'));
assert.ok(detectarCaptcha({ html: '<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe>' }).detectado);
assert.ok(detectarCaptcha({ html: '<div class="h-captcha"></div>' }).marcadores.includes('hcaptcha'));
assert.ok(detectarCaptcha({ html: '<div class="cf-turnstile"></div>' }).marcadores.includes('turnstile'));
assert.ok(detectarCaptcha({ texto: 'Resolva o CAPTCHA para continuar' }).marcadores.includes('palavra_captcha'));

// Pagina normal de consulta: nada detectado.
const normal = detectarCaptcha({
  html: '<form><label for="c">CNPJ</label><input id="c" name="cnpj"><button>Consultar</button></form>',
  texto: 'Consulta de débitos CNPJ Consultar',
});
assert.deepEqual(normal, { detectado: false, marcadores: [] });

// Sem argumentos nao quebra.
assert.deepEqual(detectarCaptcha(), { detectado: false, marcadores: [] });

console.log('detectar-captcha: ok');
