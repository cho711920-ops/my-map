import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const thumbs=readFileSync('js/query-thumbnails-v159.js','utf8');
const listings=readFileSync('js/unified-listings-v8.js','utf8');
function fixture(width=1280){
  const images=[],requests=[],attached=[],events={};
  class Image extends EventTarget {
    constructor(){super();this.dataset={};this.attrs={};images.push(this);}
    getAttribute(k){return this.attrs[k]||null;}
    setAttribute(k,v){this.attrs[k]=v;}
    removeAttribute(k){delete this.attrs[k];}
    set src(value){this.attrs.src=value;requests.push(value);}
    get src(){return this.attrs.src||'';}
    decode(){return Promise.resolve();}
    loaded(){this.naturalWidth=320;this.naturalHeight=240;this.complete=true;this.dispatchEvent(new Event('load'));}
  }
  const document={addEventListener(){},getElementById(id){return id==='list'?{querySelectorAll:()=>attached}:null;}};
  const window={JSAuthenticatedAccountEmail:'owner',Image,innerWidth:width,document,navigator:{connection:{}},
    addEventListener(name,fn){events[name]=fn;},location:{href:'https://js-map.com/'},setTimeout(){},clearTimeout(){}};
  const ctx=vm.createContext({window,document,console,URL,Promise});
  vm.runInContext(thumbs,ctx);
  return {api:window.JSQueryThumbsV159,window,images,requests,attached,events,
    loadCards(){vm.runInContext(listings,ctx);return window.JSUnifiedListingsV8;}};
}
const row=(id,url='https://file1.gongsilbox.com/file/land_photo/'+id+'.jpg')=>({
  propertyId:id,queryRowV152:true,sourceSnapshotKey:'sha256-v1:'+'a'.repeat(64),
  thumbnailV8:url,querySelectedOriginalIdV152:'ad-'+id
});

test('the initial projection starts bounded high priority photos before loading the card renderer and adopts the exact decoded image',async()=>{
  for(const url of ['https://img.kr.gcp-karroter.net/a.jpg?s=1440x1440&q=94',
    'https://dnvefa72aowie.cloudfront.net/b.jpg?s=800x600','https://landthumb-phinf.pstatic.net/f.jpg?type=m180',
    'https://file1.gongsilbox.com/file/land_photo/c.jpg']){
    const f=fixture(),item=row('A',url);
    f.api.early([item]);
    assert.equal(f.requests.length,1);
    const img=f.images[0];
    assert.equal(img.fetchPriority,'high');
    assert.equal(img.referrerPolicy,'no-referrer');
    img.loaded();
    await Promise.resolve();
    const cards=f.loadCards();
    assert.equal(img.src,cards.thumbnailDescriptorV159(item).url);
    assert.equal(img.dataset.thumbnailDecodedV159,'true');
    f.api.prefetch([item]);
    assert.equal(f.api.take(item),img);
    assert.equal(f.requests.length,1);
    img.isConnected=true;f.attached.push(img);
    f.api.prefetch([item]);
    f.api.prefetch([item],{background:true});
    assert.equal(f.requests.length,1,'media reconciliation and cluster warming must not request an adopted photo twice');
    img.isConnected=false;f.attached.pop();
    f.api.prefetch([item]);
    assert.equal(f.requests.length,2,'a later window can request a detached photo again');
  }
});

test('an early photo cannot be adopted after a changed master, proof, original, selected cover, source or account',()=>{
  const f=fixture(),item=row('A','https://img.kr.gcp-karroter.net/p.jpg?s=900x900');
  f.api.early([item]);f.loadCards();
  for(const changes of [{propertyId:'B'},{sourceSnapshotKey:'sha256-v1:'+'b'.repeat(64)},
    {querySelectedOriginalIdV152:'ad-B'},{thumbnailV8:item.thumbnailV8.replace('900x900','1200x1200')}]){
    assert.equal(f.api.take({...item,...changes}),null);
  }
  f.window.JSListingCoverV85={urlFor:()=>item.thumbnailV8};
  assert.equal(f.api.take(item),null);
  delete f.window.JSListingCoverV85;
  f.window.JSAuthenticatedAccountEmail='other';
  assert.equal(f.api.take(item),null);
  assert.equal(f.images[0].src,'');
});

test('first-screen preparation skips unsafe or unknown photos, logged-out and metered sessions, and rows beyond the visible budget',()=>{
  const f=fixture(390);
  f.window.JSAuthenticatedAccountEmail='';
  f.api.early([row('X')]);
  f.window.JSAuthenticatedAccountEmail='owner';
  f.window.navigator.connection.saveData=true;
  f.api.early([row('X')]);
  f.window.navigator.connection.saveData=false;
  for(const url of ['','javascript:void(0)','http://file1.gongsilbox.com/a.jpg','https://invalid.test/a.jpg',
    'https://user@file1.gongsilbox.com/a.jpg','https://file1.gongsilbox.com:8123/a.jpg']){
    f.api.early([row('X',url)]);
  }
  f.api.early([{...row('X'),sourceSnapshotKey:''},{...row('X'),propertyId:''}]);
  assert.deepEqual(f.requests,[]);
  const rows=Array.from({length:12},(_,i)=>row(String(i)));
  f.api.early(rows);
  assert.deepEqual(f.requests,rows.slice(0,2).map(item=>item.thumbnailV8));
  const desktop=fixture();
  desktop.api.early(rows);
  assert.deepEqual(desktop.requests,rows.slice(0,3).map(item=>item.thumbnailV8));
  const sparse=fixture(390);
  sparse.api.early(rows.map((item,i)=>i<4?{...item,thumbnailV8:''}:item));
  assert.deepEqual(sparse.requests,[]);
});
