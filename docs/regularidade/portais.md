# Regularidade fiscal — mapa dos portais (Fase 0)

Objetivo: descobrir, **medindo**, o que cada portal exige antes de escrever qualquer robô.
Preencha com o que você vê ao consultar manualmente. Onde não souber, deixe `?`.

## Como preencher

Teste cada portal com **3 CNPJs**:

- **A** — empresa sem nenhuma pendência (CND sai);
- **B** — empresa com débito conhecido;
- **C** — empresa sem Inscrição Estadual (só para o Estado: confirme que o portal recusa ou avisa).

Salve, para cada teste, um print e o PDF/tela de resultado (sem dados de cliente além do necessário).

## Perguntas por portal

| # | Pergunta | Por que importa |
|---|---|---|
| 1 | URL exata da consulta/emissão | ponto de partida |
| 2 | Acesso: público por CNPJ, certificado digital, gov.br ou login/senha? | define se há caminho sem captcha |
| 3 | Tem captcha? Qual tipo (imagem, caixa "não sou robô", texto)? Em toda consulta ou só após N tentativas? | decide viabilidade com 300+ empresas |
| 4 | Entrega PDF da certidão direto? Tem código de autenticidade? | o que anexar no e-mail |
| 5 | Quando há pendência, o que aparece (só "não foi possível emitir" ou lista com valor e vencimento)? | define se precisa de segunda consulta |
| 6 | Existe estado intermediário (positiva com efeitos de negativa, pendência cadastral, omissão de declaração)? | o robô precisa de mais estados que "débito / sem débito" |
| 7 | Validade da certidão emitida | evita reemitir sem necessidade |
| 8 | Limite de consultas, bloqueio por IP, horário de manutenção | dimensiona o espaçamento entre consultas |
| 9 | Aceita procuração (escritório consulta pelo cliente)? | evita guardar certificado/senha de cliente |

## Portais

### Município — Fortaleza

| Portal | 1 URL | 2 Acesso | 3 Captcha | 4 PDF | 5 Detalhe da pendência | 6 Estados extras | 7 Validade | 8 Limites | 9 Procuração |
|---|---|---|---|---|---|---|---|---|---|
| ISS / SEFIN | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| PGM | ? | ? | ? | ? | ? | ? | ? | ? | ? |

### Estado — Ceará (só se a empresa tiver IE)

| Portal | 1 URL | 2 Acesso | 3 Captcha | 4 PDF | 5 Detalhe da pendência | 6 Estados extras | 7 Validade | 8 Limites | 9 Procuração |
|---|---|---|---|---|---|---|---|---|---|
| SIGA | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| PGE | ? | ? | ? | ? | ? | ? | ? | ? | ? |

### União

| Portal | 1 URL | 2 Acesso | 3 Captcha | 4 PDF | 5 Detalhe da pendência | 6 Estados extras | 7 Validade | 8 Limites | 9 Procuração |
|---|---|---|---|---|---|---|---|---|---|
| Receita Federal | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| PGFN (confirmar se o "PGF" do processo é a PGFN) | ? | ? | ? | ? | ? | ? | ? | ? | ? |

## Perguntas em aberto do escritório

- [ ] "PGF" é a PGFN (dívida ativa da União)?
- [ ] O escritório tem contrato com o Serpro (Integra Contador)? Qual o custo por consulta?
- [ ] Existe máquina ou VM sempre ligada no escritório para rodar o robô?
- [ ] O sistema contábil que o escritório usa já tem módulo de certidões?

## Decisão ao fim da Fase 0

Preencha depois do mapeamento:

- Esferas **com** caminho sem captcha (certificado, procuração ou API): ______
- Esferas **só** com captcha na consulta pública: ______
- Se 2 ou mais esferas dependem de captcha: escolher entre (a) pagar API/serviço, (b) comprar ferramenta pronta, (c) automatizar só o que tem caminho por certificado e manter o resto manual.
