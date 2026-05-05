# Changelog

All notable changes to AL Packagist are documented here.

## [1.0.0] - 2026-05

### AppSource search

- The AppSource tab now has separate Publisher and Extension name fields instead of a
  single search box. You can narrow by publisher, extension name, or both at once.
- Each field has an inline clear button. Press Enter to search immediately or let the
  results update as you type.
- AppSource result cards show the publisher name below the package title.

### Download speed

- Symbol packages download substantially faster. Each package is split into parallel
  byte-range requests so the full CDN bandwidth is used rather than a single stream.
  The sidebar restores multiple packages at the same time rather than waiting for each
  one to finish before starting the next.

### Version resolution

- Restore now installs the BC version declared in your app.json. Previously, projects
  with a low platform compatibility value (such as 1.0.0.0) would silently fall back
  to the latest available version on the CDN rather than the version you targeted.
- The Setup Project path and the status bar display use the same corrected version
  reading logic.

### Package detail panel

- Version history is sorted by publish date, newest first. Versions that have been
  pulled from the feed are no longer shown.
- Project and license links are now clickable.

### General

- Update checks run in the background at startup. No notification appears unless
  updates are actually available.
- The sidebar shows loading indicators while results are being fetched.
- Switching away from the sidebar and back no longer triggers a full reload.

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
