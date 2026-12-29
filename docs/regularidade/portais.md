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
| ISS / SEFIN | `https://iss.fortaleza.ce.gov.br/grpfor/login.seam` (depois do login: relatório de situação fiscal) | Login com CPF e senha do procurador do escritório. Em alguns casos, login da própria empresa (quando a empresa não vinculou o contador). | Não observado até agora | PDF sai na hora, para salvar. **Sem código de autenticidade.** | Botão de emissão da CND fica bloqueado. O relatório de situação fiscal mostra as pendências; se traz valor e vencimento: ? | Existe. Quais são: ? | ~1 a 2 meses (aproximado; confirmar na certidão). O escritório reemite todo mês. | Nenhum limite observado | Sim, por vínculo do contador à empresa. Nem todas as empresas vincularam (quantas: ?). |
| PGM | `https://portal.pgm.fortaleza.ce.gov.br/consultar/debitos/em_aberto` | Público, por CNPJ | Não | **Não emite certidão** (Josué, 2026-12-24): só consulta | Consulta de dívida ativa do município (débitos em aberto). Se lista valor e vencimento: ? | ? | n/a (não emite) | ? | ? |

Origem das respostas do Município: relato de Josué em 2026-12-24, do uso de rotina. **Não** foi um teste com os 3 CNPJs. A URL do ISS foi gravada sem o `jsessionid` e o `cid` da sessão, que expiram e não são parte do endereço.

Pontos que ainda travam o desenho do Município:

- O ISS exige **login e senha de pessoa** (CPF do procurador). Um robô teria que guardar essa credencial, o que a Fase 1 evita de propósito. Não há caminho por certificado ou consulta pública registrado para o ISS.
- **ISS e PGM são consultas separadas e as duas são obrigatórias** (relato de Josué, 2026-12-24). O ISS pode liberar a CND mesmo havendo dívida ativa na PGM, mas aí a certidão emitida **não vale**. Às vezes uma pendência aparece nos dois, às vezes só em um. Consequência: "CND emitida no ISS" **não** significa Município regular. Só vale se a PGM também estiver sem dívida ativa.
- PGM: acesso público por CNPJ e sem captcha, e **não emite CND** (relato de Josué, 2026-12-24). Se mostra valor e vencimento: ?
- **A consulta ao ISS exige CNPJ e Inscrição Municipal** (relato de Josué, 2026-12-24). Sem IM cadastrada, a empresa não é consultável no ISS: a IM deixa de ser opcional para o Município.

### Estado — Ceará (só se a empresa tiver IE)

| Portal | 1 URL | 2 Acesso | 3 Captcha | 4 PDF | 5 Detalhe da pendência | 6 Estados extras | 7 Validade | 8 Limites | 9 Procuração |
|---|---|---|---|---|---|---|---|---|---|
| SIGA | ? | **Somente login do procurador**, acessando a empresa. Não há consulta pública utilizável (esclarecido por Josué, 2026-12-24). | Não (relato) | **Não emite CND** | Exibe **o valor dos débitos e o vencimento** (Josué, 2026-12-24) | ? | n/a (não emite) | ? | Sim, o procurador acessa a empresa. Quantas empresas não permitem: ? |
| PGE | `https://portaldocontribuinte.pge.ce.gov.br/consulta` | Público. Pede só a **base do CNPJ** (8 primeiros dígitos). | Não | **Não emite CND** (Josué, 2026-12-24) | Consulta a dívida ativa do Estado, **mas não mostra todas as pendências do SIGA**. **Já traz as pendências das filiais** (Josué, 2026-12-24). | ? | n/a (não emite) | ? | ? |
| SEFAZ-CE (emissão da CND Estadual) | `https://consultapublica.sefaz.ce.gov.br/certidaonegativa/preparar-validacao` | **Público: pede só o CNPJ** (relato de Josué, 2026-12-24) | **Não** (relato; não testado em volume) | **Emite a CND Estadual** (Josué, 2026-12-24) | ? | ? | ? | ? | ? |

### União

