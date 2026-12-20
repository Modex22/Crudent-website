import {randomBytes,createHash} from 'node:crypto';

const COOKIE='crudent_admin_session';
const lifetime=30*24*60*60*1000;
const digest=value=>createHash('sha256').update(value).digest('hex');
const cookieOptions=req=>({httpOnly:true,secure:req.secure,sameSite:'strict',path:'/api/admin'});
const tokenFrom=req=>(req.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
export function adminSessions(pool,{email,passwordHash,secret}) {
  const version=digest(JSON.stringify([email,passwordHash,secret]));
  async function revoke(req,res) {
    const token=tokenFrom(req);
    if(token)await pool.query('DELETE FROM admin_sessions WHERE token_hash=$1',[digest(token)]);
    res.clearCookie(COOKIE,cookieOptions(req));
  }
  return {
    async issue(req,res) {
      await revoke(req,res);
      await pool.query('DELETE FROM admin_sessions WHERE expires_at <= now()');
      const token=randomBytes(32).toString('hex');
      await pool.query('INSERT INTO admin_sessions(token_hash,admin_email,auth_version,expires_at) VALUES($1,$2,$3,$4)',[digest(token),email,version,new Date(Date.now()+lifetime)]);
      res.cookie(COOKIE,token,{...cookieOptions(req),maxAge:lifetime});
    },
    async authenticate(req) {
      const token=tokenFrom(req);
      if(!/^[a-f0-9]{64}$/.test(token))return null;
      // Cookie-authenticated mutations must originate from this admin host.
      if(!['GET','HEAD','OPTIONS'].includes(req.method)){
        const origin=req.get('origin');
        if(req.get('sec-fetch-site')==='cross-site')return null;
        if(origin && origin!==req.protocol+'://'+req.get('host'))return null;
      }
      const {rows}=await pool.query('SELECT admin_email FROM admin_sessions WHERE token_hash=$1 AND auth_version=$2 AND admin_email=$3 AND expires_at>now()',[digest(token),version,email]);
      return rows[0]?.admin_email||null;
    },
    revoke
  };
}

export function missingEmailSettings(env=process.env) {
  return ['RESEND_API_KEY','RESEND_FROM_EMAIL','APP_URL'].filter(key=>!env[key]?.trim());
}
