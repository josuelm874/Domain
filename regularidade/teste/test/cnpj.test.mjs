import assert from 'node:assert/strict';
import { base, digitos, mascara, ocultar, valido } from '../lib/cnpj.mjs';

// 11.222.333/0001-81 e o CNPJ de exemplo usado em validadores (dv correto).
const CNPJ = '11.222.333/0001-81';

assert.equal(digitos(CNPJ), '11222333000181');
assert.equal(digitos(null), '');
assert.equal(base(CNPJ), '11222333');

assert.equal(valido(CNPJ), true);
assert.equal(valido('11222333000181'), true);
assert.equal(valido('11222333000182'), false, 'dv errado');
assert.equal(valido('00000000000000'), false, 'todos iguais');
assert.equal(valido('1122233300018'), false, '13 digitos');
assert.equal(valido('PREENCHER_14_DIGITOS'), false);
assert.equal(valido(''), false);

assert.equal(mascara(CNPJ), '**.***.***/****-81');
assert.equal(mascara('123'), '***');
assert.ok(!mascara(CNPJ).includes('11222333'));

// ocultar: formatado, so digitos e base, em qualquer lugar do texto.
const texto = `Empresa ${CNPJ} / doc=11222333000181 / base 11.222.333 e 11222333 / outro 99999999000199`;
const limpo = ocultar(texto, CNPJ);
assert.ok(!limpo.includes('11222333'), limpo);
assert.ok(!limpo.includes('000181'), limpo);
assert.ok(limpo.includes('[CNPJ]'));
assert.ok(limpo.includes('[BASE-CNPJ]'));
assert.ok(limpo.includes('99999999000199'), 'outro CNPJ nao deve sumir');

// CNPJ invalido: devolve o texto como veio (nao ha o que ocultar com seguranca).
assert.equal(ocultar('abc', '123'), 'abc');

console.log('cnpj: ok');
