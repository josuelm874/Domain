# Teste de 3 empresas — rodada 1 (sondagem)

Objetivo: descobrir, **no computador do escritório**, se PGM, PGE e a página de CND da SEFAZ-CE respondem a um programa sem pedir captcha. É o teste que decide se vale montar o robô de regularidade.

## O que este programa faz

- Abre cada portal no Chromium (você vê a janela), digita o CNPJ da empresa nos campos da PGM e da PGE e clica em consultar.
- Na SEFAZ-CE só abre a página e olha se aparece desafio. **Não emite certidão.**
- Anota o que viu: captura de tela, texto, HTML e uma linha de resumo por consulta.

## O que ele não faz

- **Não resolve captcha.** Se aparecer, registra `CAPTCHA` e segue para a próxima consulta.
- Não usa senha, nem certificado, nem login de ninguém.
- Não interpreta o resultado (sem débito / com débito). Isso é a rodada 2, depois que eu ver o que sai.
- Não disfarça o navegador nem troca de endereço de rede.

## Antes de começar

1. Instale o **Node.js 20 ou mais novo (LTS)** em nodejs.org. Para conferir, abra o **Prompt de Comando** (`cmd`) e digite `node -v`.
2. Baixe esta pasta do repositório (branch `claude/sharp-carson-ekw5j2`, pasta `regularidade/teste`).
3. Escolha **3 empresas**: uma sem débito, uma com débito e uma filial (ou sem Inscrição Estadual). Anote à mão o que você vê hoje em cada portal.

## Passo a passo (Windows, Prompt de Comando)

```
cd caminho\ate\regularidade\teste
npm install
npx playwright install chromium
copy entrada.exemplo.json entrada.local.json
notepad entrada.local.json
node teste.mjs
```

Use o **Prompt de Comando** e não o PowerShell: no PowerShell do Windows o `npm` pode ser bloqueado pela política de execução de scripts.

### Preenchendo `entrada.local.json`

- `rotulo`: um nome curto sem espaço (`limpa`, `com_debito`, `filial`). É só ele que aparece no resumo.
- `cnpj`: 14 dígitos, com ou sem pontuação. O programa recusa CNPJ inválido.
- `esperado`: o que você vê à mão em cada portal. Fica para a rodada 2.
- Para a PGE o programa digita sozinho só a **base** (8 primeiros dígitos). Duas empresas da mesma base vão receber a mesma resposta da PGE.

## Durante a execução

- Abre uma janela do Chromium e faz 9 consultas (3 empresas × 3 portais), uma por vez, com pausa de 8 segundos. Leva uns 2 minutos. **Não mexa na janela.**
- Para rodar sem janela: `node teste.mjs --oculto`. Para mudar a pausa: `node teste.mjs --pausa 15`.

## O que sai

Uma pasta nova em `saida\AAAA-MM-DDTHH-MM-SS\` com `resumo.md` e, por consulta, `.png`, `.html`, `.txt` e `.json`.

Status do resumo:

| Status | Significa |
|---|---|
| `CONSULTADO` | Consultou sem desafio. O resultado ainda não foi interpretado. |
| `PAGINA_ABERTA` | SEFAZ abriu sem desafio (não emitiu nada). |
| `CAPTCHA` | Apareceu desafio. O programa parou ali. |
| `ERRO_TLS` / `ERRO_REDE` | A página não abriu. |
| `SEM_CAMPO` / `SEM_BOTAO` | Não achei o campo do CNPJ ou o botão de consultar. |

## O que me enviar

- O conteúdo de **`resumo.md`**.
- Se eu pedir, os arquivos `.txt` e `.html` das consultas. Neles o CNPJ já sai trocado por `[CNPJ]`, mas a razão social pode aparecer.

**Não envie:** `entrada.local.json`, os `.png` (mostram o CNPJ na tela, a menos que você cubra) nem nada com CNPJ de cliente. `entrada.local.json` e a pasta `saida\` já estão no `.gitignore` e não vão para o repositório.

## Como o teste é avaliado

Passa se, nas 3 empresas e nos 3 portais (9 pares), o resultado da rodada 2 for **igual ao que você vê à mão** e **nenhum portal pedir captcha**. Se a SEFAZ-CE mostrar desafio no seu computador também, o teste reprova e voltamos à decisão do gate em `docs/regularidade/portais.md`.

## Se der problema

- `npm` não reconhecido: o Node não foi instalado, ou feche e abra o Prompt de Comando de novo.
- `Não consegui abrir o Chromium`: rode `npx playwright install chromium`.
- `ERRO_TLS` na PGE: anote e me avise. Não desative a verificação de certificado.
- Tudo `ERRO_REDE`: veja se o computador acessa os portais pelo navegador normal e se há proxy ou firewall na rede.

## Para quem mantém o código

`npm test` roda os testes. Os dois primeiros são só de lógica. O terceiro (`test/roteiro-falso.test.mjs`) sobe portais **falsos** em `127.0.0.1` e exercita o roteiro inteiro; ele **não prova nada sobre os portais reais**.
