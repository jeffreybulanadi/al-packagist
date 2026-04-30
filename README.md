# AL Packagist

[![Version](https://img.shields.io/visual-studio-marketplace/v/jeffreybulanadi.al-packagist?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/jeffreybulanadi.al-packagist)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Not everyone is on the latest BC. A lot of customers are still on older on-premises versions, and when you need to set up a dev environment for them, the existing tools leave you on your own - they only cover recent builds.

AL Packagist lets you browse and install symbol packages for any BC version from 14 up, across 40+ countries and regions, directly from VS Code. The version list comes live from Microsoft's artifact CDN so it stays current without needing an extension update.

## Features

- Browse Microsoft Symbols and AppSource feeds from the sidebar; filter by BC version and country, search by name
- Click any package to see version history sorted by publish date, dependency tree, and install it
- Install Core Symbols gets Platform, Application, and System in one shot - version list comes live from Microsoft's artifact CDN so new releases show up without an extension update
- Reads `app.json` and shows CodeLens labels (installed / outdated / missing) above each dependency
- Status bar shows current BC version, country, and symbol count
- Restore All Packages resolves the full dependency tree and installs everything missing
- Check for Updates shows which installed packages have newer versions on the feed
- Add private or Azure DevOps feeds in settings; they appear as extra tabs in the sidebar

## Getting Started

1. Install from the VS Code Marketplace.
2. Open a folder with an `app.json`.
3. Click the AL Packagist icon in the Activity Bar.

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
