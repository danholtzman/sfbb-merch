import {test,expect,afterEach} from 'vitest';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,utimesSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const script=resolve('../scripts/cleanup.sh'),dirs:string[]=[];
afterEach(()=>{dirs.splice(0).forEach(d=>rmSync(d,{recursive:true,force:true}));});
// Five releases (oldest first; the oldest is live) and seven backups, with fake Docker listing their images.
const tags=['aaaaaaa00001','aaaaaaa00002','aaaaaaa00003','aaaaaaa00004','aaaaaaa00005'];
function fixture(){const root=mkdtempSync(join(tmpdir(),'sfbb-cleanup-'));dirs.push(root);for(const d of ['bin','deploy','data','releases','backups'])mkdirSync(join(root,d));writeFileSync(join(root,'.env'),'X=1\n',{mode:0o600});writeFileSync(join(root,'deploy/compose.yaml'),'services: {}');writeFileSync(join(root,'active-release.json'),JSON.stringify({releaseTag:tags[0]}));
 tags.forEach((t,i)=>{for(const s of ['','.sha256','.manifest.json']){const p=join(root,'releases',`sfbb-merch-${t}.tar${s}`);writeFileSync(p,'x'.repeat(2048));utimesSync(p,1000+i,1000+i);}});
 for(let i=1;i<=7;i++)for(const s of ['','.sha256','.manifest.json'])writeFileSync(join(root,'backups',`sfbb-backup-2026121${i}T000000Z-abc.tar.gz${s}`),'b');
 mkdirSync(join(root,'.previous-data-old'));
 const images=[...tags.flatMap(t=>[`sfbb-merch:${t}`,`sfbb-merch-migrate:${t}`]),'sfbb-merch:stage11-smoke','other:aaaaaaa00002'];
 writeFileSync(join(root,'bin/docker'),`#!/bin/sh\necho "$*" >> "$FAKE_LOG"\nif [ "$1 $2" = "image ls" ]; then printf '%s\\n' ${images.map(i=>`'${i}'`).join(' ')}; fi\n`,{mode:0o755});return root;}
function run(root:string,...args:string[]){return spawnSync('bash',[script,...args],{encoding:'utf8',env:{...process.env,SFBB_ROOT:root,SFBB_COMPOSE_PROJECT:'sfbb-test',PATH:join(root,'bin')+':'+process.env.PATH,FAKE_LOG:join(root,'calls')}});}
const removed=(root:string)=>readFileSync(join(root,'calls'),'utf8').split('\n').filter(l=>l.startsWith('image rm')).map(l=>l.slice(9)).sort();
test('without --apply nothing is removed',()=>{const root=fixture(),r=run(root);expect(r.status,r.stderr).toBe(0);expect(readdirSync(join(root,'releases'))).toHaveLength(15);expect(readdirSync(join(root,'backups'))).toHaveLength(21);expect(removed(root)).toEqual([]);expect(r.stdout).toContain('Nothing was removed');});
test('--apply keeps the live release, the newest three and the newest five backups',()=>{const root=fixture(),r=run(root,'--apply');expect(r.status,r.stderr).toBe(0);
 // Live is the oldest; newest three are 5,4,3; so only release 2 goes.
 for(const t of [tags[0],tags[2],tags[3],tags[4]])expect(existsSync(join(root,'releases',`sfbb-merch-${t}.tar.manifest.json`))).toBe(true);
 expect(readdirSync(join(root,'releases')).filter(n=>n.includes(tags[1]))).toEqual([]);
 expect(removed(root)).toEqual([`sfbb-merch-migrate:${tags[1]}`,`sfbb-merch:${tags[1]}`]);
 const backups=readdirSync(join(root,'backups'));expect(backups).toHaveLength(15);expect(backups.some(n=>n.startsWith('sfbb-backup-20261211')||n.startsWith('sfbb-backup-20261212'))).toBe(false);
 expect(existsSync(join(root,'.previous-data-old'))).toBe(true);expect(r.stdout).toContain('.previous-data-old');expect(existsSync(join(root,'.operation-lock'))).toBe(false);});
test('refuses while a deploy, backup or restore holds the lock',()=>{const root=fixture();mkdirSync(join(root,'.operation-lock'));const r=run(root,'--apply');expect(r.status).not.toBe(0);expect(r.stderr).toContain('Another operation');expect(readdirSync(join(root,'releases'))).toHaveLength(15);});
test('keep counts can be changed',()=>{const root=fixture(),r=spawnSync('bash',[script,'--apply'],{encoding:'utf8',env:{...process.env,SFBB_ROOT:root,SFBB_COMPOSE_PROJECT:'sfbb-test',SFBB_KEEP_RELEASES:'1',SFBB_KEEP_BACKUPS:'1',PATH:join(root,'bin')+':'+process.env.PATH,FAKE_LOG:join(root,'calls')}});expect(r.status,r.stderr).toBe(0);expect(readdirSync(join(root,'releases')).filter(n=>n.endsWith('.tar')).sort()).toEqual([`sfbb-merch-${tags[0]}.tar`,`sfbb-merch-${tags[4]}.tar`]);expect(readdirSync(join(root,'backups')).filter(n=>n.endsWith('.gz'))).toEqual(['sfbb-backup-20261217T000000Z-abc.tar.gz']);});
