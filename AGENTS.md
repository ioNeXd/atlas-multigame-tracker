# AGENTS.md — Guia Técnico para Agentes de IA e Engenharia

Este arquivo documenta a arquitetura, invariantes e comandos essenciais do projeto **Atlas** para agentes autônomos de código e desenvolvedores.

---

## Visão Geral da Arquitetura

- **Nome oficial do produto**: **Atlas** (nunca adicionar sufixo `.gg` na marca, UI ou chaves de armazenamento).
- **Idioma da interface**: 100% **Português do Brasil (PT-BR)**.
- **Runtime**: Servidor Express em `server.ts` montando `vite.middlewares` em desenvolvimento na porta `3000` (`npm run dev` executa `tsx server.ts`). Nunca montar Express dentro de `vite.config.ts`.
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`@import "tailwindcss";` em `src/index.css`). Evite estilos inline extensos ou arquivos CSS paralelos.

---

## Regras de Arquitetura e Domínio

### 1. Arquitetura Extensível Multi-Jogo (`src/lib/gameRegistry.ts`)
- Todos os jogos suportados são registrados em `BUILTIN_GAMES` usando o contrato `GameAdapter` definido em `src/lib/types.ts`.
- Componentes genéricos (`AtlasHub`, `CentralDashboard`, `Sidebar`, `GameHub`, `AccountModal`) **não devem hardcodar** a lista de jogos; eles consomem `Object.values(BUILTIN_GAMES)`.
- Cada jogo define sua própria paleta acessível (`dark` / `light`), adaptador de APIs públicas, terminologia (ex.: `Campeão` vs `Herói`, `Ouro` vs `Almas`) e configuração de mapa tático.

### 2. Proxy de APIs em `server.ts`
- Todas as chamadas externas a APIs públicas (Riot Data Dragon, CommunityDragon, Deadlock Assets API, Deadlock Analytics API, Steam News) passam pelas rotas `/api/*` em `server.ts` com cache em memória (TTL) para evitar CORS e rate limits.
- Nunca expor ou pedir chaves secretas na UI do cliente.

### 3. Persistência de Perfis Zerada por Padrão (`src/lib/cookieStore.ts`)
- O aplicativo inicia **completamente zerado** (`profiles: []`, `linkedAccounts: []`, `activeProfileId: undefined`). **Não adicionar contas ou perfis de demonstração pré-vinculados.**
- Chaves de persistência atuais: `PROFILE_COOKIE_NAME = 'atlas_profile_v2'` e `PROFILE_STORAGE_KEY = 'atlas_profile_storage_v2'`.
- Quando o usuário tiver 1 ou mais perfis, `normalizeCookieProfile` garante exatamente 1 perfil com `role: 'main'` e mantém `linkedAccounts` sincronizado com o perfil ativo.
- Ao vincular a primeira conta em uma sessão zerada, `App.tsx` cria automaticamente o perfil `main`.

### 4. Lógica Pura & Testes Unitários (`src/lib/analytics.ts` + `src/lib/analytics.test.ts`)
- Toda lógica crítica de domínio (cálculo bayesiano da tier list, comparação entre perfil principal e amigos, agrupamento de partidas por janela temporal, resolução global de ícones de itens, classificação de formas de habilidades no mapa tático, escalamento de atributos e serialização de cookies) deve ficar como função pura em `src/lib/analytics.ts` ou `src/lib/cookieStore.ts`.
- Toda nova regra de cálculo ou correção de bug deve ter cobertura correspondente em `src/lib/analytics.test.ts`.

### 5. Mapa Tático & Escalas
- **League of Legends**: Summoner's Rift calibrado em unidades reais do jogo (`0..14870`), com tempos de campos da selva condizentes com o patch atual (`26.24`).
- **Deadlock**: coordenadas calibradas ao mapa oficial, com Patrono unificado (Fases 1 e 2 no mesmo ponto), 4 Santuários laterais e túneis sem excesso de brilho/fog.
- O zoom com roda do mouse no canvas do mapa deve capturar o scroll sem rolar a página do navegador.

---

## Comandos de Verificação Obrigatórios

Antes de concluir qualquer alteração, execute e valide:

```bash
# 1. Testes unitários de lógica e persistência
npx tsx --test src/lib/analytics.test.ts

# 2. Verificação de tipos TypeScript
npm run lint

# 3. Build de produção Vite
npm run build
```

---

## Convenções de UI e Código

- Preferir componentes funcionais pequenos e tipagem estrita TypeScript.
- Manter paridade visual entre modo **Claro** e **Escuro** respeitando as variáveis CSS `--theme-canvas`, `--theme-surface`, `--theme-surface-alt`, `--theme-border`, `--game-accent` e `--game-accent-fg`.
- Reutilizar componentes globais como `ItemIconBadge` (ícones de itens com fallback e tooltip) e `LolRunePageVisual` (árvore visual de runas) em vez de duplicar lógica de renderização.
- Evitar `window.alert` e `window.open` (usar modais e estados inline).
