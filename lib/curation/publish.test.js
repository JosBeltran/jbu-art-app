import {test,expect,mock,beforeEach} from 'bun:test'
import sharp from 'sharp'
const owner='013e2e19-e886-400e-9e69-4a2a8e498ff9',spaceId='6c0e8643-0f6f-4f28-991f-05478a2ca8ca'
let role=true,space,inserted
class HttpError extends Error{constructor(status,code){super(code);this.status=status;this.code=code}}
const db={from(table){const q={select(){return q},eq(field,value){if(table==='saved_curated_spaces' && field==='owner_id' && value!==space?.owner_id)q.denied=true;return q},maybeSingle:async()=>({data:q.denied?null:table==='curation_templates'?{id:spaceId}:space}),insert(value){inserted=value;return q},single:async()=>({data:{id:spaceId}})};return q}}
mock.module('@/lib/certificates/adminAuth.server',()=>({HttpError,serviceClient:()=>db,requireCertificateAdmin:async request=>{if(!request.headers.get('authorization'))throw new HttpError(401,'unauthorized');if(!role)throw new HttpError(403,'forbidden');return {user:{id:owner}}}}))
mock.module('@/lib/curation/loadSpace.server',()=>({loadSpace:async()=>({variants:[{id:owner}],artworks:[{id:owner}]})}))
const {POST}=await import('../../app/api/curation/templates/route.js')
const jpg='data:image/jpeg;base64,'+(await sharp({create:{width:1200,height:630,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64')
const request=(body={},signed=true)=>new Request('http://localhost/api/curation/templates',{method:'POST',headers:signed?{authorization:'Bearer test-session'}:{},body:JSON.stringify({spaceId,preview:jpg,...body})})
beforeEach(()=>{role=true;inserted=null;space={id:spaceId,owner_id:owner,name:'Sala',photo_data:null,composition:{version:1,sourceArtworkId:owner,items:[{artworkId:owner,variantId:owner,geometry:{widthMm:210,heightMm:297},center:null}]}}})
test('sin sesión no publica',async()=>{expect((await POST(request({},false))).status).toBe(401);expect(inserted).toBeNull()})
test('un usuario no Admin no publica',async()=>{role=false;expect((await POST(request())).status).toBe(403);expect(inserted).toBeNull()})
test('un Admin no puede publicar una curaduría ajena',async()=>{space.owner_id='other-owner';expect((await POST(request())).status).toBe(404);expect(inserted).toBeNull()})
test('el autor se deriva de la identidad verificada e ignora el autor suministrado',async()=>{expect((await POST(request({created_by:'attacker',owner_id:'attacker'}))).status).toBe(201);expect(inserted.created_by).toBe(owner);expect(inserted.composition).toEqual(space.composition)})
test('foto privada exige permiso explícito de publicación',async()=>{space.photo_data='data:image/jpeg;base64,AA==';expect((await POST(request())).status).toBe(422);expect(inserted).toBeNull();expect((await POST(request({confirmPublicPhoto:true}))).status).toBe(201)})
test('no publica una imagen vacía o con dimensiones equivocadas',async()=>{const small='data:image/jpeg;base64,'+(await sharp({create:{width:20,height:20,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64');expect((await POST(request({preview:small}))).status).toBe(422);expect(inserted).toBeNull()})
