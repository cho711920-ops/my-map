const leasePresetFiltersV309 = [
  {maxDeposit:'1000'}, {maxRent:'60'}, {maxDeposit:'500'}, {maxDeposit:'1500'}, {maxDeposit:'2000'}, {maxDeposit:'3000'},
  {maxRent:'50'}, {maxRent:'70'}, {maxRent:'80'}, {maxRent:'100'},
  {minArea:'10'}, {minArea:'15'}, {minArea:'20'}, {minArea:'30'}, {minArea:'100'},
  {maxFloor:'-0.5'}, {minFloor:'1',maxFloor:'1'}, {minFloor:'2'}
];
const leasePresetSignatureV309 = filters => JSON.stringify(Object.entries(filters).filter(([name,value])=>value&&name!=='sortFilter')
  .sort(([first],[second])=>first.localeCompare(second)));
const leasePresetsV309 = leasePresetFiltersV309.map(filters=>({filters,path:'api-cache/query-lease-presets-v309/'+
  Object.entries(filters).map(pair=>pair.join('-')).join('_')+'.json.gz'}));
const leasePresetPathsV309 = new Map(leasePresetsV309.map(({filters,path})=>[leasePresetSignatureV309(filters),path]));

export function leasePresetKeyV309(spec) {
  if(spec.mode!=='lease'||!spec.hideDone||spec.doneOnly||spec.gongsilOnly||spec.newListingDays||spec.favoriteOnly||
    spec.favoriteFilterKeys.length||spec.favoriteFolderId||spec.filters.sortFilter&&spec.filters.sortFilter!=='latest')return null;
  return leasePresetPathsV309.get(leasePresetSignatureV309(spec.filters))||null;
}

export async function getLeasePresetV309(bucket,preset,revision,headers) {
  const stored=await bucket.get(preset);
  if(stored?.body&&stored.customMetadata?.revision===revision&&stored.httpMetadata?.contentEncoding==='gzip'){
    return new Response(stored.body,{headers:{...headers,'content-encoding':'gzip',
      'x-js-data-encoding':'http-gzip-v217','x-js-query-lease-preset-v309':'hit'},encodeBody:'manual'});
  }
  await stored?.body?.cancel();
  return null;
}

export async function storeLeasePresetV309(bucket,preset,revision,text,isCurrent) {
  if(text.length>12*1024*1024)return false;
  const stream=new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes=await new Response(stream).arrayBuffer();
  if(!await isCurrent())return false;
  await bucket.put(preset,bytes,{httpMetadata:{contentType:'application/json; charset=utf-8',contentEncoding:'gzip'},customMetadata:{revision}});
  return true;
}

export async function nextLeasePresetV309(bucket,revision) {
  for(const preset of leasePresetsV309){
    if((await bucket.head(preset.path))?.customMetadata?.revision!==revision)return preset;
  }
  return null;
}
