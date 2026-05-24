# AL Packagist

[![Version](https://img.shields.io/github/package-json/v/jeffreybulanadi/al-packagist?color=0078D4&label=version)](package.json)
[![Tests](https://img.shields.io/github/actions/workflow/status/jeffreybulanadi/al-packagist/ci.yml?label=tests)](https://github.com/jeffreybulanadi/al-packagist/actions)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![License: MIT](https://img.shields.io/github/license/jeffreybulanadi/al-packagist)](LICENSE)

A VS Code extension that lets you browse, search, and install Business Central AL symbol packages for any version, cloud or on-premises, without leaving the editor.

## Why this exists

The built-in AL tooling in VS Code only surfaces the latest available symbols from Microsoft. That works fine if you are targeting the current cloud release, but not if your project or your customer is running an older or on-premises BC version.

AL Packagist reads the BC version you declared in `app.json` and fetches the exact symbol packages for that version. A project targeting BC 22 gets BC 22 symbols. A project targeting BC 27 gets BC 27 symbols. New BC releases appear in the version selector automatically without waiting for an extension update.

It covers any BC version from the NuGet package era onward, across 40+ country localizations, and also exposes the full AppSource symbol feed so you can install ISV packages the same way.

## Requirements

- VS Code 1.85.0 or later
- An AL project with an `app.json` at the workspace root

## Getting started

1. Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=jeffreybulanadi.al-packagist).
2. Open a folder containing an `app.json`.
3. Click the AL Packagist icon in the Activity Bar.

The sidebar reads your `app.json` and loads the matching symbol packages automatically.

## Features

### Package browser sidebar

The sidebar shows three tabs: **Microsoft Symbols**, **AppSource**, and any **custom feeds** you have configured.

- **Microsoft Symbols** -- filter by BC version and country/region. The version list is pulled live from Microsoft's artifact CDN.
- **AppSource** -- search by publisher name, extension name, or both. Results load the first 50 and continue loading as you scroll.
- **Custom feeds** -- any NuGet V3 feed you add in settings shows up here as its own tab.

Results are served from cache immediately and refreshed in the background, so the list appears without waiting for the network.

### AppSource search

The AppSource tab has a dedicated **Publisher** field and a separate **Extension name** field. You can search by either or both. Publisher names with spaces work correctly -- "Professional Advantage" finds the same results as "ProfessionalAdvantage" because the search normalizes the input to match how NuGet package IDs are formatted.

### Package detail panel

Clicking any package opens a detail panel showing:

- Description, authors, and tags
- Full version history sorted by publish date, with yanked versions excluded
- Dependency tree
- Project and license URLs as clickable links
- One-click install for any listed version

### app.json CodeLens

When you open `app.json`, AL Packagist places inline status labels above each entry in the `dependencies` array:

| Status | What it means |
|---|---|
| `Installed vX.X.X.X` | Package is present in `.alpackages` |
| `Outdated -- vX installed, vY available` | A newer version is available |
| `Missing -- click to restore` | Package is not in `.alpackages` |

A summary line above the array shows the count of installed and missing packages. Clicking the summary line runs Restore All Packages.

### Restore All Packages

Resolves the full dependency list for the current project and downloads anything not already in `.alpackages`.

Version resolution order:

1. `application` field in `app.json` -- this is the primary source (e.g. `"22.0.0.0"` targets BC 22 packages)
2. `platform` field in `app.json` -- used as fallback if `application` is absent
3. Latest available from Microsoft's CDN -- used if neither field is present

### Setup Project

A one-click action in the sidebar that installs all packages listed in `app.json`'s `dependencies` array. It asks which country localisation to use, resolves the correct version for each package, and installs in parallel.

### Install Core Symbols

Fetches the five core packages in one step: Platform, Application, System, SystemApplication, and BaseApplication. Uses the version from your `app.json` or falls back to the latest if no version is declared.

### Check for Updates

Runs in the background when you open a project. If any installed package has a newer version available, a notification bar appears in the sidebar showing which packages can be updated. You can update all at once or per package, and you can also trigger a manual check from the command palette.

### Installed Packages tree view

Lists every `.app` file in your packages folder. Right-click any entry to reveal it in File Explorer or remove it.

### Custom feeds

Add private registries or Azure DevOps artifact feeds in settings. Each feed appears as a tab in the sidebar.

```json
"alPackagist.customFeeds": [
  {
    "name": "Company Internal",
    "url": "https://pkgs.dev.azure.com/myorg/_packaging/myfeed/nuget/v3/index.json"
  }
]
```

## Settings

| Setting | Default | Description |
|---|---|---|
| `alPackagist.showReleaseNotesOnUpdate` | `true` | Automatically show release notes after an update |
| `alPackagist.defaultCountry` | `w1` | Default country/region filter when no project-specific country is detected |
| `alPackagist.packagesFolder` | `.alpackages` | Output folder for downloaded packages, relative to workspace root |
| `alPackagist.includePrerelease` | `false` | Include prerelease versions in search results |
| `alPackagist.autoRestoreOnOpen` | `true` | Check for missing packages when a project opens and prompt to restore |
| `alPackagist.customFeeds` | `[]` | Additional NuGet V3 feeds to show as tabs in the sidebar |

## Commands

| Command | What it does |
|---|---|
| `AL Packagist: Show Release Notes` | Opens the release notes panel for the current version |
| `AL Packagist: Restore All Packages` | Resolves and installs all missing packages for the current project |
| `AL Packagist: Check for Updates` | Checks installed packages for newer versions |
| `AL Packagist: Refresh Packages` | Clears the search cache and reloads the current feed |
| `AL Packagist: Open Package Browser` | Opens the full-panel package browser |

## How version resolution works

AL Packagist maps your declared BC version to a NuGet package version range. The major version segment is the key:

| `app.json` value | Packages installed |
|---|---|
| `"application": "22.0.0.0"` | BC 22.x.x.x series |
| `"application": "27.0.0.0"` | BC 27.x.x.x series |
| Neither field present | Latest available from CDN |

This is intentional. If your customer is still on BC 22, you always get BC 22 symbols regardless of what the platform field says or what the latest BC release is.

## Running tests

```bash
npm test
```

This runs integration tests followed by end-to-end UI tests. The test suite requires a VS Code installation accessible on the machine.

## Building from source

```bash
npm install
npm run build
```

To package a `.vsix`:

```bash
npm run package
```

## License

[MIT](LICENSE)

---

Built by [LearnBeyondBC](https://learnbeyondbc.com)
