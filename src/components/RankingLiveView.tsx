import { memo, useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Info, Loader2, Radio, Trophy, Tv, Users } from 'lucide-react';
import { fetchGameLeaderboard } from '../lib/gameRegistry';
import type { GameAdapter, LeaderboardEntryInfo, LiveGameCatalog } from '../lib/types';
import { HeroPortrait } from './GameAssets';

interface RankingLiveViewProps {
  game: GameAdapter;
  liveCatalog: LiveGameCatalog | null;
  ddragonVersion?: string;
  onInspectPlayer?: (target: { id: string; name: string }) => void;
  onInspectHeroByName?: (heroName: string) => void;
}

type RankingSubTab = 'leaderboard' | 'active';

const REGIONS_BY_GAME: Record<string, ReadonlyArray<{ id: string; label: string }>> = {
  lol: [
    { id: 'BR1', label: 'Brasil (BR1)' },
    { id: 'KR', label: 'Coreia (KR)' },
    { id: 'EUW1', label: 'Europa Oeste (EUW)' },
    { id: 'NA1', label: 'América do Norte (NA)' },
  ],
  deadlock: [
    { id: 'SAmerica', label: 'América do Sul' },
    { id: 'NAmerica', label: 'América do Norte' },
    { id: 'Europe', label: 'Europa' },
    { id: 'Asia', label: 'Ásia' },
    { id: 'Oceania', label: 'Oceania' },
  ],
};

