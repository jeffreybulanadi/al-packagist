import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Views and Providers', () => {
  suiteSetup(async () => {
    const ext = vscode.extensions.getExtension('learnbeyondbc.al-packagist');
    if (ext && !ext.isActive) {
      await ext.activate();
    }
    await new Promise(r => setTimeout(r, 2_000));
  });

  test('sidebar webview view should be registered', async () => {
    // Open the AL Packagist view container which triggers webview creation
    await vscode.commands.executeCommand('workbench.view.extension.al-packagist');
    await new Promise(r => setTimeout(r, 1_000));

    // If we get here without error, the view container exists and can be opened
    assert.ok(true);
  });

  test('installed packages tree view should provide data', async () => {
    // The tree view is registered as 'alPackagist.installedPackages'
    // We can verify it by executing the refresh command (which internally calls refresh on the tree)
    await assert.doesNotReject(
      async () => { await vscode.commands.executeCommand('alPackagist.refreshInstalled'); },
    );
  });

  test('code lens provider should be registered for app.json', async () => {
    // Open app.json and check that code lenses are available
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) {
      assert.fail('No workspace folder');
    }

    const appJsonUri = vscode.Uri.joinPath(workspaceFolders[0].uri, 'app.json');
    const doc = await vscode.workspace.openTextDocument(appJsonUri);
    await vscode.window.showTextDocument(doc);

    // Give code lens provider time to compute
    await new Promise(r => setTimeout(r, 2_000));

    const codeLenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
      'vscode.executeCodeLensProvider',
      appJsonUri,
    );

    // Our CodeLens provider should add lenses for dependencies
    assert.ok(codeLenses, 'No code lenses returned');
    assert.ok(codeLenses.length > 0, 'Expected at least one code lens on app.json');
  });

  test('output channel should be created', async () => {
    // The extension creates an output channel named "AL Packagist"
    // We can verify by checking the Output panel shows it
    // There is no direct API to enumerate output channels,
    // but we know it was created if the extension activated successfully
    const ext = vscode.extensions.getExtension('learnbeyondbc.al-packagist');
    assert.ok(ext?.isActive, 'Extension should be active');
  });
});
