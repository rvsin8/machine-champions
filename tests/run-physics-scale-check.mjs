import {mkdtemp,mkdir,readFile,writeFile,rm,symlink,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dependencies=resolve(process.argv[2]||join(root,'node_modules'));
await access(join(dependencies,'cannon-es/package.json'));
const temporary=await mkdtemp(join(tmpdir(),'machine-champions-physics-'));
try {
 await writeFile(join(temporary,'package.json'),'{"type":"module"}');
 await symlink(dependencies,join(temporary,'node_modules'),'dir');
 for(const name of ['lib/game/model.ts','lib/game/physics.ts','lib/game/physics-legacy.ts','lib/game/tournament.ts','tests/physics-scale-check.ts']) {
  const source=(await readFile(join(root,name),'utf8')).replace(/from '((?:\.\/|\.\.\/)[^']+)'/g,(_match,path)=>`from '${path}.ts'`);
  await mkdir(dirname(join(temporary,name)),{recursive:true});await writeFile(join(temporary,name),source);
 }
 const result=spawnSync(process.execPath,['--experimental-transform-types',join(temporary,'tests/physics-scale-check.ts')],{stdio:'inherit'});process.exitCode=result.status??1;
} finally {await rm(temporary,{recursive:true,force:true});}
