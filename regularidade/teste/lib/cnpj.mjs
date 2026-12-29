// CNPJ: so digitos, base de 8, validacao e mascara para log.
// Espelha `cnpjDigitos` de assets/js/regularidade-core.js, sem importar o app.

export function digitos(valor) {
  return String(valor ?? '').replace(/\D/g, '');
}

export function base(valor) {
  return digitos(valor).slice(0, 8);
}

export function valido(valor) {
  const d = digitos(valor);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n) => {
    const pesos = n === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < n; i += 1) soma += Number(d[i]) * pesos[i];
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

// Para log: nunca o CNPJ inteiro.
export function mascara(valor) {
  const d = digitos(valor);
  return d.length === 14 ? `**.***.***/****-${d.slice(12)}` : '***';
}

function escapar(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

// Troca o CNPJ (formatado ou nao) e a base por marcadores. Serve para o que
// vai a arquivo de resumo/JSON/HTML. Pode mascarar a mais (8 digitos iguais
// em outro lugar), o que e o lado seguro.
export function ocultar(texto, cnpj) {
  const d = digitos(cnpj);
  if (d.length !== 14) return String(texto ?? '');
  const b = d.slice(0, 8);
  const completoFmt = `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  const baseFmt = `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}`;
  return String(texto ?? '')
    .replace(new RegExp(escapar(completoFmt), 'g'), '[CNPJ]')
    .replace(new RegExp(escapar(d), 'g'), '[CNPJ]')
    .replace(new RegExp(escapar(baseFmt), 'g'), '[BASE-CNPJ]')
    .replace(new RegExp(escapar(b), 'g'), '[BASE-CNPJ]');
}
