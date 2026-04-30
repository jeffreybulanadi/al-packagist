# AL Packagist

[![Version](https://img.shields.io/visual-studio-marketplace/v/jeffreybulanadi.al-packagist?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/jeffreybulanadi.al-packagist)](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Browse and install Business Central symbol packages from inside VS Code - any version from BC 14 up, across 40+ countries and regions.

## What it does

The sidebar browses the Microsoft Symbols and AppSource feeds. Pick a BC version and country, search by name, click a package to see its version history and dependencies, then install with one click.

Need a full environment set up fast? *Install Core Symbols* grabs Platform, Application, and System together. The version list comes from Microsoft's artifact CDN, so new BC releases show up the day they ship without waiting for an extension update.

Open an AL project and the extension reads your `app.json`. CodeLens labels above each dependency show whether it's installed, outdated, or missing. The status bar keeps a running count. *Restore All Packages* installs everything missing, including the full dependency tree. *Check for Updates* shows what can be upgraded.

Private or Azure DevOps feeds can be added in settings and appear as tabs in the sidebar.

## Getting Started

1. Install from the VS Code Marketplace.
2. Open a folder with an `app.json` file.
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
