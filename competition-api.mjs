import {createDemo,actDemo,viewDemo} from './competition-core.mjs';

const ttl=7200;
export async function competitionAPI(request,store) {
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const reply=(status,error)=>Response.json({error},{status,headers});
  const url=new URL(request.url);
  const origin=request.headers.get('origin');
  if ((origin && origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site') return reply(403,'Forbidden');
  const post=request.method==='POST';
  if (!post && request.method!=='GET') return reply(405,'Method not allowed');
  const now=Date.now();
  const token=request.headers.get('cookie')?.match(/(?:^|;\s*)campus_judge=([a-f0-9]{64})(?:;|$)/)?.[1];
  const row=token && await store.get(token,now);
  if(post&&!row) return reply(401,'Demo expired. Reload to restart.');
  const id=row?token:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
  const state=row?JSON.parse(row.payload):createDemo();
  if(post){
    if(!/^application\/json\b/i.test(request.headers.get('content-type')||'')) return reply(415,'JSON required');
    let text='';
    const decoder=new TextDecoder();
    let size=0;
    for await(const chunk of request.body??[]){
      if((size+=chunk.length)>4096)return reply(413,'Too large');
      text+=decoder.decode(chunk,{stream:true});
    }
    try{
      const body=JSON.parse(text+decoder.decode());
      if(!body || typeof body.op!=='string')throw Error();
      actDemo(state,body);
    }catch(error){if(error.status===409)return reply(409,'Refresh to review the current student and quote.');return reply(400,'Invalid action. Use synthetic menu details only.');}
  }
  const view=viewDemo(state);
  if(post||!row){
    const payload=JSON.stringify(state);
    if(payload.length>300000)return reply(413,'Reset demo to continue.');
    if(!await store.save(id,payload,row?.revision,row?.expires??now+ttl*1000,now)) return reply(row?409:429,'Reload or retry later.');
  }
  if(!row) headers['Set-Cookie']='campus_judge='+id+'; HttpOnly; SameSite=Strict; Path=/api/competition; Max-Age='+ttl+(url.protocol==='https:'?'; Secure':'');
  return Response.json(view,{headers});
}
