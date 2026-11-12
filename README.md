# pele-cli

CLI que renderiza diagramas [Mermaid](https://mermaid.js.org) em SVG ou PNG com a lib [pele](https://pele.run). Feita para agentes gerarem diagramas em PRs, relatórios e tickets sem abrir um browser.

## Instalação

```sh
git clone git@github.com:davibarbosa2/pele-cli.git ~/Work/pele-cli
cd ~/Work/pele-cli && npm install
ln -s ~/Work/pele-cli/bin/pele.mjs ~/.local/bin/pele
```

Requer Node 20 ou mais novo.

## Uso

```sh
pele fluxo.mmd -o fluxo.svg               # arquivo → SVG
pele fluxo.mmd -o fluxo.png --theme dark  # PNG com fundo escuro
cat fluxo.mmd | pele > fluxo.svg          # stdin → stdout
pele --check pr-body.md                   # valida cada bloco ```mermaid do .md
```

| Opção | Efeito |
| --- | --- |
| `-o, --output <arquivo>` | `.svg` ou `.png`. Sem `-o`, escreve o SVG no stdout. |
| `-t, --theme <tema>` | `light` (padrão), `dark` ou um `.css` com variáveis `--pele-*`. |
| `-w, --width <px>` | Largura disponível. A lib quebra rótulos ou vira o layout para caber. |
| `--font <família>` | Fonte dos rótulos. |
| `--scale <n>` | Escala do PNG. Padrão: `2`. |
| `-c, --check` | Só valida. Aceita `.mmd` ou `.md`. |

Códigos de saída: `0` sucesso, `1` diagrama inválido (com `arquivo:linha:coluna` no stderr), `2` uso errado.

## Temas

O tema troca o valor padrão de cada `var(--pele-*)` dentro do SVG. Assim, o arquivo mostra as cores do tema sozinho e ainda aceita o CSS da página onde for colado. Um tema próprio é um `.css` com as [variáveis da pele](https://pele.run/theming):

```css
.pele {
  --pele-bg: #fffcf0;
  --pele-fg: #100f0f;
  --pele-accent: #205ea6;
}
```

O PNG é gerado com o [resvg](https://github.com/thx/resvg-js), que não entende variáveis CSS. Por isso, a CLI substitui cada variável pelo valor final antes de rasterizar.

## Limitações

- Fora do browser, a pele estima a largura do texto por uma tabela embutida. Com uma fonte muito diferente, os nós podem ficar um pouco largos ou apertados.
- O PNG usa `Liberation Sans` como fonte padrão. Em outro sistema, ajuste `defaultFontFamily` em `bin/pele.mjs`.
- O PNG perde os cantos arredondados, porque o resvg ignora `rx` definido por CSS.
