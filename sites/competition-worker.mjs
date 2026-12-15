import {competitionAPI} from '../competition-api.mjs';

const DEFAULT_MAX_SPACES = 100;

function parseMaxSpaces(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000 ? parsed : DEFAULT_MAX_SPACES;
}

function database(db, maxSpaces = DEFAULT_MAX_SPACES){
  return {
    get(id,now){
      return db.prepare('SELECT payload,revision,expires FROM competition_spaces WHERE id=? AND expires>?').bind(id,now).first();
    },
    async prune(now){
      await db.prepare('DELETE FROM competition_spaces WHERE expires<=?').bind(now).run();
    },
    async save(id,payload,revision,expires,now){
      if(revision){
        const result=await db.prepare(
          'UPDATE competition_spaces SET payload=?,revision=revision+1,expires=? WHERE id=? AND revision=? AND expires>?'
        ).bind(payload,expires,id,revision,now).run();
        return result.meta.changes===1;
      }
      const clean=db.prepare('DELETE FROM competition_spaces WHERE expires<=?').bind(now);
      const insert=db.prepare(
        'INSERT INTO competition_spaces(id,payload,revision,expires) SELECT ?,?,1,? WHERE (SELECT count(*) FROM competition_spaces WHERE expires>?)<?'
      ).bind(id,payload,expires,now,maxSpaces);
      if(typeof db.batch==='function'){
        const results=await db.batch([clean,insert]);
        return results[1]?.meta?.changes===1;
      }
      await clean.run();
      const result=await insert.run();
      return result.meta.changes===1;
    }
  };
}

// Invoke before the existing application's authentication middleware.
export async function competitionRoute(request,env,agent={}){
  const url=new URL(request.url);
  if(url.pathname==='/api/competition'){
    const maxSpaces=parseMaxSpaces(env?.COMPETITION_MAX_SPACES);
    return competitionAPI(request,database(env.DB,maxSpaces),{maxSpaces,...agent});
  }
  if(['/competition','/demo','/admin-demo'].includes(url.pathname)){
    url.pathname=url.pathname==='/admin-demo'?'/index.html':'/competition.html';
  }else if(!['/competition.mjs','/competition.css'].includes(url.pathname))return null;
  return env.ASSETS.fetch(new Request(url,request));
}
