import {identity,db,bucket,json,failure,HttpError,log} from '@/lib/server';
export async function POST(request:Request){
 try{
  const u=await identity(request);
  if(Number(request.headers.get('content-length')||0)>6000000)throw new HttpError(413,'Each file must be under 5 MB.');
  const form=await request.formData();
  const text=String(form.get('text')||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
  const jobId=String(form.get('jobId')||'');
  const name=String(form.get('name')||'Applicant').trim().slice(0,100);
  const file=form.get('file');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId))throw new HttpError(400,'A valid requisition is required.');
  if(text.length<40||text.length>100000)throw new HttpError(400,'Provide 40–100,000 characters of readable application text. Scanned PDFs need OCR before importing.');
  if(!name)throw new HttpError(400,'Applicant name is required.');
  if(!(file instanceof File)||file.size<1||file.size>5*1024*1024)throw new HttpError(400,'Attach a supported file under 5 MB.');
  const extension=file.name.split('.').pop()?.toLowerCase();
  if(!extension||!['pdf','docx','txt','md'].includes(extension))throw new HttpError(400,'Attach a supported PDF, DOCX, TXT or Markdown file.');
  if(file.name.length>200)throw new HttpError(400,'The filename is too long.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(extension==='pdf'){
   const prefix=new TextDecoder('ascii').decode(bytes.slice(0,5));
   if(prefix!=='%PDF-')throw new HttpError(400,'The PDF file signature is invalid.');
  }
  if(extension==='docx'){
   if(bytes.length<4||bytes[0]!==0x50||bytes[1]!==0x4b||bytes[2]!==0x03||bytes[3]!==0x04)throw new HttpError(400,'The DOCX file signature is invalid.');
  }
  const job=await db().prepare('SELECT id FROM jobs WHERE id=? AND owner=?').bind(jobId,u.userId).first();
  if(!job)throw new HttpError(404,'Requisition not found.');
  const count=await db().prepare('SELECT COUNT(*) as n FROM tasks WHERE owner=? AND job_id=?').bind(u.userId,jobId).first<{n:number}>();
  if((count?.n||0)>=1000)throw new HttpError(400,'This requisition has reached its 1,000-application capacity.');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text.replace(/\s+/g,' ').trim())))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const duplicate=await db().prepare('SELECT id FROM tasks WHERE owner=? AND job_id=? AND hash=?').bind(u.userId,jobId,hash).first();
  if(duplicate)return json({id:duplicate.id,duplicate:true});
  const id=crypto.randomUUID(),prefix=`${u.userId}/${jobId}/${id}`,sourceKey=`${prefix}/source.json`,originalKey=`${prefix}/original`;
  let sourceStored=false,originalStored=false;
  try{
   await bucket().put(sourceKey,JSON.stringify({text,name,filename:file.name,mime:file.type}),{httpMetadata:{contentType:'application/json'},customMetadata:{owner:u.userId}});
   sourceStored=true;
   await bucket().put(originalKey,bytes,{httpMetadata:{contentType:file.type||'application/octet-stream'},customMetadata:{owner:u.userId,filename:file.name}});
   originalStored=true;
  }catch(error){
   if(sourceStored||originalStored)await bucket().delete([...(sourceStored?[sourceKey]:[]),...(originalStored?[originalKey]:[])]);
   throw new HttpError(503,'Document storage could not accept this application. Please retry.');
  }
  try{
   const inserted=await db().prepare('INSERT INTO tasks (id,owner,job_id,name,source_key,original_key,hash,status,attempts,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM tasks WHERE owner=? AND job_id=?)<1000').bind(id,u.userId,jobId,name,sourceKey,originalKey,hash,'pending',0,new Date().toISOString(),u.userId,jobId).run();
   if(!inserted.meta.changes)throw new HttpError(400,'This requisition has reached its 1,000-application capacity.');
  }catch(error){
   await bucket().delete([sourceKey,originalKey]);
   const concurrent=await db().prepare('SELECT id FROM tasks WHERE owner=? AND job_id=? AND hash=?').bind(u.userId,jobId,hash).first();
   if(concurrent)return json({id:concurrent.id,duplicate:true});
   throw error;
  }
  await log(u.userId,'Application imported',name);
  return json({id,duplicate:false},201);
 }catch(e){return failure(e);}}