export const RankingLiveView = memo(function RankingLiveView({
  game,
  liveCatalog,
  ddragonVersion,
  onInspectPlayer,
  onInspectHeroByName,
}: RankingLiveViewProps) {
  const regions = REGIONS_BY_GAME[game.id] ?? [
    { id: liveCatalog?.leaderboardRegion || 'Global', label: 'Global' },
  ];
  const defaultRegion = liveCatalog?.leaderboardRegion || regions[0].id;

  const [subTab, setSubTab] = useState<RankingSubTab>('leaderboard');
  const [lbRegion, setLbRegion] = useState<string>(defaultRegion);
  const [lbEntries, setLbEntries] = useState<LeaderboardEntryInfo[]>(liveCatalog?.leaderboard ?? []);
  const [lbLoading, setLbLoading] = useState(false);
  const [copiedMatchId, setCopiedMatchId] = useState<number | null>(null);

  const officialRanks = liveCatalog?.officialRanks ?? [];
  const activeMatches = liveCatalog?.activeMatches ?? [];
  const isLol = game.id === 'lol';

  const handleCopyMatchId = (matchId: number) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(String(matchId)).catch(() => {});
    }
    setCopiedMatchId(matchId);
    window.setTimeout(() => {
      setCopiedMatchId((curr) => (curr === matchId ? null : curr));
    }, 1800);
  };

  useEffect(() => {
    const nextDefault = liveCatalog?.leaderboardRegion || regions[0].id;
    setSubTab('leaderboard');
    setLbRegion(nextDefault);
    setLbEntries(liveCatalog?.leaderboard ?? []);
  }, [game.id, liveCatalog?.leaderboard, liveCatalog?.leaderboardRegion]);

  const handleRegionChange = async (region: string) => {
    setLbRegion(region);
    if (region === defaultRegion && liveCatalog?.leaderboard?.length) {
      setLbEntries(liveCatalog.leaderboard);
      return;
    }
    setLbLoading(true);
    try {
      const res = await fetchGameLeaderboard(game.id, region);
      if (res?.entries) {
        setLbEntries(res.entries);
      }
    } finally {
      setLbLoading(false);
    }
  };

  const hasScoreCol = useMemo(
    () => lbEntries.some((e) => e.lpOrRating || typeof e.winRate === 'number'),
    [lbEntries]
  );

  const team0Label = isLol ? 'Equipe Azul' : 'Mão Âmbar';
  const team1Label = isLol ? 'Equipe Vermelha' : 'Olho Safira';
  const team0Color = isLol ? 'text-sky-500' : 'text-amber-500';
  const team1Color = isLol ? 'text-rose-500' : 'text-sky-400';

  return (
    <div className="space-y-5" data-testid="ranking-live-view">
      {/* Sub-tab Switcher: Ranking & Patentes | Partidas Ao Vivo */}
      <div
        className="surface-card rounded-xl border p-2 flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label={`Ranking e Partidas Ao Vivo de ${game.name}`}
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'leaderboard'}
          onClick={() => setSubTab('leaderboard')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'leaderboard'
              ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-500/10'
          }`}
        >
          <Trophy className="h-3.5 w-3.5" />
          <span>
            Ranking & Patentes{officialRanks.length > 0 ? ` (${officialRanks.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'active'}
          onClick={() => setSubTab('active')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'active'
              ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-500/10'
          }`}
        >
          <Radio className="h-3.5 w-3.5 text-emerald-500" />
          <span>Partidas Ao Vivo ({activeMatches.length})</span>
        </button>
      </div>

      {/* TAB 1: OFFICIAL RANKS + REGIONAL LEADERBOARD */}
      {subTab === 'leaderboard' && (
        <div className="space-y-5 animate-tab-panel-in">
          {officialRanks.length > 0 && (
            <section className="surface-card rounded-xl border p-5 space-y-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Patentes Oficiais de {game.name} ({officialRanks.length} Tiers)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Escala competitiva completa com emblemas oficiais do jogo
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
                {officialRanks.map((rk) => (
                  <div
                    key={rk.tier}
                    className="surface-alt rounded-lg border p-2.5 flex flex-col items-center text-center gap-1.5"
                  >
                    {rk.imageUrl ? (
                      <img
                        src={rk.imageUrl}
                        alt={rk.name}
                        referrerPolicy="no-referrer"
                        className="h-11 w-11 object-contain"
                      />
                    ) : (
                      <div
                        className="h-11 w-11 rounded-full flex items-center justify-center font-display text-xs font-bold text-white"
                        style={{ backgroundColor: rk.color || 'var(--game-accent)' }}
                      >
                        {rk.tier}
                      </div>
                    )}
                    <p
                      className="text-xs font-semibold leading-snug w-full"
                      style={{ color: rk.color || undefined }}
                    >
                      {rk.name}
                    </p>
                    <span className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                      Tier {rk.tier}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="surface-card rounded-xl border overflow-hidden">
            <div className="p-5 border-b border-[var(--theme-border)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Ranking Regional de {game.name} ({lbRegion})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Melhores jogadores da região — clique em qualquer jogador para abrir seu perfil
                  ou em um {isLol ? 'campeão' : 'herói'} para ver a build
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {regions.map((reg) => (
                  <button
                    key={reg.id}
                    type="button"
                    onClick={() => handleRegionChange(reg.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      lbRegion === reg.id
                        ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                        : 'surface-alt border text-slate-600 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {reg.label}
                  </button>
                ))}
              </div>
            </div>

            {lbLoading ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--game-accent)' }} />
                <span>Carregando ranking de {lbRegion}...</span>
              </div>
            ) : lbEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhum dado de ranking disponível para esta região no momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="surface-alt border-b border-[var(--theme-border)] text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3 font-medium w-16">Rank</th>
                      <th className="px-3 py-3 font-medium">Jogador</th>
                      {hasScoreCol && (
                        <th className="px-3 py-3 font-medium">Pontuação & WR</th>
                      )}
                      <th className="px-3 py-3 font-medium">
                        {isLol ? 'Campeões Principais' : 'Heróis Principais'}
                      </th>
                      <th className="px-5 py-3 font-medium text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--theme-border)]">
                    {lbEntries.map((entry) => {
                      const playerTargetId = entry.accountId
                        ? String(entry.accountId)
                        : entry.accountName;
                      const canInspect = Boolean(onInspectPlayer && playerTargetId);

                      return (
                        <tr
                          key={`${entry.rank}-${entry.accountName}`}
                          onClick={() => {
                            if (canInspect && onInspectPlayer) {
                              onInspectPlayer({ id: playerTargetId, name: entry.accountName });
                            }
                          }}
                          className={`${
                            canInspect ? 'hover:bg-slate-500/5 cursor-pointer' : ''
                          } transition-colors`}
                        >
                          <td className="px-5 py-3 font-mono-tabular font-bold text-slate-900 dark:text-white">
                            #{entry.rank}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {entry.accountName}
                            </p>
                            <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                              {entry.accountId
                                ? `Steam #${entry.accountId}`
                                : entry.rankLabel
                                  ? `${entry.rankLabel} · ${entry.region || lbRegion}`
                                  : lbRegion}
                            </p>
                          </td>
                          {hasScoreCol && (
                            <td className="px-3 py-3 font-mono-tabular text-xs">
                              {entry.lpOrRating && (
                                <p
                                  className="font-bold"
                                  style={{ color: 'var(--game-accent)' }}
                                >
                                  {entry.lpOrRating}
                                </p>
                              )}
                              {typeof entry.winRate === 'number' && (
                                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                  {entry.winRate.toFixed(1)}% WR
                                </p>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              {entry.topHeroNames.map((hName, idx) => (
                                <button
                                  key={`${hName}-${idx}`}
                                  type="button"
                                  title={`Abrir guia de ${hName}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onInspectHeroByName?.(hName);
                                  }}
                                  className="inline-flex items-center rounded-md hover:scale-105 transition-transform focus:outline-none"
                                >
                                  <HeroPortrait
                                    gameId={game.id}
                                    assetKey={hName}
                                    name={hName}
                                    portraitUrl={entry.topHeroPortraits[idx]}
                                    ddragonVersion={ddragonVersion}
                                    size="xs"
                                  />
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right">
                            {canInspect && onInspectPlayer ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onInspectPlayer({ id: playerTargetId, name: entry.accountName });
                                }}
                                className="text-xs font-semibold hover:underline whitespace-nowrap"
                                style={{ color: 'var(--game-accent)' }}
                              >
                                Ver Perfil
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: LIVE ACTIVE MATCHES */}
      {subTab === 'active' && (
        <section className="space-y-4 animate-tab-panel-in">
          {/* Transparent Origin Disclosure + Direct Watch Links */}
          <div className="surface-card rounded-xl border p-5 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Partidas de Alto Nível em Andamento ({activeMatches.length})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Composições {game.teamSize}v{game.teamSize} de alto elo em {game.name} — clique em
                  qualquer {isLol ? 'campeão' : 'herói'} para inspecionar sua página de builds
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={
                    isLol
                      ? 'https://www.twitch.tv/directory/category/league-of-legends'
                      : `https://www.twitch.tv/directory/category/${encodeURIComponent(game.name.toLowerCase())}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#9146FF] text-white hover:bg-[#772CE8] transition-colors whitespace-nowrap"
                >
                  <Tv className="h-3.5 w-3.5" />
                  <span>Lives na Twitch</span>
                  <ExternalLink className="h-3 w-3 opacity-85" />
                </a>
                {isLol && (
                  <a
                    href="https://lolesports.com/live"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold surface-alt border text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors whitespace-nowrap"
                  >
                    <Radio className="h-3.5 w-3.5 text-rose-500" />
                    <span>LoL Esports Ao Vivo</span>
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
              </div>
            </div>

            <div className="surface-alt rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
              <Info
                className="h-4 w-4 shrink-0 mt-0.5"
                style={{ color: 'var(--game-accent)' }}
              />
              <div className="space-y-0.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                {isLol && activeMatches.length === 0 ? (
                  <p>
                    <strong className="text-slate-900 dark:text-white">
                      Transparência de API:
                    </strong>{' '}
                    A API oficial de Spectator em tempo real da Riot (
                    <code className="font-mono-tabular text-[11px]">spectator-v5</code>) exige
                    chave privada de servidor. Por exibir apenas dados reais e sem partidas
                    simuladas, o Atlas disponibiliza acesso direto às transmissões reais na{' '}
                    <strong>Twitch</strong> e no <strong>LoL Esports</strong>.
                  </p>
                ) : (
                  <p>
                    <strong className="text-slate-900 dark:text-white">
                      Origem em tempo real:
                    </strong>{' '}
                    Dados puxados diretamente da API pública{' '}
                    <a
                      href="https://api.deadlock-api.com/v1/matches/active"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-mono-tabular text-[11px]"
                      style={{ color: 'var(--game-accent)' }}
                    >
                      api.deadlock-api.com/v1/matches/active
                    </a>
                    . Copie o <strong>Match ID</strong> de qualquer partida abaixo para assistir
                    dentro do cliente do jogo (aba <em>Watch</em>) ou abra as lives na Twitch.
                  </p>
                )}
              </div>
            </div>
          </div>

          {activeMatches.length === 0 ? (
            <div className="surface-card rounded-xl border p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {isLol
                  ? 'Nenhuma partida ao vivo pública disponível sem chave privada da Riot'
                  : 'Nenhuma partida ao vivo listada no momento.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                {isLol
                  ? 'Para acompanhar jogos reais de Desafiante, Grão-Mestre e torneios oficiais em tempo real, abra diretamente os canais oficiais abaixo.'
                  : 'Tente sincronizar novamente em alguns segundos para consultar a fila ativa.'}
              </p>
              {isLol && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <a
                    href="https://www.twitch.tv/directory/category/league-of-legends"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#9146FF] text-white hover:bg-[#772CE8] transition-colors"
                  >
                    <Tv className="h-3.5 w-3.5" />
                    <span>Assistir LoL ao vivo na Twitch</span>
                    <ExternalLink className="h-3 w-3 opacity-85" />
                  </a>
                  <a
                    href="https://lolesports.com/live"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold surface-alt border text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors"
                  >
                    <Radio className="h-3.5 w-3.5 text-rose-500" />
                    <span>Abrir LoL Esports Ao Vivo</span>
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {activeMatches.map((am) => (
                <article
                  key={am.matchId}
                  className="surface-card rounded-xl border p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {am.queueLabel || `Partida #${am.matchId}`}
                      </span>
                      {am.avgRankLabel && (
                        <span
                          className="text-[11px] font-semibold"
                          style={{ color: 'var(--game-accent)' }}
                        >
                          · {am.avgRankLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
                      <span>{am.durationMinutes} min</span>
                      {am.spectators !== undefined && am.spectators > 0 && (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <Users className="h-3 w-3" />
                          {am.spectators.toLocaleString('pt-BR')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--theme-border)]">
                    <div className="space-y-1.5">
                      <p className={`text-[11px] font-semibold ${team0Color}`}>{team0Label}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {am.team0Heroes.map((h, idx) => (
                          <button
                            key={`t0-${idx}`}
                            type="button"
                            title={`Abrir guia de ${h.name}`}
                            onClick={() => onInspectHeroByName?.(h.name)}
                            className="hover:scale-105 transition-transform focus:outline-none"
                          >
                            <HeroPortrait
                              gameId={game.id}
                              assetKey={h.name}
                              name={h.name}
                              portraitUrl={h.portraitUrl}
                              ddragonVersion={ddragonVersion}
                              size="xs"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className={`text-[11px] font-semibold ${team1Color}`}>{team1Label}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {am.team1Heroes.map((h, idx) => (
                          <button
                            key={`t1-${idx}`}
                            type="button"
                            title={`Abrir guia de ${h.name}`}
                            onClick={() => onInspectHeroByName?.(h.name)}
                            className="hover:scale-105 transition-transform focus:outline-none"
                          >
                            <HeroPortrait
                              gameId={game.id}
                              assetKey={h.name}
                              name={h.name}
                              portraitUrl={h.portraitUrl}
                              ddragonVersion={ddragonVersion}
                              size="xs"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Per-card source transparency & action link */}
                  <div className="pt-2 border-t border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 dark:text-slate-400 truncate max-w-[65%]">
                      {am.isSimulated
                        ? 'Referência de draft · Sem Spectator público'
                        : `API Ao Vivo · ID #${am.matchId}`}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {!am.isSimulated && (
                        <button
                          type="button"
                          onClick={() => handleCopyMatchId(am.matchId)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--theme-border)] surface-alt text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] font-medium"
                        >
                          {copiedMatchId === am.matchId ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              <span>ID copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar ID</span>
                            </>
                          )}
                        </button>
                      )}
                      {am.watchUrl && (
                        <a
                          href={am.watchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold hover:underline"
                          style={{ color: 'var(--game-accent)' }}
                        >
                          <Tv className="h-3 w-3" />
                          <span>{am.watchLabel || 'Assistir na Twitch'}</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
});
