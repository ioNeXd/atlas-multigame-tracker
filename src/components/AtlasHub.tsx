import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Compass,
  Cookie,
  Layers,
  LayoutDashboard,
  Search,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  buildAccountScopedMatches,
  computeCrossGameComparison,
  getSupportedGamesSummary,
} from '../lib/analytics';
import type { GameAdapter, LinkedAccount } from '../lib/types';
import { AtlasLogo } from './AtlasLogo';
import { RankEmblem } from './GameAssets';

interface AtlasHubProps {
  games: GameAdapter[];
  accounts: LinkedAccount[];
  onSelectGame: (gameId: string) => void;
  onOpenUnifiedDashboard: () => void;
  onOpenAccountModal: () => void;
}

export function AtlasHub({
  games,
  accounts,
  onSelectGame,
  onOpenUnifiedDashboard,
  onOpenAccountModal,
}: AtlasHubProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const gamesSummary = useMemo(
    () => getSupportedGamesSummary(games, accounts),
    [games, accounts]
  );

  const unifiedSnapshot = useMemo(() => {
    const matchesByGame = buildAccountScopedMatches(games, accounts);
    return computeCrossGameComparison(games, accounts, matchesByGame);
  }, [games, accounts]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;

    const matchedGames = games.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.shortName.toLowerCase().includes(q) ||
        g.developer.toLowerCase().includes(q) ||
        g.genre.toLowerCase().includes(q)
    );

    const matchedAccounts = accounts.filter(
      (a) =>
        a.identifier.toLowerCase().includes(q) ||
        a.gameName.toLowerCase().includes(q) ||
        a.platform.toLowerCase().includes(q) ||
        a.rankLabel.toLowerCase().includes(q)
    );

    return { matchedGames, matchedAccounts };
  }, [searchQuery, games, accounts]);

  return (
    <div className="space-y-8">
      {/* Main Hero Banner */}
      <section className="surface-card rounded-xl border p-6 sm:p-8 lg:p-10 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full opacity-20 blur-3xl"
          style={{ backgroundColor: 'var(--game-accent)' }}
        />

        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="max-w-2xl space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <AtlasLogo size="lg" />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Hub Competitivo Open-Source · {gamesSummary.totalGames} jogos integrados ·{' '}
                {gamesSummary.totalPublicApis} APIs públicas oficiais
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Todas as suas estatísticas competitivas, builds e rankings em um único lugar.
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              O Atlas conecta-se diretamente às APIs públicas oficiais dos jogos para entregar tier
              lists por função, itens detalhados, mapa tático interativo, notas de atualização e um{' '}
              <strong className="font-semibold text-slate-900 dark:text-white">
                Painel Unificado
              </strong>{' '}
              que cruza seu desempenho entre todos os jogos vinculados — sem login e sem precisar de
              chaves de API.
            </p>

            {/* Primary Hub Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenUnifiedDashboard}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-opacity hover:opacity-95 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>Abrir Painel Unificado</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onOpenAccountModal}
                className="surface-alt inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {accounts.length > 0
                    ? `Gerenciar Contas (${accounts.length})`
                    : 'Vincular Conta (Riot / Steam)'}
                </span>
              </button>
            </div>
          </div>

          {/* Global Search Box */}
          <div className="w-full lg:w-96 shrink-0 space-y-2">
            <label
              htmlFor="atlas-hub-search"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Busca rápida por jogo, Riot ID ou Steam ID
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                id="atlas-hub-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ex: League of Legends, Deadlock, SeuNome#BR1..."
                className="surface-alt w-full h-11 pl-10 pr-4 rounded-lg border text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
              />
            </div>

            {searchResults && (
              <div className="surface-alt rounded-lg border p-3 space-y-2.5">
                {searchResults.matchedGames.length === 0 &&
                searchResults.matchedAccounts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nenhum jogo ou conta encontrada para &ldquo;{searchQuery}&rdquo;.
                  </p>
                ) : (
                  <>
                    {searchResults.matchedGames.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Jogos suportados
                        </p>
                        {searchResults.matchedGames.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => onSelectGame(g.id)}
                            className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left text-xs font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-500/10 transition-colors"
                          >
                            <span>
                              {g.name}{' '}
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                · Patch {g.patch}
                              </span>
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.matchedAccounts.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-[var(--theme-border)]">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Contas vinculadas no cookie
                        </p>
                        {searchResults.matchedAccounts.map((acc) => (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => onSelectGame(acc.gameId)}
                            className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left text-xs font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-500/10 transition-colors"
                          >
                            <span className="truncate">
                              {acc.identifier}{' '}
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                · {acc.gameName} · {acc.rankLabel}
                              </span>
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Unified Profile Quick Bridge (Only if user has linked accounts) */}
      {accounts.length > 0 && unifiedSnapshot.perGame.length > 0 && (
        <section className="surface-card rounded-xl border p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Resumo do seu Painel Unificado
              </p>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Top {unifiedSnapshot.globalTopPercent.toFixed(1).replace('.', ',')}% Global
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Melhor que{' '}
                  <strong className="font-mono-tabular text-slate-900 dark:text-slate-100">
                    {unifiedSnapshot.globalBetterThanPercent.toFixed(1).replace('.', ',')}%
                  </strong>{' '}
                  dos jogadores combinando {unifiedSnapshot.perGame.length}{' '}
                  {unifiedSnapshot.perGame.length === 1 ? 'jogo' : 'jogos'}
                </span>
              </div>
              {unifiedSnapshot.comparisons[0] && (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Destaque comparativo: {unifiedSnapshot.comparisons[0].headline}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-6 shrink-0">
              <div className="flex items-center gap-5 text-xs">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Horas (30d)</p>
                  <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                    {unifiedSnapshot.totalHours30d.toFixed(1)}h
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Winrate</p>
                  <p className="font-mono-tabular text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {unifiedSnapshot.weightedWinRate.toFixed(1)}%
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">KDA Médio</p>
                  <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                    {unifiedSnapshot.weightedKda.toFixed(2)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenUnifiedDashboard}
                className="surface-alt inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold text-slate-900 dark:text-white hover:border-[var(--game-accent)] transition-colors whitespace-nowrap"
              >
                <span>Ver estatísticas completas</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Dynamic Supported Games Showcase (100% driven by GAME_REGISTRY) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Jogos suportados pelo Atlas
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Catálogo modular alimentado pelo registro de adaptadores — ao entrar em um jogo, toda
              a interface assume a paleta oficial e as APIs dele.
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {gamesSummary.totalGames} títulos ativos · {gamesSummary.totalPublicApis} APIs conectadas
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {games.map((game) => {
            const gameAccounts = accounts.filter((a) => a.gameId === game.id);
            const primaryAcc = gameAccounts[0];
            return (
              <article
                key={game.id}
                className="surface-card rounded-xl border overflow-hidden flex flex-col h-full group hover:border-[var(--game-accent)] transition-colors"
              >
                {/* Official Game Art Header */}
                <div className="relative h-44 sm:h-48 overflow-hidden bg-slate-900">
                  <img
                    src={game.cardBannerPath}
                    alt={`Arte oficial de ${game.name}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-500"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/55 to-transparent"
                  />
                  <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        {game.developer} · {game.genre}
                      </p>
                      <h3 className="font-display text-2xl font-bold text-white truncate mt-0.5">
                        {game.name}
                      </h3>
                    </div>
                    <span
                      className="text-xs font-mono-tabular font-semibold px-2.5 py-1 rounded-md shrink-0"
                      style={{
                        backgroundColor: `${game.theme.accent}24`,
                        color: '#F8FAFC',
                        border: `1px solid ${game.theme.accent}66`,
                      }}
                    >
                      Patch {game.patch}
                    </span>
                  </div>
                </div>

                {/* Game Capabilities & Linked Account Summary */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="surface-alt rounded-lg border px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">APIs Oficiais</p>
                        <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {game.apiProviders.length}
                        </p>
                      </div>
                      <div className="surface-alt rounded-lg border px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Slots de Itens</p>
                        <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {game.itemSlotCount}
                        </p>
                      </div>
                      <div className="surface-alt rounded-lg border px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Formato</p>
                        <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {game.teamSize}v{game.teamSize}
                        </p>
                      </div>
                    </div>

                    {primaryAcc ? (
                      <div className="surface-alt rounded-lg border px-3.5 py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <RankEmblem
                            gameId={game.id}
                            rankLabel={primaryAcc.rankLabel}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {primaryAcc.identifier}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {primaryAcc.rankLabel} · {primaryAcc.lpOrRating} ·{' '}
                              {primaryAcc.hoursPlayed30d.toFixed(1)}h (30d)
                            </p>
                          </div>
                        </div>
                        <span className="font-mono-tabular text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {primaryAcc.winRate.toFixed(1)}% WR
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Nenhuma conta vinculada neste jogo ainda. Você pode explorar Tier List,
                        Itens, Builds, Mapa Tático e Notas de Patch livremente.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--theme-border)]">
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      Tema dinâmico: {game.theme.paletteName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectGame(game.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                      style={{
                        backgroundColor: game.theme.accent,
                        color: '#0B0F17',
                      }}
                    >
                      <span>Abrir {game.shortName}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Why Link Your Account & How Atlas Works (3 Equal-Height Architectural Columns) */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Por que vincular suas contas no Atlas?
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Entenda como o site funciona e o que é desbloqueado instantaneamente no seu navegador.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3 h-full">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
                <Cookie className="h-5 w-5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-base font-semibold">
                  Sem cadastro, salvo no cookie
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Não pedimos e-mail nem senha. Basta adicionar seu Riot ID ou Steam ID para que o
                Atlas lembre todas as suas contas entre sessões — com link portátil para sincronizar
                PC e celular.
              </p>
            </div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-2 border-t border-[var(--theme-border)]">
              100% compatível com hospedagem gratuita e código aberto
            </p>
          </div>

          <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3 h-full">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
                <Layers className="h-5 w-5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-base font-semibold">
                  Painel Unificado entre jogos
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Veja em um só painel suas horas por jogo, dano médio, giro econômico (Ouro/Almas),
                posição estimada no ranking mundial e em qual jogo você se destaca em porcentagem.
              </p>
            </div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-2 border-t border-[var(--theme-border)]">
              Comparação direta normalizada entre jogos diferentes
            </p>
          </div>

          <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3 h-full">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
                <Compass className="h-5 w-5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-base font-semibold">
                  Múltiplas perspectivas de API
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Quando um jogo oferece mais de uma API pública, o Atlas seleciona automaticamente a
                melhor e permite alternar entre fontes oficiais e comunitárias com um clique.
              </p>
            </div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-2 border-t border-[var(--theme-border)]">
              <span className="inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3" />
                Tema visual adaptado dinamicamente à paleta de cada jogo
              </span>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
