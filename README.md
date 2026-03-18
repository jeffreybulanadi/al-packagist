# AL Packagist

Browse and install Business Central symbol packages without leaving VS Code. Pick your BC version, pick your country, and get what you need.

---

## What it does

**Browse feeds.** The sidebar shows packages from the Microsoft Symbols and AppSource feeds. Filter by BC version (14 through 27) and country/region. Search by name. Results are cached so switching between filters is fast after the first load.

**See package details.** Click any package to open a detail panel in the editor. Version history, dependency tree, download count, and an install button in one place.

**Know what your project needs.** The extension reads your `app.json` and figures out which symbols are missing. The status bar shows something like `BC 26 - AU - 3/5 symbols`. CodeLens labels appear above each dependency in `app.json` with their current status.

**Install and restore.** Install individual packages with a button, or run Restore All to resolve the full dependency tree and install everything that is missing. When you open a workspace with missing symbols, the extension can restore them automatically.

**Use your own feeds.** Add private or Azure DevOps package feeds through settings. They show up as additional tabs in the sidebar.

---

## Getting Started

1. Install from the VS Code Marketplace.
2. Open a folder that contains `app.json`.
3. Click the AL Packagist icon in the Activity Bar.

The extension also works without an AL project if you just want to explore what is available on the feeds.

---

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `alPackagist.defaultCountry` | `w1` | Default country/region filter |
| `alPackagist.packagesFolder` | `.alpackages` | Where downloaded packages go |
| `alPackagist.includePrerelease` | `false` | Show prerelease versions |
| `alPackagist.autoRestoreOnOpen` | `true` | Offer to restore missing symbols on startup |
| `alPackagist.customFeeds` | `[]` | Additional package feeds |

### Custom Feeds

```json
"alPackagist.customFeeds": [
  {
    "name": "My Company Feed",
    "url": "https://pkgs.dev.azure.com/myorg/_packaging/myfeed/nuget/v3/index.json"
  }
]
```

---

## Commands

| Command | What it does |
|---------|-------------|
| `AL Packagist: Open Package Browser` | Opens the sidebar |
| `AL Packagist: Restore All Packages` | Installs all missing dependencies |
| `AL Packagist: Refresh Packages` | Clears cache and reloads |
| `AL Packagist: Search Packages` | Opens a quick search input |

---

## Development

```bash
npm install
npm run build
# F5 to launch the Extension Development Host
```

## License

[MIT](LICENSE)

---

Built by [LearnBeyondBC](https://learnbeyondbc.com)
