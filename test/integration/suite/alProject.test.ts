import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

suite('AL Project Detection', () => {
  suiteSetup(async () => {
    const ext = vscode.extensions.getExtension('learnbeyondbc.al-packagist');
    if (ext && !ext.isActive) {
      await ext.activate();
    }
    // Give the extension time to detect the workspace
    await new Promise(r => setTimeout(r, 3_000));
  });

  test('workspace should contain an app.json', () => {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    assert.ok(workspaceFolders && workspaceFolders.length > 0, 'No workspace folder open');

    const appJsonPath = path.join(workspaceFolders[0].uri.fsPath, 'app.json');
    assert.ok(fs.existsSync(appJsonPath), 'app.json not found in workspace');
  });

  test('app.json should be valid and have expected fields', () => {
    const workspaceFolders = vscode.workspace.workspaceFolders!;
    const appJsonPath = path.join(workspaceFolders[0].uri.fsPath, 'app.json');
    const raw = fs.readFileSync(appJsonPath, 'utf-8');
    const appJson = JSON.parse(raw);

    assert.ok(appJson.id, 'app.json missing "id"');
    assert.ok(appJson.name, 'app.json missing "name"');
    assert.ok(appJson.publisher, 'app.json missing "publisher"');
    assert.ok(appJson.version, 'app.json missing "version"');
    assert.ok(appJson.platform, 'app.json missing "platform"');
    assert.ok(appJson.dependencies, 'app.json missing "dependencies"');
    assert.ok(Array.isArray(appJson.dependencies), '"dependencies" should be an array');
    assert.ok(appJson.dependencies.length >= 2, 'Expected at least 2 dependencies');
  });

  test('app.json dependencies should have required fields', () => {
    const workspaceFolders = vscode.workspace.workspaceFolders!;
    const appJsonPath = path.join(workspaceFolders[0].uri.fsPath, 'app.json');
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf-8'));

    for (const dep of appJson.dependencies) {
      assert.ok(dep.id, `Dependency missing "id": ${JSON.stringify(dep)}`);
      assert.ok(dep.name, `Dependency missing "name": ${JSON.stringify(dep)}`);
      assert.ok(dep.publisher, `Dependency missing "publisher": ${JSON.stringify(dep)}`);
      assert.ok(dep.version, `Dependency missing "version": ${JSON.stringify(dep)}`);
    }
  });
});