| Portal | 1 URL | 2 Acesso | 3 Captcha | 4 PDF | 5 Detalhe da pendência | 6 Estados extras | 7 Validade | 8 Limites | 9 Procuração |
|---|---|---|---|---|---|---|---|---|---|
| Receita Federal | e-CAC (URL: ?) | **e-CAC com certificado digital + procuração**. Menu "consultar pendências fiscais" (relato de Josué, 2026-12-24) | ? | Emite pela mesma tela de pendências fiscais (relato). Tem código de autenticidade: ? | Mostra **só as principais pendências** (confirmado por Josué, 2026-12-24). Não lista tudo. Se traz valor, vencimento e tributo: ? | ? | ? | Ver relato solto abaixo (~30 s entre consultas) | Procuração e-CAC (relato). Quantas empresas sem procuração: ? |
| PGFN (o "PGF" do processo é a PGFN, confirmado) | Acessada **pelo e-CAC** (URL: ?) | Pelo e-CAC, com a mesma procuração. Ao entrar, o e-CAC já abre no perfil do procurador: é preciso **trocar o perfil para a empresa** (igual nas consultas fiscais) e depois abrir a **dívida ativa** para ver o resultado (relato de Josué, 2026-12-24). Serve para saber se há dívida ativa da União | ? | ? | ? | ? | ? | ? | Mesma procuração do e-CAC (a confirmar) |

Pontos que travam o desenho do Estado (relato de Josué, 2026-12-24). A CND Estadual **não sai pelo SIGA nem pela PGE**: sai na página da SEFAZ-CE da tabela acima, que pede só o CNPJ e não tem captcha (validade ainda `?`):

- O SIGA só se acessa com **login do procurador**, o mesmo tipo de credencial de pessoa do ISS. Um robô teria que guardar essa senha.
- A PGE **não substitui** o SIGA: ela mostra a dívida ativa, mas não todas as pendências do SIGA. Por isso os dois órgãos continuam obrigatórios, e consultar só a PGE (que talvez seja pública) deixaria passar pendência. Isso é o "relatório limpo falso".
- PGE: pública, sem captcha, consulta pela base do CNPJ (relato de Josué, 2026-12-24). Como a consulta é pela base, ela pode cobrir matriz e filiais juntas. O que a resposta mostra por estabelecimento, se emite certidão e a validade: ?

Relato solto de Josué (2026-12-24), ainda **não encaixado em portal**: na consulta federal por empresa há espera de ~30 segundos entre uma consulta e outra. Não há limite de quantidade. Dá para consultar como procurador ou como a própria empresa; ele usa o procurador na maior parte das vezes. Qual portal (Receita, PGFN ou os dois) e se a espera é regra do portal: ?

Federal: o acesso é por **certificado + procuração**, não por senha de pessoa. É o caminho mais compatível com robô (já existe `worker/lib/nfe.js` com mTLS e A1), mas depende de a procuração cobrir as 300+ empresas. Josué confirmou que a consulta de pendências fiscais e a emissão ficam na mesma tela do e-CAC. **Confirmado: a tela mostra só as principais pendências.** Vale o mesmo alerta do SIGA: ver só essa tela e dar "sem pendência" pode ser relatório limpo falso. Por isso Receita e PGFN continuam sendo dois órgãos separados e obrigatórios no modelo. **Confirmado por Josué (2026-12-24):** com pendência fora das "principais" o botão de emitir a CND Federal fica bloqueado. Mas, igual ao Município, **pode haver item na dívida ativa (PGFN) que não aparece nas principais, e nesse caso a CND ainda pode ser emitida mesmo existindo pendência.** Conclusão para o desenho: a CND Federal emitida **não prova** que a União está regular. A PGFN (dívida ativa) precisa ser consultada à parte, e é o que o modelo já faz (`receita` e `pgfn` separados).

### Filiais

**Cada filial é uma empresa separada no cadastro** (Josué, 2026-12-24), e a PGE consulta pela base do CNPJ e já traz as filiais. Consequência: uma resposta da PGE vale para todas as empresas da mesma base de CNPJ. Hoje o quadro exige registrar a PGE filial por filial. Ajuste de código previsto, **adiado** por decisão de Josué (só documentação por enquanto).

## Perguntas em aberto do escritório

- [x] "PGF" é a PGFN (dívida ativa da União)? **Sim** (Josué, 2026-12-24).
- [x] O escritório tem contrato com o Serpro (Integra Contador)? **Não** (Josué, 2026-12-24). Sem contrato, a API oficial não é opção hoje; o federal fica pelo e-CAC com certificado e procuração.
- [~] Existe máquina ou VM sempre ligada no escritório para rodar o robô? Josué **pode providenciar um computador sempre ligado**, **se um teste com 1 ou 3 empresas seguidas funcionar** (esclarecido em 2026-12-24). Ver "Teste de corte" abaixo.
- [x] O sistema contábil que o escritório usa já tem módulo de certidões? **Não** (Josué, 2026-12-24). Fica descartado o atalho de usar módulo do sistema contábil.

