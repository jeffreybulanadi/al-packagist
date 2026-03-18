import {
  StatusBar,
  VSBrowser,
  WebDriver,
  By,
} from 'vscode-extension-tester';
import { expect } from 'chai';

describe('AL Packagist - Status Bar', function () {
  this.timeout(60_000);

  let driver: WebDriver;

  before(async function () {
    driver = VSBrowser.instance.driver;
    // Give the extension time to detect the AL project and populate the status bar
    await driver.sleep(8_000);
  });

  it('should show a status bar item with BC version info', async function () {
    const statusBar = new StatusBar();
    const items = await statusBar.getItems();

    // Look for our status bar item. It should contain "BC" in its text.
    let found = false;
    for (const item of items) {
      try {
        const text = await item.getText();
        if (text.includes('BC')) {
          found = true;

          // Verify format contains version number (e.g., "BC 25")
          expect(text).to.match(/BC\s+\d+/);
          break;
        }
      } catch {
        // Some status bar items may not have text
        continue;
      }
    }

    expect(found, 'Status bar should contain a "BC ..." item').to.be.true;
  });

  it('should include country code in the status bar', async function () {
    const statusBar = new StatusBar();
    const items = await statusBar.getItems();

    let statusText = '';
    for (const item of items) {
      try {
        const text = await item.getText();
        if (text.includes('BC')) {
          statusText = text;
          break;
        }
      } catch {
        continue;
      }
    }

    // The status bar should show country code (from defaultCountry setting, defaults to "w1")
    // Format: "BC 25 - W1 - X symbols" or similar
    expect(statusText.toUpperCase()).to.include('W1');
  });
});
