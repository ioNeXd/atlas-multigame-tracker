# Contribuindo com o Atlas

Obrigado pelo interesse em contribuir com o **Atlas**! Este projeto é open-source sob a licença MIT e toda ajuda — desde correções de bugs e ajustes de balanceamento/mapa até suporte a novos jogos — é muito bem-vinda.

---

## Como Começar

1. **Faça um fork** deste repositório na sua conta do GitHub.
2. **Clone** o seu fork localmente:
   ```bash
   git clone https://github.com/SEU-USUARIO/atlas.git
   cd atlas
   ```
3. **Instale as dependências**:
   ```bash
   npm install
   ```
4. **Crie uma branch descritiva** a partir da `main`:
   ```bash
   git checkout -b feat/sua-melhoria
   # ou
   git checkout -b fix/descricao-do-bug
   ```
5. **Rode localmente**:
   ```bash
   npm run dev
   ```

---

## Adicionando um Novo Jogo

O Atlas usa uma arquitetura orientada a registro para facilitar a entrada de novos títulos competitivos:

1. Defina um novo `GameAdapter` em `src/lib/gameRegistry.ts` contendo:
   - Identidade visual acessível (paleta `dark` e `light` com contraste mínimo WCAG AA).
   - Terminologia do jogo (`characterLabel`, `resourceLabel`, `platformHint`, etc.).
   - Lista de APIs públicas em `apiProviders`.
   - Estruturas e dimensões reais para o Mapa Tático.
2. Caso o jogo precise de proxy para APIs públicas, adicione o endpoint normalizado em `server.ts` com cache em memória.
3. Adicione testes unitários em `src/lib/analytics.test.ts` cobrindo tier list, escalas e mapeamentos do novo jogo.

---

## Padrões de Qualidade e Checklist de PR

Antes de abrir um Pull Request, garanta que:

- [ ] Os testes unitários passam sem falhas:
  ```bash
  npx tsx --test src/lib/analytics.test.ts
  ```
- [ ] Não há erros de tipagem TypeScript:
  ```bash
  npm run lint
  ```
- [ ] O build de produção compila sem erros:
  ```bash
  npm run build
  ```
- [ ] A interface está em **Português do Brasil (PT-BR)** e funciona bem tanto no tema **Escuro** quanto no **Claro**.
- [ ] Nenhuma chave secreta, conta pessoal ou dado sensível foi commitado (o app deve sempre iniciar zerado, sem perfis pré-vinculados).

---

## Padrão de Commits

Recomendamos usar mensagens claras seguindo [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: adiciona suporte ao mapa tático de Valorant`
- `fix: corrige posição dos santuários no mapa do Deadlock`
- `docs: atualiza instruções de instalação no README`
- `test: adiciona cobertura para sincronização de perfis via cookie`

---

## Reportando Bugs ou Sugerindo Melhorias

Abra uma **Issue** descrevendo:
- O comportamento esperado vs. o comportamento atual.
- Passos para reproduzir (incluindo jogo, aba e navegador).
- Capturas de tela, se aplicável.

Ao contribuir, você concorda que suas contribuições serão licenciadas sob a [Licença MIT](./LICENSE).