## Decisão ao fim da Fase 0

Preencha depois do mapeamento:

- Esferas **com** caminho sem captcha (certificado, procuração ou API): ______
- Esferas **só** com captcha na consulta pública: ______
- Se 2 ou mais esferas dependem de captcha: escolher entre (a) pagar API/serviço, (b) comprar ferramenta pronta, (c) automatizar só o que tem caminho por certificado e manter o resto manual.


### Rascunho com o que foi relatado (2026-12-24, nada testado nos portais)

- **Sem captcha relatado:** ISS ("até o momento não houve"), PGM, PGE, SIGA. Receita e PGFN entram por certificado + procuração no e-CAC.
- **Esferas só com captcha na consulta pública:** nenhuma relatada. Pelos relatos, o gate "2 ou mais esferas com captcha" **não dispara**. Isso precisa de teste, porque captcha pode aparecer só em volume.
- **O obstáculo real não é captcha**, são dois outros:
  1. **Senha de pessoa** (ISS e SIGA): um robô teria que guardar o login do procurador, ou o humano entra e o robô só prepara.
  2. **Telas parciais:** o e-CAC mostra só as principais pendências, e a CND emitida não prova regularidade em nenhuma das três esferas. Cada esfera precisa dos dois órgãos.
- **Atualização (2026-12-24):** a CND Estadual sai em página pública, só com CNPJ e sem captcha. Caminhos **sem senha de pessoa**: PGM, PGE, SEFAZ-CE (emite), Receita e PGFN. **Com senha de pessoa**: ISS (emite o Município) e SIGA (só consulta). Sem captcha relatado em nenhum órgão, mas nada foi testado em volume.
- **Opção (c) é a candidata:** automatizar o que tem caminho por certificado ou público (PGM, PGE, Receita, PGFN) e manter ISS e SIGA manuais, até decidir sobre guardar a senha. Isso é uma proposta minha, ainda não decidida por Josué.

### O que se viu do sandbox em 2026-12-29 (não reproduzido no navegador do escritório)

Uma checagem de leitura, sem enviar CNPJ, a partir do servidor onde roda o assistente (IP de datacenter, cliente HTTP, não navegador):

- **SEFAZ-CE:** a URL respondeu HTTP 200, mas com uma **página de desafio anti-automação com captcha** ("Esta verificação protege o site contra acessos automatizados"), não com a página de emissão. Pode ser proteção que desafia clientes automatizados ou IP de datacenter, e **não** o que Josué vê no navegador do escritório. Fica como risco real para o robô até o teste responder.
- **PGM:** conexão recusada pelo proxy do sandbox. Diz sobre o sandbox, não sobre o portal.
- **PGE:** falha de verificação TLS ("unable to get local issuer certificate") no curl. Hipótese **não verificada**: certificado intermediário ausente, que navegadores contornam e clientes HTTP crus não; nesse caso o robô deve usar o Chromium e não requisição direta.

### Relato da primeira sondagem no computador do escritório (2026-12-29)

Relato de Josué, ainda **sem eu ter visto o resumo da sondagem**:

- **SEFAZ-CE:** a sondagem acusou CAPTCHA, mas ele diz que na tela não é captcha: a página pede **marcar CNPJ (e não CPF) antes de digitar**. Provável falso positivo do detector (que contava script de captcha como desafio); não confirmado, falta saber qual marcador disparou. Ficou **em aberto** se a emissão aceita um robô: só a rodada 2 mostra.
- **PGM:** o campo do CNPJ existe, mas a sondagem não o reconheceu. Causa não confirmada (pode haver escolha de tipo de documento antes, campo em iframe ou atributos fora do esperado).
- **PGE:** sem relato específico.

A versão 1b do roteiro marca CNPJ antes de digitar, procura o campo também em iframes, separa "desafio" de "presença" de captcha e grava um diagnóstico completo de cada página.

Por isso o teste de 3 empresas roda no computador do escritório: ver `regularidade/teste/README.md`.

### Teste de corte (condição de Josué para providenciar a máquina)

Josué disse que providencia um computador sempre ligado se o teste com **1 ou 3 empresas seguidas** funcionar. O que ainda não está definido: o que conta como "funcionar" e qual órgão o teste cobre. Proposta para decidir junto: escolher 3 CNPJs (um limpo, um com débito, um sem IE), consultar só os órgãos sem senha de pessoa (PGM, PGE, Receita, PGFN) e comparar o resultado do teste com o que Josué vê à mão. Critério de sucesso a combinar.
