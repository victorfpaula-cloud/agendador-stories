#!/usr/bin/env node
'use strict';
// usage: prepare-modules.js <checkout_dir> <repo_dir>
// Gives a checkout a node_modules WITHOUT reinstalling: a directory of symlinks to the repo's node_modules, plus tiny stubs for
// dependencies that the checkout's package.json lists but the repo's node_modules lacks (e.g. opentype.js, dropped from the working
// tree but still imported by `main`). Does nothing if the checkout already has a node_modules.
const fs = require('fs'), path = require('path');
const [dir, repo] = process.argv.slice(2);
const nm = path.join(dir, 'node_modules'), src = path.join(repo, 'node_modules');
if (fs.existsSync(nm)) process.exit(0);
fs.mkdirSync(nm);
for (const e of fs.readdirSync(src)) fs.symlinkSync(path.join(src, e), path.join(nm, e));
const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
  if (fs.existsSync(path.join(src, dep))) continue;
  const d = path.join(nm, dep);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: dep, version: '0.0.0-e2e-stub', main: 'index.js' }));
  fs.writeFileSync(path.join(d, 'index.js'), `const stub=()=>{throw new Error('${dep} is stubbed in the e2e sandbox (not installed)')};\nmodule.exports=new Proxy(stub,{get:(t,k)=>k==='__esModule'?false:stub,apply:stub});\n`);
  console.log(`>> stubbed missing dependency: ${dep}`);
}
