import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Settings', () => {
  let config: vscode.WorkspaceConfiguration;

  suiteSetup(() => {
    config = vscode.workspace.getConfiguration('alPackagist');
  });

  test('defaultCountry should default to "w1"', () => {
    const value = config.get<string>('defaultCountry');
    assert.strictEqual(value, 'w1');
  });

  test('packagesFolder should default to ".alpackages"', () => {
    const value = config.get<string>('packagesFolder');
    assert.strictEqual(value, '.alpackages');
  });

  test('includePrerelease should default to false', () => {
    const value = config.get<boolean>('includePrerelease');
    assert.strictEqual(value, false);
  });

  test('autoRestoreOnOpen should default to true', () => {
    const value = config.get<boolean>('autoRestoreOnOpen');
    assert.strictEqual(value, true);
  });

  test('customFeedUrl should default to empty string', () => {
    const value = config.get<string>('customFeedUrl');
    assert.strictEqual(value, '');
  });

  test('customFeeds should default to empty array', () => {
    const value = config.get<unknown[]>('customFeeds');
    assert.ok(Array.isArray(value));
    assert.strictEqual(value!.length, 0);
  });

  test('settings should be updatable', async () => {
    await config.update('defaultCountry', 'us', vscode.ConfigurationTarget.Workspace);
    const updated = vscode.workspace.getConfiguration('alPackagist').get<string>('defaultCountry');
    assert.strictEqual(updated, 'us');

    // Reset
    await config.update('defaultCountry', undefined, vscode.ConfigurationTarget.Workspace);
  });
});
