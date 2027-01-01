import { IssueError } from './issues.js';
import { emailAddress } from './mail-filter.js';

export function registrationEmail(value){
 // Older clients omitted this field. A password account's email is a private
 // sign-in alias only. Recovery still requires the saved code.
 if(value===undefined)return null;
 const email=typeof value==='string'&&!/[\r\n]/.test(value)?emailAddress(value):'';
 const [local,domain]=email.split('@');
 if(!email||local.length>64||local.startsWith('.')||local.endsWith('.')||email.includes('..')||
    domain.split('.').some(label=>label.length>63||label.startsWith('-')||label.endsWith('-'))){
  throw new IssueError('Enter a valid email address.');
 }
 return email;
}

export function rate(db,key,max,seconds){
 const start=Math.floor(Date.now()/1000/seconds)*seconds;
 const result=db.prepare(`INSERT INTO auth_limits(key,window_start,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET window_start=excluded.window_start,count=CASE WHEN auth_limits.window_start=excluded.window_start THEN auth_limits.count+1 ELSE 1 END WHERE auth_limits.window_start!=excluded.window_start OR auth_limits.count<?`).bind(key,start,max).run();
 if(!result.meta.changes)throw new IssueError('Too many attempts. Please try again later.',429);
}
