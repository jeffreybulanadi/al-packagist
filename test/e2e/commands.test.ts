import {
  Workbench,
  InputBox,
  VSBrowser,
  WebDriver,
} from 'vscode-extension-tester';
import { expect } from 'chai';

describe('AL Packagist - Commands', function () {
  this.timeout(60_000);

  let driver: WebDriver;
  let workbench: Workbench;

  before(async function () {
    driver = VSBrowser.instance.driver;
    workbench = new Workbench();
    await driver.sleep(3_000);
  });

  afterEach(async function () {
    // Close any open input box after each test
    try {
      await driver.actions().sendKeys('\uE00C').perform(); // Escape key
    } catch {
      // ignore if nothing to close
    }
    await driver.sleep(500);
  });

  it('should register "AL Packagist: Open Package Browser" command', async function () {
    const input = await workbench.openCommandPrompt() as InputBox;
    await input.setText('>AL Packagist: Open Package Browser');
    await driver.sleep(1_500);
    const picks = await input.getQuickPicks();
    const labels = await Promise.all(picks.map(p => p.getLabel()));
    expect(labels.some(l => l.includes('Open Package Browser'))).to.be.true;
  });

  it('should register "AL Packagist: Refresh Packages" command', async function () {
    const input = await workbench.openCommandPrompt() as InputBox;
    await input.setText('>AL Packagist: Refresh Packages');
    await driver.sleep(1_500);
    const picks = await input.getQuickPicks();
    const labels = await Promise.all(picks.map(p => p.getLabel()));
    expect(labels.some(l => l.includes('Refresh Packages'))).to.be.true;
  });

  it('should register "AL Packagist: Search Packages" command', async function () {
    const input = await workbench.openCommandPrompt() as InputBox;
    await input.setText('>AL Packagist: Search Packages');
    await driver.sleep(1_500);
    const picks = await input.getQuickPicks();
    const labels = await Promise.all(picks.map(p => p.getLabel()));
    expect(labels.some(l => l.includes('Search Packages'))).to.be.true;
  });

  it('should register "AL Packagist: Restore All Packages" command', async function () {
    const input = await workbench.openCommandPrompt() as InputBox;
    await input.setText('>AL Packagist: Restore');
    await driver.sleep(1_500);
    const picks = await input.getQuickPicks();
    const labels = await Promise.all(picks.map(p => p.getLabel()));
    expect(labels.some(l => l.includes('Restore'))).to.be.true;
  });
});
