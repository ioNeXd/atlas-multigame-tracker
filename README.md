# Atlas

**Atlas** é um ecossistema competitivo multi-jogo de código aberto para análise de meta, builds, mapas táticos em escala real, histórico de partidas, tendências de desempenho e comparação entre perfis de amigos — sem exigir conta própria ou chaves de API pagas.

Atualmente suporta nativamente **League of Legends (Patch 26.24)** e **Deadlock**, construído sobre uma arquitetura extensível baseada em registro de jogos (`gameRegistry.ts`) que permite plugar novos jogos competitivos de forma modular.

---

## Principais Recursos

- **Hub Atlas & Painel Unificado**: cruze horas jogadas, taxa de vitória ponderada, KDA médio, dano/min, giro econômico e sequência recente entre todos os jogos vinculados em um único painel.
- **Perfis Salvos no Cookie (Principal + Amigos)**: crie múltiplos perfis no navegador (seu perfil principal e perfis de amigos/squad), alterne entre eles sem conflitar contas, compare o desempenho relativo entre você e seus amigos e sincronize entre PC e celular via link `#sync=` ou JSON.
- **Tier Lists & Estatísticas ao Vivo**: cálculo de tier com suavização bayesiana (`S+` até `F`), seleção de múltiplas APIs públicas (Riot Data Dragon, CommunityDragon, Deadlock API, Assets API) e página detalhada de cada Campeão/Herói.
- **Builds, Runas & Ordem de Habilidades**:
  - **League of Legends**: página visual de Runas Reforjadas (2026) com fragmentos de atributos oficiais da API, loja organizada por categoria real (`Iniciais & Selva`, `Básicos`, `Botas`, `Épicos`, `Lendários`, `Consumíveis`), Feitiços de Invocador com valores numéricos e alcance em unidades do jogo, além de ordem de habilidades em modo linha única ou grade de 4 linhas.
  - **Deadlock**: detalhes completos das habilidades com melhorias `T1`, `T2` e `T3`, escalamento por Espírito/Arma/Vitalidade, cópia rápida do **ID da Build** para a área de transferência e itens categorizados.
- **Mapa Tático Interativo em Escala Real**:
  - Zoom com roda do mouse travado no canvas, medição de alcance oficial de habilidades (linha, cone, investida, área) nas unidades reais de cada mapa.
  - **League of Legends**: Summoner's Rift com Nexus, Inibidores, Torres, Dragões, Barão, Arauto/Vastilarvas e temporizadores atualizados de campos da selva.
  - **Deadlock**: mapa oficial com Patrono unificado (Fases 1 e 2), Santuários, Walkers, Guardians, Mid Boss, Túneis Mid e Subterrâneo.
- **Tema Adaptativo (Claro & Escuro)**: a paleta da interface se adapta dinamicamente ao jogo selecionado mantendo contraste acessível (WCAG AA).

---

## Stack Tecnológica

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Recharts
- **Backend / Proxy de APIs**: Express + TypeScript (`server.ts`) com cache em memória e normalização de APIs públicas
- **Testes**: Node Test Runner (`node:test`) via `tsx`
- **Persistência**: Cookies do navegador (`atlas_profile_v2`) + `localStorage` + exportação/importação JSON e hash `#sync=`

---

## APIs Públicas Utilizadas

O Atlas consome APIs públicas gratuitas e não requer configuração de chaves privadas para rodar localmente:

| Jogo | Fontes Públicas |
| :--- | :--- |
| **League of Legends** | Riot Data Dragon (`ddragon.leagueoflegends.com`), CommunityDragon (`raw.communitydragon.org`) |
| **Deadlock** | Deadlock Assets API (`assets.deadlock-api.com`), Deadlock Analytics API (`api.deadlock-api.com`), Steam News API |

---

## Como Rodar Localmente

### Pré-requisitos

- **Node.js** 20+
- **npm** 10+

### Instalação e Execução

```bash
# 1. Clone o repositório
git clone https://github.com/SEU-USUARIO/atlas.git
cd atlas

# 2. Instale as dependências
npm install

# 3. (Opcional) Copie as variáveis de ambiente de exemplo
cp .env.example .env

# 4. Inicie o servidor de desenvolvimento (Express + Vite na porta 3000)
npm run dev
```

Acesse `http://localhost:3000` no navegador. O site inicia completamente zerado — basta clicar em **Vincular Conta** para criar seu Perfil Principal ou adicionar perfis de amigos.

---

## Scripts Disponíveis

```bash
npm run dev          # Inicia Express + Vite em modo desenvolvimento (porta 3000)
npm run build        # Gera o bundle de produção em dist/
npm run lint         # Executa verificação de tipos TypeScript (tsc --noEmit)
npx tsx --test src/lib/analytics.test.ts  # Executa a suíte de testes unitários
```

---

## Estrutura do Projeto

```text
├── server.ts                  # Servidor Express + proxy/cache das APIs de LoL e Deadlock
├── src/
│   ├── App.tsx                # Roteamento principal, tema dinâmico e gestão de perfis
│   ├── components/            # Componentes React (Hub, Painel Unificado, Mapa Tático, Tier List, Runas, etc.)
│   └── lib/
│       ├── types.ts           # Contratos TypeScript compartilhados
│       ├── gameRegistry.ts    # Registro extensível de jogos e adaptadores
│       ├── analytics.ts       # Funções puras de cálculo (tierlist, KDA, mapas, perfis)
│       ├── cookieStore.ts     # Persistência em cookie/localStorage e link #sync=
│       └── analytics.test.ts  # Testes unitários da lógica de domínio
├── AGENTS.md                  # Diretrizes técnicas para agentes de IA e contribuidores
├── CONTRIBUTING.md            # Guia de contribuição
└── LICENSE                    # Licença MIT
```

---

## Como Contribuir

Contribuições são muito bem-vindas! Leia o arquivo [CONTRIBUTING.md](./CONTRIBUTING.md) para entender o fluxo de pull requests, padrões de código e como adicionar um novo jogo ao registro do Atlas.

---

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](./LICENSE) para mais informações.
