# AL Packagist

[![Version](https://img.shields.io/visual-studio-marketplace/v/jeffreybulanadi.al-packagist?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/jeffreybulanadi.al-packagist)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A package manager for Business Central AL development. Browse, install, and manage symbol packages for any BC version and country without leaving VS Code.

## Why this exists

BC development rarely fits a single version or a single country. You might be maintaining a client on BC 20 while building a new project on BC 26. You might be delivering a localized app for Australia, Germany, or the Netherlands - each needing country-specific symbol packages. You might need to set up a clean environment from scratch and want all core symbols in one shot.

AL Packagist gives you that control: any BC version from 14 to the latest, any of 40+ supported countries and regions, full dependency tree resolution, and AppSource packages alongside the Microsoft base symbols - all without leaving VS Code.

The version list is pulled directly from Microsoft's own artifact CDN at runtime, so new BC releases appear automatically with no extension update required.

## Features

**Package Browser**
The sidebar connects to the Microsoft Symbols and AppSource feeds. Filter by BC version and country/region. Search by name. Results are cached so switching filters is instant after the first load.

**Project Awareness**
The extension reads your `app.json` and tracks which symbols are installed, outdated, or missing. A status bar item shows at a glance - something like `BC 26 - AU - 3/5 symbols`. CodeLens labels appear above each dependency in `app.json` with live status.

**Install Core Symbols**
One click installs the full BC base symbol set - Platform, Application, and System - for the version and region your project needs. The version list comes from Microsoft's artifact CDN, so BC 28, 29, and beyond appear here the day they ship.

**Restore and Update**
Run *Restore All Packages* to resolve the full dependency tree and install everything missing. *Check for Updates* compares installed versions against the feed and shows what can be upgraded.

**Package Details**
Click any package to open a detail panel with version history sorted by publish date, the full dependency tree, and a one-click install button for any version.

**Custom Feeds**
Add private or Azure DevOps package feeds in settings. They show up as additional tabs alongside the built-in feeds - useful for ISVs with internal symbol libraries.

## Getting Started

1. Install from the VS Code Marketplace.
2. Open a folder with an `app.json` file.
3. Click the AL Packagist icon in the Activity Bar.

The extension also works without an AL project if you just want to browse what is available on the feeds.

## Settings

| Setting | Default | Description |
|---|---|---|
| `alPackagist.defaultCountry` | `w1` | Default country/region filter |
| `alPackagist.packagesFolder` | `.alpackages` | Folder where downloaded packages are stored |
| `alPackagist.includePrerelease` | `false` | Show prerelease versions |
| `alPackagist.autoRestoreOnOpen` | `true` | Offer to restore missing symbols when opening a project |
| `alPackagist.customFeeds` | `[]` | Additional NuGet V3 feeds |

### Adding a Custom Feed

```json
"alPackagist.customFeeds": [
  {
    "name": "My Company Feed",
    "url": "https://pkgs.dev.azure.com/myorg/_packaging/myfeed/nuget/v3/index.json"
  }
]
```

## Commands

| Command | Description |
|---|---|
| `AL Packagist: Restore All Packages` | Installs all missing dependencies for the current project |
| `AL Packagist: Check for Updates` | Checks installed packages for available upgrades |
| `AL Packagist: Refresh Packages` | Clears cache and reloads |
| `AL Packagist: Open Package Browser` | Opens the sidebar |

## License

[MIT](LICENSE)

---

Built by [LearnBeyondBC](https://learnbeyondbc.com)
