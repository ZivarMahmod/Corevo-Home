"""Build the fictional example map, or validate and import your own local model."""
from __future__ import annotations
import argparse,hashlib,json,math
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parents[1]
MAX_BYTES=2*1024*1024
LIMITS={'buildings':500,'roads':32,'paths':128,'pedestrianPaths':128,'greens':128,'trees':1000,'stops':32,'landmarks':32,'furniture':256,'crossings':64,'trafficRoutes':8}
FIELDS={
 'buildings':{'id','name','polygon','height','roof','color','roofColor','construction','source'},
 'roads':{'id','name','path','width','source'},'paths':{'id','name','path','width','source'},
 'pedestrianPaths':{'id','path','width','source'},'greens':{'id','name','polygon','color','type','source'},
 'trees':{'x','y','r','source'},'stops':{'id','name','label','x','y','description'},
 'landmarks':{'id','label','x','y'},
 'furniture':{'id','type','x','y','angle','length','width','height','illustrative','source'},
 'crossings':{'id','x','y','angle','width','illustrative','source'},
 'trafficRoutes':{'id','path','lane','speed','source'}}
TOP={'version','mode','id','title','areaName','bounds','home','route','attribution','precision','provenance'}|set(LIMITS)
def number(v,low,high):
 return not isinstance(v,bool) and isinstance(v,(int,float)) and low<=v<=high and math.isfinite(v)
def label(v,limit=160):
 return isinstance(v,str) and 0<len(v)<=limit and not any(ord(c)<32 for c in v)
def validate(data,mode):
 if not isinstance(data,dict) or set(data)-TOP or data.get('version')!=1 or data.get('mode')!=mode:raise ValueError('Expected version 1 map, selected mode and supported fields')
 if not all(label(data.get(k),80) for k in ('id','title','areaName')):raise ValueError('Map needs a short id, title and areaName')
 bounds=data.get('bounds')
 if not isinstance(bounds,dict) or set(bounds)!={'width','height','unit'} or bounds['unit']!='model-units' or not all(number(bounds[k],100,10000) for k in ('width','height')):raise ValueError('Bounds require finite width/height 100..10000 and unit=model-units')
 def point(x,y):
  if not number(x,0,bounds['width']) or not number(y,0,bounds['height']):raise ValueError('Point is invalid or outside map bounds')
 def geometry(points,minimum):
  if not isinstance(points,list) or not minimum<=len(points)<=128:raise ValueError('Invalid or excessive geometry point list')
  for p in points:
   if not isinstance(p,list) or len(p)!=2:raise ValueError('Points must be [x,y]')
   point(*p)
 home=data.get('home')
 if not isinstance(home,dict) or set(home)!={'buildingId','x','y','label','source'} or not label(home['label'],80):raise ValueError('Map needs a labelled focus point (home), not a required residence')
 if home['buildingId'] is not None and not label(home['buildingId'],80):raise ValueError('Invalid focus building id')
 if home['source']!=('fictional-example' if mode=='mock' else 'local-custom'):raise ValueError('Focus source must match map mode')
 point(home['x'],home['y'])
 route=data.get('route')
 if not isinstance(route,dict) or set(route)-{'id','label','path','width','source','live'} or not label(route.get('id'),80):raise ValueError('Map needs one route with an id')
 geometry(route.get('path'),2)
 if 'width' in route and not number(route['width'],0,300):raise ValueError('Invalid route width')
 identifiers={route['id']}
 for name,limit in LIMITS.items():
  rows=data.get(name,[])
  if not isinstance(rows,list) or len(rows)>limit or name=='buildings' and not rows:raise ValueError('Invalid or excessive collection: '+name)
  row_ids=set()
  for row in rows:
   if not isinstance(row,dict) or set(row)-FIELDS[name]:raise ValueError('Unsupported fields in '+name)
   if name!='trees' and 'id' not in row:raise ValueError('Missing map object id in '+name)
   if 'id' in row:
    if not label(row['id'],80) or row['id'] in row_ids or name!='landmarks' and row['id'] in identifiers:raise ValueError('Map IDs must be short and unique (landmarks may reference buildings)')
    row_ids.add(row['id'])
    if name!='landmarks':identifiers.add(row['id'])
   if name in {'buildings','greens'}:geometry(row.get('polygon'),3)
   if name in {'roads','paths','pedestrianPaths','trafficRoutes'}:geometry(row.get('path'),2)
   if name=='trafficRoutes' and sum(math.hypot(b[0]-a[0],b[1]-a[1]) for a,b in zip(row['path'],row['path'][1:]))<40:raise ValueError('Illustrative traffic route must be at least 40 model units')
   if name in {'trees','stops','landmarks','furniture','crossings'}:point(row.get('x'),row.get('y'))
   if name=='buildings' and not number(row.get('height'),0,300):raise ValueError('Building height must be 0..300')
   if 'roof' in row and row['roof'] not in {'flat','pitched'}:raise ValueError('Roof must be flat or pitched')
   for key in ('width','length','height','r'):
    if key in row and not number(row[key],0,300):raise ValueError('Invalid model dimension')
   for key,low,high in [('lane',2.8,5),('speed',4,45),('angle',-360,360)]:
    if key in row and not number(row[key],low,high):raise ValueError('Invalid model '+key)
   if mode=='mock' and name=='buildings' and row.get('source')!={'kind':'fictional'}:raise ValueError('Mock buildings must be explicitly fictional')
 if home['buildingId'] is not None and not any(b.get('id')==home['buildingId'] for b in data['buildings']):raise ValueError('Focus building is missing')
 credit=data.get('attribution')
 if not isinstance(credit,dict) or set(credit)-{'text','href'} or not label(credit.get('text'),240):raise ValueError('Map needs a source/attribution description')
 if credit.get('href'):
  p=urlsplit(credit['href'])
  if p.scheme!='https' or not p.hostname or p.username or p.password or p.fragment:raise ValueError('Source link must use HTTPS without credentials')
 def safe(v,depth=0):
  if depth>10:raise ValueError('Excessive map nesting')
  if v is None or isinstance(v,bool):return
  if isinstance(v,str):
   if len(v)>500 or any(ord(c)<32 for c in v):raise ValueError('Invalid map text')
  elif isinstance(v,(int,float)):
   if not -1e12<=v<=1e12 or not math.isfinite(v):raise ValueError('Nonfinite or excessive map number')
  elif isinstance(v,dict):
   for k,item in v.items():
    if not label(k,80) or k in {'__proto__','constructor','prototype'}:raise ValueError('Unsupported map key')
    safe(item,depth+1)
  elif isinstance(v,list):
   for item in v:safe(item,depth+1)
  else:raise ValueError('Unsupported map value')
 safe(data)
 return data
