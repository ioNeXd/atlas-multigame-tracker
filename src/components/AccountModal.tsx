import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Download,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { computeProfileSummary } from '../lib/analytics';
import { encodeProfileSyncHash } from '../lib/cookieStore';
import type {
  CookieProfile,
  GameAdapter,
  LinkedAccount,
  PlayerProfileGroup,
  PlayerProfileRole,
} from '../lib/types';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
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

export function AccountModal({
  open,
  onClose,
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
  const [gameId, setGameId] = useState(games[0]?.id ?? 'lol');
  const [identifier, setIdentifier] = useState('');
  const [region, setRegion] = useState('BR1');
  const [rankLabel, setRankLabel] = useState('');
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileRole, setNewProfileRole] = useState<PlayerProfileRole>(
    profiles.length === 0 ? 'main' : 'friend'
  );
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedSync, setCopiedSync] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (profiles.length === 0) {
      setNewProfileRole('main');
    }
  }, [profiles.length]);

  const profileSummaries = useMemo(
    () => profiles.map((p) => ({ group: p, stats: computeProfileSummary(p, games) })),
    [profiles, games]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedGame = games.find((g) => g.id === gameId) ?? games[0];

  const handleCreateProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newProfileName.trim();
    if (!clean) {
      setFeedback({ type: 'err', text: 'Digite um nome para o novo perfil.' });
      return;
    }
    onCreateProfile(clean, newProfileRole);
    setNewProfileName('');
    setNewProfileRole('friend');
    setFeedback({
      type: 'ok',
      text: `Perfil "${clean}" (${newProfileRole === 'main' ? 'Principal' : 'Amigo'}) criado e salvo no cookie.`,
    });
  };

  const handleSubmitAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = identifier.trim();
    if (!trimmed) {
      setFeedback({ type: 'err', text: 'Informe o identificador da conta para vincular.' });
      return;
    }
    if (selectedGame.id === 'lol' && !trimmed.includes('#')) {
      setFeedback({
        type: 'err',
        text: 'Use o formato Riot ID com tag, por exemplo: Nome#BR1.',
      });
      return;
    }

    const newAcc: LinkedAccount = {
      id: `acc-${Date.now()}`,
      gameId: selectedGame.id,
      gameName: selectedGame.name,
      identifier: trimmed,
      platform:
        selectedGame.platformHint === 'Riot ID'
          ? 'Riot ID'
          : selectedGame.platformHint === 'Steam ID'
            ? 'Steam'
            : 'Outro',
      region: region.trim() || 'BR1',
      rankLabel:
        rankLabel.trim() ||
        (selectedGame.id === 'lol' ? 'Esmeralda IV' : 'Archon II'),
      lpOrRating: selectedGame.id === 'lol' ? '48 PDL' : '1.920 MMR',
      winRate: Number((51.5 + (trimmed.length % 7) * 0.8).toFixed(1)),
      avgKda: Number((2.8 + (trimmed.length % 5) * 0.22).toFixed(2)),
      recentMatchesCount: 24 + (trimmed.length % 15),
      hoursPlayed30d: Number((14 + (trimmed.length % 16) * 1.1).toFixed(1)),
      addedAt: new Date().toISOString(),
    };

    onAddAccount(newAcc);
    setIdentifier('');
    setRankLabel('');
    const targetName =
      activeProfile?.name ??
      (newAcc.identifier.replace(/^steam:/i, '').split('#')[0].trim() || 'Meu Perfil');
    setFeedback({
      type: 'ok',
      text: `Conta ${newAcc.identifier} salva no perfil "${targetName}" (cookie).`,
    });
  };

  const handleCopySyncLink = async () => {
    const hash = encodeProfileSyncHash(profile);
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSync(true);
      setFeedback({
        type: 'ok',
        text: 'Link de sincronização copiado! Abra no celular ou em outro PC para importar todos os perfis.',
      });
      window.setTimeout(() => setCopiedSync(false), 3000);
    } catch {
      setFeedback({
        type: 'err',
        text: 'Não foi possível copiar automaticamente. Use a opção Exportar JSON.',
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
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="surface-card w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--theme-border)] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="account-modal-title"
              className="font-display text-lg font-bold text-slate-900 dark:text-white"
            >
              Perfis &amp; Contas Salvas no Cookie
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Separe seu perfil Principal dos perfis de Amigos para comparar desempenho sem conflitar contas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-500/10 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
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
                <span>Perfis no Cookie ({profiles.length})</span>
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Clique em um perfil para selecionar e editar suas contas
              </span>
            </div>

            {profileSummaries.length === 0 ? (
              <div className="surface-alt rounded-xl border border-dashed p-4 text-xs text-slate-600 dark:text-slate-300">
                Nenhum perfil salvo ainda. Crie seu <strong>Perfil Principal</strong> abaixo ou vincule
                diretamente sua conta (um perfil será criado automaticamente no cookie do navegador).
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
                            {isMain ? 'Perfil Principal' : 'Perfil Amigo'} · {stats.accountsCount}{' '}
                            {stats.accountsCount === 1 ? 'conta' : 'contas'}
                            {isActive ? ' · Ativo' : ''}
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
                                  text: `"${group.name}" definido como Perfil Principal.`,
                                });
                              }}
                              title="Definir como Perfil Principal"
                              className="px-2 py-1 rounded-md border border-[var(--theme-border)] text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:border-amber-500"
                            >
                              Principal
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
                              setFeedback({
                                type: 'ok',
                                text: `Perfil "${group.name}" removido do cookie.`,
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

                    {/* Profile WR% & KDA Médio Summary */}
                    <div className="pt-2 border-t border-[var(--theme-border)]/70 flex items-center justify-between text-xs font-mono-tabular">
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
                            Winrate {stats.winRate.toFixed(1)}%
                          </span>
                          <span className="text-slate-700 dark:text-slate-200">
                            KDA Médio {stats.avgKda.toFixed(2)}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Top {stats.globalTopPercent.toFixed(1)}%
                          </span>
                        </>
                      ) : (
                        <span className="font-sans text-[11px] text-slate-400">
                          Vincule contas abaixo para gerar WR% e KDA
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
                placeholder="Nome do novo perfil (ex: Lucas, Duo Top, Smurf)..."
                className="surface-card flex-1 px-3 py-2 rounded-lg border text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
              />
              <select
                aria-label="Tipo do novo perfil"
                value={newProfileRole}
                onChange={(e) => setNewProfileRole(e.target.value as PlayerProfileRole)}
                className="surface-card px-3 py-2 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
              >
                <option value="friend">Amigo (Comparar)</option>
                <option value="main">Perfil Principal</option>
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
                <span>Criar Perfil</span>
              </button>
            </form>
          </div>

          {/* Section B: Add Account Form (Scoped to Active Profile) */}
          <form
            onSubmit={handleSubmitAccount}
            className="space-y-4 pt-4 border-t border-[var(--theme-border)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Vincular Conta ao Perfil:{' '}
                <span className="text-slate-900 dark:text-white normal-case font-bold">
                  {activeProfile?.name ?? 'Novo Perfil Principal'}
                </span>
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeProfile
                  ? activeProfile.role === 'main'
                    ? 'Principal'
                    : 'Amigo'
                  : 'Criado automaticamente ao vincular'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Jogo
                </label>
                <select
                  value={gameId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setGameId(next);
                    setRegion(next === 'lol' ? 'BR1' : 'SA-East');
                  }}
                  className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                >
                  {games.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Região / Servidor
                </label>
                <input
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="BR1, NA1, SA-East..."
                  className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {selectedGame.platformHint}
                </label>
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={selectedGame.accountPlaceholder}
                  className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Elo / Patente Atual (opcional)
                </label>
                <input
                  type="text"
                  value={rankLabel}
                  onChange={(e) => setRankLabel(e.target.value)}
                  placeholder={selectedGame.id === 'lol' ? 'Ex: Diamante III' : 'Ex: Phantom II'}
                  className="surface-alt w-full px-3 py-2 rounded-lg border text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--game-accent)',
                color: 'var(--game-accent-fg)',
              }}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Salvar Conta neste Perfil</span>
            </button>
          </form>

          {/* Section C: Linked Accounts of Active Profile */}
          <div className="space-y-2.5 pt-4 border-t border-[var(--theme-border)]">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {activeProfile
                ? `Contas de ${activeProfile.name} (${accounts.length})`
                : `Contas Vinculadas (${accounts.length})`}
            </h3>
            {accounts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeProfile
                  ? 'Nenhuma conta vinculada a este perfil ainda.'
                  : 'Nenhuma conta vinculada ainda.'}
              </p>
            ) : (
              <div className="space-y-2">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="surface-alt rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {acc.identifier}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {acc.gameName} · {acc.region} · {acc.rankLabel} ·{' '}
                        <span className="font-mono-tabular">
                          WR {acc.winRate.toFixed(1)}% · KDA {acc.avgKda.toFixed(2)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveAccount(acc.id)}
                      aria-label={`Remover ${acc.identifier}`}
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
              <span>Sincronizar PC ↔ Celular (todos os perfis)</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Sem login ou senha: copie o link de sincronização para abrir todos os seus perfis (Principal e Amigos) em outro dispositivo.
            </p>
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
                <span>{copiedSync ? 'Link copiado' : 'Copiar link de sincronização'}</span>
              </button>

              <button
                type="button"
                onClick={onExportJson}
                className="surface-alt inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar JSON</span>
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
                <span>Importar JSON</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
