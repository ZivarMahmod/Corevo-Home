'use strict';
// Actual layout/focus/gesture check. Requires a functioning Chromium installation.
// This starts only a local fake API and static server; it never knows a TV address.
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const web=path.resolve(__dirname,'..');
const screenshots=process.env.COREVO_SCREENSHOT_DIR;
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
let profile={revision:'0',preferences:{theme:'dark',sort:'manual',layout:'dashboard',favorites:[]}};
let lease={ownerId:null,ownerName:null,expiresAt:0,mine:false};
const commands=[];
const session={authenticated:true,user:{id:'fixture-owner',username:'fixture',displayName:'Alex',role:'owner'},csrfToken:'fixture-csrf',environment:'stable',version:'R5 local browser fixture'};
const tv=()=>({connected:true,model:'Lokalt testmål',foreground:'home',source:'Home',revision:'a'.repeat(64),
  apps:[{id:'home',name:'Corevo Home'},{id:'tube',name:'YouTube'},{id:'music',name:'Music & Radio'}],
  capabilities:{keys:['up','down','left','right','ok','back','home','vol-up','vol-down','mute','play','pause'],launch:true,pointer:false,text:false},lease});

async function main(){
  const server=http.createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://127.0.0.1');
      if(url.pathname.startsWith('/api/v1/')){
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        const body=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
        const route=url.pathname.slice('/api/v1'.length);let data;
        if(route==='/session')data=session;
        else if(route==='/profile'){
          if(req.method==='PUT')profile={revision:String(Number(profile.revision)+1),preferences:body.preferences};data=profile;
        }else if(route==='/media/config')data={available:false,reason:'Lokal layoutfixtur. Ingen fysisk bildkälla är ansluten.'};
        else if(route==='/tv/state')data=tv();
        else if(route==='/tv/lease'){lease=body.action==='release'?{ownerId:null,ownerName:null,expiresAt:0,mine:false}:{ownerId:'fixture-owner',ownerName:'Alex',expiresAt:Date.now()+120000,mine:true};data=lease;}
        else if(route==='/tv/command'){commands.push(body);data={status:'verified',operationId:'fixture-operation',state:tv()};}
        else if(route==='/tokens')data={tokens:[]};
        else if(route==='/invites')data={invites:[]};
        else if(route==='/users')data={users:[session.user]};
        else {res.writeHead(404);return res.end('{}');}
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(data));
      }
      const name=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1));
      const file=path.resolve(web,name);if(!file.startsWith(web+path.sep)){res.writeHead(403);return res.end();}
      const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(data);
    }catch{res.writeHead(500);res.end('Local test fixture error');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({headless:true,...(process.env.COREVO_CHROMIUM_PATH?{executablePath:process.env.COREVO_CHROMIUM_PATH}:{})});
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base);await page.getByText('Ansluten',{exact:true}).waitFor();
    assert.equal(await page.locator('video').isVisible(),false);
    assert.equal(await page.locator('body').evaluate(body=>body.scrollWidth>innerWidth),false,'portrait must not overflow horizontally');
    assert.equal(await page.locator('#lease-button').count(),0);
    await page.getByRole('button',{name:'Upp',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('[data-key=up]').disabled);
    assert.equal(commands[0].key,'up');
    await page.getByRole('tab',{name:'Svepstyrning'}).click();
    const bounds=await page.locator('#touchpad').boundingBox();
    await page.mouse.move(bounds.x+40,bounds.y+70);await page.mouse.down();await page.mouse.move(bounds.x+140,bounds.y+70);await page.mouse.up();
    await page.waitForFunction(()=>!document.querySelector('[data-key=up]').disabled);assert.equal(commands.at(-1).key,'right');
    await page.getByRole('button',{name:'Lägg till YouTube som favorit',exact:true}).click();
    await page.getByRole('button',{name:'Min vy',exact:true}).click();
    await page.locator('#favorites').getByText('YouTube',{exact:true}).waitFor();
    await page.locator('#preferences-form select[name=theme]').selectOption('light');await page.getByRole('button',{name:'Spara min vy'}).click();
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
    assert.equal(commands.length,2,'personal actions must not issue physical commands');
    if(screenshots){await fs.mkdir(screenshots,{recursive:true});await page.screenshot({path:path.join(screenshots,'remote-personal-390.png'),fullPage:true});}
    await page.getByRole('button',{name:'TV',exact:true}).click();
    await page.getByRole('tab',{name:'Knappar',exact:true}).click();
    for(const viewport of [{width:320,height:740},{width:390,height:844},{width:844,height:390},{width:1440,height:1000}]){
      await page.setViewportSize(viewport);await page.waitForTimeout(80);
      assert.equal(await page.locator('body').evaluate(body=>body.scrollWidth>innerWidth),false,'no horizontal overflow at '+viewport.width);
      const remoteBounds=await page.locator('[data-key=up]').boundingBox();assert.ok(remoteBounds.height>=44,'control target remains usable');
      if(viewport.width<=850)for(const selector of ['#account-button','.favorite-toggle','#mode-touch']){
        for(const box of await page.locator(selector).evaluateAll(elements=>elements.map(element=>({width:element.getBoundingClientRect().width,height:element.getBoundingClientRect().height})))){
          assert.ok(box.width>=44&&box.height>=44,selector+' touch target must be at least 44px');
        }
      }
      if(screenshots)await page.screenshot({path:path.join(screenshots,'remote-tv-'+viewport.width+'.png'),fullPage:true});
    }
    assert.deepEqual(errors,[]);console.log('PASS Chromium: portrait, landscape, desktop, real clicks/swipe, direct control, favorites, theme.');
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error('Browser verification did not complete:',error.message);process.exitCode=1;});
