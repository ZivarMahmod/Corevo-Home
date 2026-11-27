'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
test('public area model is the reproducible fictional example with no geographic registration',()=>{
  const data=require('./naromrade-data.js');
  const source=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../../../map-source/model-base.json'),'utf8'));
  assert.deepEqual(data,source);
  assert.equal(data.mode,'mock');assert.equal(data.id,'example-village');
  assert.ok(data.buildings.every(b=>b.source.kind==='fictional'));
  assert.deepEqual(data.home,{buildingId:null,x:800,y:550,label:'Exempelparken',source:'fictional-example'});
  assert.equal(data.bounds.unit,'model-units');
  assert.ok(data.stops.every(s=>!('latitude' in s)&&!('longitude' in s)));
  assert.equal(data.attribution.href,'');
});
test('real Canvas live positions are bounded, latest-only and redraw without simulation or cache rebuild', {timeout:30000},async t=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.COREVO_CHROMIUM_PATH||chromium.executablePath(),args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1000,height:650}});
    await page.route('**/*',route=>route.abort('blockedbyclient'));
    await page.setContent('<canvas id="area" style="width:900px;height:550px"></canvas>');
    await page.evaluate(()=>{window.rafCalls=0;const raf=requestAnimationFrame.bind(window);window.requestAnimationFrame=fn=>{rafCalls++;return raf(fn);};});
    for(const name of ['naromrade-data.js','naromrade-engine.js'])await page.addScriptTag({path:path.join(__dirname,name)});
    const initial=await page.evaluate(()=>{
      window.scene=new CorevoNeighborhood(document.querySelector('canvas'),{data:CorevoAreaData,quality:'eco',activity:'calm',paused:true,buses:true,traffic:false,people:false,cyclists:false});
      return {stats:scene.getStats(),simulation:scene.getSimulation(),rafCalls};
    });
    assert.equal(initial.stats.busCount,0,'simulated buses are forbidden even when requested');
    assert.equal(initial.simulation.buses.length,0);
    assert.equal(initial.stats.animationActive,false);
    assert.equal(initial.rafCalls,0);
    const first=await page.evaluate(()=>{
      window.received=Date.now();
      const result=scene.setLiveVehicles([{id:'gps-15',x:800,y:600,bearing:90,line:'15',observedAt:null,fetchedAt:received}]);
      const p=scene.project(800,600,0),canvas=scene.canvas;
      const pixel=Array.from(scene.ctx.getImageData(Math.floor(p.x*canvas.width/scene.cssWidth),Math.floor(p.y*canvas.height/scene.cssHeight),1,1).data);
      return {result,stats:scene.getStats(),positions:scene.getLiveVehicles(),pixel,rafCalls};
    });
    assert.equal(first.result.accepted,true);
    assert.equal(first.result.drawn,true);
    assert.equal(first.stats.liveVehicleCount,1);
    assert.equal(first.positions[0].observedAt,null,'fetch receipt must never be presented as a measured GPS observation');
    assert.ok(first.positions[0].fetchedAt>0);
    assert.equal(first.stats.staticBuilds,initial.stats.staticBuilds);
    assert.equal(first.stats.cacheBytes,initial.stats.cacheBytes);
    assert.deepEqual(first.pixel,[246,211,150,255],'visible pin anchor must be at the exact projected received coordinate');
    assert.equal(first.rafCalls,0,'GPS update must not start an animation loop');
    const unchanged=await page.evaluate(()=>scene.setLiveVehicles(scene.getLiveVehicles()));
    assert.equal(unchanged.changed,false);
    assert.equal(unchanged.drawn,false);
    const older=await page.evaluate(()=>scene.setLiveVehicles([{id:'gps-15',x:100,y:100,line:'15',fetchedAt:received-1000}]));
    assert.equal(older.changed,false,'an older in-flight response must not move a latest marker backwards');
    const invalid=await page.evaluate(()=>{
      const before=scene.getLiveVehicles(),draws=scene.getStats().draws;
      const good={id:'bad',x:20,y:30,line:'15',fetchedAt:received+1000};
      const lists=[[{...good,x:NaN}],[{...good,x:-1}],[{...good,y:CorevoAreaData.bounds.height+1}],
        [{...good,id:'bad\n'}],[{...good,bearing:500}],[{...good,line:'bad\nline'}],[{...good,fetchedAt:'bad'}],
        [{...good,fetchedAt:null,observedAt:null}],Array.from({length:65},(_,i)=>({...good,id:'bus'+i})),
        [{...good},{...good,x:21}]];
      return {results:lists.map(rows=>scene.setLiveVehicles(rows)),before,after:scene.getLiveVehicles(),beforeDraws:draws,afterDraws:scene.getStats().draws};
    });
    assert.ok(invalid.results.every(r=>r.accepted===false));
    assert.deepEqual(invalid.after,invalid.before);
    assert.equal(invalid.afterDraws,invalid.beforeDraws);
    const newer=await page.evaluate(()=>{
      const result=scene.setLiveVehicles([{id:'gps-15',x:820,y:620,bearing:180,line:15,fetchedAt:new Date(received+2000).toISOString()}]);
      const copy=scene.getLiveVehicles();copy[0].x=999;
      return {result,positions:scene.getLiveVehicles(),stats:scene.getStats()};
    });
    assert.equal(newer.result.accepted,true);
    assert.equal(newer.positions[0].x,820);
    assert.equal(newer.positions[0].line,'15');
    assert.equal(newer.stats.staticBuilds,initial.stats.staticBuilds);
    const receiptOnly=await page.evaluate(()=>scene.setLiveVehicles([{...scene.getLiveVehicles()[0],fetchedAt:received+3000}]));
    assert.equal(receiptOnly.changed,true);
    assert.equal(receiptOnly.drawn,false,'a timestamp-only receipt changes no canvas pixels');
    const duplicate=await page.evaluate(()=>scene.setLiveVehicles([
      {...scene.getLiveVehicles()[0],x:100,fetchedAt:received+3999},
      {...scene.getLiveVehicles()[0],fetchedAt:received+4000}]));
    assert.equal(duplicate.accepted,true);
    assert.equal((await page.evaluate(()=>scene.getLiveVehicles()))[0].x,820,'a snapshot with duplicate IDs uses only its newest received position');
    await page.evaluate(()=>scene.setOptions({paused:false,traffic:true,people:true,cyclists:true,buses:true}));
    await page.waitForTimeout(150);
    const moving=await page.evaluate(()=>({positions:scene.getLiveVehicles(),stats:scene.getStats()}));
    assert.equal(moving.stats.busCount,0);
    assert.ok(moving.stats.frames>0);
    assert.equal(moving.positions[0].x,820,'illustrative motion must never extrapolate real GPS coordinates');
    assert.equal(moving.positions[0].y,620);
    await page.evaluate(()=>scene.setOptions({paused:true,traffic:false,people:false,cyclists:false}));
    const clear=await page.evaluate(()=>({result:scene.setLiveVehicles([]),stats:scene.getStats(),rafCalls}));
    assert.equal(clear.result.accepted,true);
    assert.equal(clear.stats.liveVehicleCount,0);
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(()=>rafCalls),clear.rafCalls,'clearing live positions does not leave a frame loop');
    const destroyed=await page.evaluate(()=>{scene.destroy();return {stats:scene.getStats(),rejected:scene.setLiveVehicles([])};});
    assert.equal(destroyed.stats.cacheBytes,0);
    assert.equal(destroyed.stats.liveVehicleCount,0);
    assert.equal(destroyed.rejected.accepted,false);
    t.diagnostic(JSON.stringify({browser:browser.version(),modelObjects:initial.stats.objects,cacheBytes:initial.stats.cacheBytes,
      staticBuilds:initial.stats.staticBuilds,gpsDraws:first.stats.draws-initial.stats.draws,staticRafCalls:first.rafCalls,sourceObservationUnknown:first.positions[0].observedAt===null}));
  } finally {await browser.close();}
});
