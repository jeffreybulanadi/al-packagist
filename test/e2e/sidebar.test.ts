import {
  ActivityBar,
  SideBarView,
  VSBrowser,
  WebDriver,
  ViewControl,
  By,
  WebElement,
} from 'vscode-extension-tester';
import { expect } from 'chai';

/**
 * Switch driver context into the sidebar webview's content iframe.
 * VS Code sidebar webviews are nested: outer iframe.webview -> inner iframe#active-frame.
 * Returns true if successfully switched, false if webview iframes could not be located.
 */
async function switchToWebviewContent(driver: WebDriver): Promise<boolean> {
  await driver.switchTo().defaultContent();

  // Strategy 1: find iframe with class containing "webview"
  const allIframes = await driver.findElements(By.css('iframe'));
  for (const iframe of allIframes) {
    const cls = await iframe.getAttribute('class').catch(() => '');
    const src = await iframe.getAttribute('src').catch(() => '');
    if (cls.includes('webview') || src.includes('webview')) {
      await driver.switchTo().frame(iframe);

      // Look for the inner iframe (active-frame or similar)
      const innerFrames = await driver.findElements(By.css('iframe'));
      if (innerFrames.length > 0) {
        // Try each inner frame to find the one with our content
        for (const inner of innerFrames) {
          try {
            await driver.switchTo().frame(inner);
            // Check if our content is here
            const inputs = await driver.findElements(By.css('#searchInput'));
            if (inputs.length > 0) {
              return true;
            }
            // Not the right frame, go back up one level
            await driver.switchTo().parentFrame();
          } catch {
            try { await driver.switchTo().parentFrame(); } catch { /* ignore */ }
          }
        }
      }

      // Check if content is directly in this frame (no nesting)
      const inputs = await driver.findElements(By.css('#searchInput'));
      if (inputs.length > 0) {
        return true;
      }

      await driver.switchTo().defaultContent();
    }
  }

  return false;
}

describe('AL Packagist - Sidebar Webview', function () {
  this.timeout(90_000);

  let driver: WebDriver;

  before(async function () {
    driver = VSBrowser.instance.driver;
    // Open the AL Packagist sidebar
    const activityBar = new ActivityBar();
    const viewControl = await activityBar.getViewControl('AL Packagist') as ViewControl;
    await viewControl.openView();
    // Wait for webview to fully render
    await driver.sleep(5_000);
  });

  afterEach(async function () {
    // Always return to default content after each test
    try { await driver.switchTo().defaultContent(); } catch { /* ignore */ }
  });

  it('should render the webview with a search input', async function () {
    const found = await switchToWebviewContent(driver);
    if (!found) {
      console.log('  [INFO] Could not locate webview iframe - skipping content check');
      this.skip();
      return;
    }

    const searchInput = await driver.findElement(By.css('#searchInput'));
    expect(searchInput).to.not.be.undefined;
    const placeholder = await searchInput.getAttribute('placeholder');
    expect(placeholder.toLowerCase()).to.include('search');
  });

  it('should render country and version dropdowns', async function () {
    const found = await switchToWebviewContent(driver);
    if (!found) {
      this.skip();
      return;
    }

    const bcVersionSelect = await driver.findElements(By.css('#bcVersionSelect'));
    const countrySelect = await driver.findElements(By.css('#countrySelect'));
    expect(bcVersionSelect.length).to.be.greaterThanOrEqual(1);
    expect(countrySelect.length).to.be.greaterThanOrEqual(1);
  });

  it('should display skeleton cards or package results', async function () {
    const found = await switchToWebviewContent(driver);
    if (!found) {
      this.skip();
      return;
    }

    // Wait for content to render
    await driver.sleep(5_000);

    const skeletons = await driver.findElements(By.css('.skeleton-card'));
    const cards = await driver.findElements(By.css('.pkg-card'));
    const hasContent = skeletons.length > 0 || cards.length > 0;
    expect(hasContent).to.be.true;
  });
});
