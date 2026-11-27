"use strict";
const {spawnSync}=require('node:child_process');
const choices=process.platform==='win32'?[['py','-3'],['python'],['python3']]:[['python3'],['python']];
for(const [program,...prefix] of choices){const result=spawnSync(program,[...prefix,...process.argv.slice(2)],{stdio:'inherit'});if(result.error&&result.error.code==='ENOENT')continue;if(result.error){console.error(result.error.message);process.exit(1)}process.exit(result.status??1)}
console.error('Install Python3.12 or later and put it on PATH.');process.exit(1);
