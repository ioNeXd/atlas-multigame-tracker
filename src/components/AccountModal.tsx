import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Download,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildGameAccountIdentifier,
  computeProfileSummary,
  pickNextUnlinkedGameId,
  splitRiotIdInput,
} from '../lib/analytics';
import { encodeProfileSyncHash } from '../lib/cookieStore';
import { useI18n } from '../i18n/I18nContext';
import type {
  CookieProfile,
  GameAdapter,
  LinkedAccount,
  PlayerProfileGroup,
  PlayerProfileRole,
} from '../lib/types';
import { GameIcon } from './GameIcons';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  onFinishAndSync: () => Promise<void> | void;
  isSyncingApi?: boolean;
  profile: CookieProfile;
  games: GameAdapter[];
  accounts: LinkedAccount[];
  profiles: PlayerProfileGroup[];
  activeProfile: PlayerProfileGroup | null;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (name: string, role: PlayerProfileRole) => void;
  onSetMainProfile: (profileId: string) => void;
  onRenameProfile: (profileId: string, newName: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onAddAccount: (account: LinkedAccount) => void;
  onRemoveAccount: (accountId: string) => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => { ok: boolean; message: string };
}

const LOL_REGIONS = [
  { code: 'BR1', label: 'BR1 · Brasil' },
  { code: 'NA1', label: 'NA1 · América do Norte' },
  { code: 'LA1', label: 'LA1 · LAN' },
  { code: 'LA2', label: 'LA2 · LAS' },
  { code: 'EUW1', label: 'EUW1 · Europa Oeste' },
  { code: 'EUN1', label: 'EUN1 · Europa Nordeste' },
  { code: 'KR', label: 'KR · Coreia' },
  { code: 'JP1', label: 'JP1 · Japão' },
  { code: 'OC1', label: 'OC1 · Oceania' },
  { code: 'TR1', label: 'TR1 · Turquia' },
];

const DEADLOCK_REGIONS = [
  { code: 'SA-East', label: 'SA-East · América do Sul' },
  { code: 'NA-East', label: 'NA-East · América do Norte' },
  { code: 'EU-West', label: 'EU-West · Europa' },
  { code: 'Asia', label: 'Asia · Ásia' },
  { code: 'Oceania', label: 'Oceania' },
];

function defaultRegionForGame(gameId: string): string {
  return gameId === 'lol' ? 'BR1' : 'SA-East';
}

