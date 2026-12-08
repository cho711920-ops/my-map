import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
const source=readFileSync('js/map.js','utf8');
const ast=ts.createSourceFile('map.js',source,ts.ScriptTarget.Latest,true);
const names=new Set(['drawMapClustersOnlyV639','redrawSelectedMarkers','clearMap','createClusterOverlayPlaneV322',
  'prepareClusterOverlayLayerV322','createClusterOverlayV322','updateClusterOverlayContentV308','setClusterOverlayZIndexV321']);
const runtime=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.has(n.name?.text)).map(n=>n.getText(ast)).join('\n');
function cluster(key,count=2,lat=36.35,mode=''){
  return {key,regionMode:mode,latlng:{getLat:()=>lat,getLng:()=>127.38},items:Array.from({length:count},(_,i)=>({key:key+'-'+i,done:false}))};
}
function sdkMap(id){
  return {id,center:cluster('center').latlng,getCenter(){return this.center;},getProjection(){
    return {containerPointFromCoords:point=>({x:point.getLng()*10000,y:-point.getLat()*10000})};
  }};
}
function element(){
  return {style:{},innerHTML:'',children:[],parentNode:null,
    appendChild(child){child.remove();this.children.push(child);child.parentNode=this;},
    remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(child=>child!==this);this.parentNode=null;}},
    contains(){return false;}
  };
}
function fixture(){
  const events=[],stats={created:0,content:0,position:0},snapshot={selected:null};
  const c={window:null,overlays:[],map:sdkMap('map'),jsPinnedClusterSelectionV6515:null,isRendering:false,next:[],count:null,
    selected:null,document:{getElementById:()=>({innerHTML:'rows'}),createElement:element},
    captureClusterSelectionSnapshotV638:()=>({...snapshot}),restoreClusterSelectionSnapshotV638(s){c.selected=s.selected;},
    getStableClusterSourceItemsV690:rows=>rows,shouldUseWorldGridClustersV690:()=>true,groupByAddress:rows=>rows,
    createClustersForCurrentZoomV655:()=>c.next,isDone:item=>item.done,isClusterSelected:key=>c.selected===key,
    getFieldVisitClusterClassV684:()=>'',isAdministrativeClusterSelectedV1:cl=>c.selected===cl.key,
    buildClusterOverlayContentV655:(cl,classes)=>cl.key+':'+cl.items.length+':'+classes+(cl.holdNote?' data-hold-icon="other"':''),
    updateMapListingCountV825:rows=>{c.count=rows.length;},
    kakao:{maps:{CustomOverlay:class{
      constructor(options){stats.created++;this.id=stats.created;this.content=options.content;this.position=options.position;}
      setMap(value){events.push([value?'attach':'detach',this.id]);this.map=value;}
      getMap(){return this.map;}
      setContent(value){stats.content++;this.content=value;}
      setPosition(value){stats.position++;this.position=value;}
      setZIndex(value){this.z=value;}
    }}}};
  c.window=c;vm.createContext(c);vm.runInContext(runtime,c);
  function draw(rows){c.next=rows;c.drawMapClustersOnlyV639(rows.flatMap(cl=>cl.items));}
  return {c,events,stats,snapshot,draw};
}
test('idle and pan redraws keep native overlay and content identity for unchanged keys',()=>{
  const f=fixture();f.draw([cluster('world-grid:1280:a'),cluster('world-grid:1280:b')]);
  const before=[...f.c.overlays];f.events.length=0;
  f.draw([cluster('world-grid:1280:a'),cluster('world-grid:1280:b')]);
  assert.equal(f.c.overlays[0],before[0]);assert.equal(f.c.overlays[1],before[1]);
  assert.equal(f.stats.created,1);assert.equal(f.stats.content,0);assert.equal(f.stats.position,0);
  assert.deepEqual(f.events,[]);assert.equal(f.c.count,4);assert.equal(f.c.isRendering,false);
  const oldTransform=before[0].__clusterMarkerV321.style.transform;
  f.c.map.center=cluster('new-center',1,36.36).latlng;
  f.draw([cluster('world-grid:1280:a'),cluster('world-grid:1280:b')]);
  assert.equal(f.stats.position,1);
  assert.notEqual(before[0].__clusterMarkerV321.style.transform,oldTransform);
  assert.deepEqual(f.events,[]);
});
test('same-key membership, count, status and display position stay current without detaching',()=>{
  const f=fixture();f.draw([cluster('a')]);const overlay=f.c.overlays[0];f.events.length=0;
  const initialPosition=overlay.__clusterMarkerV321.style.transform;
  const replacement=cluster('a',3,36.36);replacement.items.forEach(item=>item.done=true);
  f.draw([replacement]);
  assert.equal(f.c.overlays[0],overlay);assert.equal(overlay.__cluster,replacement);
  assert.notEqual(overlay.__clusterMarkerV321.style.transform,initialPosition);
  assert.match(overlay.__clusterMarkerV321.innerHTML,/a:3: done$/);
  assert.equal(f.stats.content,0);assert.equal(f.stats.position,0);assert.deepEqual(f.events,[]);
  replacement.items=[{key:'new-ad',done:true},{key:'other-ad',done:true},{key:'third-ad',done:true}];
  f.draw([replacement]);assert.equal(overlay.__cluster.items[0].key,'new-ad');assert.equal(f.stats.content,0);
});
test('zoom split/merge updates marker content and membership without another SDK attachment',()=>{
  const f=fixture();f.draw([cluster('world-grid:1280:a',4)]);f.events.length=0;
  const first=cluster('world-grid:640:b',2,36.36),second=cluster('world-grid:640:c');f.draw([first,second]);
  assert.deepEqual(f.events,[]);
  assert.equal(f.c.overlays[0].__cluster,first);assert.equal(f.c.overlays[1].__cluster,second);
  assert.match(f.c.overlays[0].__clusterMarkerV321.innerHTML,/world-grid:640:b/);
  f.events.length=0;f.draw([cluster('world-grid:1280:a',4)]);
  assert.deepEqual(f.events,[]);assert.equal(f.c.count,4);
  assert.equal(f.c.drawMapClustersOnlyV639.layerV322.normal.host.children.length,1);
});
test('reassigned markers clear selection and region content while reserving an exact key match',()=>{
  const f=fixture();f.snapshot.selected='admin:district:서구';
  f.draw([cluster('a'),cluster('admin:district:서구',5,36.35,'district')]);
  const [retained,reassigned]=f.c.overlays;
  f.c.redrawSelectedMarkers();assert.equal(reassigned.__clusterZIndexV321,1000);
  assert.equal(reassigned.__clusterMarkerV321.parentNode,f.c.drawMapClustersOnlyV639.layerV322.selected.host);
  f.snapshot.selected=null;f.c.selected=null;f.events.length=0;
  f.draw([cluster('exact:탄방동1',3),cluster('a')]);
  assert.deepEqual(f.events,[]);assert.equal(f.c.count,5);
  assert.equal(f.c.overlays[0],reassigned);assert.equal(f.c.overlays[1],retained);
  assert.equal(reassigned.__adminRegionContentV1,null);assert.equal(reassigned.__clusterZIndexV321,0);
  assert.equal(reassigned.__clusterMarkerV321.parentNode,f.c.drawMapClustersOnlyV639.layerV322.normal.host);
  assert.match(reassigned.__clusterMarkerV321.innerHTML,/^exact:탄방동1:3:/);
});
test('selection-only redraws update only changed content and keep native click targets when unchanged',()=>{
  const f=fixture();f.draw([cluster('a'),cluster('b')]);f.c.selected='a';f.c.redrawSelectedMarkers();
  assert.equal(f.stats.content,0);assert.match(f.c.overlays[0].__clusterMarkerV321.innerHTML,/ selected$/);
  f.c.redrawSelectedMarkers();assert.equal(f.stats.content,0);
  f.snapshot.selected='a';f.draw([cluster('a'),cluster('b')]);assert.equal(f.stats.content,0);
  assert.equal(f.c.selected,'a');assert.equal(f.c.overlays[0].__clusterZIndexV321,1000);
});
test('a reused lease marker loses its foreground layer after its selection is cleared',()=>{
  const f=fixture();
  f.c.JSListingTradeV1={getMode:()=>'lease'};
  f.c.jsAdministrativeListSelectionV6570=null;
  f.draw([cluster('a')]);
  const marker=f.c.overlays[0];
  f.c.selected='a';
  f.c.redrawSelectedMarkers();
  assert.equal(marker.__clusterZIndexV321,1000);
  f.c.selected=null;
  f.draw([cluster('a')]);
  assert.equal(f.c.overlays[0],marker);
  assert.equal(marker.__clusterZIndexV321,0);
});
test('hold memo sharing a pin location retains its layer across selection and reuse',()=>{
  const f=fixture(),noted={...cluster('memo'),holdNote:true};
  f.draw([noted,cluster('plain')]);
  const [memo,plain]=f.c.overlays,layer=f.c.drawMapClustersOnlyV639.layerV322;
  assert.equal(memo.__clusterZIndexV321,22);
  assert.equal(memo.__clusterMarkerV321.parentNode,layer.memo.host);
  assert.equal(plain.__clusterZIndexV321,0);
  f.c.selected='memo';f.c.redrawSelectedMarkers();
  assert.equal(memo.__clusterZIndexV321,1000);
  f.c.selected=null;f.c.redrawSelectedMarkers();
  assert.equal(memo.__clusterZIndexV321,22);
  f.draw([cluster('memo'),cluster('plain')]);
  assert.equal(f.c.overlays[0],memo);
  assert.equal(memo.__clusterZIndexV321,0);
  assert.equal(memo.__clusterMarkerV321.parentNode,layer.normal.host);
});
test('leaving the viewport and clearing removes obsolete overlays without an unbounded offscreen pool',()=>{
  const f=fixture();f.draw([cluster('a'),cluster('b')]);const retained=f.c.overlays[1];f.events.length=0;
  f.draw([cluster('b')]);assert.equal(f.c.overlays[0],retained);assert.deepEqual(f.events,[]);
  assert.equal(f.c.drawMapClustersOnlyV639.layerV322.normal.host.children.length,1);
  f.c.clearMap();assert.equal(f.c.overlays.length,0);assert.equal(retained.getMap(),null);assert.equal(f.c.count,0);
});
test('a replacement SDK map does not reuse native overlays attached to the previous map',()=>{
  const f=fixture();f.draw([cluster('a')]);const old=f.c.overlays[0];f.events.length=0;
  f.c.map=sdkMap('replacement');f.draw([cluster('a')]);
  assert.notEqual(f.c.overlays[0],old);assert.equal(old.getMap(),null);
  assert.deepEqual(f.events,[['detach',1],['attach',2]]);
});
