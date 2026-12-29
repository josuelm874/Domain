// Reconhece pagina de desafio/captcha. Funcao pura: recebe o HTML e o texto
// visivel e devolve quais marcadores apareceram.
//
// Regra do projeto: captcha NAO e resolvido por programa. Ao detectar, o
// roteiro para aquele orgao e registra CAPTCHA.
//
// Errar para o lado da cautela: marcador a mais vira CAPTCHA (e o humano
// olha), marcador a menos deixaria o robo seguir cegamente.

const MARCADORES = [
  // Texto visivel
  ['texto_anti_automacao', 'texto', /protege o site contra acessos automatizados/i],
  ['codigo_na_imagem', 'texto', /digite o (novo )?c[oó]digo exibido na imagem/i],
  ['palavra_captcha', 'texto', /captcha/i],
  // Marcacao
  ['campo_answer', 'html', /<input[^>]*\bname\s*=\s*["']?answer["']?[\s>/"']/i],
  ['recaptcha', 'html', /(g-recaptcha|google\.com\/recaptcha|recaptcha\/api)/i],
  ['hcaptcha', 'html', /(h-captcha|hcaptcha\.com)/i],
  ['turnstile', 'html', /(cf-turnstile|challenges\.cloudflare\.com)/i],
];

export function detectarCaptcha({ html = '', texto = '' } = {}) {
  const marcadores = [];
  for (const [nome, onde, regex] of MARCADORES) {
    const alvo = onde === 'texto' ? String(texto) : String(html);
    if (regex.test(alvo)) marcadores.push(nome);
  }
  return { detectado: marcadores.length > 0, marcadores };
}
