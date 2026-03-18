// @ts-check
const esbuild = require('esbuild');
const path = require('path');

const isProduction = process.argv.includes('--production');
const isWatch = process.argv.includes('--watch');

/** @type {esbuild.BuildOptions} */
const extensionConfig = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: !isProduction,
  minify: isProduction,
  tsconfig: 'tsconfig.json',
};

/** @type {esbuild.BuildOptions} */
const sidebarWebviewConfig = {
  entryPoints: ['src/webview/sidebar/index.ts'],
  bundle: true,
  outfile: 'dist/webview/sidebar.js',
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: !isProduction,
  minify: isProduction,
  tsconfig: 'tsconfig.webview.json',
};

/** @type {esbuild.BuildOptions} */
const detailWebviewConfig = {
  entryPoints: ['src/webview/detail/index.ts'],
  bundle: true,
  outfile: 'dist/webview/detail.js',
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: !isProduction,
  minify: isProduction,
  tsconfig: 'tsconfig.webview.json',
};

async function main() {
  const configs = [extensionConfig, sidebarWebviewConfig, detailWebviewConfig];

  if (isWatch) {
    const contexts = await Promise.all(
      configs.map(config => esbuild.context({
        ...config,
        plugins: [{
          name: 'rebuild-notify',
          setup(build) {
            build.onEnd(result => {
              if (result.errors.length === 0) {
                console.log('[esbuild] Build complete.');
              }
            });
          },
        }],
      }))
    );
    await Promise.all(contexts.map(ctx => ctx.watch()));
    console.log('[esbuild] Watching for changes...');
  } else {
    await Promise.all(configs.map(config => esbuild.build(config)));
    console.log('[esbuild] Build complete.');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
