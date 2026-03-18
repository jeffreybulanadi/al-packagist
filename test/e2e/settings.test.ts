import {
  Workbench,
  VSBrowser,
  WebDriver,
  EditorView,
  SettingsEditor,
} from 'vscode-extension-tester';
import { expect } from 'chai';

describe('AL Packagist - Settings', function () {
  this.timeout(60_000);

  let driver: WebDriver;
  let workbench: Workbench;
  let settings: SettingsEditor;

  before(async function () {
    driver = VSBrowser.instance.driver;
    workbench = new Workbench();
    // Dismiss any open dialogs first
    try {
      await driver.actions().sendKeys('\uE00C').perform();
      await driver.sleep(500);
    } catch { /* ignore */ }
    // Open settings once for all tests
    settings = await workbench.openSettings();
    await driver.sleep(2_000);
  });

  it('should register extension settings under alPackagist namespace', async function () {
    const setting = await settings.findSetting('Default Country', 'AL Packagist');
    expect(setting).to.not.be.undefined;

    const value = await setting.getValue();
    expect(value).to.equal('w1');
  });

  it('should have packagesFolder setting defaulting to .alpackages', async function () {
    const setting = await settings.findSetting('Packages Folder', 'AL Packagist');
    expect(setting).to.not.be.undefined;

    const value = await setting.getValue();
    expect(value).to.equal('.alpackages');
  });

  it('should have includePrerelease setting defaulting to false', async function () {
    const setting = await settings.findSetting('Include Prerelease', 'AL Packagist');
    expect(setting).to.not.be.undefined;

    const value = await setting.getValue();
    expect(value).to.be.false;
  });

  after(async function () {
    try {
      const editorView = new EditorView();
      await editorView.closeAllEditors();
    } catch { /* ignore */ }
  });
});
