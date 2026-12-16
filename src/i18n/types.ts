export type FlagCode = 'br' | 'us' | 'es' | 'fr' | 'de' | 'jp' | 'kr' | 'globe';

export type TranslationSection =
  | 'nav'
  | 'sidebar'
  | 'hub'
  | 'dashboard'
  | 'game'
  | 'map'
  | 'accounts'
  | 'translations'
  | 'diagnostics';

export interface TranslationDictionary {
  // Navigation & Topbar
  'nav.hub': string;
  'nav.dashboard': string;
  'nav.linkAccount': string;
  'nav.openMenu': string;
  'nav.expandSidebar': string;
  'nav.language': string;
  'nav.translations': string;
  'nav.apiStatus': string;
  'nav.footerCopy': string;
  'nav.footerSync': string;

  // Sidebar
  'sidebar.navigation': string;
  'sidebar.general': string;
  'sidebar.games': string;
  'sidebar.profiles': string;
  'sidebar.accounts': string;
  'sidebar.createProfileCta': string;
  'sidebar.linkFirstAccountCta': string;
  'sidebar.linkAccountTo': string;
  'sidebar.mainRole': string;
  'sidebar.friendRole': string;
  'sidebar.noAccountsLinked': string;
  'sidebar.darkMode': string;
  'sidebar.lightMode': string;
  'sidebar.toggleTheme': string;
  'sidebar.collapse': string;
  'sidebar.languageLabel': string;
  'sidebar.openTranslations': string;

  // Atlas Hub
  'hub.kicker': string;
  'hub.headline': string;
  'hub.description': string;
  'hub.openDashboard': string;
  'hub.linkAccountBtn': string;
  'hub.manageAccountsBtn': string;
  'hub.searchLabel': string;
  'hub.searchPlaceholder': string;
  'hub.supportedGamesTitle': string;
  'hub.supportedGamesSubtitle': string;
  'hub.activeTitlesCount': string;
  'hub.officialApis': string;
  'hub.itemSlots': string;
  'hub.format': string;
  'hub.noLinkedInGame': string;
  'hub.dynamicTheme': string;
  'hub.openGame': string;
  'hub.whyLinkTitle': string;
  'hub.whyLinkSubtitle': string;
  'hub.benefit1Title': string;
  'hub.benefit1Body': string;
  'hub.benefit1Footer': string;
  'hub.benefit2Title': string;
  'hub.benefit2Body': string;
  'hub.benefit2Footer': string;
  'hub.benefit3Title': string;
  'hub.benefit3Body': string;
  'hub.benefit3Footer': string;

  // Unified Dashboard
  'dashboard.title': string;
  'dashboard.emptyDescription': string;
  'dashboard.linkMyAccount': string;
  'dashboard.linkToProfile': string;
  'dashboard.backToProfileWithAccounts': string;
  'dashboard.recentStreak': string;

  // Game Hub Tabs
  'game.tab.profile': string;
  'game.tab.tierlist': string;
  'game.tab.ranking': string;
  'game.tab.items': string;
  'game.tab.draft': string;
  'game.tab.map': string;
  'game.tab.patches': string;
  'game.syncing': string;
  'game.syncNow': string;
  'game.apisLabel': string;

  // Unified SVG Tactical Board & HUD
  'map.title': string;
  'map.subtitle': string;
  'map.vectorBadge': string;
  'map.tool.select': string;
  'map.tool.pan': string;
  'map.tool.pen': string;
  'map.tool.arrow': string;
  'map.tool.text': string;
  'map.tool.eraser': string;
  'map.action.undo': string;
  'map.action.clearDraw': string;
  'map.action.resetRoster': string;
  'map.action.resetZoom': string;
  'map.hud.roster': string;
  'map.hud.abilities': string;
  'map.hud.timers': string;
  'map.hud.layers': string;
  'map.layer.structures': string;
  'map.layer.camps': string;
  'map.layer.grid': string;
  'map.layer.surface': string;
  'map.layer.midTunnels': string;
  'map.layer.underground': string;
  'map.scale.real': string;
  'map.scale.expanded': string;
  'map.team.ally': string;
  'map.team.enemy': string;
  'map.spawn.placeholder': string;
  'map.spawn.hint': string;
  'map.abilities.selectHint': string;
  'map.abilities.clickToCast': string;
  'map.abilities.official': string;
  'map.abilities.clearRanges': string;
  'map.abilities.autoAttack': string;
  'map.abilities.loading': string;
  'map.abilities.damage': string;
  'map.abilities.scaling': string;
  'map.abilities.cooldown': string;
  'map.note.placeholder': string;
  'map.note.save': string;
  'map.note.cancel': string;

  // Accounts & Profiles Modal
  'accounts.modalTitle': string;
  'accounts.modalSubtitle': string;
  'accounts.profilesInCookie': string;
  'accounts.emptyProfilesHint': string;
  'accounts.createProfile': string;
  'accounts.saveAccount': string;
  'accounts.linkedAccounts': string;
  'accounts.noLinkedAccounts': string;

  // Community Translation Studio
  'translations.title': string;
  'translations.subtitle': string;
  'translations.registeredLocales': string;
  'translations.searchPlaceholder': string;
  'translations.allSections': string;
  'translations.previewLive': string;
  'translations.stopPreview': string;
  'translations.copyTs': string;
  'translations.copied': string;
  'translations.downloadTs': string;
  'translations.importJson': string;
  'translations.colKey': string;
  'translations.colEnglish': string;
  'translations.colPortuguese': string;
  'translations.colDraft': string;
  'translations.newLocaleCode': string;
  'translations.newLocaleName': string;
  'translations.newLocaleNative': string;
  'translations.contributorName': string;
  'translations.howToHelp': string;
  'translations.translatedProgress': string;
  'translations.resetDraft': string;

  // Real-Time API Diagnostics Panel
  'diagnostics.title': string;
  'diagnostics.subtitle': string;
  'diagnostics.kpiAvailability': string;
  'diagnostics.kpiAvgLatency': string;
  'diagnostics.kpiMode': string;
  'diagnostics.kpiLastCheck': string;
  'diagnostics.modeServer': string;
  'diagnostics.modeStatic': string;
  'diagnostics.autoOn': string;
  'diagnostics.autoOff': string;
  'diagnostics.checking': string;
  'diagnostics.recheckNow': string;
  'diagnostics.colService': string;
  'diagnostics.colScope': string;
  'diagnostics.colStatus': string;
  'diagnostics.colHttp': string;
  'diagnostics.colLatency': string;
  'diagnostics.statusOperational': string;
  'diagnostics.statusDegraded': string;
  'diagnostics.statusFallback': string;
  'diagnostics.statusOffline': string;
  'diagnostics.errorFetch': string;
  'diagnostics.footerNote': string;
}

export type TranslationKey = keyof TranslationDictionary;

export interface LocaleDefinition {
  code: string;
  name: string;
  nativeName: string;
  flagCode: FlagCode;
  author: string;
  strings: Partial<TranslationDictionary>;
}
