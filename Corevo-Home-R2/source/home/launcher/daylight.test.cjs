'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Daylight = require('./daylight.js');
const place = {latitude:60,longitude:10};
const at = (date, coordinates=place) => Daylight.resolve({...coordinates,now:new Date(date)});
function luminance(hex) {
  const values=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  return .2126*values[0]+.7152*values[1]+.0722*values[2];
}
function ratio(a,b) { const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); }
function firstCrossing(day, threshold) {
  const start=Date.parse(day+'T00:00:00Z');
  for(let minute=0;minute<1440;minute++) {
    const value=Daylight.resolve({...place,now:start+minute*60000});
    if(value.altitudeDegrees>=threshold)return minute;
  }
  return null;
}
test('solar altitude matches the trusted upstream SunCalc v1.9.0 position fixture',()=>{
  const expected=-0.7000406838781611*180/Math.PI; // Official pinned test.js, date2013-03-05UTC,50.5N30.5E.
  const value=at('2013-03-05T00:00:00Z',{latitude:50.5,longitude:30.5});
  assert.ok(Math.abs(value.altitudeDegrees-expected)<1e-11);
  assert.equal(value.phase,'night');
  assert.equal(value.amount,0);
  // Additional frozen getPosition results calculated from the exact pinned upstream source.
  for(const [date,latitude,longitude,expectedDegrees] of [
    ['2026-03-21T06:30:00Z',0,0,5.570881138985846],
    ['2026-06-21T12:00:00Z',89,0,24.43930736473466]
  ]) assert.ok(Math.abs(at(date,{latitude,longitude}).altitudeDegrees-expectedDegrees)<1e-11,date);
});
test('invalid or absent location/date is unconfigured without a guessed place or palette',()=>{
  for(const value of [undefined,{}, {now:Date.now()}, {...place,now:null}, {...place,now:'2026-11-27'},
    {...place,now:NaN}, {...place,now:Infinity}, {...place,now:new Date(NaN)},
    {latitude:91,longitude:0,now:0},{latitude:0,longitude:181,now:0},
    {latitude:'60',longitude:15,now:0},{latitude:0,longitude:NaN,now:0}]) {
    assert.deepEqual(Daylight.resolve(value),{configured:false});
  }
});
test('A synthetic northern latitude dawn brightens and dusk darkens monotonically on27November2026',()=>{
  const dawn=[],dusk=[];
  for(let minute=0;minute<=150;minute+=5) {
    dawn.push(at(new Date(Date.parse('2026-11-27T05:30:00Z')+minute*60000)));
  }
  for(let minute=0;minute<=180;minute+=5) {
    dusk.push(at(new Date(Date.parse('2026-11-27T12:30:00Z')+minute*60000)));
  }
  assert.equal(dawn[0].amount,0);
  assert.ok(dawn[dawn.length-1].amount>.1);
  assert.equal(dusk[dusk.length-1].amount,0);
  assert.ok(dusk[0].amount>.1);
  assert.ok(dawn.some(v=>v.phase==='dawn'));
  assert.ok(dusk.some(v=>v.phase==='dusk'));
  for(let i=1;i<dawn.length;i++)assert.ok(dawn[i].amount>=dawn[i-1].amount,'dawn'+i);
  for(let i=1;i<dusk.length;i++)assert.ok(dusk[i].amount<=dusk[i-1].amount,'dusk'+i);
});
test('seasonal dawn follows solar position instead of a fixed local hour',()=>{
  const winter=firstCrossing('2026-11-27',-6),summer=firstCrossing('2026-06-21',-6);
  assert.notEqual(winter,null);
  assert.notEqual(summer,null);
  assert.ok(winter-summer>180,'summer civil dawn must occur substantially earlier in UTC');
});
test('polar day/night remain finite without rise/set assumptions',()=>{
  for(const latitude of [-90,-89,69.65,89,90])for(const date of ['2026-06-21','2026-12-21'])for(const hour of [0,6,12,18]) {
    const result=at(date+'T'+String(hour).padStart(2,'0')+':00:00Z',{latitude,longitude:18.96});
    assert.equal(result.configured,true);
    assert.ok(Number.isFinite(result.altitudeDegrees));
    assert.ok(result.amount>=0&&result.amount<=1);
  }
  assert.equal(at('2026-06-21T12:00:00Z',{latitude:89,longitude:0}).phase,'day');
  assert.equal(at('2026-12-21T12:00:00Z',{latitude:89,longitude:0}).phase,'night');
});
test('full night has an exact black OLED background; full day is naturally pale',()=>{
  const night=at('2026-11-27T23:00:00Z'),day=at('2026-06-21T11:00:00Z');
  assert.equal(night.variables['--night'],'#000000');
  assert.equal(night.light,false);
  assert.ok(luminance(night.variables['--deep'])<.01);
  assert.equal(day.light,true);
  assert.ok(luminance(day.variables['--night'])>.75);
  assert.notEqual(day.variables['--night'],'#ffffff');
});
test('all text/accent and focus pairs meet WCAG AA through the complete twilight fraction sweep',()=>{
  // Equatorial dawn crosses the entire altitude interval. Bisect actual dates rather than add a test-only amount override.
  const begin=Date.parse('2026-03-21T05:00:00Z'),end=Date.parse('2026-03-21T07:30:00Z');
  let polarityChanges=0,previousLight=null,previousSurfaces=null;
  for(let step=0;step<=200;step++) {
    const target=step/200;
    let low=begin,high=end,result;
    for(let i=0;i<30;i++) {
      const mid=(low+high)/2;
      result=Daylight.resolve({now:mid,latitude:0,longitude:0});
      if(result.amount<target)low=mid;else high=mid;
    }
    if(target===0)result=Daylight.resolve({now:begin,latitude:0,longitude:0});
    if(target===1)result=Daylight.resolve({now:end,latitude:0,longitude:0});
    assert.ok(Math.abs(result.amount-target)<1e-6,'amount'+target);
    const v=result.variables;
    for(const text of ['--chalk','--muted','--mint','--teal','--warning'])for(const surface of ['--night','--deep','--deep-2']) {
      assert.ok(ratio(v[text],v[surface])>=4.5,text+' on '+surface+' at '+target+' ratio'+ratio(v[text],v[surface]));
    }
    for(const surface of ['--mint','--teal'])assert.ok(ratio(v['--focus-text'],v[surface])>=4.5,'focus at'+target);
    const surfaces=['--night','--deep','--deep-2'].map(key=>v[key].slice(1).match(/../g).map(value=>parseInt(value,16)));
    if(previousSurfaces)for(let i=0;i<surfaces.length;i++)for(let channel=0;channel<3;channel++) {
      assert.ok(Math.abs(surfaces[i][channel]-previousSurfaces[i][channel])<=3,'surface colors must progress without a crossover jump');
    }
    previousSurfaces=surfaces;
    if(previousLight!==null&&previousLight!==result.light)polarityChanges++;
    previousLight=result.light;
  }
  assert.equal(polarityChanges,1,'readable text should switch polarity once, without gray interpolation');
});
test('date and millisecond inputs agree and resolution does not mutate caller data',()=>{
  const options={...place,now:new Date('2026-11-27T13:00:00Z')};
  const before=options.now.valueOf();
  const first=Daylight.resolve(options),second=Daylight.resolve({...place,now:before});
  assert.deepEqual(first,second);
  assert.equal(options.now.valueOf(),before);
  first.variables['--night']='#ffffff';
  assert.notEqual(Daylight.resolve(options).variables['--night'],'#ffffff');
});
