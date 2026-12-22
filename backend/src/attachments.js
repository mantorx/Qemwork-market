import {Worker} from 'node:worker_threads';
import {z} from 'zod';
export const uploads=z.array(z.strictObject({
 type:z.enum(['jpeg','png','pdf','docx']),data:z.string().min(4).max(2666668).base64()
})).max(3);
let busy=0;
export async function sanitize(files){
 if(!files.length)return [];
 if(busy>=3)throw Object.assign(Error('Service occupé. Réessayez.'),{status:429});
 busy++;
 try{
  return await new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./convert.js',import.meta.url),{
    workerData:files,env:{},resourceLimits:{maxOldGenerationSizeMb:128},stdout:true,stderr:true
   });
   const fail=()=>reject(Object.assign(Error('Pièce illisible ou non prise en charge. PDF et Word doivent contenir du texte.'),{status:400}));
   const timer=setTimeout(()=>{fail();worker.terminate()},12000);
   worker.stdout.resume();worker.stderr.resume();
   worker.once('message',result=>{resolve(result);worker.terminate()});
   worker.once('error',fail);
   worker.once('exit',()=>{clearTimeout(timer);fail()});
  });
 }finally{busy--}
}