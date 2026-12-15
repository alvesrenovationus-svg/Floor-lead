# Empório Café · aplicativo

O mesmo site de pedidos pelo WhatsApp, agora com cara e comportamento de aplicativo:

- **Quatro abas embaixo**: Início, Cardápio, Pedido e Loja.
- **Pedido em tela cheia** no celular, com o botão Voltar do aparelho fechando folhas e voltando etapas.
- **Ícone na tela inicial** (Android e iPhone) e **funciona sem internet** depois da primeira visita.
- **APK para Android**, para instalar direto ou publicar na Google Play.

O site original não foi alterado: o aplicativo é uma camada por cima dele. O cardápio, os preços, o
pedido e a mensagem do WhatsApp são exatamente os do site (a mensagem só troca "pelo site" por "pelo aplicativo").

## O que tem em cada pasta

| Pasta | O que é |
|---|---|
| `fonte/` | O site original (um arquivo só). É dele que o app é montado. |
| `src/` | A camada de aplicativo: abas, instalação, modo offline e as configurações (`app.config.json`). |
| `www/` | **O aplicativo pronto para colocar no ar.** É esta pasta que vai para a hospedagem. |
| `dist/` | Prévia em um arquivo só (para abrir e olhar) e o APK de teste do Android. |
| `android/` | Projeto Android (Capacitor) que embrulha o `www/` em um APK. |
| `tools/`, `tests/` | Ferramentas de montagem e os testes automáticos. |

## Colocar no ar (para instalar pelo navegador)

1. Envie o conteúdo da pasta `www/` para uma hospedagem com **https** (Netlify, Cloudflare Pages, GitHub Pages…).
   Sem https o celular não oferece "Instalar" e o modo offline não liga.
2. Abra o endereço no celular.
   - **Android (Chrome)**: aparece o aviso "Instale o aplicativo"; toque em Instalar.
   - **iPhone (Safari)**: toque em Compartilhar e depois em "Adicionar à Tela de Início" (o app mostra o passo a passo).
3. Para atualizar, envie a pasta `www/` nova. Quem já instalou recebe a versão nova na vez seguinte em que abrir o app.
   A troca nunca acontece no meio de um pedido: com o pedido aberto, o app espera o cliente sair dele ou voltar
   ao app mais tarde.

O app funciona em qualquer endereço, inclusive dentro de uma pasta (ex.: `site.com/app/`).

**Depois de publicar, não mude o endereço do app.** O celular reconhece o app instalado pelo endereço da página
(o manifest não tem `id`). Se o endereço mudar, quem já instalou fica com um ícone antigo e precisa instalar de novo.

Se o script do aplicativo não carregar (internet muito ruim na primeira visita, bloqueador), a página continua
funcionando como o site comum, sem abas, e o pedido pelo WhatsApp funciona igual.

## Antes de mostrar ao dono da loja

- **WhatsApp e Zelle**: hoje é o número de teste `(267) 616-0381`. Troque no site original (`fonte/`) e monte de novo.
- **Logo**: a do site tem só 150 px, então o ícone sai um pouco borrado. Salve a logo original
  (quadrada, 512 px ou mais) como `src/logo.png` e monte de novo.
- **Fotos**: são ilustrativas (Wikimedia Commons). Troque pelas fotos da loja no site original.
- **Preços e horários**: confira com a loja.

## Mudar o cardápio, os preços ou os textos

Tudo isso mora no site original. Troque o arquivo em `fonte/` pela versão nova do site e rode:

```bash
npm install        # só na primeira vez
npm test           # monta o app (www/ e dist/) e roda todos os testes
```

Se o site novo mudar de estrutura, a montagem para e diz o que não encontrou.
O nome do app, as cores, a versão e os textos trocados ("site" → "aplicativo") ficam em `src/app.config.json`.
A cada versão publicada, aumente o campo `version`.

## APK do Android

```bash
npm run android    # monta o app, atualiza android/ e gera dist/Emporio-Cafe-app-android-teste.apk
```

Precisa de Node 24 ou mais novo, Java 21 e do Android SDK (variável `ANDROID_HOME`).

- O APK gerado assim é **de teste**: serve para instalar no celular e mostrar. Ele é assinado com uma chave de
  teste da máquina onde foi gerado; se outro computador gerar o próximo, o celular pede para desinstalar o anterior.
- Para **publicar na Google Play** é preciso uma chave de assinatura própria, criada uma vez só e guardada
  fora do repositório (nunca envie a chave nem as senhas para o Git):

  ```bash
  keytool -genkeypair -v -storetype PKCS12 -keystore ~/chaves/emporiocafe.jks -alias emporiocafe -keyalg RSA -keysize 2048 -validity 10000
  cd android
  EC_KEYSTORE=~/chaves/emporiocafe.jks EC_KEYSTORE_PASSWORD=... EC_KEY_ALIAS=emporiocafe EC_KEY_PASSWORD=... \
    ./gradlew --no-daemon assembleRelease bundleRelease -PecVersionName=1.0.0 -PecVersionCode=10000
  ```

  O `.aab` (para a Play) sai em `android/app/build/outputs/bundle/release/` e o `.apk` assinado em
  `android/app/build/outputs/apk/release/`. A mesma chave tem de assinar todas as atualizações.
- No iPhone não existe APK: lá o app é instalado pelo Safari (acima). Para a App Store seria preciso um Mac,
  conta de desenvolvedor da Apple e uma etapa a mais (dá para acrescentar ao mesmo projeto).

O APK ainda **não foi testado em um aparelho de verdade** (o ambiente onde ele foi gerado não roda emulador).
Na primeira instalação, confira: abrir o WhatsApp pelo pedido, o botão Voltar com uma folha aberta e no início,
a barra de abas com navegação por gestos e por três botões, e se o pedido continua lá depois de fechar e abrir o app.

## Testes

`npm test` abre o app em um navegador de verdade, sem internet de fora e com a hora da loja simulada, e confere:
abas, atalhos, pedido completo (Zelle e dinheiro), mensagem do WhatsApp igual à do site original, botão Voltar,
instalação (Android, iPhone, dentro do Instagram, já instalado), modo offline e atualização, quatro tamanhos de
tela, computador, loja fechada, dados corrompidos no aparelho, o comportamento dentro do APK (simulado) e a prévia
em arquivo único. Nenhuma mensagem é enviada: o link do WhatsApp é só lido.

Outros comandos: `npm run build` (só monta), `npm run serve` (abre em `http://localhost:8080`),
`npm run screens` (refaz as capturas de tela usadas na janela "Instalar" do Android).
