import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Commands', () => {
  const expectedCommands = [
    'alPackagist.openBrowser',
    'alPackagist.refreshPackages',
    'alPackagist.searchPackages',
    'alPackagist.restorePackages',
    'alPackagist.refreshInstalled',
    'alPackagist.uninstallPackage',
    'alPackagist.revealPackage',
  ];

  suiteSetup(async () => {
    // Ensure the extension is active
    const ext = vscode.extensions.getExtension('learnbeyondbc.al-packagist');
    if (ext && !ext.isActive) {
      await ext.activate();
    }
  });

  test('all commands should be registered', async () => {
    const allCommands = await vscode.commands.getCommands(true);
    for (const cmd of expectedCommands) {
      assert.ok(
        allCommands.includes(cmd),
        `Command "${cmd}" not found in registered commands`,
      );
    }
  });

  test('openBrowser command should execute without error', async () => {
    await assert.doesNotReject(
      async () => { await vscode.commands.executeCommand('alPackagist.openBrowser'); },
    );
  });

  test('refreshPackages command should execute without error', async () => {
    await assert.doesNotReject(
      async () => { await vscode.commands.executeCommand('alPackagist.refreshPackages'); },
    );
  });

  test('refreshInstalled command should execute without error', async () => {
    await assert.doesNotReject(
      async () => { await vscode.commands.executeCommand('alPackagist.refreshInstalled'); },
    );
  });
});
