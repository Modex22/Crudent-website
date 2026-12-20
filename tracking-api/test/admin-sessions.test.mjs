import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {adminSessions,missingEmailSettings} from '../admin-sessions.mjs';

test('remembered sessions expire, revoke on logout, invalidate after credential changes and use secure cookies',async()=>{
  const db=new PGlite();
  try {
    await db.exec(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
    const config={email:'owner@example.test',passwordHash:'test-password-hash',secret:'test-secret'};
    const sessions=adminSessions(db,config);
    const headers={host:'admin.example.test'};
    const req={secure:true,protocol:'https',method:'GET',get:key=>headers[key]};
    let cookie,options;
    const res={cookie:(name,value,opts)=>{cookie=name+'='+value;options=opts;},clearCookie:()=>{}};
    await sessions.issue(req,res);headers.cookie=cookie;
    assert.equal(options.secure,true);assert.equal(options.httpOnly,true);assert.equal(options.sameSite,'strict');
    assert.equal(await sessions.authenticate(req),config.email);
    assert.equal(await adminSessions(db,{...config,passwordHash:'changed'}).authenticate(req),null);
    req.method='POST';headers.origin='https://other.example.test';
    assert.equal(await sessions.authenticate(req),null);
    headers.origin='https://admin.example.test';assert.equal(await sessions.authenticate(req),config.email);
    await db.query("UPDATE admin_sessions SET expires_at=now()-interval '1 second'");
    assert.equal(await sessions.authenticate(req),null);
    await sessions.issue(req,res);headers.cookie=cookie;
    assert.equal(await sessions.authenticate(req),config.email);
    await sessions.revoke(req,res);assert.equal(await sessions.authenticate(req),null);
  } finally {await db.close();}
});

test('email setup diagnostics name missing settings without revealing credentials',()=>{
  assert.deepEqual(missingEmailSettings({}),['RESEND_API_KEY','RESEND_FROM_EMAIL','APP_URL']);
  assert.deepEqual(missingEmailSettings({RESEND_API_KEY:'private-value',RESEND_FROM_EMAIL:' ',APP_URL:'https://example.test'}),['RESEND_FROM_EMAIL']);
});
