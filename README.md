# AL Packagist

[![Version](https://img.shields.io/visual-studio-marketplace/v/jeffreybulanadi.al-packagist?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/jeffreybulanadi.al-packagist)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Browse and install Business Central symbol packages from inside VS Code. No more hunting for the right `.app` file or manually managing `.alpackages/` - pick your BC version and region, search, and install.

## Features

**Package Browser**
The sidebar connects to the Microsoft Symbols and AppSource feeds. Filter by BC version (14 and up) and country/region. Search by name. Results cache automatically so switching filters is instant after the first load.

**Package Details**
Click any package to open a detail panel with version history sorted by release date, the full dependency tree, and a one-click install button.

**Project Awareness**
The extension reads your `app.json` and tracks which symbols are installed, outdated, or missing. A status bar item shows something like `BC 26 - AU - 3/5 symbols`. CodeLens labels appear above each dependency so you know the status at a glance.

**Install Core Symbols**
One click installs the full BC base symbol set - Platform, Application, and System - at the version and region matching your project.

**Restore and Update**
Run *Restore All Packages* to install everything missing in one go, including the full dependency tree. *Check for Updates* compares your installed versions against the feed and shows what can be upgraded.

**Custom Feeds**
Add private or Azure DevOps package feeds in settings. They appear as additional tabs alongside the built-in feeds.

## Getting Started

1. Install from the VS Code Marketplace.
2. Open a folder with an `app.json` file.
3. Click the AL Packagist icon in the Activity Bar.

The extension also works without an AL project if you just want to browse the feeds.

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
