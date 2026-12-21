import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Bundle the same game and physics into one distributable HTML file. No server is included.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flags = process.argv.slice(2);
if (flags.length && (flags.length !== 2 || flags[0] !== '--tools-directory')) throw new Error('Usage: node scripts/build-offline.mjs [--tools-directory /absolute/path/to/build-tools]');
let configuredTools = '';
try { configuredTools = (await readFile(join(root, '.sites-runtime/build-tools-path'), 'utf8')).trim(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const toolsDirectory = flags[1] ? resolve(flags[1]) : configuredTools ? resolve(configuredTools) : root;
const requireTools = createRequire(join(toolsDirectory, 'package.json'));
const { build } = requireTools('esbuild');
const postcss = requireTools('postcss');
const tailwindModule = requireTools('@tailwindcss/postcss');
const tailwindcss = tailwindModule.default || tailwindModule;
const packageAliases = toolsDirectory === root ? {} : Object.fromEntries(['react', 'react-dom', 'three', 'cannon-es', 'lucide-react'].map(name => [name, join(toolsDirectory, 'node_modules', name)]));
const result = await build({
  absWorkingDir: root,
  entryPoints: ['standalone.tsx'],
  outfile: join(root, 'outputs/offline/machine-champions.js'),
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  tsconfig: join(root, 'tsconfig.json'),
  nodePaths: [join(toolsDirectory, 'node_modules')],
  alias: packageAliases,
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'inline',
  metafile: true,
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.jpeg': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
  plugins: [{
    name: 'offline-css',
    setup(builder) {
      builder.onLoad({ filter: /\.css$/ }, async ({ path }) => {
        const source = await readFile(path, 'utf8');
        const processed = await postcss([tailwindcss({ base: root, optimize: true })]).process(source, { from: path, map: false });
        for (const warning of processed.warnings()) console.warn(warning.toString());
        return { contents: processed.css, loader: 'css', resolveDir: dirname(path) };
      });
    },
  }],
});

const external = Object.values(result.metafile.outputs).flatMap(output => output.imports).filter(item => item.external && !item.path.startsWith('data:'));
if (external.length) throw new Error(`Offline bundle still depends on external assets: ${external.map(item => item.path).join(', ')}`);
const javascript = result.outputFiles.find(file => file.path.endsWith('.js'))?.text;
const css = result.outputFiles.find(file => file.path.endsWith('.css'))?.text;
if (!javascript || !css) throw new Error('The standalone build did not produce both JavaScript and CSS.');
const safeScript = javascript.replace(/<\/script/gi, '<\\/script');
const safeStyles = css.replace(/<\/style/gi, '<\\/style');
// This lightweight shell exists before the game bundle executes. The bar is
// deliberately indeterminate: no asset count or completion percentage is known.
const loadingMarkup = `<main class="mc-runtime mc-runtime--loading" aria-labelledby="mc-boot-title"><section class="mc-runtime__card"><div class="mc-runtime__brand"><span class="mc-runtime__mark" aria-hidden="true"><svg width="31" height="31" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.7 6.3 3 3a1 1 0 0 0 1.4 0l2.8-2.8a6 6 0 0 1-7.9 7.9l-7.2 7.2a2.1 2.1 0 0 1-3-3l7.2-7.2a6 6 0 0 1 7.9-7.9l-2.8 2.8a1 1 0 0 0 0 1.4Z"/></svg></span><span>Machine Champions<span class="mc-runtime__dot">.</span></span></div><h1 id="mc-boot-title">Opening the<br><em>build bay.</em></h1><p class="mc-runtime__lead" role="status">Loading the workshop and tournament controls.</p><div class="mc-runtime__loading-track" aria-hidden="true"><span></span></div><p class="mc-runtime__signature">Build. Test. Compete.</p></section></main>`;
const html = `<!doctype html>
<html lang="en" data-offline="true">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10161c"><meta name="description" content="Build, test, and compete in a classroom engineering tournament."><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(await readFile(join(root,'public/favicon.svg'),'utf8'))}"><title>Machine Champions — Offline classroom</title><style>${safeStyles}</style></head>
<body><div id="root">${loadingMarkup}</div><noscript><style>.mc-runtime--loading{display:none}</style><main class="mc-runtime"><section class="mc-runtime__card"><div class="mc-runtime__brand">Machine Champions<span class="mc-runtime__dot">.</span></div><h1>Let’s open the<br><em>build bay.</em></h1><p class="mc-runtime__lead">Enable JavaScript in your browser, then reload this page to play.</p><p class="mc-runtime__signature">Build. Test. Compete.</p></section></main></noscript><script>window.__MACHINE_CHAMPIONS_OFFLINE__=true;window.setTimeout(function(){${safeScript}},0);</script></body>
</html>`;
const destination = join(root, 'public/machine-champions-offline.html');
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, html);
console.log(`Offline game created: ${destination} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
