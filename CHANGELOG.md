# Changelog

## [0.1.0] - Initial Release

### Core
- Visual package browser sidebar
- Package detail panel in the editor with version history, dependencies, and install
- Browse Microsoft Symbols and AppSource feeds with switchable tabs
- Version and country/region filters supporting 40+ BC localizations
- One-click install of .app symbol files to .alpackages/
- Install All Core Symbols with full dependency tree resolution

### Tooling
- app.json CodeLens showing Installed, Outdated, or Missing status per dependency
- Restore All Packages command to install all missing dependencies at once
- Auto-restore on open, detecting missing symbols and offering to restore
- Status bar indicator showing BC version, country, and symbol count
- Installed Packages tree view for browsing, inspecting, and removing .app files

### Performance
- Stale-while-revalidate caching with persistent search cache across sessions
- Progressive rendering for country-specific searches
- Pre-warming of popular country feeds on activation
- Parallel page loading for NuGet registration API

### Configuration
- Custom NuGet V3 feed support for private and Azure DevOps feeds
- Configurable packages folder, default country, and prerelease toggle
- Auto-restore on/off setting
