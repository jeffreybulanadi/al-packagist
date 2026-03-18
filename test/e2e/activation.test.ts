import {
  ActivityBar,
  SideBarView,
  Workbench,
  VSBrowser,
  WebDriver,
  ViewControl,
  By,
} from 'vscode-extension-tester';
import { expect } from 'chai';

describe('AL Packagist - Extension Activation', function () {
  this.timeout(60_000);

  let driver: WebDriver;

  before(async function () {
    driver = VSBrowser.instance.driver;
    // Wait for workbench to stabilize after opening the fixture workspace
    await VSBrowser.instance.waitForWorkbench(10_000);
    // Give extension time to detect app.json and activate
    await driver.sleep(5_000);
  });

  it('should register the AL Packagist view container in the activity bar', async function () {
    const activityBar = new ActivityBar();
    const controls = await activityBar.getViewControls();
    const titles = await Promise.all(controls.map(c => c.getTitle()));
    expect(titles).to.include('AL Packagist');
  });

  it('should open the sidebar when clicking the activity bar icon', async function () {
    const activityBar = new ActivityBar();
    const viewControl = await activityBar.getViewControl('AL Packagist') as ViewControl;
    expect(viewControl).to.not.be.undefined;
    await viewControl.openView();

    const sideBar = new SideBarView();
    const titlePart = sideBar.getTitlePart();
    const title = await titlePart.getTitle();
    expect(title.toUpperCase()).to.include('AL PACKAGIST');
  });

  it('should show the Package Browser section in the sidebar', async function () {
    const activityBar = new ActivityBar();
    const viewControl = await activityBar.getViewControl('AL Packagist') as ViewControl;
    await viewControl.openView();

    const sideBar = new SideBarView();
    const content = sideBar.getContent();
    const sections = await content.getSections();
    const sectionTitles = await Promise.all(sections.map(s => s.getTitle()));
    expect(sectionTitles.map(t => t.toUpperCase())).to.include('PACKAGE BROWSER');
  });

  it('should show the Installed Packages section in the sidebar', async function () {
    const sideBar = new SideBarView();
    const content = sideBar.getContent();
    const sections = await content.getSections();
    const sectionTitles = await Promise.all(sections.map(s => s.getTitle()));
    expect(sectionTitles.map(t => t.toUpperCase())).to.include('INSTALLED PACKAGES');
  });
});
