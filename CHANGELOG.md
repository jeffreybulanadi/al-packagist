# Changelog

All notable changes to AL Packagist are documented here.

## [Unreleased]

### Performance
- Full audit pass: parallel installs cut install time from ~50s to ~5s
- Parallel update checks - all packages checked concurrently instead of sequentially
- Removed artificial startup delays that were blocking the sidebar for 12+ seconds
- LRU cache capped at 200 entries to prevent unbounded memory growth
- Parallel NuGet registration page fetching
- Deduplication guard in dependency tree resolution prevents redundant fetches

### Fixed
- Version history in package details now sorted by published date, newest first
- Yanked (unlisted) package versions are excluded from the version list
- Latest version in the detail panel header now uses the highest version number, not registration insertion order
- Project URL and License links in the package detail panel now render as clickable links
- Theme change listener no longer leaks on extension reload

### Changed
- Nonce generation uses `crypto.randomBytes` instead of `Math.random`
- Shared `compareVersions` utility used consistently across the codebase
- All special characters (em dashes, box-drawing chars, Unicode arrows) removed from source

## [0.1.10] - 2025-01

### Added
- Auto-check for updates runs silently in the background on extension startup
- Inline action toolbar in the sidebar: Install Core Symbols, Setup Project, Check for Updates

### Fixed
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

### Fixed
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
