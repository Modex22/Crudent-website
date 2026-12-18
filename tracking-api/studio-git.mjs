import {createHmac, timingSafeEqual} from 'node:crypto';
import express from 'express';

const repo = process.env.STUDIO_REPO || 'Modex22/Crudent-website';
const branch = process.env.STUDIO_BRANCH || 'main';
const token = process.env.STUDIO_GITHUB_TOKEN;
const secret = process.env.STUDIO_WEBHOOK_SECRET;
const fail = (status, message) => Object.assign(new Error(message), {status});
export const editable = path => typeof path === 'string' && /^(?:[\w-]+\.html|(?:css\/[\w-]+\.css|js\/[\w-]+\.js|content\/[\w-]+\.json))$/.test(path);
const oid = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

async function github(path, body) {
  if (!token) throw fail(503, 'Set STUDIO_GITHUB_TOKEN on the Tracking API to connect the repository.');
  const response = await fetch('https://api.github.com' + path, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(15000),
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type':'application/json'},
    body: body && JSON.stringify(body)
  });
  if (!response.ok) throw fail(response.status === 404 ? 404 : 502, 'GitHub request failed (' + response.status + '). Check the repository, branch and token permissions.');
  return response.json();
}
const read = suffix => github('/repos/' + repo + suffix);
export function gitWebhook(app,pool) {
  app.post('/api/studio/github',express.raw({type:'application/json',limit:'2mb'}),async(req,res)=>{
    if (!secret) return res.sendStatus(503);
    if (!Buffer.isBuffer(req.body)) return res.sendStatus(400);
    const expected = Buffer.from('sha256=' + createHmac('sha256',secret).update(req.body).digest('hex'));
    const signature = Buffer.from(req.get('x-hub-signature-256') || '');
    if (expected.length !== signature.length || !timingSafeEqual(expected,signature)) return res.sendStatus(401);
    const event = JSON.parse(req.body);
    if (req.get('x-github-event') === 'push' && event.repository?.full_name === repo && event.ref === 'refs/heads/' + branch && oid(event.after)) {
      await pool.query('INSERT INTO studio_pushes(sha) VALUES ($1) ON CONFLICT DO NOTHING',[event.after]);
    }
    res.sendStatus(204);
  });
}
export function mountGit(app,pool,auth,limit) {
  const root = '/api/admin/studio';
  app.get(root+'/repo',auth,async(req,res)=>{
    const head = (await read('/commits/'+encodeURIComponent(branch))).sha;
    const [tree,commits] = await Promise.all([read('/git/trees/'+head+'?recursive=1'),read('/commits?per_page=10&sha='+encodeURIComponent(branch))]);
    res.json({head,branch,repo,files:tree.tree.filter(x=>x.type==='blob' && x.mode==='100644' && x.size<=512000 && editable(x.path)).map(x=>x.path),
      commits:commits.map(x=>({sha:x.sha,message:x.commit.message,date:x.commit.committer.date}))});
  });
  app.get(root+'/file',auth,async(req,res)=>{
    const {path,ref} = req.query;
    if (!editable(path) || !oid(ref)) throw fail(400,'Choose a supported storefront file and revision.');
    const file = await read('/contents/'+path+'?ref='+ref);
    if (file.type!=='file' || file.size>512000 || file.encoding!=='base64' || file.target) throw fail(400,'Unsupported file.');
    res.json({source:Buffer.from(file.content,'base64').toString('utf8')});
  });
  app.post(root+'/commit',auth,limit,async(req,res)=>{
    const {head,path,previousPath,source,message} = req.body;
    if (!oid(head)||!editable(path)||(previousPath && !editable(previousPath))||typeof source!=='string'||Buffer.byteLength(source)>512000||!message?.trim()||message.length>200) throw fail(400,'Invalid commit.');
    if (path.endsWith('.json')) {try {JSON.parse(source);} catch {throw fail(400,'Fix the JSON syntax before publishing.');}}
    if (previousPath && previousPath!==path || req.body.create) {
      const tree = await read('/git/trees/'+head+'?recursive=1');
      if (tree.truncated || tree.tree.some(entry=>entry.path===path)) throw fail(409,'Choose a new, unused filename.');
    }
    const fileChanges={additions:[{path,contents:Buffer.from(source).toString('base64')}]};
    if(previousPath && previousPath!==path) fileChanges.deletions=[{path:previousPath}];
    const response=await github('/graphql',{query:'mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}',variables:{input:{
      branch:{repositoryNameWithOwner:repo,branchName:branch},expectedHeadOid:head,fileChanges,message:{headline:message.trim()}
    }}});
    if(response.errors) throw fail(409,'GitHub declined this commit. Pull the latest revision and compare your draft. Check branch protection and Contents write access.');
    res.json({head:response.data.createCommitOnBranch.commit.oid});
  });
}
export const gitState=()=>({repo,branch,connected:Boolean(token),webhook:Boolean(secret)});
