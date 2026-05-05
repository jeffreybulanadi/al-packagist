# Changelog

All notable changes to AL Packagist are documented here.

## [1.0.0] - 2026-05

This release brings a complete architectural overhaul, AppSource search improvements,
a long-standing version resolution problem that caused the wrong BC version to be
installed during restore, and several performance gains that make the sidebar feel
noticeably faster.

### Architecture

- Introduced service interfaces (INuGetService, IPackageInstallService, IUpdateService,
  IALProjectService, IBCArtifactsService) so every provider and command depends on
  contracts rather than concrete classes. Adding or swapping a service now only
  requires touching the registration point in extension.ts.
- Extracted RestoreService from extension.ts. The restore command now has a clean
  restore(options, progress, token) API with a typed RestoreResult, making it
  independently testable.
- All providers accept interfaces in their constructors. UpdateService is created once
  as a singleton in extension.ts and shared across providers.

### AppSource search

- Replaced the single generic search box on the AppSource tab with two focused fields:
  Publisher and Extension name. Results are narrowed by both the NuGet free-text query
  and a client-side author filter, so you get relevant results even when the feed's
  ranking is noisy.
- Each field has an inline clear button. Typing debounces at 300 ms; Enter triggers
  an immediate search. Arrow-down moves focus to the first result card from either field.
- The sidebar layout stacks the two fields vertically (narrow panel). The full browser
  panel places them side by side.
- AppSource result cards now show the publisher name below the package title instead
  of the raw NuGet package ID.

### Version resolution

- Restored packages now match the BC version declared in app.json. Previously, when
  the platform field was set to a low compatibility value such as 1.0.0.0, the restore
  would fall through to a catalog lookup and install whatever the CDN reported as
  latest. The application field is now checked first because it directly maps to the
  BC release version used in NuGet package naming (e.g. 27.x.x.x for BC 27).
- The same priority correction was applied to the Setup Project path and to the BC
  version shown in the status bar.

### Performance

- Install time cut from roughly 50 seconds to under 5 seconds through parallel
  package installs.
- Update checks now run concurrently across all installed packages instead of
  sequentially.
- Startup delays that were blocking the sidebar for 12 or more seconds have been
  removed.
- NuGet registration pages are fetched in parallel during dependency tree resolution.
- A deduplication guard in the tree walker prevents the same registration from being
  fetched by two concurrent branches.
- HTTP retries use exponential backoff with jitter. Transient 429 and 5xx responses
  are retried up to three times before surfacing an error.
- LRU cache capped at 200 entries to keep memory use bounded across long sessions.
- Search debounce reduced from 600 ms to 300 ms.

### Reliability

- Nonce generation switched from Math.random to crypto.randomBytes.
- compareVersions utility is now shared across the codebase; the previous duplicate
  implementations could disagree on edge cases.
- Version history in the package detail panel is now sorted by published date, newest
  first. Unlisted (yanked) versions are excluded from the list.
- The latest version shown in the detail panel header is now derived from the highest
  version number rather than registration insertion order, which was non-deterministic.
- Project URL and License links in the detail panel render as clickable hyperlinks.
- Theme change listener is correctly disposed on extension reload, preventing a leak
  in long-running VS Code sessions.
- All special characters (em dashes, box-drawing characters, Unicode arrows) have been
  removed from source files.

### User interface

- Auto-update check runs silently in the background at startup. No notification unless
  updates are found.
- Skeleton loading cards appear while search results are loading, replacing a blank
  panel.
- Sidebar webview state is retained when hidden, so switching away and back does not
  trigger a full re-render.
- AppSource tab hides the version and country selectors, which are not applicable to
  AppSource packages.

## [0.1.10] - 2025-01

### Added
- Auto-check for updates runs silently in the background on extension startup
- Inline action toolbar in the sidebar: Install Core Symbols, Setup Project, Check for Updates

### Corrected
- Install All Core now uses the sidebar's selected version and region, not app.json values
- Setup Project reads the application version from app.json and always prompts for country
- BC version safety filter prevents wrong-version packages from appearing in results
- Expanding search bar no longer pushes version/region selects off screen

### Changed
- Sidebar webview is retained when hidden, avoiding a full re-render on each reveal
- Package count no longer shows the confusing "X of Y" mismatch message

## [0.1.9] - 2024-12

### Added
- Check for Updates command: compares installed packages against the feed and shows available upgrades
- Inline action toolbar replaces the previous separate button layout

### Corrected
- Feed tab switching now clears stale results immediately

## [0.1.8] - 2024-12

### Changed
- UI polish: border radius, description snippets, improved empty states
- Action buttons aligned to the right of the filter row
- Setup Project and Install Core Symbols placed on a compact single row

## [0.1.0] - 2024-11

### Added
- Visual package browser sidebar with Microsoft Symbols and AppSource feed tabs
- Package detail panel with version history, dependency tree, and one-click install
- Version and country/region filters with 40+ BC localizations
- Install All Core Symbols with full dependency tree resolution
- app.json CodeLens showing Installed, Outdated, or Missing status per dependency
- Restore All Packages command
- Auto-restore on open: detects missing symbols and offers to restore
- Status bar showing BC version, country, and symbol count
- Installed Packages tree view for browsing, inspecting, and removing packages
- Stale-while-revalidate caching with persistent search results across sessions
- Progressive rendering for country-specific searches
- Custom NuGet V3 feed support for private and Azure DevOps feeds
- Configurable packages folder, default country, and prerelease toggle
