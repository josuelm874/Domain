// Reconhece pagina de desafio/captcha. Funcao pura: recebe o HTML e o texto
// visivel e devolve quais marcadores apareceram, em dois niveis:
//
//  - desafio: ha um desafio na tela (texto anti-automacao, codigo na imagem,
//    campo "answer", a palavra captcha no texto visivel). O roteiro PARA
//    aquele orgao e registra CAPTCHA.
//  - presenca: so ha script ou iframe de reCAPTCHA/hCaptcha/Turnstile no HTML.
//    Pode ser captcha invisivel que so barra no envio, ou so um script
//    carregado. O roteiro registra e SEGUE; quem decide e o resultado da
//    consulta (rodada 2). Presenca nao aprova nada.
//
// Regra do projeto: captcha NAO e resolvido por programa.

const DESAFIO = [
  ['texto_anti_automacao', 'texto', /protege o site contra acessos automatizados/i],
  ['codigo_na_imagem', 'texto', /digite o (novo )?c[oó]digo exibido na imagem/i],
  ['palavra_captcha', 'texto', /captcha/i],
  ['campo_answer', 'html', /<input[^>]*\bname\s*=\s*["']?answer["']?[\s>/"']/i],
];

const PRESENCA = [
  ['recaptcha', 'html', /(g-recaptcha|google\.com\/recaptcha|recaptcha\/api)/i],
  ['hcaptcha', 'html', /(h-captcha|hcaptcha\.com)/i],
  ['turnstile', 'html', /(cf-turnstile|challenges\.cloudflare\.com)/i],
];

function achar(lista, html, texto) {
  const achados = [];
  for (const [nome, onde, regex] of lista) {
    const alvo = onde === 'texto' ? String(texto) : String(html);
    if (regex.test(alvo)) achados.push(nome);
  }
  return achados;
}

// widgetVisivel: o navegador achou um widget de captcha (checkbox, imagem)
// visivel na tela, fora o selo pequeno do reCAPTCHA invisivel. Quem mede isso
// e o roteiro (precisa de layout); aqui so entra como entrada.
export function detectarCaptcha({ html = '', texto = '', widgetVisivel = false } = {}) {
  const desafio = achar(DESAFIO, html, texto);
  if (widgetVisivel) desafio.push('widget_visivel');
  const presenca = achar(PRESENCA, html, texto);
  return {
    detectado: desafio.length > 0,
    desafio,
    presenca,
    marcadores: [...desafio, ...presenca],
  };
}
