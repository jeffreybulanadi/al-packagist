# AL Packagist

[![Version](https://img.shields.io/visual-studio-marketplace/v/jeffreybulanadi.al-packagist?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/jeffreybulanadi.al-packagist)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Getting AL symbol packages onto your machine should not require a workaround. AL Packagist gives you a package browser directly in VS Code, version-aware and region-aware, so you can find and install the exact symbols your project needs without leaving the editor.

## The problem it solves

When you open an AL project targeting an older or on-premises Business Central version, the standard tooling falls short. The built-in download options pull from Microsoft's CDN but only surface the latest available build. If your customer is still running BC 22 on-premises, you need BC 22 symbols, not whatever shipped last month.

AL Packagist reads the version you declared in `app.json`, queries Microsoft's artifact CDN to find the corresponding symbol packages, and installs them into `.alpackages`. It covers any BC version from the NuGet era onward, across 40+ country localizations, pulled live from the CDN so new releases appear without an extension update.

## Features

### Package browser sidebar

The sidebar has three tabs: Microsoft Symbols, AppSource, and any custom feeds you configure. The Microsoft Symbols tab lets you filter by BC version and country/region. Results load using a stale-while-revalidate strategy so the UI stays responsive even when the feed is slow.

### AppSource search

The AppSource tab has dedicated Publisher and Extension name fields rather than a single generic box. You can narrow by publisher alone, extension name alone, or both together. Results are filtered client-side as well, so publisher names that appear in the package ID but not the authors list are still matched correctly.

### Package detail panel

Clicking any result opens a detail view showing the package description, full version history sorted by publish date with yanked versions excluded, the dependency tree, and a one-click install button. Project and license URLs render as clickable links.

### app.json CodeLens

When you open `app.json`, AL Packagist places a status label above each dependency entry: Installed with the current version, Outdated with the version gap, or Missing with a link to restore. A summary line above the dependencies array shows how many are installed and how many are missing.

### Restore All Packages

The restore command resolves the full dependency tree for your project and installs everything that is not already in `.alpackages`. It reads the BC version from the `application` field in `app.json`, which maps directly to the NuGet package version series (for example, BC 27 corresponds to the 27.x.x.x package range). If no version is declared, it falls back to the latest available from the CDN.

### Install Core Symbols

The Install Core Symbols action fetches Platform, Application, System, SystemApplication, and BaseApplication in one step. The version list comes from Microsoft's artifact CDN rather than a hardcoded list, so new BC releases show up automatically.

### Check for Updates

The extension checks your installed packages against the feed in the background when you open a project. If newer versions are available, a notification appears in the sidebar. You can also trigger a manual check from the command palette.

### Installed Packages tree view

The Installed Packages panel lists every `.app` file currently in your packages folder. You can inspect, reveal in the file explorer, or remove packages from there.

### Custom feeds

Private registries and Azure DevOps artifact feeds are supported. Add a feed name and NuGet V3 service index URL in settings and it appears as a tab in the sidebar alongside the built-in feeds.

## Getting started

1. Install from the VS Code Marketplace.
2. Open a folder containing an `app.json`.
3. Click the AL Packagist icon in the Activity Bar.

The sidebar will detect your project, read the BC version and country from `app.json` and your settings, and load the matching symbols.

## Settings

| Setting | Default | Description |
|---|---|---|
| `alPackagist.defaultCountry` | `w1` | Country/region filter used when no project-specific country is set |
| `alPackagist.packagesFolder` | `.alpackages` | Folder where downloaded packages are stored, relative to the workspace root |
| `alPackagist.includePrerelease` | `false` | Include prerelease versions in search results |
| `alPackagist.autoRestoreOnOpen` | `true` | Check for missing symbols when a project is opened and offer to restore them |
| `alPackagist.customFeeds` | `[]` | Additional NuGet V3 feeds shown as tabs in the sidebar |

### Adding a custom feed

```json
"alPackagist.customFeeds": [
  {
    "name": "Company Feed",
    "url": "https://pkgs.dev.azure.com/myorg/_packaging/myfeed/nuget/v3/index.json"
  }
]
```

## Commands

| Command | Description |
|---|---|
| `AL Packagist: Restore All Packages` | Resolves and installs all missing dependencies for the current project |
| `AL Packagist: Check for Updates` | Checks installed packages for available upgrades |
| `AL Packagist: Refresh Packages` | Clears the search cache and reloads results |
| `AL Packagist: Open Package Browser` | Opens the full-panel browser view |

## How version resolution works

AL Packagist determines which BC version to target in this order:

1. The major version from the `application` field in `app.json` (for example, `"27.0.0.0"` resolves to BC 27 packages).
2. The major version from the `platform` field, if `application` is absent or below the NuGet era.
3. The latest major version from Microsoft's artifact CDN, if neither field yields a usable version.

This means an on-premises project with `"application": "22.0.0.0"` will always restore BC 22 symbols, not whatever the CDN reports as current.

## How the CDN integration works

The version list, country list, and package metadata all come from Microsoft's artifact CDN and NuGet V3 feeds at runtime. Nothing is hardcoded. When Microsoft ships a new BC release, it appears in the version selector on the next CDN refresh without requiring an extension update. The extension caches responses with a stale-while-revalidate strategy so the UI loads immediately from cache and refreshes in the background.

## License

[MIT](LICENSE)

---

Built by [LearnBeyondBC](https://learnbeyondbc.com)
