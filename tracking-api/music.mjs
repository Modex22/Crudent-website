import {randomUUID} from 'node:crypto';

const invalid=message=>Object.assign(new Error(message),{status:400});
export const musicTypes={
  'audio/mpeg':'audio/mpeg','audio/mp3':'audio/mpeg','audio/mp4':'audio/mp4',
  'audio/x-m4a':'audio/mp4','audio/m4a':'audio/mp4','audio/wav':'audio/wav',
  'audio/x-wav':'audio/wav','audio/wave':'audio/wav','audio/ogg':'audio/ogg',
  'application/ogg':'audio/ogg','audio/aac':'audio/aac','audio/x-aac':'audio/aac'
};
export const builtinMusic=[
  {id:'aux-man',title:'AUX MAN',artist:'Osime, Luwa',url:'media/aux-man.mp3',mime:'audio/mpeg'},
  {id:'trapjump',title:'TRAPJUMP',artist:'gxthestallion',url:'media/gxthestallion%20-%20TRAPJUMP.mp3',mime:'audio/mpeg'}
];
const byId=new Map(builtinMusic.map(track=>[track.id,track]));
const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const maxAudio=20*1024*1024;
export function audioFormat(bytes,mime){
  if(!Buffer.isBuffer(bytes)||bytes.length<16)throw invalid('Choose an MP3, M4A, WAV, OGG or AAC audio file.');
  if(bytes.length>maxAudio)throw invalid('Audio must be 20 MB or smaller.');
  const normalized=musicTypes[mime];
  const formats={
    'audio/mpeg':bytes.subarray(0,3).toString()==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224&&(bytes[1]&6)!==0),
    'audio/mp4':bytes.toString('ascii',4,8)==='ftyp',
    'audio/wav':bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE',
    'audio/ogg':bytes.toString('ascii',0,4)==='OggS',
    'audio/aac':bytes[0]===255&&(bytes[1]&246)===240
  };
  if(!normalized||!formats[normalized])throw invalid('Choose a valid MP3, M4A, WAV, OGG or AAC audio file. The format must match its contents.');
  return normalized;
}
export function audioType(name,declared=''){
  const mime=declared.split(';')[0].trim().toLowerCase();
  if(mime&&mime!=='application/octet-stream')return musicTypes[mime]||mime;
  return ({mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',oga:'audio/ogg',aac:'audio/aac'})[String(name).split('.').pop().toLowerCase()]||'';
}
function mediaTrack(row){return {id:row.id,title:row.name,artist:'',url:'/api/media/'+row.id,mime:row.mime};}
export async function musicOptions(pool){
  const {rows}=await pool.query(`SELECT id,name,mime FROM studio_media WHERE mime IN ('audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/aac') AND bytes IS NOT NULL ORDER BY created_at DESC,id`);
  return [...builtinMusic,...rows.map(mediaTrack)];
}
async function chosen(pool){
  const {rows:[row]}=await pool.query('SELECT selected FROM studio_music WHERE id=1');
  return row?.selected||builtinMusic[0].id;
}
export async function selectedMusic(pool){
  const id=await chosen(pool);
  if(byId.has(id))return byId.get(id);
  if(uuid.test(id)){
    const {rows:[row]}=await pool.query(`SELECT id,name,mime FROM studio_media WHERE id=$1 AND bytes IS NOT NULL AND mime IN ('audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/aac')`,[id]);
    if(row)return mediaTrack(row);
  }
  return builtinMusic[0];
}
export async function saveAudio(pool,bytes,mime,name,folder){
  const type=audioFormat(bytes,mime);
  const id=randomUUID();
  await pool.query('INSERT INTO studio_media(id,name,folder,mime,bytes) VALUES($1,$2,$3,$4,$5)',[id,name,folder,type,bytes]);
  return id;
}
export function mountMusic(app,pool,auth){
  app.get('/api/music',async(_req,res)=>res.set('Cache-Control','no-store').json(await selectedMusic(pool)));
  app.get('/api/admin/studio/music',auth,async(_req,res)=>res.json({selected:await chosen(pool),options:await musicOptions(pool)}));
  app.put('/api/admin/studio/music',auth,async(req,res)=>{
    const id=req.body?.id;
    if(typeof id!=='string'||!(await musicOptions(pool)).some(track=>track.id===id))throw invalid('Choose a song from the music library.');
    await pool.query('INSERT INTO studio_music(id,selected) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET selected=excluded.selected',[id]);
    res.json(await selectedMusic(pool));
  });
}
export function serveMedia(file,req,res){
  res.set({'Cache-Control':'public, max-age=31536000, immutable','Accept-Ranges':'bytes'});
  if(!req.get('range'))return res.type(file.mime).send(file.bytes);
  const match=/^bytes=(\d*)-(\d*)$/.exec(req.get('range'));
  if(!match||(!match[1]&&!match[2]))return res.status(416).set('Content-Range',`bytes */${file.bytes.length}`).end();
  const start=match[1]?Number(match[1]):Math.max(0,file.bytes.length-Number(match[2]));
  const end=match[1]&&match[2]?Math.min(Number(match[2]),file.bytes.length-1):file.bytes.length-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=file.bytes.length)return res.status(416).set('Content-Range',`bytes */${file.bytes.length}`).end();
  res.status(206).set({'Content-Range':`bytes ${start}-${end}/${file.bytes.length}`,'Content-Length':String(end-start+1)}).type(file.mime).end(file.bytes.subarray(start,end+1));
}
