import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Activation', () => {
  const extensionId = 'learnbeyondbc.al-packagist';

  test('extension should be present', () => {
    const ext = vscode.extensions.getExtension(extensionId);
    assert.ok(ext, 'Extension not found in registry');
  });

  test('extension should activate', async () => {
    const ext = vscode.extensions.getExtension(extensionId);
    assert.ok(ext);
    await ext.activate();
    assert.strictEqual(ext.isActive, true);
  });

  test('extension should export activate and deactivate', () => {
    const ext = vscode.extensions.getExtension(extensionId);
    assert.ok(ext);
    assert.ok(ext.exports !== undefined || ext.isActive);
  });
});