export const AccountModal = memo(function AccountModal({
  open,
  onClose,
  onFinishAndSync,
  isSyncingApi = false,
  profile,
  games,
  accounts,
  profiles,
  activeProfile,
  onSelectProfile,
  onCreateProfile,
  onSetMainProfile,
  onRenameProfile,
  onDeleteProfile,
  onAddAccount,
  onRemoveAccount,
  onExportJson,
  onImportJson,
}: AccountModalProps) {
  const { t, localeCode } = useI18n();
  const isEn = localeCode === 'en';

  const [gameId, setGameId] = useState(games[0]?.id ?? 'lol');
  const [region, setRegion] = useState(defaultRegionForGame(games[0]?.id ?? 'lol'));
  // Riot ID split inputs (Name + #Tag) for League of Legends
  const [riotName, setRiotName] = useState('');
  const [riotTag, setRiotTag] = useState('BR1');
  // Generic / Steam identifier for Deadlock & future games
  const [steamOrGameId, setSteamOrGameId] = useState('');

  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileRole, setNewProfileRole] = useState<PlayerProfileRole>(
    profiles.length === 0 ? 'main' : 'friend'
  );
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedSync, setCopiedSync] = useState(false);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const linkedGameCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const acc of accounts) {
      counts[acc.gameId] = (counts[acc.gameId] ?? 0) + 1;
    }
    return counts;
  }, [accounts]);

  const linkedGameIds = useMemo(() => Object.keys(linkedGameCounts), [linkedGameCounts]);

  useEffect(() => {
    if (profiles.length === 0) {
      setNewProfileRole('main');
    }
  }, [profiles.length]);

  const prevOpenRef = useRef(false);
  const prevProfileIdRef = useRef<string | undefined>(activeProfile?.id);

  // Reset feedback & default to first unlinked game only when opening modal or switching between existing profiles
  // (NOT when linking the very first account auto-creates the initial Main profile from undefined -> id!)
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    const prevProfileId = prevProfileIdRef.current;
    prevOpenRef.current = open;
    prevProfileIdRef.current = activeProfile?.id;

    if (!open) return;
    const justOpened = !wasOpen;
    const switchedExistingProfile =
      Boolean(prevProfileId) && Boolean(activeProfile?.id) && prevProfileId !== activeProfile?.id;

    if (justOpened || switchedExistingProfile) {
      setFeedback(null);
      if (justOpened) {
        setHasUnsyncedChanges(false);
      }
      const firstUnlinked = games.find((g) => !linkedGameCounts[g.id])?.id ?? games[0]?.id ?? 'lol';
      setGameId(firstUnlinked);
      setRegion(defaultRegionForGame(firstUnlinked));
      setRiotTag('BR1');
    }
  }, [open, games, activeProfile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCloseWithSync = useCallback(() => {
    if (hasUnsyncedChanges) {
      void onFinishAndSync();
    }
    onClose();
  }, [hasUnsyncedChanges, onFinishAndSync, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') handleCloseWithSync();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleCloseWithSync]);

  const [rendered, setRendered] = useState(open);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setExiting(false);
      return;
    }
    if (!rendered) return;
    setExiting(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setExiting(false);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  const profileSummaries = useMemo(
    () => profiles.map((p) => ({ group: p, stats: computeProfileSummary(p, games) })),
    [profiles, games]
  );

  if (!rendered) return null;

  const selectedGame = games.find((g) => g.id === gameId) ?? games[0];

  const handleSelectGameIcon = (nextGameId: string) => {
    setGameId(nextGameId);
    setRegion(defaultRegionForGame(nextGameId));
    setFeedback(null);
  };

  const handleRiotNameChange = (value: string) => {
    if (value.includes('#')) {
      const split = splitRiotIdInput(value, riotTag);
      setRiotName(split.gameName);
      if (split.tagLine) setRiotTag(split.tagLine);
    } else {
      setRiotName(value);
    }
  };

  const handleCreateProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newProfileName.trim();
    if (!clean) {
      setFeedback({
        type: 'err',
        text: isEn ? 'Enter a name for the new profile.' : 'Digite um nome para o novo perfil.',
      });
      return;
    }
    onCreateProfile(clean, newProfileRole);
    setNewProfileName('');
    setNewProfileRole('friend');
    setHasUnsyncedChanges(true);
    setFeedback({
      type: 'ok',
      text: isEn
        ? `Profile "${clean}" (${newProfileRole === 'main' ? 'Main' : 'Friend'}) created! Now pick the game icons below to link accounts.`
        : `Perfil "${clean}" (${newProfileRole === 'main' ? 'Principal' : 'Amigo'}) criado! Agora clique nos ícones dos jogos abaixo para vincular as contas.`,
    });
  };

  const handleSubmitAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const built = buildGameAccountIdentifier(selectedGame.id, {
      gameName: riotName,
      tagLine: riotTag,
      identifier: steamOrGameId,
    });

    if (!built.ok) {
      setFeedback({ type: 'err', text: built.error });
      return;
    }

    const cleanIdentifier = built.identifier;
    // Rank, WR% and KDA are pulled live from the API when syncing/closing (no manual Elo field!)
    const newAcc: LinkedAccount = {
      id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      gameId: selectedGame.id,
      gameName: selectedGame.name,
      identifier: cleanIdentifier,
      platform:
        selectedGame.platformHint === 'Riot ID'
          ? 'Riot ID'
          : selectedGame.platformHint === 'Steam ID'
            ? 'Steam'
            : 'Outro',
      region: region.trim() || defaultRegionForGame(selectedGame.id),
      rankLabel: isEn ? 'Syncing API...' : 'Sincronizando API...',
      lpOrRating: 'API',
      winRate: 0,
      avgKda: 0,
      recentMatchesCount: 0,
      hoursPlayed30d: 0,
      addedAt: new Date().toISOString(),
    };

    onAddAccount(newAcc);
    setHasUnsyncedChanges(true);

    // Clear inputs for this game, keep modal OPEN, dim this game, and advance to the next unlinked game!
    setRiotName('');
    setSteamOrGameId('');

    const nextLinkedIds = Array.from(new Set([...linkedGameIds, selectedGame.id]));
    const nextGameId = pickNextUnlinkedGameId(
      games.map((g) => g.id),
      nextLinkedIds,
      selectedGame.id
    );

    const remainingCount = games.filter((g) => !nextLinkedIds.includes(g.id)).length;
    if (nextGameId !== selectedGame.id) {
      setGameId(nextGameId);
      setRegion(defaultRegionForGame(nextGameId));
    }

    const targetName =
      activeProfile?.name ??
      (cleanIdentifier.replace(/^steam:/i, '').split('#')[0].trim() || 'Meu Perfil');

    setFeedback({
      type: 'ok',
      text:
        remainingCount > 0
          ? isEn
            ? `${selectedGame.name} (${cleanIdentifier}) saved to "${targetName}". You can link another game below or finish to sync the API.`
            : `${selectedGame.name} (${cleanIdentifier}) salvo em "${targetName}". Agora você pode vincular os outros jogos abaixo ou concluir para atualizar via API.`
          : isEn
            ? `${selectedGame.name} (${cleanIdentifier}) saved to "${targetName}". All games linked — click "Save & Sync API" to load real stats.`
            : `${selectedGame.name} (${cleanIdentifier}) salvo em "${targetName}". Todos os jogos vinculados — clique em "Concluir & Atualizar API" para puxar os dados reais.`,
    });
  };

  const handleSaveAndFinish = async () => {
    await onFinishAndSync();
    setHasUnsyncedChanges(false);
    onClose();
  };

  const handleCopySyncLink = async () => {
    const hash = encodeProfileSyncHash(profile);
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSync(true);
      setFeedback({
        type: 'ok',
        text: isEn
          ? 'Sync link copied! Open it on another device to import all profiles.'
          : 'Link de sincronização copiado! Abra no celular ou em outro PC para importar todos os perfis.',
      });
      window.setTimeout(() => setCopiedSync(false), 3000);
    } catch {
      setFeedback({
        type: 'err',
        text: isEn
          ? 'Could not copy automatically. Use Export JSON instead.'
          : 'Não foi possível copiar automaticamente. Use a opção Exportar JSON.',
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = onImportJson(String(reader.result || ''));
      setFeedback({ type: result.ok ? 'ok' : 'err', text: result.message });
      if (result.ok) setHasUnsyncedChanges(true);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const regionOptions = selectedGame.id === 'lol' ? LOL_REGIONS : DEADLOCK_REGIONS;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs ${
        exiting ? 'animate-modal-backdrop-out pointer-events-none' : 'animate-modal-backdrop-in'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !exiting) {
          handleCloseWithSync();
        }
      }}
    >
      <div
        className={`surface-card w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col ${
          exiting ? 'animate-modal-panel-out' : 'animate-modal-panel-in'
        }`}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--theme-border)] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="account-modal-title"
              className="font-display text-lg font-bold text-slate-900 dark:text-white"
            >
              {t('accounts.modalTitle')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('accounts.modalSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseWithSync}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-500/10 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 space-y-6 overflow-y-auto flex-1">
          {feedback && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs font-medium border ${
                feedback.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Section A: Multi-Profile Selector & Creator */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" />
                <span>
                  {t('accounts.profilesInCookie')} ({profiles.length})
                </span>
              </h3>
            </div>

            {profileSummaries.length === 0 ? (
              <div className="surface-alt rounded-xl border border-dashed p-4 text-xs text-slate-600 dark:text-slate-300">
                {t('accounts.emptyProfilesHint')}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {profileSummaries.map(({ group, stats }) => {
                  const isActive = group.id === activeProfile?.id;
                  const isMain = group.role === 'main';
                  const isEditing = editingProfileId === group.id;

                  return (
                    <div
                      key={group.id}
                      className={`rounded-xl border p-3 transition-colors space-y-2 ${
                        isActive
                          ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)]'
                          : 'surface-alt border-[var(--theme-border)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              onRenameProfile(group.id, editingName);
                              setEditingProfileId(null);
                            }}
                            className="flex items-center gap-1.5 flex-1 min-w-0"
                          >
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              autoFocus
                              className="surface-card flex-1 min-w-0 px-2 py-1 rounded border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                            />
                            <button
                              type="submit"
                              className="p-1 rounded bg-emerald-600 text-white"
                              aria-label="Salvar nome"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProfileId(null)}
                              className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white"
                              aria-label="Cancelar edição"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectProfile(group.id)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              {isMain && (
                                <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                              )}
                              <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {group.name}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {isMain
                                ? isEn
                                  ? 'Main Profile'
                                  : 'Perfil Principal'
                                : isEn
                                  ? 'Friend Profile'
                                  : 'Perfil Amigo'}{' '}
                              · {stats.accountsCount}{' '}
                              {stats.accountsCount === 1
                                ? isEn
                                  ? 'account'
                                  : 'conta'
                                : isEn
                                  ? 'accounts'
                                  : 'contas'}
                              {isActive ? (isEn ? ' · Active' : ' · Ativo') : ''}
                            </p>
                          </button>
                        )}

                        {!isEditing && (
                          <div className="flex items-center gap-1 shrink-0">
                            {!isMain && (
                              <button
                                type="button"
                                onClick={() => {
                                  onSetMainProfile(group.id);
                                  setFeedback({
                                    type: 'ok',
                                    text: isEn
                                      ? `"${group.name}" set as Main Profile.`
                                      : `"${group.name}" definido como Perfil Principal.`,
                                  });
                                }}
                                title="Definir como Perfil Principal"
                                className="px-2 py-1 rounded-md border border-[var(--theme-border)] text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:border-amber-500"
                              >
                                {isEn ? 'Main' : 'Principal'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProfileId(group.id);
                                setEditingName(group.name);
                              }}
                              title="Renomear perfil"
                              aria-label={`Renomear ${group.name}`}
                              className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteProfile(group.id);
                                setHasUnsyncedChanges(true);
                                setFeedback({
                                  type: 'ok',
                                  text: isEn
                                    ? `Profile "${group.name}" removed.`
                                    : `Perfil "${group.name}" removido do cookie.`,
                                });
                              }}
                              title="Excluir perfil"
                              aria-label={`Excluir ${group.name}`}
                              className="p-1 rounded text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Linked game badges + WR/KDA summary */}
                      <div className="pt-2 border-t border-[var(--theme-border)]/70 flex items-center justify-between gap-2 text-xs font-mono-tabular">
                        {stats.accountsCount > 0 ? (
                          <>
                            <span
                              className={`font-semibold ${
                                stats.winRate >= 52
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : stats.winRate < 48
                                    ? 'text-rose-500'
                                    : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              WR {stats.winRate.toFixed(1)}%
                            </span>
                            <span className="text-slate-700 dark:text-slate-200">
                              KDA {stats.avgKda.toFixed(2)}
                            </span>
                            <span className="flex items-center gap-1">
                              {Array.from(new Set(group.linkedAccounts.map((a) => a.gameId))).map(
                                (gid) => {
                                  const gm = games.find((item) => item.id === gid);
                                  return (
                                    <GameIcon
                                      key={gid}
                                      gameId={gid}
                                      shortName={gm?.shortName ?? gid.toUpperCase()}
                                      accentColor={gm?.theme.accent ?? '#3B82F6'}
                                      className="h-4 w-4"
                                    />
                                  );
                                }
                              )}
                            </span>
                          </>
                        ) : (
                          <span className="font-sans text-[11px] text-slate-400">
                            {isEn
                              ? 'Select a game icon below to link accounts'
                              : 'Escolha o ícone de um jogo abaixo para vincular'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Create New Profile Inline Form */}
            <form
              onSubmit={handleCreateProfileSubmit}
              className="surface-alt rounded-xl border p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder={
                  isEn
                    ? 'New profile name (e.g. Main, Alex, Duo)...'
                    : 'Nome do novo perfil (ex: Principal, Lucas, Duo)...'
                }
                className="surface-card flex-1 px-3 py-2 rounded-lg border text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
              />
              <select
                aria-label="Tipo do novo perfil"
                value={newProfileRole}
                onChange={(e) => setNewProfileRole(e.target.value as PlayerProfileRole)}
                className="surface-card px-3 py-2 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
              >
                <option value="main">{isEn ? 'Main Profile' : 'Perfil Principal'}</option>
                <option value="friend">{isEn ? 'Friend (Compare)' : 'Amigo (Comparar)'}</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('accounts.createProfile')}</span>
              </button>
            </form>
          </div>

          {/* Section B: Visual Game Icon Selector + Game-Specific Fields (NO ELO FIELD!) */}
          <form
            onSubmit={handleSubmitAccount}
            className="space-y-4 pt-4 border-t border-[var(--theme-border)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {isEn ? 'Link Game Account to:' : 'Vincular Conta ao Perfil:'}{' '}
                <span className="text-slate-900 dark:text-white normal-case font-bold">
                  {activeProfile?.name ?? (isEn ? 'New Main Profile' : 'Novo Perfil Principal')}
                </span>
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Rank, WR% and KDA are fetched automatically by the API'
                  : 'Elo, Winrate e KDA são puxados automaticamente pela API'}
              </span>
            </div>

            {/* Clickable Game Icon Picker (Dimmed when already linked in this profile) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {isEn ? 'Select a game' : 'Selecione o jogo'}
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {games.map((g) => {
                  const isSelected = g.id === selectedGame.id;
                  const countInProfile = linkedGameCounts[g.id] ?? 0;
                  const alreadyLinked = countInProfile > 0;

                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleSelectGameIcon(g.id)}
                      aria-pressed={isSelected}
                      data-game-tile={g.id}
                      data-linked={alreadyLinked ? 'true' : 'false'}
                      className={`relative flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] ring-1 ring-[var(--game-accent)]/40'
                          : 'surface-alt border-[var(--theme-border)] hover:border-slate-400 dark:hover:border-slate-600'
                      } ${alreadyLinked && !isSelected ? 'opacity-50 hover:opacity-80' : ''}`}
                    >
                      <div className={alreadyLinked ? 'opacity-70 grayscale-[30%]' : ''}>
                        <GameIcon
                          gameId={g.id}
                          shortName={g.shortName}
                          accentColor={g.theme.accent}
                          className="h-9 w-9"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {g.name}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {alreadyLinked
                            ? isEn
                              ? `Linked (${countInProfile})`
                              : `Vinculado (${countInProfile})`
                            : g.platformHint}
                        </p>
                      </div>
                      {alreadyLinked && (
                        <span
                          className="absolute top-2 right-2 h-4 w-4 rounded-full bg-emerald-500/20 text-emerald-500 border border-emerald-500/40 flex items-center justify-center"
                          title={isEn ? 'Already linked in this profile' : 'Já vinculado neste perfil'}
                        >
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dynamic Game-Specific Inputs (No Elo / Rank field for any game!) */}
            {selectedGame.id === 'lol' ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isEn ? 'Region' : 'Região'}
                  </label>
                  <select
                    aria-label={isEn ? 'Region' : 'Região'}
                    value={region}
                    onChange={(e) => {
                      setRegion(e.target.value);
                      if (!riotTag || LOL_REGIONS.some((r) => r.code === riotTag)) {
                        setRiotTag(e.target.value);
                      }
                    }}
                    className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                  >
                    {regionOptions.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isEn ? 'Riot Name' : 'Nome'}
                  </label>
                  <input
                    type="text"
                    value={riotName}
                    onChange={(e) => handleRiotNameChange(e.target.value)}
                    placeholder={isEn ? 'e.g. Faker' : 'Ex: Faker'}
                    className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isEn ? 'Hashtag (Tag)' : 'Hashtag'}
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-sm font-bold text-slate-400 select-none">
                      #
                    </span>
                    <input
                      type="text"
                      value={riotTag}
                      onChange={(e) => setRiotTag(e.target.value.replace(/^#+/, ''))}
                      placeholder="BR1"
                      maxLength={8}
                      className="surface-alt w-full pl-7 pr-3 py-2 rounded-lg border text-sm font-mono-tabular text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isEn ? 'Region' : 'Região'}
                  </label>
                  <select
                    aria-label={isEn ? 'Region' : 'Região'}
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                  >
                    {regionOptions.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-7">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {selectedGame.id === 'deadlock'
                      ? isEn
                        ? 'Steam ID or Nickname'
                        : 'Steam ID ou Nick'
                      : selectedGame.platformHint}
                  </label>
                  <input
                    type="text"
                    value={steamOrGameId}
                    onChange={(e) => setSteamOrGameId(e.target.value)}
                    placeholder={
                      selectedGame.id === 'deadlock'
                        ? isEn
                          ? 'e.g. 76561198... or YourSteamNick'
                          : 'Ex: 76561198... ou SeuNickSteam'
                        : selectedGame.accountPlaceholder
                    }
                    className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>
                  {isEn
                    ? `Add ${selectedGame.shortName} Account`
                    : `Adicionar Conta de ${selectedGame.shortName}`}
                </span>
              </button>

              {linkedGameCounts[selectedGame.id] ? (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  {isEn
                    ? `${selectedGame.shortName} already linked — click another game icon to add more`
                    : `${selectedGame.shortName} já vinculado — clique em outro jogo para adicionar mais`}
                </span>
              ) : null}
            </div>
          </form>

          {/* Section C: Linked Accounts of Active Profile */}
          <div className="space-y-2.5 pt-4 border-t border-[var(--theme-border)]">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {activeProfile
                ? isEn
                  ? `${activeProfile.name}'s Linked Accounts (${accounts.length})`
                  : `Contas de ${activeProfile.name} (${accounts.length})`
                : `${t('accounts.linkedAccounts')} (${accounts.length})`}
            </h3>
            {accounts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('accounts.noLinkedAccounts')}
              </p>
            ) : (
              <div className="space-y-2">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="surface-alt rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GameIcon
                        gameId={acc.gameId}
                        shortName={
                          games.find((gm) => gm.id === acc.gameId)?.shortName ??
                          acc.gameId.toUpperCase()
                        }
                        accentColor={
                          games.find((gm) => gm.id === acc.gameId)?.theme.accent ?? '#3B82F6'
                        }
                        className="h-6 w-6"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {acc.displayName || acc.identifier}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {acc.gameName} · {acc.region} · {acc.rankLabel}
                          {acc.recentMatchesCount > 0 ? (
                            <span className="font-mono-tabular">
                              {' '}
                              · WR {acc.winRate.toFixed(1)}% · KDA {acc.avgKda.toFixed(2)}
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onRemoveAccount(acc.id);
                        setHasUnsyncedChanges(true);
                      }}
                      aria-label={`Remover ${acc.displayName || acc.identifier}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section D: Cross-Device Cookie Sync */}
          <div className="pt-4 border-t border-[var(--theme-border)] space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Share2 className="h-3.5 w-3.5" style={{ color: 'var(--game-accent)' }} />
              <span>
                {isEn
                  ? 'Sync PC ↔ Mobile (all profiles)'
                  : 'Sincronizar PC ↔ Celular (todos os perfis)'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySyncLink}
                className="surface-alt inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)]"
              >
                {copiedSync ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>
                  {copiedSync
                    ? isEn
                      ? 'Link copied'
                      : 'Link copiado'
                    : isEn
                      ? 'Copy sync link'
                      : 'Copiar link de sincronização'}
                </span>
              </button>

              <button
                type="button"
                onClick={onExportJson}
                className="surface-alt inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isEn ? 'Export JSON' : 'Exportar JSON'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="surface-alt inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{isEn ? 'Import JSON' : 'Importar JSON'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sticky Footer: Finish & Trigger Fresh API Re-Sync */}
        <div className="px-6 py-3.5 border-t border-[var(--theme-border)] surface-alt flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {hasUnsyncedChanges
              ? isEn
                ? 'Closing will automatically query the live APIs for updated rank & stats.'
                : 'Ao concluir, a API será consultada automaticamente para atualizar elo e estatísticas.'
              : isEn
                ? 'All profiles are saved in your browser cookie.'
                : 'Todos os perfis ficam salvos no cookie do navegador.'}
          </p>
          <button
            type="button"
            disabled={isSyncingApi}
            onClick={handleSaveAndFinish}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--game-accent)',
              color: 'var(--game-accent-fg)',
            }}
          >
            {isSyncingApi ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>
              {isSyncingApi
                ? isEn
                  ? 'Syncing API...'
                  : 'Atualizando API...'
                : isEn
                  ? 'Save Profile & Sync API'
                  : 'Concluir & Atualizar API'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
});
