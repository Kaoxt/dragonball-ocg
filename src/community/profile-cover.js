import { forumHandle, IssueError, limitForumWrites, selfMember } from './forum.js';
import { API_SECURITY_HEADERS } from './security.js';
import { readSession } from './session.js';

export const COVER_LIMIT = 900 * 1024;
const coverPath = /^\/api\/covers\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/;

// The client crops and re-encodes covers. Check the size in the actual JPEG
// frame header, skipping length-delimited metadata rather than searching it.
function isCover(bytes) {
  const end = bytes.length - 2;
  if (end < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(end) !== 0xffd9) return false;
  let frame = false;
  for (let i = 2; i + 4 <= end;) {
    if (bytes[i++] !== 0xff) return false;
    const marker = bytes[i++], length = bytes.readUInt16BE(i);
    if (length < 2 || i + length > end) return false;
    if (marker === 0xda) return frame && length >= 8 && i + length < end;
    if (marker === 0xc0 || marker === 0xc2) {
      if (frame || length !== 17 || bytes[i+2] !== 8 || bytes[i+7] !== 3 ||
          bytes.readUInt16BE(i+3) !== 540 || bytes.readUInt16BE(i+5) !== 1800) return false;
      frame = true;
    } else if (!(marker >= 0xe0 && marker <= 0xef) && ![0xdb,0xc4,0xdd,0xfe].includes(marker)) return false;
    i += length;
  }
  return false;
}

async function readCover(request) {
  const tooLarge = () => new IssueError('Cover images must be 900 KB or smaller.',413);
  if (Number(request.headers.get('Content-Length')) > COVER_LIMIT) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new IssueError('Choose a cover image.');
  const bytes = Buffer.alloc(COVER_LIMIT);
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if (size + value.length > COVER_LIMIT) { await reader.cancel(); throw tooLarge(); }
      bytes.set(value,size);
      size += value.length;
    }
  } finally { reader.releaseLock(); }
  if (!isCover(bytes.subarray(0,size))) throw new IssueError('Choose a valid 1800 × 540 JPEG cover.');
  return bytes.subarray(0,size);
}

export function coverRequest(request,env) {
  const {pathname,searchParams} = new URL(request.url);
  return forumHandle({request,env}, request.method === 'POST', async ({db,session,admin,reply}) => {
    if (pathname.startsWith('/api/covers/')) {
      if (!['GET','HEAD'].includes(request.method)) throw new IssueError('Method not allowed.',405);
      const match = coverPath.exec(pathname);
      const row = match && db.prepare('SELECT image FROM forum_covers WHERE id=?').bind(match[1]).first();
      if (!row) throw new IssueError('Cover not found.',404);
      return new Response(request.method === 'HEAD' ? null : row.image, {headers:{
        ...API_SECURITY_HEADERS,'Content-Type':'image/jpeg','Content-Length':String(row.image.byteLength),
        'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; sandbox"
      }});
    }
    if (request.method !== 'POST') throw new IssueError('Method not allowed.',405);
    const member = await selfMember(db,session);
    if (!member || searchParams.get('member') !== member.id) throw new IssueError('Account changed. Reload your profile.',409);
    if (member.banned && !admin) throw new IssueError('Profile changes are disabled for this account.',403);
    if (pathname === '/api/auth/cover-remove') {
      db.prepare('DELETE FROM forum_covers WHERE member_id=?').bind(member.id).run();
      return reply({coverUrl:''});
    }
    if (pathname !== '/api/auth/cover') throw new IssueError('Not found.',404);
    if (request.headers.get('Content-Type') !== 'image/jpeg') throw new IssueError('Choose a JPEG cover.',415);
    await limitForumWrites(db,session.id,'cover-upload',10,600);
    const image = await readCover(request);
    // Uploads can outlive the session that started them.
    if ((await readSession(request,env))?.id !== session.id) throw new IssueError('Sign in to continue.',401);
    const id = crypto.randomUUID();
    // One bounded SQLite blob per member. The previous image and its public
    // URL are replaced together, with no orphaned objects on failed writes.
    db.prepare(`INSERT INTO forum_covers(member_id,id,image) VALUES(?,?,?)
      ON CONFLICT(member_id) DO UPDATE SET id=excluded.id,image=excluded.image`).bind(member.id,id,image).run();
    return reply({coverUrl:'/api/covers/'+id});
  });
}
