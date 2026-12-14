import {createDemo,actDemo,viewDemo} from './competition-core.mjs';

const ttl=7200;
const RECEIPT_LIMIT=32;
const UUID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cookieHeader(id,url,maxAge){
  return 'campus_judge='+id+'; HttpOnly; SameSite=Strict; Path=/api/competition; Max-Age='+maxAge+(url.protocol==='https:'?'; Secure':'');
}

export async function competitionAPI(request,store,options={}) {
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const reply=(status,error,extra={})=>Response.json({error,...extra},{status,headers});
  const url=new URL(request.url);
  const origin=request.headers.get('origin');
  if ((origin && origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site') {
    return reply(403,'Cross-site request blocked. Open the demo directly and try again.',{code:'forbidden'});
  }
  const post=request.method==='POST';
  if (!post && request.method!=='GET') {
    return reply(405,'Method not allowed.',{code:'method_not_allowed'});
  }

  // Parse POST JSON before reading storage to keep the optimistic-lock window minimal.
  let body=null;
  if(post){
    if(!/^application\/json\b/i.test(request.headers.get('content-type')||'')) {
      return reply(415,'JSON request body is required.',{code:'unsupported_media_type'});
    }
    let text='';
    const decoder=new TextDecoder();
    let size=0;
    try{
      for await(const chunk of request.body??[]){
        if((size+=chunk.length)>4096)return reply(413,'Request is too large. Keep messages short and try again.',{code:'payload_too_large'});
        text+=decoder.decode(chunk,{stream:true});
      }
      body=JSON.parse(text+decoder.decode());
    }catch{
      return reply(400,'Invalid request format. Use synthetic menu details only.',{code:'invalid_json'});
    }
    if(!body || typeof body!=='object' || Array.isArray(body) || typeof body.op!=='string') {
      return reply(400,'Invalid action. Use synthetic menu details only.',{code:'invalid_action'});
    }
    if(body.requestId!==undefined && (typeof body.requestId!=='string' || !UUID_PATTERN.test(body.requestId))) {
      return reply(400,'Invalid request ID. Refresh the page and try again.',{code:'invalid_request_id'});
    }
  }

  const now=Date.now();
  const token=request.headers.get('cookie')?.match(/(?:^|;\s*)campus_judge=([a-f0-9]{64})(?:;|$)/)?.[1];
  let row=null;
  if(token){
    try{
      row=await store.get(token,now);
    }catch{
      headers['Retry-After']='5';
      return reply(503,'Demo storage is temporarily unavailable. Wait a moment and select Retry.',{
        code:'storage_unavailable',
        recovery:'Wait a few seconds and select Retry.',
      });
    }
  }

  if(post&&!row){
    try{ await store.prune?.(now); }catch{}
    headers['Set-Cookie']=cookieHeader('',url,0);
    return reply(401,'Your demo workspace expired after 2 hours of inactivity. Select Restart Demo or reload to open a fresh workspace.',{
      code:'session_expired',
      recovery:'Select Restart Demo or reload the page to start a fresh demo workspace.',
    });
  }

  let state;
  let corruptRow=false;
  if(row){
    try{
      state=JSON.parse(row.payload);
      if(!state || typeof state!=='object' || !state.members || !state.sessions) throw Error('Invalid state');
    }catch{
      corruptRow=true;
    }
  }

  if(corruptRow){
    if(post){
      headers['Set-Cookie']=cookieHeader('',url,0);
      return reply(409,'Your demo workspace state could not be read. Select Restart Demo or reload to start fresh.',{
        code:'corrupted_state',
        recovery:'Select Restart Demo or reload the page to open a new workspace.',
      });
    }
    row=null;
  }

  const id=row?token:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
  if(!row) state=createDemo();

  let idempotentReplay=false;
  if(post){
    const receipt=body.requestId;
    const receipts=Array.isArray(state.receipts)?state.receipts:[];
    if(receipt && receipts.includes(receipt)){
      idempotentReplay=true;
    }else{
      try{
        actDemo(state,body);
      }catch(error){
        if(error?.status===409){
          return reply(409,error.message || 'Workspace state changed. Refresh to review the current student and quote.',{
            code:'stale_state',
            recovery:'Select Refresh to load the latest workspace state.',
          });
        }
        return reply(400,error?.status===400 && error.message ? error.message : 'Invalid action. Use synthetic menu details only.',{
          code:'invalid_action',
        });
      }
      if(receipt){
        const nextReceipts=Array.isArray(state.receipts)?state.receipts:[];
        state.receipts=[...nextReceipts,receipt].slice(-RECEIPT_LIMIT);
      }
    }
  }

  const view=viewDemo(state);
  const nextExpires=now+ttl*1000;
  const shouldRefreshGet=Boolean(row && !post && typeof row.expires==='number' && row.expires-now < ttl*500);

  if((post && !idempotentReplay) || !row || shouldRefreshGet){
    const payload=JSON.stringify(state);
    if(payload.length>300000){
      return reply(413,'Demo workspace history is full. Select Reset Demo to continue.',{
        code:'workspace_too_large',
        recovery:'Select Reset Demo to clear history and continue.',
      });
    }
    let saved=false;
    try{
      saved=await store.save(id,payload,row?.revision,nextExpires,now);
    }catch{
      if(shouldRefreshGet) return Response.json(view,{headers});
      headers['Retry-After']='5';
      return reply(503,'Demo storage is temporarily unavailable. Wait a moment and select Retry.',{
        code:'storage_unavailable',
        recovery:'Wait a few seconds and select Retry.',
      });
    }
    if(!saved){
      if(shouldRefreshGet) return Response.json(view,{headers});
      if(row){
        return reply(409,'This demo workspace was updated by another request. Select Refresh to load the latest state.',{
          code:'concurrent_update',
          recovery:'Select Refresh to reload the latest workspace state.',
        });
      }
      const cap=options.maxSpaces??100;
      headers['Retry-After']='60';
      return reply(429,`All ${cap} temporary demo workspaces are currently in use. Wait a moment and select Retry, or sign in on the home page.`,{
        code:'capacity_reached',
        recovery:'Wait a moment and select Retry, or open the home page to sign in.',
      });
    }
  }

  if(!row || post || shouldRefreshGet){
    headers['Set-Cookie']=cookieHeader(id,url,ttl);
  }
  return Response.json(view,{headers});
}
