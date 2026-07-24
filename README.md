# HoldPic

Editor privado, executado no navegador, para criar imagens no formato viral
“Tap & Hold” do X. A pessoa envia uma imagem, escolhe o que deve desaparecer no
feed, testa a revelação e exporta um PNG otimizado.

## Desenvolvimento

Requer Node.js 22.13 ou mais recente.

```bash
npm install
npm run dev
```

Abra `http://localhost:3000`.

## Validação

```bash
npm test
npm run lint
```

As imagens nunca são enviadas a um servidor. Seleção, preview e exportação são
feitos localmente com Canvas e PNG-8.
