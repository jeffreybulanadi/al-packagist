# Changelog

All notable changes to AL Packagist are documented here.

## [1.1.1] - 2026-05-25

### Improved

- README expanded with a visual capabilities walkthrough covering the full install workflow from package browser to CodeLens restore.
- CodeLens per-dependency status is now informational only. The single restore action lives on the summary line, removing the duplicate "Missing - Click to restore" entry that appeared alongside it.

## [1.1.0] - 2026-05-24

### Highlights

- **Version switching now works reliably.** Switching from Latest to any specific BC version (BC21, BC24, etc.) shows the full package list every time. Previously it could revert to 4-5 core packages after a brief flash of the full list.
- **No more duplicate packages in Latest.** The Latest view shows each Microsoft package exactly once at its highest version. BC28 packages appear before BC27 or BC26 packages so the most current symbols are always at the top.
- **Memory-friendly cache.** The search cache moved from VS Code's internal state storage (where it could reach 82 MB) to a small dedicated file on disk. This removes a source of instability on some machines and makes the cache reliable across sessions.
- **Release notes panel.** Opens automatically the first time VS Code starts after a new version is installed. Reopen any time via AL Packagist: Show Release Notes in the Command Palette. Set `alPackagist.showReleaseNotesOnUpdate` to `false` to disable automatic opening.

### Fixed

- Switching from Latest to a specific BC version showed only 4-5 core packages instead of the full list.
- The Latest feed occasionally showed two entries for the same Microsoft package when Microsoft re-published it under a new identifier for BC28.
- A JavaScript error caused "Failed to load packages: fullResultsPosted is not defined" when switching to the AT localisation (and possibly others) after the sidebar had previously loaded results.

### Improved

- Packages at newer BC releases appear before older ones within the non-core group. BC28 packages come before BC27 or BC26 so the most current symbols are always easy to find.
- Scrolling through long package lists is smoother. Cards pre-load before the scroll position reaches the bottom, removing visible gaps during fast scrolling.
- Country and region lists are discovered live from the feed. New localisations added by Microsoft appear in the selector without waiting for an extension update.
- First-run load no longer fires duplicate sets of network requests. The prewarm and the sidebar's initial browse now share a single in-flight request when both start at the same time.

### Changed

- Search cache is stored in `%APPDATA%\Code\User\globalStorage\jeffreybulanadi.al-packagist\search-cache.v3.json` instead of VS Code's globalState.

## [1.0.0] - 2026-05-01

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

## [0.1.10] - 2026-04-06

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

## [0.1.9] - 2026-03-20

### Added
- Check for Updates command: compares installed packages against the feed and shows available upgrades
- Inline action toolbar replaces the previous separate button layout

### Corrected
- Feed tab switching now clears stale results immediately

## [0.1.8] - 2026-03-18

### Changed
- UI polish: border radius, description snippets, improved empty states
- Action buttons aligned to the right of the filter row
- Setup Project and Install Core Symbols placed on a compact single row

## [0.1.0] - 2026-03-18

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
