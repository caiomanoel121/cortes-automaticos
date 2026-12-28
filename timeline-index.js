// Transcripts are immutable after recognition. Weak keys let closed projects be collected.
const indices = new WeakMap();
function indexFor(rows) {
  const cached=indices.get(rows);
  if(cached?.length===rows.length) return cached;
  const ends=new Float64Array(rows.length);
  let max=-Infinity, last=-Infinity;
  for(let i=0;i<rows.length;i++){
    const {start,end}=rows[i];
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<last) return null;
    last=start;
    ends[i]=max=Math.max(max,end);
  }
  indices.set(rows,ends);
  return ends;
}
function visit(rows,start,end,fn,byStart=false){
  const ends=indexFor(rows);
  let i=0,hi=ends?rows.length:0;
  while(i<hi){
    const mid=(i+hi)>>>1;
    if(byStart ? rows[mid].start<start : ends[mid]<=start) i=mid+1;
    else hi=mid;
  }
  for(;i<rows.length;i++){
    const row=rows[i];
    if(ends && row.start>=end) break;
    if(row.start<end && (byStart?row.start>=start:row.end>start)) fn(row,i);
  }
}
function overlap(rows,start,end,byStart=false){
  const result=[];
  visit(rows,start,end,row=>result.push(row),byStart);
  return result;
}
module.exports={visit,overlap,startsWithin:(rows,start,end)=>overlap(rows,start,end,true)};
