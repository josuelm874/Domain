// Portais do teste. Todos publicos, sem login e sem certificado.
// `valor`: o que se digita no campo (CNPJ de 14 digitos ou so a base de 8).
// `consulta`: false = so abrir a pagina e olhar se ha desafio, sem emitir nada.
//
// URLs vindas do relato do usuario (docs/regularidade/portais.md), nao
// verificadas nos portais reais.

export const PORTAIS_PADRAO = {
  pgm: {
    nome: 'PGM',
    url: 'https://portal.pgm.fortaleza.ce.gov.br/consultar/debitos/em_aberto',
    valor: 'cnpj',
    consulta: true,
  },
  pge: {
    nome: 'PGE',
    url: 'https://portaldocontribuinte.pge.ce.gov.br/consulta',
    valor: 'base',
    consulta: true,
  },
  sefaz: {
    nome: 'SEFAZ-CE',
    url: 'https://consultapublica.sefaz.ce.gov.br/certidaonegativa/preparar-validacao',
    valor: 'cnpj',
    consulta: false,
    // Digita o CNPJ no campo (para ver se habilita), mas nunca clica em nada que envie.
    digitar: true,
  },
};

export const ORGAOS = Object.keys(PORTAIS_PADRAO);
