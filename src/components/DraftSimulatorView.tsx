import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, ShieldCheck, Sparkles, Swords, X } from 'lucide-react';
import { applyPerspectiveToTierEntry, evaluateDraftMatchup } from '../lib/analytics';
import type { ApiProviderConfig, GameAdapter, TierEntry } from '../lib/types';
import { HeroPortrait } from './GameAssets';

interface DraftSimulatorViewProps {
  game: GameAdapter;
  liveHeroes?: TierEntry[];
  activeProvider: ApiProviderConfig;
  isSyncing?: boolean;
  ddragonVersion?: string;
  onSelectHero?: (hero: TierEntry) => void;
}

export function DraftSimulatorView({
  game,
  liveHeroes,
  activeProvider,
  isSyncing = false,
  ddragonVersion,
  onSelectHero,
}: DraftSimulatorViewProps) {
  const sourceRoster = liveHeroes ?? [];

  const roster = useMemo(
    () => sourceRoster.map((e) => applyPerspectiveToTierEntry(e, activeProvider)),
    [sourceRoster, activeProvider]
  );

  const [allyIds, setAllyIds] = useState<string[]>(() =>
    sourceRoster.slice(0, 2).map((c) => c.id)
  );
  const [enemyIds, setEnemyIds] = useState<string[]>(() =>
    sourceRoster.slice(2, 4).map((c) => c.id)
  );
  const [pickingFor, setPickingFor] = useState<'ally' | 'enemy'>('ally');
  const [poolSearch, setPoolSearch] = useState('');

  useEffect(() => {
    setAllyIds(sourceRoster.slice(0, 2).map((c) => c.id));
    setEnemyIds(sourceRoster.slice(2, 4).map((c) => c.id));
    setPoolSearch('');
  }, [game.id, sourceRoster.length]);

  const allies = useMemo(
    () => allyIds.map((id) => roster.find((c) => c.id === id)).filter(Boolean) as TierEntry[],
    [allyIds, roster]
  );
  const enemies = useMemo(
    () => enemyIds.map((id) => roster.find((c) => c.id === id)).filter(Boolean) as TierEntry[],
    [enemyIds, roster]
  );

  const evaluation = useMemo(
    () => evaluateDraftMatchup(allies, enemies, roster),
    [allies, enemies, roster]
  );

  const pickedSet = useMemo(() => new Set([...allyIds, ...enemyIds]), [allyIds, enemyIds]);

  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    if (!q) return roster.slice(0, 48);
    return roster
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.role.toLowerCase().includes(q) ||
          (c.functions ?? []).some((f) => f.toLowerCase().includes(q))
      )
      .slice(0, 48);
  }, [roster, poolSearch]);

  const handlePick = (id: string, targetSide?: 'ally' | 'enemy') => {
    if (pickedSet.has(id)) return;
    const side = targetSide ?? pickingFor;
    if (side === 'ally' && allyIds.length < game.teamSize) {
      setAllyIds((prev) => [...prev, id]);
    } else if (side === 'enemy' && enemyIds.length < game.teamSize) {
      setEnemyIds((prev) => [...prev, id]);
    }
  };

  const handleRemove = (side: 'ally' | 'enemy', id: string) => {
    if (side === 'ally') {
      setAllyIds((prev) => prev.filter((x) => x !== id));
    } else {
      setEnemyIds((prev) => prev.filter((x) => x !== id));
    }
  };

  const handleReset = () => {
    setAllyIds([]);
    setEnemyIds([]);
  };

  const enemyProb = Number((100 - evaluation.allyWinProbability).toFixed(1));

  if (roster.length === 0) {
    return (
      <div className="surface-card rounded-xl border p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {isSyncing
          ? `Sincronizando elenco oficial ao vivo (${activeProvider.shortName})...`
          : `Nenhum personagem retornado pela API (${activeProvider.shortName}). Clique em "Sincronizar" acima para recarregar.`}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Win Probability & Synergy Bar */}
      <section className="surface-card rounded-xl border p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Simulador de Draft & Matriz de Counter-Pick ({game.teamSize}v{game.teamSize})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Monte composições com todo o elenco oficial ({roster.length} personagens) para
              calcular sinergia, counters e probabilidade de vitória ({activeProvider.shortName})
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="surface-alt inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-400 whitespace-nowrap self-start md:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Limpar Draft</span>
          </button>
        </div>

        {/* Probability Meter */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span style={{ color: 'var(--game-accent)' }} className="font-mono-tabular">
              Seu Time: {evaluation.allyWinProbability.toFixed(1)}%
            </span>
            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
              Sinergia +{evaluation.synergyBonus.toFixed(1)}% · Counters{' '}
              {evaluation.counterAdvantage >= 0
                ? `+${evaluation.counterAdvantage.toFixed(1)}%`
                : `${evaluation.counterAdvantage.toFixed(1)}%`}
            </span>
            <span className="font-mono-tabular text-rose-500 dark:text-rose-400">
              Adversário: {enemyProb.toFixed(1)}%
            </span>
          </div>
          <div className="h-3 rounded-full overflow-hidden flex bg-rose-500/75">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${evaluation.allyWinProbability}%`,
                backgroundColor: 'var(--game-accent)',
              }}
            />
          </div>
        </div>
      </section>

      {/* Two-Team Draft Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Ally Team */}
        <div className="surface-card rounded-xl border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
              <span>
                Seu Time ({allies.length}/{game.teamSize})
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setPickingFor('ally')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                pickingFor === 'ally'
                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                  : 'surface-alt border text-slate-600 dark:text-slate-300'
              }`}
            >
              {pickingFor === 'ally' ? 'Selecionando aqui' : 'Escolher p/ Aliados'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {Array.from({ length: game.teamSize }, (_, idx) => {
              const entry = allies[idx];
              if (!entry) {
                return (
                  <div
                    key={`ally-slot-${idx}`}
                    className="surface-alt h-14 rounded-lg border border-dashed flex items-center justify-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Vaga Aliada #{idx + 1}
                  </div>
                );
              }
              return (
                <div
                  key={entry.id}
                  className="surface-alt px-3 py-2 rounded-lg border flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onSelectHero?.(entry)}
                    className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90"
                  >
                    <HeroPortrait
                      gameId={game.id}
                      assetKey={entry.assetKey}
                      name={entry.name}
                      portraitUrl={entry.portraitUrl}
                      ddragonVersion={ddragonVersion}
                      size="sm"
                      hue={entry.avatarHue}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {entry.name}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        {entry.role} · {entry.winRate.toFixed(1)}%
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove('ally', entry.id)}
                    aria-label={`Remover ${entry.name} do seu time`}
                    className="p-1 rounded text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Enemy Team */}
        <div className="surface-card rounded-xl border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Swords className="h-4 w-4 text-rose-500" />
              <span>
                Time Adversário ({enemies.length}/{game.teamSize})
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setPickingFor('enemy')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                pickingFor === 'enemy'
                  ? 'bg-rose-600 text-white font-semibold'
                  : 'surface-alt border text-slate-600 dark:text-slate-300'
              }`}
            >
              {pickingFor === 'enemy' ? 'Selecionando aqui' : 'Escolher p/ Inimigos'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {Array.from({ length: game.teamSize }, (_, idx) => {
              const entry = enemies[idx];
              if (!entry) {
                return (
                  <div
                    key={`enemy-slot-${idx}`}
                    className="surface-alt h-14 rounded-lg border border-dashed flex items-center justify-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Vaga Inimiga #{idx + 1}
                  </div>
                );
              }
              return (
                <div
                  key={entry.id}
                  className="surface-alt px-3 py-2 rounded-lg border flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onSelectHero?.(entry)}
                    className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90"
                  >
                    <HeroPortrait
                      gameId={game.id}
                      assetKey={entry.assetKey}
                      name={entry.name}
                      portraitUrl={entry.portraitUrl}
                      ddragonVersion={ddragonVersion}
                      size="sm"
                      hue={entry.avatarHue}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {entry.name}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        {entry.role} · {entry.winRate.toFixed(1)}%
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove('enemy', entry.id)}
                    aria-label={`Remover ${entry.name} do time adversário`}
                    className="p-1 rounded text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Pool Selector + Counter Recommendations */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="surface-card xl:col-span-2 rounded-xl border p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pool Oficial ({roster.length}) — Adicionando em{' '}
              <span style={{ color: pickingFor === 'ally' ? 'var(--game-accent)' : '#F43F5E' }}>
                {pickingFor === 'ally' ? 'Seu Time' : 'Time Adversário'}
              </span>
            </h3>
            <div className="relative w-full sm:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={poolSearch}
                onChange={(e) => setPoolSearch(e.target.value)}
                placeholder="Filtrar elenco..."
                aria-label="Filtrar elenco do draft"
                className="surface-alt w-full h-8 pl-8 pr-2.5 rounded-lg border text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-[420px] overflow-y-auto pr-1">
            {filteredPool.map((entry) => {
              const disabled = pickedSet.has(entry.id);
              return (
                <button
                  key={entry.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handlePick(entry.id)}
                  className={`surface-alt p-2 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                    disabled
                      ? 'opacity-40 cursor-not-allowed'
                      : 'hover:border-[var(--game-accent)] cursor-pointer'
                  }`}
                >
                  <HeroPortrait
                    gameId={game.id}
                    assetKey={entry.assetKey}
                    name={entry.name}
                    portraitUrl={entry.portraitUrl}
                    ddragonVersion={ddragonVersion}
                    size="xs"
                    hue={entry.avatarHue}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {entry.name}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                      {entry.tier} · {entry.winRate.toFixed(1)}%
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-5">
          {/* Best Counter Recommendations */}
          <div className="surface-card rounded-xl border p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sparkles className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
              <span>Counter-Picks Recomendados</span>
            </h3>
            <ul className="space-y-2">
              {evaluation.recommendedCounters.map((rec) => (
                <li
                  key={rec.id}
                  className="surface-alt px-3 py-2 rounded-lg border flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <HeroPortrait
                      gameId={game.id}
                      assetKey={rec.assetKey}
                      name={rec.name}
                      portraitUrl={rec.portraitUrl}
                      ddragonVersion={ddragonVersion}
                      size="xs"
                      hue={rec.avatarHue}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {rec.name}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                        {rec.winRate.toFixed(1)}% WR · {rec.role}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={allyIds.length >= game.teamSize}
                    onClick={() => handlePick(rec.id, 'ally')}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold disabled:opacity-40 whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--game-accent)',
                      color: 'var(--game-accent-fg)',
                    }}
                  >
                    + Pick
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Detected Counter Matchups */}
          <div className="surface-card rounded-xl border p-5 space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Confrontos Detectados
            </h3>
            {evaluation.detectedCounters.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selecione personagens em ambos os times para destacar vantagens diretas de matchup.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {evaluation.detectedCounters.map((c, idx) => (
                  <li
                    key={`${c.ally}-${c.enemy}-${idx}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="text-slate-700 dark:text-slate-300">
                      {c.ally} vs {c.enemy}
                    </span>
                    <span
                      className={`font-semibold ${
                        c.favors === 'ally'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {c.favors === 'ally' ? 'Vantagem sua' : 'Counter inimigo'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
