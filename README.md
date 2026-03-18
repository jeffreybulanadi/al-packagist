# AL Packagist

[![VS Marketplace](https://img.shields.io/visual-studio-marketplace/v/learnbeyondbc.al-packagist)](https://marketplace.visualstudio.com/items?itemName=learnbeyondbc.al-packagist)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/learnbeyondbc.al-packagist)](https://marketplace.visualstudio.com/items?itemName=learnbeyondbc.al-packagist)

A package browser for Business Central AL projects. Search symbol feeds, see what your project needs, and install with one click.

## Features

- **Sidebar browser** — browse Microsoft Symbols and AppSource feeds from the activity bar. Filter by BC version and country, search by name. Results are cached so switching filters is fast.
- **Package details** — click any package to see version history, dependencies, and download count. Install from there.
- **Dependency tracking** — reads your `app.json` and shows what's installed, missing, or outdated. Status bar shows a summary like `BC 26 - AU - 3/5 symbols`. CodeLens appears above each dependency in `app.json`.
- **Restore** — install missing packages one by one, or hit Restore All to resolve the full dependency tree. Auto-restore on workspace open is on by default.
- **Custom feeds** — add private or Azure DevOps NuGet feeds. They show up as tabs next to the built-in ones.

## Getting Started

1. Install from the Marketplace.
2. Open a folder with an `app.json`.
3. Click the AL Packagist icon in the Activity Bar.

Works without an AL project too — handy if you just want to browse the feeds.

## Settings

| Setting | Default | Description |
|---|---|---|
| `alPackagist.defaultCountry` | `w1` | Country/region filter |
| `alPackagist.packagesFolder` | `.alpackages` | Where packages are stored |
| `alPackagist.includePrerelease` | `false` | Show prerelease versions |
| `alPackagist.autoRestoreOnOpen` | `true` | Restore missing symbols on startup |
| `alPackagist.customFeeds` | `[]` | Additional NuGet V3 feeds |

### Custom Feed Example

```json
"alPackagist.customFeeds": [
  {
    "name": "My Company Feed",
    "url": "https://pkgs.dev.azure.com/myorg/_packaging/myfeed/nuget/v3/index.json"
  }
]
```

## Commands

All available via `Ctrl+Shift+P`:

- **AL Packagist: Open Package Browser** — focus the sidebar
- **AL Packagist: Restore All Packages** — install everything that's missing
- **AL Packagist: Refresh Packages** — clear cache and reload
- **AL Packagist: Search Packages** — quick search

## Requirements

VS Code 1.85+. An `app.json` in the workspace for project-aware features.

## Issues

[GitHub Issues](https://github.com/learnbeyondbc/ALPackagist/issues)

## License

[MIT](LICENSE)