def load(path,mode):
 path=Path(path)
 if path.is_symlink() or not path.is_file() or path.stat().st_size>MAX_BYTES:raise ValueError('Map must be a regular JSON file no larger than 2 MiB')
 def pairs(items):
  result={}
  for k,v in items:
   if k in result:raise ValueError('Duplicate map key')
   result[k]=v
  return result
 return validate(json.loads(path.read_text(encoding='utf-8'),object_pairs_hook=pairs),mode)
def render(data):
 title='Fictional example map; no real address or geographic registration.' if data['mode']=='mock' else 'User-supplied local map; see embedded source attribution.'
 return ('/* '+title+' */\n(function(root,factory){ var data=factory(); if(typeof module==="object"&&module.exports)module.exports=data; if(root)root.CorevoAreaData=data; }(typeof window!=="undefined"?window:null,function(){ "use strict"; return '+json.dumps(data,ensure_ascii=False,indent=2)+'; }));\n')
def main():
 parser=argparse.ArgumentParser(description=__doc__)
 parser.add_argument('--config',type=Path,help='Your ignored local custom JSON, never JavaScript')
 args=parser.parse_args()
 try:
  data=load(args.config or ROOT/'map-source/model-base.json','custom' if args.config else 'mock')
  output=ROOT/'Corevo-Home-R2/source/home/launcher/naromrade-data.js'
  if output.is_symlink():raise ValueError('Generated map output cannot be a symlink')
  output.write_text(render(data),encoding='utf-8',newline='\n')
 except (ValueError,OSError,TypeError,KeyError) as error:parser.exit(2,str(error)+'\n')
 print('Built',data['mode'],'map:',len(data['buildings']),'buildings; SHA256',hashlib.sha256(output.read_bytes()).hexdigest())
if __name__=='__main__':main()
