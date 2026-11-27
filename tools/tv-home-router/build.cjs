"use strict";
// Build only the text plugin. Never build, sign or install a Vetro WGT.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..'),out=process.argv[2];
if(!out)throw new Error('Usage: node tools/tv-home-router/build.cjs /absolute/output/corevo-home-plugin.json');
if(!path.isAbsolute(out))throw new Error('Use an absolute artifact output path');
for(const target of [out,out+'.sha256']) {
  let current=target;
  while(true) {
    if(fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())throw new Error('Linked plugin output is not allowed');
    const parent=path.dirname(current);if(parent===current)break;current=parent;
  }
}
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'manifest.json'),'utf8'));
function licensed(source,licensePath) {
  const license=fs.readFileSync(licensePath,'utf8').trim();
  if(!license.includes('Permission is hereby granted, free of charge'))throw new Error('Required MIT license is missing');
  if(license.includes('*/'))throw new Error('License cannot be embedded safely as a JS comment');
  return '/*\n'+license+'\n*/\n'+fs.readFileSync(source,'utf8');
}
const files={'index.js':licensed(path.join(__dirname,'index.js'),path.join(root,'LICENSE-R5-MIT.txt'))};
for(const file of ['dock.js','dock-catalog.js','atomic-file.js']) {
  files['service/'+file]=licensed(path.join(root,'Vetro-kallkod/app/service',file),path.join(root,'Vetro-kallkod/LICENSE'));
}
const bundle=JSON.stringify({format:'vetro-plugin',version:1,manifest,files})+'\n';
if(Buffer.byteLength(bundle,'utf8')>512*1024)throw new Error('Plugin bundle exceeds host limit');
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,bundle);
const sha=crypto.createHash('sha256').update(bundle,'utf8').digest('hex');
fs.writeFileSync(out+'.sha256',sha+'  '+path.basename(out)+'\n');
console.log(JSON.stringify({artifact:out,sha256:sha,bytes:Buffer.byteLength(bundle),files:Object.keys(files)},null,2));
